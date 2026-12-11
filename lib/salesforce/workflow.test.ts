import { describe, expect, it } from 'vitest'

import type { SalesforceClient } from './client'
import { approveItinerary, sendItinerary, sendPricing } from './workflow'

type Call = { kind: string; name: string; id?: string; fields: Record<string, unknown> }

function fakeClient(trip: Record<string, unknown> | null) {
  const calls: Call[] = []
  const client: SalesforceClient = {
    async soql<T>(): Promise<T[]> {
      return (trip ? [trip] : []) as T[]
    },
    async create() {
      return 'x'
    },
    async update(sobject, id, fields) {
      calls.push({ kind: 'update', name: sobject, id, fields })
    },
    async createMany() {
      return []
    },
    async updateMany() {},
    async deleteMany() {},
    async action(name, inputs) {
      calls.push({ kind: 'action', name, fields: inputs })
    },
  }
  return { client, calls }
}

const trip = (extra: Record<string, unknown> = {}) => ({
  Name: 'TEST- Trip',
  StageName: 'Enquiry',
  Link_to_Digital_Itinerary__c: null,
  sugati_journey__Itinerary_Configuration__c: 'IC1',
  sugati_journey__Itinerary_Configuration__r: { sugati_journey__Show_Pricing__c: true },
  sugati__O_Booking_Contact__c: 'C1',
  sugati__O_Booking_Contact__r: { Name: 'Christy Duffy', FirstName: 'Christy', Email: 'peter+livetest@example.com' },
  ...extra,
})
const email = { subject: 'Your Italy itinerary is ready', body: 'Ciao Christy', recipientId: 'C1' }

describe('sendItinerary', () => {
  it('hides the price, sends as the user to the Booking Contact (logged), then moves to Itinerary Sent', async () => {
    const { client, calls } = fakeClient(trip())
    expect(await sendItinerary(client, '006T', email)).toEqual({ sent: true, stage: 'Itinerary Sent' })
    expect(calls.map((c) => `${c.kind}:${c.name}`)).toEqual([
      'update:sugati_journey__Itinerary_Configuration__c',
      'action:emailSimple',
      'update:Opportunity',
    ])
    expect(calls[0].fields).toEqual({ sugati_journey__Show_Pricing__c: false })
    expect(calls[1].fields).toMatchObject({ recipientId: 'C1', relatedRecordId: '006T', logEmailOnSend: true, senderType: 'CurrentUser' })
    expect(calls[2].fields).toEqual({ StageName: 'Itinerary Sent' })
  })

  it('a resend later on keeps the stage and an already hidden price', async () => {
    const { client, calls } = fakeClient(
      trip({ StageName: 'Itinerary Approved', sugati_journey__Itinerary_Configuration__r: { sugati_journey__Show_Pricing__c: false } }),
    )
    expect(await sendItinerary(client, '006T', email)).toEqual({ sent: true, stage: 'Itinerary Approved' })
    expect(calls.map((c) => c.name)).toEqual(['emailSimple'])
  })

  it('sends nothing without a contact, outside test mode, to a changed recipient, or before the itinerary exists', async () => {
    for (const [extra, reason] of [
      [{ sugati__O_Booking_Contact__c: null, sugati__O_Booking_Contact__r: null }, 'noContact'],
      [{ sugati__O_Booking_Contact__r: { Name: 'Real Client', Email: 'client@example.com' } }, 'testMode'],
      [{ sugati__O_Booking_Contact__c: 'C2' }, 'recipientChanged'],
      [{ sugati_journey__Itinerary_Configuration__c: null, sugati_journey__Itinerary_Configuration__r: null }, 'noConfig'],
    ] as const) {
      const { client, calls } = fakeClient(trip(extra))
      let summaryWritten = false
      expect(await sendItinerary(client, '006T', email, async () => void (summaryWritten = true))).toEqual({ sent: false, reason })
      expect(calls).toEqual([])
      expect(summaryWritten).toBe(false)
    }
  })

  it('writes the trip summary (beforeSend) after every check and before the email', async () => {
    const { client, calls } = fakeClient(trip())
    await sendItinerary(client, '006T', email, async () => {
      calls.push({ kind: 'update', name: 'summary', fields: {} } as (typeof calls)[number])
    })
    expect(calls.map((c) => c.name)).toEqual(['sugati_journey__Itinerary_Configuration__c', 'summary', 'emailSimple', 'Opportunity'])
  })
})

describe('approveItinerary', () => {
  it('moves Itinerary Sent to Itinerary Approved, and nothing else', async () => {
    const sent = fakeClient(trip({ StageName: 'Itinerary Sent' }))
    expect(await approveItinerary(sent.client, '006T')).toBe(true)
    expect(sent.calls[0].fields).toEqual({ StageName: 'Itinerary Approved' })
    const early = fakeClient(trip())
    expect(await approveItinerary(early.client, '006T')).toBe(false)
    expect(early.calls).toEqual([])
  })
})

describe('sendPricing', () => {
  const priced = (extra: Record<string, unknown> = {}) =>
    trip({ StageName: 'Quote Pending', Amount: 2018.52, sugati_journey__Itinerary_Configuration__r: { sugati_journey__Show_Pricing__c: false }, ...extra })
  const email = { subject: 'Your Italy trip pricing', body: 'Ciao', recipientId: 'C1' }

  it('shows the price but not option prices, sends, then moves to Pricing Sent', async () => {
    const { client, calls } = fakeClient(priced())
    expect(await sendPricing(client, '006T', email)).toEqual({ sent: true, stage: 'Pricing Sent' })
    expect(calls.map((c) => `${c.kind}:${c.name}`)).toEqual([
      'update:sugati_journey__Itinerary_Configuration__c',
      'action:emailSimple',
      'update:Opportunity',
    ])
    expect(calls[0].fields).toEqual({ sugati_journey__Show_Pricing__c: true, sugati_journey__Show_Alternative_Options__c: false })
    expect(calls[1].fields).toMatchObject({ recipientId: 'C1', relatedRecordId: '006T', logEmailOnSend: true })
    expect(calls[2].fields).toEqual({ StageName: 'Pricing Sent' })
  })

  it('a resend keeps the stage', async () => {
    const { client, calls } = fakeClient(priced({ StageName: 'Pricing Sent' }))
    expect(await sendPricing(client, '006T', email)).toEqual({ sent: true, stage: 'Pricing Sent' })
    expect(calls.map((c) => c.name)).not.toContain('Opportunity')
  })

  it('sends nothing without a price, too early, or outside test mode', async () => {
    for (const [extra, reason] of [
      [{ Amount: 0 }, 'noPrice'],
      [{ StageName: 'Enquiry' }, 'wrongStage'],
      [{ sugati__O_Booking_Contact__r: { Name: 'Real Client', Email: 'client@example.com' } }, 'testMode'],
    ] as const) {
      const { client, calls } = fakeClient(priced(extra))
      expect(await sendPricing(client, '006T', email)).toEqual({ sent: false, reason })
      expect(calls).toEqual([])
    }
  })
})