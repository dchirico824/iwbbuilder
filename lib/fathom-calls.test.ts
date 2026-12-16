import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { KVLike } from './env'
import { callsForTrip, callSummary, ownCalls, searchCalls, markCallsUsed, recordCall, usedCalls, type RecordedCall } from './call-queue'

const seen: string[] = []
vi.mock('./draft-transcript', () => ({
  draftFromTranscript: vi.fn(async (_client: unknown, transcript: string, context: { title?: string }) => {
    seen.push(`${context.title}\n${transcript}`)
    return { plan: [], summary: 'ok' }
  }),
}))

import { draftFromCalls, meetingToCall } from './fathom-calls'

function memoryKv(): KVLike {
  const store = new Map<string, string>()
  return { get: async (k) => store.get(k) ?? null, put: async (k, v) => void store.set(k, v) }
}

const call = (id: number, date: string, over: Partial<RecordedCall> = {}): RecordedCall => ({
  recordingId: id, title: `Call ${id}`, date, url: `https://fathom.video/share/${id}`, recordedBy: 'dc@italywithbella.com', recordedByName: 'Derek',
  clientEmails: ['ann@example.com'], clientNames: ['Ann Lee'], receivedAt: `${date}T12:00:00Z`, ...over,
})

describe('meetingToCall', () => {
  it('keeps team-recorded client calls only', () => {
    const meeting = {
      recording_id: 7, title: 'Consult', share_url: 'https://fathom.video/share/7', recording_start_time: '2026-12-10T15:00:00Z',
      recorded_by: { name: 'Derek', email: 'DC@italywithbella.com' },
      calendar_invitees: [{ name: 'Ann Lee', email: 'ann@example.com', is_external: true }, { name: 'Derek', email: 'dc@italywithbella.com', is_external: false }],
    }
    expect(meetingToCall(meeting, 'italywithbella.com', '2026-12-10T16:00:00Z')).toMatchObject({ recordingId: 7, date: '2026-12-10', clientNames: ['Ann Lee'], recordedBy: 'dc@italywithbella.com' })
    expect(meetingToCall({ ...meeting, calendar_invitees: [] }, 'italywithbella.com', 'x')).toBeNull()
    expect(meetingToCall({ ...meeting, recorded_by: { email: 'x@example.com' } }, 'italywithbella.com', 'x')).toBeNull()
  })
})

describe('used calls', () => {
  it('hides a call built on another trip or marked not a trip', async () => {
    const kv = memoryKv()
    await markCallsUsed(kv, [1], '006A')
    await markCallsUsed(kv, [2], 'dismissed')
    const used = await usedCalls(kv)
    const list = [call(1, '2026-12-01'), call(2, '2026-12-02'), call(3, '2026-12-03')]
    expect(callsForTrip(list, { id: '006A', clientEmail: null }, 'me@x', 10, used).map((c) => c.recordingId)).toEqual([1, 3])
    expect(callsForTrip(list, { id: null, clientEmail: null }, 'me@x', 10, used).map((c) => c.recordingId)).toEqual([3])
  })
})

describe('draftFromCalls', () => {
  beforeEach(() => void (seen.length = 0))
  it('reads several calls together, oldest first, and keeps every recording link', async () => {
    const kv = memoryKv()
    await recordCall(kv, call(2, '2026-12-12'), 'Ann: Actually make it Florence too.')
    await recordCall(kv, call(1, '2026-12-05'), 'Ann: Rome for 3 nights.')
    const result = await draftFromCalls({} as never, [call(2, '2026-12-12'), call(1, '2026-12-05')], { kv, apiKey: '' })
    expect(result?.source).toEqual({ title: 'Call 1 + Call 2', urls: ['https://fathom.video/share/1', 'https://fathom.video/share/2'], recordingIds: [1, 2] })
    expect(seen[0]).toContain('later call wins')
    expect(seen[0].indexOf('Rome for 3 nights')).toBeLessThan(seen[0].indexOf('make it Florence'))
    expect(seen[0]).toContain('=== Call 1 of 2: Call 1 (2026-12-05) ===')
  })
  it('says which calls had no transcript', async () => {
    const kv = memoryKv()
    await recordCall(kv, call(1, '2026-12-05'), 'Ann: Rome.')
    const result = await draftFromCalls({} as never, [call(1, '2026-12-05'), call(9, '2026-12-06', { title: 'Lost call' })], { kv, apiKey: '' })
    expect(result?.missing).toEqual(['Lost call'])
    expect(await draftFromCalls({} as never, [call(9, '2026-12-06')], { kv, apiKey: '' })).toBeNull()
  })
})

describe('finding calls (Derek, Dec 16 2026)', () => {
  const call = (recordingId: number, title: string, names: string[], emails: string[], recordedBy = 'derek@x'): RecordedCall => ({
    recordingId, title, date: '2026-12-08', url: null, recordedBy, recordedByName: null, clientEmails: emails, clientNames: names, receivedAt: '2026-12-08T00:00:00Z',
  })
  const calls = [
    call(1, 'Italy With Bella Consultation: Terry W Milam', ['Terry Milam'], ['ttmilam90@gmail.com']),
    call(2, 'Derek / Mike Tutalo: client form', ['Michael Tutalo'], ['mike@dev.com']),
    call(3, 'Italy With Bella Consultation: Mark Cole', ['Mark Cole'], ['markcole80@gmail.com'], 'bella@x'),
  ]

  it('matches every word in the title, names or emails', () => {
    expect(searchCalls(calls, 'milam').map((c) => c.recordingId)).toEqual([1])
    expect(searchCalls(calls, 'consultation cole').map((c) => c.recordingId)).toEqual([3])
    expect(searchCalls(calls, 'markcole80').map((c) => c.recordingId)).toEqual([3])
    expect(searchCalls(calls, 'x')).toEqual([])
  })

  it('lists only my calls and this client’s without a search', () => {
    const shown = callsForTrip(calls, { id: null, clientEmail: 'markcole80@gmail.com' }, 'derek@x')
    expect(ownCalls(shown).map((c) => c.recordingId)).toEqual([3, 1])
    expect(ownCalls(callsForTrip(calls, { id: null, clientEmail: null }, 'bella@x')).map((c) => c.recordingId)).toEqual([3])
    expect(callSummary(calls[0], 'DEREK@x')).toMatchObject({ mine: true, forThisTrip: false, who: 'Terry Milam' })
  })
})

describe('looksLikeTripCall (Derek, Dec 16 2026)', () => {
  it('keeps client trip calls and leaves out one-on-ones and partner meetings', async () => {
    const { looksLikeTripCall } = await import('./call-queue')
    expect(looksLikeTripCall('Italy With Bella Consultation: Terry W Milam')).toBe(true)
    expect(looksLikeTripCall('Starr Family Itinerary Review (Zoom)')).toBe(true)
    expect(looksLikeTripCall('Crummett- Anniversary Italy Trip Zoom Consult')).toBe(true)
    expect(looksLikeTripCall('Derek / Mike Tutalo: client form & Salesforce API (Zoom)')).toBe(false)
    expect(looksLikeTripCall('Dran Experience- Davide/Partner preso MANDATORY (ZOOM)')).toBe(false)
    expect(looksLikeTripCall('Italy With Bella team sync')).toBe(false)
  })
})
