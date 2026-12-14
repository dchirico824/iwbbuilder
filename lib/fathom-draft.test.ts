import { describe, expect, it } from 'vitest'

import type { KVLike } from './env'
import { callsForTrip, getRecordedCall, listRecordedCalls, type RecordedCall } from './call-queue'
import type { FathomMeeting } from './fathom'
import { recordFathomCall, type CallDeps } from './fathom-draft'
import type { SalesforceClient } from './salesforce/client'
import { buildBlankTrip, createReviewTask, PROPOSED_TABLE } from './salesforce/call-draft'
import { callTodos, type MatchedDraft } from './transcript-draft'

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
  dinners?: Array<Record<string, unknown>>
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
      if (/FROM sugati__Supplier__c WHERE Name IN/.test(query))
        return [...query.matchAll(/'([^']+)'/g)].map((m, i) => ({ Id: `a0S0000000000D${i}AAA`, Name: m[1] })).filter((r) => r.Name !== 'Uncovered Sicily') as T[]
      if (/FROM sugati__Activity__c\s+WHERE Name IN/.test(query))
        return (opts.dinners ?? []) as T[]
      if (/FROM sugati__Activity__c\s+WHERE sugati__WH_Supplier__c IN/.test(query)) return [] as T[]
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

const PLAN_ROME = [{ segment: null, whereToGoId: ROME, whereToGoName: 'Rome', nights: 3 }]

describe('recordFathomCall', () => {
  const deps = (kv: KVLike): CallDeps => ({ companyDomain: 'italywithbella.com', kv, now: () => new Date('2026-12-14T15:00:00Z') })

  it('records the call and its transcript, and builds nothing', async () => {
    const kv = memoryKv()
    expect(await recordFathomCall(meeting, deps(kv))).toEqual({ status: 'recorded', recordingId: 42 })
    const [call] = await listRecordedCalls(kv, Date.parse('2026-12-14T16:00:00Z'))
    expect(call).toMatchObject({ recordingId: 42, title: 'Consult', recordedBy: 'dc@italywithbella.com', clientEmails: ['ann@example.com'], clientNames: ['Ann'] })
    const { transcript } = await getRecordedCall(kv, 42, Date.parse('2026-12-14T16:00:00Z'))
    expect(transcript).toBe('Ann: Three nights in Rome please.')
  })

  it('ignores internal calls and calls recorded outside the team', async () => {
    const internal = { ...meeting, calendar_invitees: [{ name: 'Derek', email: 'dc@italywithbella.com', is_external: false }] }
    expect((await recordFathomCall(internal, deps(memoryKv()))).status).toBe('ignored')
    const outside = { ...meeting, recorded_by: { email: 'someone@example.com' } }
    expect((await recordFathomCall(outside, deps(memoryKv()))).status).toBe('ignored')
  })

  it('fetches the transcript when the webhook came without it', async () => {
    let fetched = 0
    const outcome = await recordFathomCall({ ...meeting, transcript: null }, { ...deps(memoryKv()), fetchTranscript: async () => (fetched++, [{ text: 'Rome' }]) })
    expect(fetched).toBe(1)
    expect(outcome.status).toBe('recorded')
  })
})

describe('callsForTrip', () => {
  const call = (id: number, over: Partial<RecordedCall>): RecordedCall => ({
    recordingId: id, title: `Call ${id}`, date: null, url: null, recordedBy: 'other@italywithbella.com', recordedByName: null,
    clientEmails: [], clientNames: [], receivedAt: '2026-12-14T10:00:00Z', ...over,
  })
  it('puts this trip’s client first, then my calls, and hides calls used on other trips', () => {
    const calls = [
      call(1, {}),
      call(2, { recordedBy: 'me@italywithbella.com' }),
      call(3, { clientEmails: ['ann@example.com'] }),
      call(4, { usedOnTripId: OTHER }),
      call(5, { usedOnTripId: TRIP, clientEmails: ['ann@example.com'] }),
    ]
    const shown = callsForTrip(calls, { id: TRIP, clientEmail: 'Ann@example.com' }, 'me@italywithbella.com')
    expect(shown.map((c) => [c.recordingId, c.forThisTrip, c.mine])).toEqual([[3, true, false], [5, true, false], [2, false, true], [1, false, false]])
  })
})

describe('building from a call', () => {
  it('builds the stays and leaves an open review task', async () => {
    const { client, writes } = fakeSf({ trips: [{ Id: TRIP, departure: '2027-05-10', lines: 0 }] })
    const result = await buildBlankTrip(client, TRIP, PLAN_ROME, [{ whereToGoId: ROME, hotel: null, experiences: [], arriveBy: 'unknown' }])
    expect(result).toMatchObject({ ok: true, created: 1 })
    expect(result.ok && result.todos).toEqual([
      'Hotel choice needed — Rome (3 nights, from day 1): No saved hotels for this city: missing library item.',
      'Missing library item — Rome, day 1: the first-night default Evo Hosteria isn\'t in the library. Pick a saved restaurant',
    ])
    await createReviewTask(client, { tripId: TRIP, ownerId: '005000000000001AAA', title: 'Consult', note: 'notes', todos: ['Rome (3 nights): pick a hotel'] })
    const tasks = writes.filter((w) => w.sobject === 'Task').map((w) => w.fields)
    expect(tasks[0]).toMatchObject({ WhatId: TRIP, Subject: 'Review call draft: Consult', Status: 'Not Started', OwnerId: '005000000000001AAA' })
    expect(tasks[1]).toMatchObject({ Subject: 'Rome (3 nights): pick a hotel', IWB_Parent_Task_Id__c: expect.stringMatching(/^new-/) })
  })

  it('refuses a trip that already has days, or no departure date', async () => {
    expect(await buildBlankTrip(fakeSf({ trips: [{ Id: TRIP, departure: '2027-05-10', lines: 4 }] }).client, TRIP, PLAN_ROME)).toMatchObject({ ok: false, error: 'notEmpty' })
    expect(await buildBlankTrip(fakeSf({ trips: [{ Id: TRIP, departure: null, lines: 0 }] }).client, TRIP, PLAN_ROME)).toMatchObject({ ok: false, detail: 'NO_DEPARTURE' })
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
    const outcome = await buildBlankTrip(client, TRIP, withExtras.plan, withExtras.extras)
    expect(outcome).toMatchObject({ ok: true, created: 5 })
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
    expect(lines.find((f) => f.sugati__SB_Itinerary_Title__c === 'Truffle Hunt')).toMatchObject({ sugati__SB_Day__c: 3, Needs_Research__c: true })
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
      dinners: [{ Id: 'a0A00000000000EAAA', Name: 'Evo Hosteria', sugati__WH_Where_to_go__c: ROME, sugati__WH_Supplier__c: null }],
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
    const built = await buildBlankTrip(client, TRIP, d.plan, d.extras)
    await createReviewTask(client, {
      tripId: TRIP,
      ownerId: '005000000000001AAA',
      title: 'Consult',
      note: 'notes',
      todos: [...(built.ok ? built.todos! : []), ...callTodos(d, true)],
    })
    const subjects = writes.filter((w) => w.sobject === 'Task').map((w) => w.fields.Subject)
    expect(subjects).toEqual([
      'Review call draft: Consult',
      'Room selection needed — Rome (3 nights, from day 1): Hotel de Russie is proposed (for “Hotel de Russie”). Pick the room type and rooms, subject to availability',
      'Hotel choice needed — Florence (2 nights, from day 4): Saved options: Hotel de Russie.',
      'Schedule needed — Rome, day 2: Private Vatican Tour (from the library, for “Vatican tour”). Set the time, subject to availability',
      'Supplier confirmation needed — Rome, day 3: “pasta class” isn\'t in the library. Rome tours usually go to Eva Polino — Once in Rome: check they offer it, or pick a saved alternative',
      'Schedule needed — day 4: train from Rome to Florence with Trenitalia (company default). Set the time',
      'Schedule needed — Rome, day 1: Dinner Reservations — Evo Hosteria (company default, proposed). Set the time',
      'Missing library item — Florence, day 4: the first-night default Vini e Vecchi Sapori isn\'t in the library. Pick a saved restaurant',
      'Add flight: Arrive FCO 10 May from Boston',
      'Ask how many are travelling, and children’s ages',
      'Mentioned on the call, not on the city list: Pompeii. Day trip, extra stop, or skip?',
      'Client undecided between a driver or the train to Tuscany',
    ])
    const dinner = writes.find((w) => w.fields.sugati__SB_Itinerary_Title__c === 'Dinner Reservations — Evo Hosteria')?.fields
    expect(dinner).toMatchObject({ sugati__SB_Day__c: 1, sugati__SB_What_to_do__c: 'a0A00000000000EAAA', sugati__SB_Itinerary_Description__c: PROPOSED_TABLE })
  })
})
