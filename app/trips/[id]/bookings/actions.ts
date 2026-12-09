'use server'

import { revalidatePath } from 'next/cache'

import { getSession } from '@/lib/auth/session'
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
  // Branch on the capability, not a list of role names: a new role added to
  // lib/config/roles.ts with `build: true` should get this automatically, and one added
  // without it should never silently acquire it.
  if (!session.can.build) {
    throw new Error('Only a trip builder can flag a line for research.')
  }
  await setResearchFlag(session.sf, lineId, needsResearch)
  revalidatePath(`/trips/${tripId}/bookings`)
}
