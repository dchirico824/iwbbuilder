'use server'

import { revalidatePath } from 'next/cache'

import { getSession } from '@/lib/auth/session'
import { createClient } from '@/lib/salesforce/client'
import { setResearchFlag } from '@/lib/salesforce/build-save'

/**
 * Flag or unflag a line for pre-signing research.
 *
 * Builders only: docs/roles.md gives bookers the whole trip read-only, and flagging is the
 * builder's call about what reaches the Italian team before Contract Signed (spec B).
 * Enforced here rather than only hidden in the UI.
 */
export async function toggleResearch(tripId: string, lineId: string, needsResearch: boolean) {
  const session = await getSession()
  if (session.role !== 'builder' && session.role !== 'liaison' && session.role !== 'owner') {
    throw new Error('Only a trip builder can flag a line for research.')
  }
  await setResearchFlag(createClient(), lineId, needsResearch)
  revalidatePath(`/trips/${tripId}/bookings`)
}
