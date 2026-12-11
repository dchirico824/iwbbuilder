'use server'

import { revalidatePath } from 'next/cache'

import { getSession } from '@/lib/auth/session'
import { getStrings } from '@/lib/i18n/server'
import { assignBooking, assignBookings, getBookingDetail, loadBookerOptions, openLinesOnTrip, type BookingDetail } from '@/lib/salesforce/bookings'

/**
 * Reassigning booking lines (Marianne, Sam, owners: roles with `can.reassign`). Writes
 * Booking_Assignee__c only. The target must be an active booker or the fallback booker, so a
 * crafted request cannot hand work to anyone else. Checked here, not only by hiding the control.
 */

const SF_ID = /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/

export type ReassignResult = { ok: true; moved: number; detail?: BookingDetail | null } | { ok: false; error: string }

async function guard(...ids: Array<string | null>) {
  const t = await getStrings()
  if (ids.some((id) => id !== null && !SF_ID.test(id))) return { error: t.errors.notFound } as const
  const session = await getSession()
  if (!session.can.reassign) return { error: t.reassign.notAllowed } as const
  return { session, t } as const
}

async function checkTarget(session: Awaited<ReturnType<typeof getSession>>, userId: string): Promise<boolean> {
  const options = await loadBookerOptions(session.sf)
  return options.some((o) => o.userId.slice(0, 15) === userId.slice(0, 15))
}

function refresh(tripId?: string | null) {
  revalidatePath('/my-work')
  if (tripId) revalidatePath(`/trips/${tripId}/bookings`)
}

/** One line to another booker. Returns the re-read drawer record. */
export async function reassignLine(bookingId: string, userId: string): Promise<ReassignResult> {
  const g = await guard(bookingId, userId)
  if ('error' in g) return { ok: false, error: g.error! }
  const { session, t } = g
  if (!(await checkTarget(session, userId))) return { ok: false, error: t.reassign.notABooker }
  try {
    await assignBooking(session.sf, bookingId, userId)
  } catch (error) {
    console.error('[reassign] line failed', error instanceof Error ? error.message : error)
    return { ok: false, error: t.errors.saveFailed }
  }
  const detail = await getBookingDetail(session.sf, bookingId)
  refresh(detail?.tripId)
  return { ok: true, moved: 1, detail }
}

/**
 * Every open line on a trip to one booker; with `fromUserId`, only the lines that person holds
 * (the team table's "move this booker's lines on a trip").
 */
export async function reassignTrip(tripId: string, userId: string, fromUserId: string | null = null): Promise<ReassignResult> {
  const g = await guard(tripId, userId, fromUserId)
  if ('error' in g) return { ok: false, error: g.error! }
  const { session, t } = g
  if (!(await checkTarget(session, userId))) return { ok: false, error: t.reassign.notABooker }
  try {
    const ids = await openLinesOnTrip(session.sf, tripId, fromUserId)
    await assignBookings(session.sf, ids, userId)
    refresh(tripId)
    return { ok: true, moved: ids.length }
  } catch (error) {
    console.error('[reassign] trip failed', error instanceof Error ? error.message : error)
    return { ok: false, error: t.errors.saveFailed }
  }
}
