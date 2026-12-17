import { describe, expect, it } from 'vitest'

import type { SalesforceClient } from './client'
import { assignBooking, setBookingNote, setBookingStage } from './bookings'
import { DueDateWriteAttemptedError, assertNoDueDateWrite } from './guards'

interface Write {
  sobject: string
  id: string
  fields: Record<string, unknown>
}

function fakeClient(queryResults: unknown[][] = []) {
  const writes: Write[] = []
  let index = 0
  const client: SalesforceClient = {
    async soql<T>(): Promise<T[]> {
      return (queryResults[index++] ?? []) as T[]
    },
    async create() {
      throw new Error('bookings.ts must never create records')
    },
    async update(sobject, id, fields) {
      writes.push({ sobject, id, fields })
    },
    async createMany() {
      throw new Error('bookings.ts must never create records')
    },
    async deleteMany() {
      throw new Error('bookings.ts must never delete records')
    },
    async updateMany(sobject, records) {
      for (const { id, fields } of records) writes.push({ sobject, id, fields })
    },
  }
  return { client, writes }
}

describe('setBookingStage', () => {
  it('writes the stage and nothing else, leaving the due date to the Flow', async () => {
    const { client, writes } = fakeClient([[]])

    await setBookingStage(client, 'a1rLINE', 'Confirm')

    expect(writes).toHaveLength(1)
    expect(writes[0].fields).toEqual({ Booking_Stage__c: 'Confirm' })
  })

  it('re-reads afterwards so the caller sees the Flow-computed due date', async () => {
    const { client } = fakeClient([
      [
        {
          Id: 'a1rLINE',
          Name: 'SB-1',
          Booking_Stage__c: 'Confirm',
          Booking_Action_By__c: '2027-05-27',
          Needs_Research__c: false,
        },
      ],
    ])

    const detail = await setBookingStage(client, 'a1rLINE', 'Confirm')

    expect(detail?.dueDate).toBe('2027-05-27')
    expect(detail?.stage).toBe('Confirm')
  })

  it('returns null when the booking vanished', async () => {
    const { client } = fakeClient([[]])
    expect(await setBookingStage(client, 'a1rGONE', 'Book')).toBeNull()
  })
})

describe('write guards', () => {
  it('refuses to write the due date, which Salesforce owns', () => {
    expect(() => assertNoDueDateWrite({ Booking_Action_By__c: '2027-01-01' })).toThrow(
      DueDateWriteAttemptedError,
    )
  })

  it('allows ordinary booking fields', () => {
    expect(() =>
      assertNoDueDateWrite({ Booking_Stage__c: 'Book', Booking_Note__c: 'x' }),
    ).not.toThrow()
  })
})

describe('assignBooking', () => {
  it('writes only the assignee, and can clear it', async () => {
    const { client, writes } = fakeClient()

    await assignBooking(client, 'a1rLINE', '005USER')
    await assignBooking(client, 'a1rLINE', null)

    expect(writes.map((w) => w.fields)).toEqual([
      { Booking_Assignee__c: '005USER' },
      { Booking_Assignee__c: null },
    ])
  })
})

describe('setBookingNote', () => {
  it('writes only the note', async () => {
    const { client, writes } = fakeClient()
    await setBookingNote(client, 'a1rLINE', 'Called the hotel')
    expect(writes[0].fields).toEqual({ Booking_Note__c: 'Called the hotel' })
  })
})

describe('getBookingDetails', () => {
  it('loads many drawers in four Salesforce calls, not one or two per drawer', async () => {
    const queries: string[] = []
    const line = (i: number, stage: string, type: string) => ({
      Id: `a1r00000000000${String(i).padStart(4, '0')}`,
      Name: `L-${i}`,
      Booking_Stage__c: stage,
      RecordType: { Name: type },
    })
    const lines = Array.from({ length: 62 }, (_, i) => line(i, i % 9 === 0 ? 'On Hold' : 'Book', i % 2 ? 'Rail' : 'Accommodation'))
    const client = {
      async soql<T>(query: string): Promise<T[]> {
        queries.push(query)
        if (query.includes('IWB_Book_By_Rule__mdt')) return [{ Component_Type__c: 'Rail', Rule_Label__c: 'Trains: 60 days' }] as T[]
        if (query.includes('__History')) return [{ ParentId: lines[0].Id, OldValue: 'Confirm' }] as T[]
        if (query.includes('sugati__Supplier_Cost__c'))
          return [{ sugati__SC_Supplier_Booking__c: lines[1].Id, sugati__SC_Cost__c: 50, sugati__SC_Quantity__c: 2, sugati__SC_Supplier_Currency__c: 'EUR', sugati__S_SC_Gross_Sell_Price_Booking_Currency__c: 140, sugati__SC_Supplier_Booking__r: { sugati__SB_Opportunity__r: { CurrencyIsoCode: 'USD' } } }] as T[]
        return lines as T[]
      },
    } as unknown as SalesforceClient
    const { getBookingDetails } = await import('./bookings')
    const details = await getBookingDetails(client, lines.map((l) => l.Id))
    expect(queries).toHaveLength(4)
    expect(details[1].priced).toEqual({ net: 100, netCurrency: 'EUR', sell: 140, sellCurrency: 'USD' })
    expect(details[2].priced).toBeNull()
    expect(details).toHaveLength(62)
    expect(details[1].bookByRule).toBe('Trains: 60 days')
    expect(details[0].pausedFrom).toBe('Confirm')
    expect(details[2].pausedFrom).toBeNull()
  })
})
