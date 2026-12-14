/**
 * A finished Fathom call → the "recent calls" list (lib/call-queue.ts).
 *
 * Dec 12 2026 this built the trip on its own; Dec 14 2026 Peter: not every call should become a
 * trip, so a call is only recorded, and a builder chooses "Build from this call" on the Build
 * tab. No AI and no Salesforce here: internal calls and calls not recorded by the team are skipped.
 */

import type { KVLike } from './env'
import { recordCall } from './call-queue'
import { clientEmails, meetingDate, meetingTitle, transcriptText, type FathomMeeting, type FathomTranscriptItem } from './fathom'

export type CallOutcome = { status: 'ignored'; why: string } | { status: 'recorded'; recordingId: number }

export interface CallDeps {
  companyDomain: string
  kv: KVLike | undefined
  /** Only when the webhook came without the transcript. */
  fetchTranscript?: (recordingId: number) => Promise<FathomTranscriptItem[]>
  now?: () => Date
}

export async function recordFathomCall(meeting: FathomMeeting, deps: CallDeps): Promise<CallOutcome> {
  const domain = deps.companyDomain.toLowerCase()
  const recorder = meeting.recorded_by?.email?.trim().toLowerCase() ?? ''
  if (!recorder.endsWith(`@${domain}`)) return { status: 'ignored', why: 'not recorded by the team' }
  const emails = clientEmails(meeting, domain)
  if (emails.length === 0) return { status: 'ignored', why: 'no client on the invite (internal call)' }
  if (typeof meeting.recording_id !== 'number') return { status: 'ignored', why: 'no recording id' }

  let items = meeting.transcript ?? []
  if (items.length === 0 && deps.fetchTranscript) items = await deps.fetchTranscript(meeting.recording_id)
  const transcript = transcriptText(items)
  if (!transcript) return { status: 'ignored', why: 'no transcript' }

  const names = (meeting.calendar_invitees ?? [])
    .filter((invitee) => invitee.email && emails.includes(invitee.email.trim().toLowerCase()))
    .map((invitee) => invitee.name?.trim() || '')
    .filter(Boolean)
  await recordCall(deps.kv, {
    recordingId: meeting.recording_id,
    title: meetingTitle(meeting),
    date: meetingDate(meeting),
    url: meeting.share_url ?? meeting.url ?? null,
    recordedBy: recorder,
    recordedByName: meeting.recorded_by?.name?.trim() || null,
    clientEmails: emails,
    clientNames: [...new Set(names)],
    receivedAt: (deps.now?.() ?? new Date()).toISOString(),
  }, transcript)
  return { status: 'recorded', recordingId: meeting.recording_id }
}
