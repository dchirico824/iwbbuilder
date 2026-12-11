'use server'

import { getSession } from '@/lib/auth/session'
import { checkNewTrip, type NewTripInput } from '@/lib/new-trip'
import { createTrip, searchClients, type ClientMatch } from '@/lib/salesforce/new-trip'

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