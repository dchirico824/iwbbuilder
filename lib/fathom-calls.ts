/**
 * Fathom calls a builder can start from (Peter, Dec 15 2026): one or several, picked on New trip
 * or on an empty trip's Build tab.
 *
 * The list merges the calls the webhook recorded (lib/call-queue.ts) with recent client calls read
 * straight from Fathom's API, so calls show even when the webhook has not delivered them. A call's
 * transcript comes from the app's 30-day copy, else from Fathom.
 */

import { getRecordedCall, listRecordedCalls, type RecordedCall } from './call-queue'
import { draftFromTranscript } from './draft-transcript'
import type { KVLike } from './env'
import { clientEmails, fetchTranscript, listRecentMeetings, meetingDate, meetingTitle, transcriptText, type FathomMeeting } from './fathom'
import type { SalesforceClient } from './salesforce/client'
import type { MatchedDraft } from './transcript-draft'

export interface CallSourceInfo {
  title: string | null
  urls: string[]
  recordingIds: number[]
}

/** A Fathom meeting as a call the app can list, or null for an internal call or one not recorded by the team. */
export function meetingToCall(meeting: FathomMeeting, companyDomain: string, receivedAt: string): RecordedCall | null {
  const domain = companyDomain.toLowerCase()
  const recorder = meeting.recorded_by?.email?.trim().toLowerCase() ?? ''
  if (!recorder.endsWith(`@${domain}`) || typeof meeting.recording_id !== 'number') return null
  const emails = clientEmails(meeting, domain)
  if (emails.length === 0) return null
  const names = (meeting.calendar_invitees ?? [])
    .filter((invitee) => invitee.email && emails.includes(invitee.email.trim().toLowerCase()))
    .map((invitee) => invitee.name?.trim() || '')
    .filter(Boolean)
  return {
    recordingId: meeting.recording_id,
    title: meetingTitle(meeting),
    date: meetingDate(meeting),
    url: meeting.share_url ?? meeting.url ?? null,
    recordedBy: recorder,
    recordedByName: meeting.recorded_by?.name?.trim() || null,
    clientEmails: emails,
    clientNames: [...new Set(names)],
    receivedAt,
  }
}

/** How far back "Find a call" looks in Fathom. */
export const SEARCH_DAYS = 90

/** The webhook's calls plus Fathom's recent ones, newest first, one entry per recording. */
export async function recentCalls(
  env: { kv: KVLike | undefined; apiKey: string; companyDomain: string },
  now = Date.now(),
  days = 30,
): Promise<RecordedCall[]> {
  const recorded = await listRecordedCalls(env.kv, now)
  let fromApi: RecordedCall[] = []
  if (env.apiKey) {
    try {
      const createdAfter = new Date(now - days * 24 * 60 * 60 * 1000).toISOString()
      fromApi = (await listRecentMeetings(env.apiKey, { createdAfter, pages: days > 30 ? 6 : 3 }))
        .map((meeting) => meetingToCall(meeting, env.companyDomain, meeting.created_at ?? new Date(now).toISOString()))
        .filter((call): call is RecordedCall => call !== null)
    } catch (error) {
      console.error('fathom meetings not listed', error)
    }
  }
  const seen = new Set(recorded.map((call) => call.recordingId))
  const all = [...recorded, ...fromApi.filter((call) => !seen.has(call.recordingId))]
  return all.sort((a, b) => (b.date ?? b.receivedAt).localeCompare(a.date ?? a.receivedAt))
}

/**
 * Several calls' transcripts as one text, oldest first, each headed "Call n of m", so the AI can
 * let a later call change an earlier plan (Derek's standard, section 1).
 */
export async function callsTranscript(
  calls: readonly RecordedCall[],
  env: { kv: KVLike | undefined; apiKey: string },
): Promise<{ text: string; used: RecordedCall[]; missing: string[] }> {
  const ordered = [...calls].sort((a, b) => (a.date ?? a.receivedAt).localeCompare(b.date ?? b.receivedAt))
  const parts: string[] = []
  const used: RecordedCall[] = []
  const missing: string[] = []
  for (const call of ordered) {
    const stored = (await getRecordedCall(env.kv, call.recordingId)).transcript
    const transcript = stored || (env.apiKey ? transcriptText(await fetchTranscript(env.apiKey, call.recordingId).catch(() => [])) : '')
    if (!transcript) {
      missing.push(call.title)
      continue
    }
    used.push(call)
    parts.push(ordered.length > 1 ? `=== Call ${used.length} of ${ordered.length}: ${call.title}${call.date ? ` (${call.date})` : ''} ===\n${transcript}` : transcript)
  }
  return { text: parts.join('\n\n'), used, missing }
}

/** Read one or several calls into the route draft. Returns null when no transcript could be found. */
export async function draftFromCalls(
  client: SalesforceClient,
  calls: readonly RecordedCall[],
  env: { kv: KVLike | undefined; apiKey: string },
): Promise<{ draft: MatchedDraft; source: CallSourceInfo; missing: string[] } | null> {
  const { text, used, missing } = await callsTranscript(calls, env)
  if (used.length === 0) return null
  const title = used.length === 1 ? used[0].title : used.map((call) => call.title).join(' + ')
  const draft = await draftFromTranscript(client, text, {
    title: used.length > 1 ? `${used.length} calls, oldest first; where they differ, the later call wins` : used[0].title,
    date: used[used.length - 1].date,
  })
  return {
    draft,
    source: { title, urls: used.map((call) => call.url).filter((url): url is string => Boolean(url)), recordingIds: used.map((call) => call.recordingId) },
    missing,
  }
}

/** The calls with these ids from the merged list, for drafting. */
export async function callsByIds(
  ids: readonly number[],
  env: { kv: KVLike | undefined; apiKey: string; companyDomain: string },
): Promise<RecordedCall[]> {
  const wanted = new Set(ids.filter((id) => Number.isInteger(id)).slice(0, 5))
  if (wanted.size === 0) return []
  // Most calls are recent: look back 30 days first, and SEARCH_DAYS only for a call found by
  // "Find a call" that is older (fewer Fathom pages, inside the Workers subrequest limit).
  const recent = (await recentCalls(env)).filter((call) => wanted.has(call.recordingId))
  if (recent.length === wanted.size) return recent
  return (await recentCalls(env, Date.now(), SEARCH_DAYS)).filter((call) => wanted.has(call.recordingId))
}
