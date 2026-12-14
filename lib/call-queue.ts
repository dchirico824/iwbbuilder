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

/** Built from: remember which trip, so the list can say so. */
export async function markCallUsed(kv: KVLike | undefined, recordingId: number, tripId: string, now = Date.now()): Promise<void> {
  if (!kv) return
  const calls = await listRecordedCalls(kv, now)
  if (!calls.some((call) => call.recordingId === recordingId)) return
  await saveIndex(kv, calls.map((call) => (call.recordingId === recordingId ? { ...call, usedOnTripId: tripId } : call)))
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
export function callsForTrip(calls: readonly RecordedCall[], trip: { id: string; clientEmail: string | null }, me: string, limit = 10) {
  const client = trip.clientEmail?.toLowerCase() ?? null
  const rank = (call: RecordedCall) =>
    client && call.clientEmails.includes(client) ? 0 : call.recordedBy?.toLowerCase() === me.toLowerCase() ? 1 : 2
  return calls
    .filter((call) => !call.usedOnTripId || call.usedOnTripId === trip.id)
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
