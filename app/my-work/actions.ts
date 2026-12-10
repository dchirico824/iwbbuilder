'use server'

import { revalidatePath } from 'next/cache'

import { getSession } from '@/lib/auth/session'
import { getBookingDetail, setBookingNote, setBookingStage, type BookingStage } from '@/lib/salesforce/bookings'

const SF_ID = /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/

/**
 * One booking's drawer record, for rows past the ones the page preloads (Cloudflare allows
 * 50 subrequests per request, so a long queue cannot preload every drawer).
 */
export async function loadBookingDetail(bookingId: string) {
  if (!SF_ID.test(bookingId)) return null
  const session = await getSession()
  return getBookingDetail(session.sf, bookingId)
}

/**
 * Move a booking to a new stage.
 *
 * Returns the re-read record so the UI shows the due date `IWB_Booking_Stage_Due_Date`
 * computed, rather than guessing it. The app never writes that date itself (decision #4).
 */
export async function moveStage(bookingId: string, stage: BookingStage) {
  const session = await getSession()
  const detail = await setBookingStage(session.sf, bookingId, stage)
  revalidatePath('/my-work')
  return detail
}

export async function saveNote(bookingId: string, note: string) {
  const session = await getSession()
  await setBookingNote(session.sf, bookingId, note)
  revalidatePath('/my-work')
}
