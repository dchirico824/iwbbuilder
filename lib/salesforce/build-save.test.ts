import { describe, expect, it } from 'vitest'

import type { SalesforceClient } from './client'
import {
  PriceWriteAttemptedError,
  addOption,
  assertNoPriceFields,
  createLine,
  reorderDay,
  setResearchFlag,
} from './build-save'
import { ensureChoiceGroup, nextOptionNumber, nextOrder } from './stamping'

interface Write {
  kind: 'create' | 'update'
  sobject: string
  id?: string
  fields: Record<string, unknown>
}

/** Fake client that records writes and replays canned query results. */
function fakeClient(queryResults: unknown[][] = []) {
  const writes: Write[] = []
  const queries: string[] = []
  let queryIndex = 0

  const client: SalesforceClient = {
    async soql<T>(query: string): Promise<T[]> {
      queries.push(query)
      return (queryResults[queryIndex++] ?? []) as T[]
    },
    async create(sobject, fields) {
      writes.push({ kind: 'create', sobject, fields })
      return `new-${writes.length}`
    },
    async update(sobject, id, fields) {
      writes.push({ kind: 'update', sobject, id, fields })
    },
  }

  return { client, writes, queries }
}

const LINE = {
  tripId: '006TEST',
  recordTypeId: '012ACCOMMODATION',
  day: 1,
  supplierId: 'a23HOTEL',
  whereToGoId: 'a2QROME',
  fromDate: '2027-06-01',
  toDate: '2027-06-04',
}

describe('assertNoPriceFields', () => {
  it('allows ordinary line fields', () => {
    expect(() =>
      assertNoPriceFields({
        sugati__SB_Opportunity__c: '006',
        sugati__SB_Day__c: 1,
        sugati__SB_Order__c: 7,
        Needs_Research__c: true,
      }),
    ).not.toThrow()
  })

  it.each([
    'sugati__SC_Cost__c',
    'sugati__S_SC_Gross_Cost_Supplier_Currency__c',
    'sugati__S_SB_Total_Gross_Sell_Price_Booking__c',
    'sugati__SB_Cost__c',
    'sugati__SB_Option_Price_Before_Discount__c',
  ])('rejects %s', (field) => {
    expect(() => assertNoPriceFields({ [field]: 1500 })).toThrow(PriceWriteAttemptedError)
  })

  it('names every offending field so the error is actionable', () => {
    expect(() =>
      assertNoPriceFields({ sugati__SC_Cost__c: 1, sugati__SB_Sell__c: 2 }),
    ).toThrow(/sugati__SC_Cost__c, sugati__SB_Sell__c/)
  })
})

describe('createLine', () => {
  it('stamps SB_Order__c, which Sugati leaves null on API inserts', async () => {
    const { client, writes } = fakeClient([[{ expr0: 11 }]])

    await createLine(client, LINE)

    expect(writes).toHaveLength(1)
    expect(writes[0].sobject).toBe('sugati__Supplier_Booking__c')
    expect(writes[0].fields.sugati__SB_Order__c).toBe(12)
  })

  it('writes no pricing fields', async () => {
    const { client, writes } = fakeClient([[{ expr0: null }]])

    await createLine(client, LINE)

    const written = Object.keys(writes[0].fields)
    expect(written.some((field) => field.startsWith('sugati__SC_'))).toBe(false)
    expect(written.some((field) => field.startsWith('sugati__S_SB_Total_'))).toBe(false)
  })

  it('leaves itinerary text and booking stage to the Salesforce Flows', async () => {
    const { client, writes } = fakeClient([[{ expr0: 0 }]])

    await createLine(client, LINE)

    const written = Object.keys(writes[0].fields)
    expect(written).not.toContain('sugati__SB_Itinerary_Title__c')
    expect(written).not.toContain('Booking_Stage__c')
    expect(written).not.toContain('Booking_Action_By__c')
  })

  it('starts at 1 on an empty trip', async () => {
    const { client } = fakeClient([[{ expr0: null }]])
    expect(await nextOrder(client, '006EMPTY')).toBe(1)
  })
})

describe('addOption', () => {
  it('reuses an existing choice group and increments the option number', async () => {
    const { client, writes } = fakeClient([
      [{ sugati__S_SB_Supplier_Booking_Choice__c: 'a1pCHOICE' }], // ensureChoiceGroup lookup
      [{ expr0: 1 }], // nextOptionNumber
      [{ expr0: 4 }], // nextOrder
    ])

    await addOption(client, 'a1rBASE', { ...LINE, supplierId: 'a23OTHERHOTEL' })

    expect(writes).toHaveLength(1)
    expect(writes[0].fields.sugati__S_SB_Supplier_Booking_Choice__c).toBe('a1pCHOICE')
    expect(writes[0].fields.sugati__S_SB_Option_Number__c).toBe(2)
  })

  it('creates the choice group when the base line has none, as Sugati never does', async () => {
    const { client, writes } = fakeClient([
      [{ sugati__S_SB_Supplier_Booking_Choice__c: null }],
      [{ expr0: 1 }],
      [{ expr0: 2 }],
    ])

    await addOption(client, 'a1rBASE', { ...LINE })

    const choiceCreate = writes.find((write) => write.sobject === 'sugati__Supplier_Booking_Choice__c')
    expect(choiceCreate).toBeDefined()

    // The base line is back-linked as option 1 so the group has an unambiguous included line.
    const backlink = writes.find((write) => write.kind === 'update' && write.id === 'a1rBASE')
    expect(backlink?.fields.sugati__S_SB_Option_Number__c).toBe(1)
  })

  it('copies no cost from the base line', async () => {
    const { client, writes } = fakeClient([
      [{ sugati__S_SB_Supplier_Booking_Choice__c: 'a1pCHOICE' }],
      [{ expr0: 1 }],
      [{ expr0: 1 }],
    ])

    await addOption(client, 'a1rBASE', { ...LINE })

    for (const write of writes) {
      expect(Object.keys(write.fields).some((f) => f.startsWith('sugati__SC_'))).toBe(false)
    }
  })
})

describe('nextOptionNumber', () => {
  it('returns 1 for an empty group', async () => {
    const { client } = fakeClient([[{ expr0: null }]])
    expect(await nextOptionNumber(client, 'a1pCHOICE')).toBe(1)
  })
})

describe('ensureChoiceGroup', () => {
  it('throws when the base line does not exist', async () => {
    const { client } = fakeClient([[]])
    await expect(ensureChoiceGroup(client, 'a1rMISSING')).rejects.toThrow(/not found/)
  })
})

describe('setResearchFlag', () => {
  it('writes only the research flag', async () => {
    const { client, writes } = fakeClient()

    await setResearchFlag(client, 'a1rLINE', true)

    expect(writes).toEqual([
      {
        kind: 'update',
        sobject: 'sugati__Supplier_Booking__c',
        id: 'a1rLINE',
        fields: { Needs_Research__c: true },
      },
    ])
  })
})

describe('reorderDay', () => {
  it('renumbers from the day of the lowest existing order', async () => {
    const { client, writes } = fakeClient([
      [
        { Id: 'a', sugati__SB_Order__c: 9 },
        { Id: 'b', sugati__SB_Order__c: 7 },
        { Id: 'c', sugati__SB_Order__c: 8 },
      ],
    ])

    await reorderDay(client, '006TEST', ['c', 'a', 'b'])

    expect(writes.map((write) => [write.id, write.fields.sugati__SB_Order__c])).toEqual([
      ['c', 7],
      ['a', 8],
      ['b', 9],
    ])
  })

  it('does nothing when given no lines', async () => {
    const { client, writes } = fakeClient()
    await reorderDay(client, '006TEST', [])
    expect(writes).toHaveLength(0)
  })
})
