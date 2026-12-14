import { describe, expect, it } from 'vitest'

import type { KVLike } from './env'
import { listQueuedCalls } from './call-queue'
import type { FathomMeeting } from './fathom'
import { processFathomCall, type CallDeps } from './fathom-draft'
import type { SalesforceClient } from './salesforce/client'
import type { MatchedDraft } from './transcript-draft'

const TRIP = '006000000000001AAA'
const OTHER = '006000000000002AAA'
const ROME = 'a0R000000000001AAA'

function memoryKv(): KVLike {
  const store = new Map<string, string>()
  return { get: async (k) => store.get(k) ?? null, put: async (k, v) => void store.set(k, v) }
}

/** Answers the queries call-draft.ts makes; records writes. */
function fakeSf(opts: {
  trips: Array<{ Id: string; departure: string | null; lines: number }>
  hotels?: Array<Record<string, unknown>>
  tours?: Array<Record<string, unknown>>
}) {
  const writes: Array<{ op: string; sobject: string; fields: Record<string, unknown> }> = []
  const client: SalesforceClient = {
    async soql<T>(query: string): Promise<T[]> {
      if (query.includes('FROM Opportunity\n') || query.includes('FROM Opportunity\r\n') || /FROM Opportunity\s+WHERE IsClosed/.test(query))
        return opts.trips.map((t) => ({ Id: t.Id, Name: `TEST-${t.Id}`, sugati__O_Departure_Date__c: t.departure })) as T[]
      if (/GROUP BY sugati__SB_Opportunity__c/.test(query))
        return opts.trips.filter((t) => t.lines > 0).map((t) => ({ sugati__SB_Opportunity__c: t.Id, expr0: t.lines })) as T[]
      if (/FROM Opportunity WHERE Id =/.test(query)) {
        const trip = opts.trips.find((t) => query.includes(t.Id))
        return (trip ? [{ Id: trip.Id, Name: 'TEST-x', sugati__O_Departure_Date__c: trip.departure }] : []) as T[]
      }
      if (/SELECT COUNT\(Id\) FROM sugati__Supplier_Booking__c/.test(query)) {
        const trip = opts.trips.find((t) => query.includes(t.Id))
        return [{ expr0: trip?.lines ?? 0 }] as T[]
      }
      if (/FROM User WHERE Username/.test(query)) return [{ Id: '005000000000001AAA' }] as T[]
      if (/FROM RecordType/.test(query)) {
        const names = [...query.matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((n) => n !== 'sugati__Supplier_Booking__c')
        return names.map((Name, i) => ({ Id: `012000000000${String(i).padStart(3, '0')}AAA`, Name })) as T[]
      }
      if (/FROM sugati__Supplier__c WHERE Name =/.test(query)) return [{ Id: 'a0S000000000001AAA' }] as T[]
      if (/FROM sugati__Supplier__c\s+WHERE sugati__S_Where_to_go__c/.test(query)) return (opts.hotels ?? []) as T[]
      if (/FROM sugati__Activity__c\s+WHERE sugati__WH_Where_to_go__c/.test(query)) return (opts.tours ?? []) as T[]
      return [] as T[]
    },
    async create(sobject, fields) {
      writes.push({ op: 'create', sobject, fields })
      return `new-${writes.length}`
    },
    async update(sobject, _id, fields) {
      writes.push({ op: 'update', sobject, fields })
      const trip = opts.trips.find((t) => t.Id === _id)
      if (trip && fields.sugati__O_Departure_Date__c) trip.departure = fields.sugati__O_Departure_Date__c as string
    },
    async createMany(sobject, records) {
      for (const fields of records) writes.push({ op: 'create', sobject, fields })
      return records.map((_, i) => `many-${i}`)
    },
    async deleteMany() {},
    async updateMany() {},
    async apex() {
      writes.push({ op: 'apex', sobject: 'IWBCityRecommendations', fields: {} })
      return {}
    },
  }
  return { client, writes }
}

const draft = (over: Partial<MatchedDraft> = {}): MatchedDraft => ({
  plan: [{ segment: null, whereToGoId: ROME, whereToGoName: 'Rome', nights: 3 }],
  unmatched: [],
  departureDate: null,
  datesAsSaid: 'May',
  adults: 2,
  children: null,
  interests: [],
  otherPlaces: [],
  flights: [],
  openQuestions: [],
  extras: [],
  summary: 'Anniversary trip.',
  ...over,
})

const meeting: FathomMeeting = {
  recording_id: 42,
  title: 'Consult',
  share_url: 'https://fathom.video/share/abc',
  recording_start_time: '2026-12-12T15:00:00Z',
  recorded_by: { name: 'Derek', email: 'dc@italywithbella.com' },
  calendar_invitees: [
    { name: 'Derek', email: 'dc@italywithbella.com', is_external: false },
    { name: 'Ann', email: 'ann@example.com', is_external: true },
  ],
  transcript: [{ speaker: { display_name: 'Ann' }, text: 'Three nights in Rome please.' }],
}

function deps(sf: SalesforceClient, kv: KVLike, d: MatchedDraft = draft()): CallDeps {
  return { companyDomain: 'italywithbella.com', kv, sfFor: () => sf, draft: async () => d }
}

describe('processFathomCall', () => {
  it('builds the one empty open trip and notes the call on it', async () => {
    const { client, writes } = fakeSf({ trips: [{ Id: TRIP, departure: '2027-05-10', lines: 0 }] })
    const kv = memoryKv()
    const outcome = await processFathomCall(meeting, deps(client, kv))
    expect(outcome).toEqual({ status: 'built', tripId: TRIP, created: 1 })
    expect(writes.filter((w) => w.sobject === 'sugati__Supplier_Booking__c')).toHaveLength(1)
    const tasks = writes.filter((w) => w.sobject === 'Task').map((w) => w.fields)
    const note = { fields: tasks[0] }
    expect(note.fields).toMatchObject({ WhatId: TRIP, Subject: 'Review call draft: Consult', Status: 'Not Started', OwnerId: '005000000000001AAA' })
    expect(tasks.slice(1).map((t) => t.Subject)).toEqual(['Rome (3 nights): pick a hotel'])
    expect(tasks[1]).toMatchObject({ IWB_Parent_Task_Id__c: expect.stringMatching(/^new-/), WhatId: TRIP })
    expect(String(note?.fields.Description)).toContain('https://fathom.video/share/abc')
    expect(await listQueuedCalls(kv)).toEqual([])
  })

  it('sets the departure from the call when the trip has none', async () => {
    const { client, writes } = fakeSf({ trips: [{ Id: TRIP, departure: null, lines: 0 }] })
    const outcome = await processFathomCall(meeting, deps(client, memoryKv(), draft({ departureDate: '2027-05-10' })))
    expect(outcome.status).toBe('built')
    expect(writes[0]).toMatchObject({ op: 'update', sobject: 'Opportunity', fields: { sugati__O_Departure_Date__c: '2027-05-10' } })
  })

  it('queues instead of guessing', async () => {
    const cases: Array<[Array<{ Id: string; departure: string | null; lines: number }>, MatchedDraft, string]> = [
      [[], draft(), 'noTrip'],
      [[{ Id: TRIP, departure: '2027-05-10', lines: 0 }, { Id: OTHER, departure: null, lines: 0 }], draft(), 'severalTrips'],
      [[{ Id: TRIP, departure: '2027-05-10', lines: 4 }], draft(), 'notEmpty'],
      [[{ Id: TRIP, departure: null, lines: 0 }], draft(), 'noDeparture'],
      [[{ Id: TRIP, departure: '2027-05-10', lines: 0 }], draft({ plan: [] }), 'noCities'],
    ]
    for (const [trips, d, reason] of cases) {
      const { client, writes } = fakeSf({ trips })
      const kv = memoryKv()
      const outcome = await processFathomCall(meeting, deps(client, kv, d))
      expect(outcome).toMatchObject({ status: 'queued', reason })
      expect(writes).toEqual([])
      const [queued] = await listQueuedCalls(kv)
      expect(queued).toMatchObject({ recordingId: 42, reason, clientEmails: ['ann@example.com'], url: 'https://fathom.video/share/abc' })
    }
  })

  it('ignores internal calls and calls recorded outside the team', async () => {
    const { client } = fakeSf({ trips: [] })
    const internal = { ...meeting, calendar_invitees: [{ name: 'Derek', email: 'dc@italywithbella.com', is_external: false }] }
    expect((await processFathomCall(internal, deps(client, memoryKv()))).status).toBe('ignored')
    const outside = { ...meeting, recorded_by: { email: 'someone@example.com' } }
    expect((await processFathomCall(outside, deps(client, memoryKv()))).status).toBe('ignored')
  })

  it('fetches the transcript when the webhook came without it', async () => {
    const { client } = fakeSf({ trips: [{ Id: TRIP, departure: '2027-05-10', lines: 0 }] })
    let fetched = 0
    const outcome = await processFathomCall(
      { ...meeting, transcript: null },
      { ...deps(client, memoryKv()), fetchTranscript: async () => (fetched++, [{ text: 'Rome' }]) },
    )
    expect(fetched).toBe(1)
    expect(outcome.status).toBe('built')
  })
})

describe('named hotels, tours and travel from the call', () => {
  const FLORENCE = 'a0R000000000002AAA'
  const withExtras = draft({
    plan: [
      { segment: null, whereToGoId: ROME, whereToGoName: 'Rome', nights: 3 },
      { segment: null, whereToGoId: FLORENCE, whereToGoName: 'Florence', nights: 2 },
    ],
    extras: [
      { whereToGoId: ROME, hotel: 'Hotel de Russie', experiences: ['Vatican tour', 'Truffle hunt'], arriveBy: 'unknown' },
      { whereToGoId: FLORENCE, hotel: 'Some Unknown Palazzo', experiences: [], arriveBy: 'train' },
    ],
  })

  it('uses the library when it matches, TBD with the name when not, and adds the train', async () => {
    const { client, writes } = fakeSf({
      trips: [{ Id: TRIP, departure: '2027-05-10', lines: 0 }],
      hotels: [
        { Id: 'a0S00000000000HAAA', Name: 'Hotel de Russie' },
        { Id: 'a0S00000000000IAAA', Name: 'Hotel Artemide' },
      ],
      tours: [{ Id: 'a0A00000000000VAAA', Name: 'Vatican Museums & Sistine Chapel Tour', sugati__WH_Supplier__c: 'a0S00000000000GAAA' }],
    })
    const outcome = await processFathomCall(meeting, deps(client, memoryKv(), withExtras))
    expect(outcome).toMatchObject({ status: 'built', created: 5 })
    const lines = writes.filter((w) => w.sobject === 'sugati__Supplier_Booking__c').map((w) => w.fields)
    const rome = lines.find((f) => f.sugati__SB_Day__c === 1)
    expect(rome).toMatchObject({ sugati__SB_Supplier__c: 'a0S00000000000HAAA', sugati__SB_Itinerary_Title__c: 'Hotel de Russie' })
    const florence = lines.find((f) => f.sugati__SB_Day__c === 4 && f.sugati__SB_Where_to_go__c === FLORENCE && f.Booking_Note__c)
    expect(florence).toMatchObject({ sugati__SB_Supplier__c: 'a0S000000000001AAA', Booking_Note__c: 'Client named: Some Unknown Palazzo' })
    expect(lines.find((f) => f.sugati__SB_What_to_do__c === 'a0A00000000000VAAA')).toMatchObject({
      sugati__SB_Day__c: 2,
      sugati__SB_From_Date__c: '2027-05-11',
      sugati__SB_Supplier__c: 'a0S00000000000GAAA',
    })
    expect(lines.find((f) => f.sugati__SB_Itinerary_Title__c === 'Truffle hunt')).toMatchObject({ sugati__SB_Day__c: 3, Needs_Research__c: true })
    expect(lines.find((f) => f.sugati__SB_Itinerary_Title__c === 'Train from Rome to Florence')).toMatchObject({ sugati__SB_Day__c: 4, Needs_Research__c: true })
  })
})

describe('the builder’s review task', () => {
  it('lists what to pick, confirm, book and ask', async () => {
    const FLORENCE = 'a0R000000000002AAA'
    const { client, writes } = fakeSf({
      trips: [{ Id: TRIP, departure: '2027-05-10', lines: 0 }],
      hotels: [{ Id: 'a0S00000000000HAAA', Name: 'Hotel de Russie' }],
      tours: [{ Id: 'a0A00000000000VAAA', Name: 'Private Vatican Tour', sugati__WH_Supplier__c: 'a0S00000000000GAAA' }],
    })
    const d = draft({
      plan: [
        { segment: null, whereToGoId: ROME, whereToGoName: 'Rome', nights: 3 },
        { segment: null, whereToGoId: FLORENCE, whereToGoName: 'Florence', nights: 2 },
      ],
      extras: [
        { whereToGoId: ROME, hotel: 'Hotel de Russie', experiences: ['Vatican tour', 'pasta class'], arriveBy: 'unknown' },
        { whereToGoId: FLORENCE, hotel: null, experiences: [], arriveBy: 'train' },
      ],
      flights: ['Arrive FCO 10 May from Boston'],
      otherPlaces: ['Pompeii'],
      adults: null,
      openQuestions: ['Client undecided between a driver or the train to Tuscany'],
    })
    await processFathomCall(meeting, deps(client, memoryKv(), d))
    const subjects = writes.filter((w) => w.sobject === 'Task').map((w) => w.fields.Subject)
    expect(subjects).toEqual([
      'Review call draft: Consult',
      'Rome (3 nights): confirm Hotel de Russie (from the library, for “Hotel de Russie”)',
      'Florence (2 nights): pick a hotel',
      'Rome, day 2: confirm Private Vatican Tour (from the library, for “Vatican tour”)',
      'Rome, day 3: find a supplier for “pasta class” (not in the library)',
      'Day 4: book the train from Rome to Florence',
      'Add flight: Arrive FCO 10 May from Boston',
      'Mentioned on the call, not on the city list: Pompeii. Day trip, extra stop, or skip?',
      'Ask how many are travelling, and children’s ages',
      'Client undecided between a driver or the train to Tuscany',
    ])
  })
})
