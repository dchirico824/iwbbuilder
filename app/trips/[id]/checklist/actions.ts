'use server'

import { revalidatePath } from 'next/cache'

import { getSession } from '@/lib/auth/session'
import { setChecklistComplete } from '@/lib/salesforce/trip'

const SF_ID = /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/

/** Tick or untick a checklist item (roles that may edit the checklist, docs/roles.md). */
export async function toggleChecklistItem(tripId: string, itemId: string, complete: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const session = await getSession()
    if (!session.can.editChecklist) return { ok: false, error: 'Not allowed to edit the checklist' }
    if (!SF_ID.test(tripId) || !SF_ID.test(itemId)) return { ok: false, error: 'invalid' }
    const today = new Date().toISOString().slice(0, 10)
    await setChecklistComplete(session.sf, tripId, itemId, Boolean(complete), session.salesforceUserId, today)
    revalidatePath(`/trips/${tripId}/checklist`)
    return { ok: true }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}
