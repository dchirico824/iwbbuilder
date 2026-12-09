'use server'

import { revalidatePath } from 'next/cache'

import { getSession } from '@/lib/auth/session'
import { createClient } from '@/lib/salesforce/client'
import { setBookingNote, setBookingStage, type BookingStage } from '@/lib/salesforce/bookings'

/**
 * Move a booking to a new stage.
 *
 * Returns the re-read record so the UI shows the due date `IWB_Booking_Stage_Due_Date`
 * computed, rather than guessing it. The app never writes that date itself (decision #4).
 */
export async function moveStage(bookingId: string, stage: BookingStage) {
  await getSession()
  const detail = await setBookingStage(createClient(), bookingId, stage)
  revalidatePath('/my-work')
  return detail
}

export async function saveNote(bookingId: string, note: string) {
  await getSession()
  await setBookingNote(createClient(), bookingId, note)
  revalidatePath('/my-work')
}
