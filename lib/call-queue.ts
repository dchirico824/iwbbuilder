/**
 * "Calls to review": Fathom calls the app drafted but could not build on its own (no matching
 * trip, several open trips, the trip already has days, no departure date).
 *
 * Kept in the app's Cloudflare KV (the SF_TOKENS namespace, under `fathom:`), not Salesforce: it
 * is a short-lived to-do list of drafts, not business data. Each entry holds the AI's draft and
 * the call's link, never the transcript, and is dropped after 30 days or once used.
 */

import type { KVLike } from './env'
import type { MatchedDraft } from './transcript-draft'

export type ReviewReason = 'noTrip' | 'severalTrips' | 'notEmpty' | 'noDeparture' | 'noCities' | 'buildFailed' | 'notBuilder'

export interface QueuedCall {
  recordingId: number
  title: string
  date: string | null
  url: string | null
  recordedBy: string | null
  clientEmails: string[]
  reason: ReviewReason
  /** Trips that looked right, for the reviewer to pick from. */
  tripIds: string[]
  draft: MatchedDraft
  receivedAt: string
}

const KEY = 'fathom:review'
const MAX_ENTRIES = 50
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000

function fresh(entries: QueuedCall[], now: number): QueuedCall[] {
  return entries.filter((entry) => now - Date.parse(entry.receivedAt) < MAX_AGE_MS)
}

export async function listQueuedCalls(kv: KVLike | undefined, now = Date.now()): Promise<QueuedCall[]> {
  if (!kv) return []
  try {
    const raw = await kv.get(KEY)
    return raw ? fresh(JSON.parse(raw) as QueuedCall[], now) : []
  } catch {
    return []
  }
}

/** Add or replace (by recording) a call, newest first. */
export async function queueCall(kv: KVLike | undefined, call: QueuedCall, now = Date.now()): Promise<void> {
  if (!kv) return
  const rest = (await listQueuedCalls(kv, now)).filter((entry) => entry.recordingId !== call.recordingId)
  await kv.put(KEY, JSON.stringify([call, ...rest].slice(0, MAX_ENTRIES)))
}

export async function removeQueuedCall(kv: KVLike | undefined, recordingId: number, now = Date.now()): Promise<void> {
  if (!kv) return
  const all = await listQueuedCalls(kv, now)
  const rest = all.filter((entry) => entry.recordingId !== recordingId)
  if (rest.length !== all.length) await kv.put(KEY, JSON.stringify(rest))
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
