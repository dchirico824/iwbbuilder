'use server'

import { revalidatePath } from 'next/cache'

import { getSession } from '@/lib/auth/session'
import { writeTripSummary, type SummaryWriteStatus } from '@/lib/salesforce/trip-summary'

const SF_ID = /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/

/**
 * "Write trip summary" on the Preview tab (trip builders only). A summary edited by hand comes
 * back as 'edited' unless `replaceEdited` — the panel asks first.
 */
export async function writeTripSummaryAction(
  tripId: string,
  replaceEdited = false,
): Promise<{ ok: true; status: SummaryWriteStatus } | { ok: false; error: string }> {
  try {
    const session = await getSession()
    if (!session.can.build) return { ok: false, error: 'Not allowed' }
    if (!SF_ID.test(tripId)) return { ok: false, error: 'invalid' }
    const { status } = await writeTripSummary(session.sf, tripId, { replaceEdited: Boolean(replaceEdited) })
    if (status === 'written') revalidatePath(`/trips/${tripId}/preview`)
    return { ok: true, status }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}
