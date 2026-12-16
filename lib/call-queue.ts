/**
 * Recent Fathom calls, for "Build from this call" on the Build tab.
 *
 * Not every call is a trip (Peter, Dec 14 2026), so a finished call is only recorded here; a
 * builder picks the one to draft from. Kept in the app's Cloudflare KV (the SF_TOKENS namespace,
 * under `fathom:`), not Salesforce: the call list and each transcript (Peter OK'd keeping them)
 * expire after 30 days. Nothing reaches Salesforce until a builder presses Build days.
 */

import type { KVLike } from './env'

export interface RecordedCall {
  recordingId: number
  title: string
  date: string | null
  url: string | null
  recordedBy: string | null
  recordedByName: string | null
  clientEmails: string[]
  clientNames: string[]
  receivedAt: string
  /** The trip it was used to draft, once a builder built from it. */
  usedOnTripId?: string | null
}

const INDEX = 'fathom:calls'
const MAX_CALLS = 100
export const KEEP_SECONDS = 30 * 24 * 60 * 60

const transcriptKey = (recordingId: number) => `fathom:transcript:${recordingId}`

function fresh(calls: RecordedCall[], now: number): RecordedCall[] {
  return calls.filter((call) => now - Date.parse(call.receivedAt) < KEEP_SECONDS * 1000)
}

export async function listRecordedCalls(kv: KVLike | undefined, now = Date.now()): Promise<RecordedCall[]> {
  if (!kv) return []
  try {
    const raw = await kv.get(INDEX)
    return raw ? fresh(JSON.parse(raw) as RecordedCall[], now) : []
  } catch {
    return []
  }
}

async function saveIndex(kv: KVLike, calls: RecordedCall[]) {
  await kv.put(INDEX, JSON.stringify(calls.slice(0, MAX_CALLS)))
}

/** Add or replace (by recording) a call, newest first, with its transcript. */
export async function recordCall(kv: KVLike | undefined, call: RecordedCall, transcript: string, now = Date.now()): Promise<void> {
  if (!kv) return
  await kv.put(transcriptKey(call.recordingId), transcript, { expirationTtl: KEEP_SECONDS })
  const rest = (await listRecordedCalls(kv, now)).filter((entry) => entry.recordingId !== call.recordingId)
  await saveIndex(kv, [call, ...rest])
}

export async function getRecordedCall(kv: KVLike | undefined, recordingId: number, now = Date.now()) {
  const call = (await listRecordedCalls(kv, now)).find((entry) => entry.recordingId === recordingId) ?? null
  const transcript = call && kv ? await kv.get(transcriptKey(recordingId)) : null
  return { call, transcript }
}

const USED = 'fathom:used'

/** Which trip each call was built on (recording id → trip id), for calls from the webhook or the API alike. */
export async function usedCalls(kv: KVLike | undefined): Promise<Record<string, string>> {
  if (!kv) return {}
  try {
    return JSON.parse((await kv.get(USED)) ?? '{}') as Record<string, string>
  } catch {
    return {}
  }
}

/** Built from: remember which trip, so other trips' lists leave the call out. */
export async function markCallsUsed(kv: KVLike | undefined, recordingIds: readonly number[], tripId: string): Promise<void> {
  if (!kv || recordingIds.length === 0) return
  const used = await usedCalls(kv)
  for (const id of recordingIds) used[String(id)] = tripId
  // Keep the newest 500; old ids drop off with their calls.
  const entries = Object.entries(used).slice(-500)
  await kv.put(USED, JSON.stringify(Object.fromEntries(entries)))
}

/** "Not a trip call": off the list (its transcript expires on its own). */
export async function removeRecordedCall(kv: KVLike | undefined, recordingId: number, now = Date.now()): Promise<void> {
  if (!kv) return
  const calls = await listRecordedCalls(kv, now)
  const rest = calls.filter((call) => call.recordingId !== recordingId)
  if (rest.length !== calls.length) await saveIndex(kv, rest)
}

/**
 * The calls to show on a trip's Build tab: this trip's client first, then the builder's own
 * calls, then the rest of the team's, newest first within each; calls already used on another
 * trip are left out.
 */
export function callsForTrip(
  calls: readonly RecordedCall[],
  trip: { id: string | null; clientEmail: string | null },
  me: string,
  limit = 10,
  used: Readonly<Record<string, string>> = {},
) {
  const client = trip.clientEmail?.toLowerCase() ?? null
  const rank = (call: RecordedCall) =>
    client && call.clientEmails.includes(client) ? 0 : call.recordedBy?.toLowerCase() === me.toLowerCase() ? 1 : 2
  return calls
    .filter((call) => {
      const on = used[String(call.recordingId)] ?? call.usedOnTripId
      return !on || on === trip.id
    })
    .map((call, index) => ({ call, index, rank: rank(call) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .slice(0, limit)
    .map(({ call, rank }) => ({ ...call, forThisTrip: rank === 0, mine: rank <= 1 && call.recordedBy?.toLowerCase() === me.toLowerCase() }))
}

/**
 * Webhook de-duplication: Fathom resends the same `webhook-id` after a failure or a timeout.
 * Returns false when this id was already taken.
 */
export async function claimDelivery(kv: KVLike | undefined, deliveryId: string): Promise<boolean> {
  if (!kv) return true
  const key = `fathom:seen:${deliveryId}`
  if (await kv.get(key)) return false
  await kv.put(key, '1', { expirationTtl: 3 * 24 * 60 * 60 })
  return true
}

/** A client trip call by its title (consultation, itinerary review, trip planning), not a one-on-one or partner meeting. */
const TRIP_CALL = /consult|itinerar|\btrip\b|italy|honeymoon|vacation|anniversary|travel|holiday/i
const NOT_TRIP_CALL = /\b(team|sync|standup|stand-up|1:1|one[- ]on[- ]one|internal|partner|training|interview|onboarding|demo)\b/i
export function looksLikeTripCall(title: string): boolean {
  return TRIP_CALL.test(title) && !NOT_TRIP_CALL.test(title)
}

/**
 * The calls a builder sees without searching (Derek, Dec 16 2026): this trip's client's, and their
 * own client trip calls; never the team's, and not one-on-ones or partner meetings. "Find a call"
 * still finds any call.
 */
export function ownCalls<T extends { forThisTrip: boolean; mine: boolean; title: string }>(calls: readonly T[]): T[] {
  return calls.filter((call) => call.forThisTrip || (call.mine && looksLikeTripCall(call.title)))
}

/** "Find a call": every word of the search in the call's title, client names or emails. */
export function searchCalls(calls: readonly RecordedCall[], query: string, limit = 15): RecordedCall[] {
  const words = query.toLowerCase().split(/\s+/).filter((word) => word.length >= 2)
  if (words.length === 0) return []
  return calls
    .filter((call) => {
      const text = [call.title, ...call.clientNames, ...call.clientEmails].join(' ').toLowerCase()
      return words.every((word) => text.includes(word))
    })
    .slice(0, limit)
}

/** A call as the pickers show it. */
export function callSummary(call: RecordedCall & { forThisTrip?: boolean; mine?: boolean }, me: string) {
  return {
    recordingId: call.recordingId,
    title: call.title,
    date: call.date,
    who: call.clientNames.length ? call.clientNames.join(', ') : call.clientEmails.join(', '),
    recordedBy: call.recordedByName ?? call.recordedBy,
    forThisTrip: call.forThisTrip ?? false,
    mine: call.mine ?? call.recordedBy?.toLowerCase() === me.toLowerCase(),
  }
}
