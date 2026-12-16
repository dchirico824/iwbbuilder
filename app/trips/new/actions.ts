'use server'

import { getSession } from '@/lib/auth/session'
import { checkNewTrip, type NewTripInput } from '@/lib/new-trip'
import { createTrip, searchClients, type ClientMatch } from '@/lib/salesforce/new-trip'
import { getEnv } from '@/lib/env'
import { callsByIds, draftFromCalls, recentCalls, SEARCH_DAYS, type CallSourceInfo } from '@/lib/fathom-calls'
import { callSummary, searchCalls, usedCalls } from '@/lib/call-queue'
import type { FathomCallSummary } from '@/components/fathom-call-picker'
import type { MatchedDraft } from '@/lib/transcript-draft'

export async function findClients(text: string): Promise<ClientMatch[]> {
  const session = await getSession()
  if (!session.can.build) return []
  return searchClients(session.sf, String(text).slice(0, 80))
}

/** Create the trip (and client, if new); returns its Id so the form can open Build. */
export async function createTripAction(input: NewTripInput): Promise<{ ok: true; tripId: string } | { ok: false; error: string }> {
  try {
    const session = await getSession()
    if (!session.can.build) return { ok: false, error: 'Not allowed to create trips' }
    const clean: NewTripInput = {
      contactId: input.contactId || null,
      newClient: input.contactId ? null : input.newClient,
      name: String(input.name ?? ''),
      departureDate: String(input.departureDate ?? ''),
      returnDate: String(input.returnDate ?? ''),
      adults: Number(input.adults),
      children: Number(input.children ?? 0),
      cities: String(input.cities ?? '').slice(0, 500),
      ownerId: String(input.ownerId ?? ''),
    }
    const problem = checkNewTrip(clean)
    if (problem) return { ok: false, error: problem }
    const tripId = await createTrip(session.sf, clean)
    console.info(`[new-trip] user=${session.salesforceUserId} trip=${tripId}`)
    return { ok: true, tripId }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}
export type CallsForNewTrip =
  | {
      ok: true
      draft: MatchedDraft
      source: CallSourceInfo
      missing: string[]
      /** The client on the calls: an existing contact by email, or the name and email to add. */
      client: ClientMatch | null
      newClient: { firstName: string; lastName: string; email: string } | null
    }
  | { ok: false; error: 'invalid' | 'gone' | 'failed'; detail?: string }

/** "Read these calls" on New trip (Peter, Dec 15 2026): draft the picked calls and find their client. Writes nothing. */
export async function readCallsForNewTrip(recordingIds: number[]): Promise<CallsForNewTrip> {
  const session = await getSession()
  const ids = Array.isArray(recordingIds) ? recordingIds.filter((id) => Number.isInteger(id)).slice(0, 5) : []
  if (!session.can.build || ids.length === 0) return { ok: false, error: 'invalid' }
  const env = getEnv()
  const keys = { kv: env.SF_TOKENS, apiKey: env.FATHOM_API_KEY, companyDomain: env.ALLOWED_EMAIL_DOMAIN }
  try {
    const calls = await callsByIds(ids, keys)
    if (calls.length === 0) return { ok: false, error: 'gone' }
    const result = await draftFromCalls(session.sf, calls, keys)
    if (!result) return { ok: false, error: 'gone' }
    // The client: the first outside invitee of the earliest call.
    const first = [...calls].sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''))[0]
    const email = first.clientEmails[0] ?? ''
    const found = email ? (await searchClients(session.sf, email)).find((c) => c.email?.toLowerCase() === email) ?? null : null
    const [firstName = '', ...rest] = (first.clientNames[0] ?? '').split(' ')
    return {
      ok: true,
      ...result,
      client: found,
      newClient: found ? null : { firstName, lastName: rest.join(' '), email },
    }
  } catch (error) {
    console.error('readCallsForNewTrip failed', error)
    return { ok: false, error: 'failed', detail: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * "Find a call" (Derek, Dec 16 2026): search the team's Fathom calls by client name, email or
 * title, instead of listing everyone's meetings. Calls already built on another trip are left out.
 */
export async function findCalls(query: string, tripId: string | null = null): Promise<FathomCallSummary[]> {
  const session = await getSession()
  const text = String(query ?? '').trim().slice(0, 80)
  if (!session.can.build || text.length < 2) return []
  const env = getEnv()
  const [calls, used] = await Promise.all([
    recentCalls({ kv: env.SF_TOKENS, apiKey: env.FATHOM_API_KEY, companyDomain: env.ALLOWED_EMAIL_DOMAIN }, Date.now(), SEARCH_DAYS),
    usedCalls(env.SF_TOKENS),
  ])
  const open = calls.filter((call) => {
    const on = used[String(call.recordingId)] ?? call.usedOnTripId
    return !on || on === tripId
  })
  return searchCalls(open, text).map((call) => callSummary(call, session.salesforceUsername))
}
