/**
 * A finished Fathom call → a drafted trip (Peter, Dec 12 2026: "the call automatically goes and
 * builds the trip").
 *
 * Acts in Salesforce as the person who recorded the call. Builds only when there is no doubt:
 * exactly one open trip for the client's email with no days yet, and a departure date (the
 * trip's own, or a specific date said on the call). Anything else waits in "Calls to review"
 * with the draft, so a person picks the trip instead of the app guessing.
 */

import { roleFor, ROLES } from './config/roles'
import type { KVLike } from './env'
import { queueCall, type QueuedCall, type ReviewReason } from './call-queue'
import { clientEmails, meetingDate, meetingTitle, transcriptText, type FathomMeeting, type FathomTranscriptItem } from './fathom'
import { callTodos, draftNote, type MatchedDraft } from './transcript-draft'
import type { SalesforceClient } from './salesforce/client'
import { buildBlankTrip, createReviewTask, openTripsForEmails, setDepartureIfEmpty, userIdFor } from './salesforce/call-draft'

export type CallOutcome =
  | { status: 'ignored'; why: string }
  | { status: 'built'; tripId: string; created: number }
  | { status: 'queued'; reason: ReviewReason; tripIds: string[] }

export interface CallDeps {
  companyDomain: string
  kv: KVLike | undefined
  sfFor: (username: string) => SalesforceClient
  /** Transcript → draft on this user's city list (the AI call). */
  draft: (client: SalesforceClient, transcript: string, context: { title: string; date: string | null }) => Promise<MatchedDraft>
  /** Only when the webhook came without the transcript. */
  fetchTranscript?: (recordingId: number) => Promise<FathomTranscriptItem[]>
  now?: () => Date
}

export async function processFathomCall(meeting: FathomMeeting, deps: CallDeps): Promise<CallOutcome> {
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

  const title = meetingTitle(meeting)
  const date = meetingDate(meeting)
  const url = meeting.share_url ?? meeting.url ?? null
  const client = deps.sfFor(recorder)
  const draft = await deps.draft(client, transcript, { title, date })

  const queue = async (reason: ReviewReason, tripIds: string[] = []): Promise<CallOutcome> => {
    const entry: QueuedCall = {
      recordingId: meeting.recording_id!,
      title,
      date,
      url,
      recordedBy: recorder,
      clientEmails: emails,
      reason,
      tripIds,
      draft,
      receivedAt: (deps.now?.() ?? new Date()).toISOString(),
    }
    await queueCall(deps.kv, entry)
    return { status: 'queued', reason, tripIds }
  }

  const trips = await openTripsForEmails(client, emails)
  if (!ROLES[roleFor(recorder)].can.build) return queue('notBuilder', trips.map((trip) => trip.id))
  if (draft.plan.length === 0) return queue('noCities', trips.map((trip) => trip.id))
  if (trips.length === 0) return queue('noTrip')
  const empty = trips.filter((trip) => trip.lineCount === 0)
  if (empty.length === 0) return queue('notEmpty', trips.map((trip) => trip.id))
  if (empty.length > 1) return queue('severalTrips', empty.map((trip) => trip.id))

  const trip = empty[0]
  if (!trip.departureDate) {
    if (!draft.departureDate) return queue('noDeparture', [trip.id])
    await setDepartureIfEmpty(client, trip.id, draft.departureDate)
  }
  const result = await buildBlankTrip(client, trip.id, draft.plan, draft.extras)
  if (!result.ok) return queue(result.error === 'notEmpty' ? 'notEmpty' : 'buildFailed', [trip.id])
  // The builder's prompt: an open task with the call notes and what to pick, book or ask.
  try {
    const ownerId = await userIdFor(client, recorder)
    if (ownerId) {
      await createReviewTask(client, {
        tripId: trip.id,
        ownerId,
        title,
        note: draftNote(draft, { title, url }),
        todos: [...(result.todos ?? []), ...callTodos(draft, true)],
        today: (deps.now?.() ?? new Date()).toISOString().slice(0, 10),
      })
    }
  } catch (error) {
    console.error('call review task not saved', trip.id, error)
  }
  return { status: 'built', tripId: trip.id, created: result.created }
}
