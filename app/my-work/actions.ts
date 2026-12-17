'use server'

import { revalidatePath } from 'next/cache'

import { getSession } from '@/lib/auth/session'
import { AfterBookingError, type AfterBookingEdit } from '@/lib/after-booking'
import { parseAmount, refusedBecause, ruleMessage, withAllergiesLine, withCancelLine, withCancelLineForced, withModifyLine } from '@/lib/booking-confirm'
import { getLocale, getStrings } from '@/lib/i18n/server'
import { strings } from '@/lib/i18n'
import {
  getBookingDetail,
  setBookingNote,
  setBookingStage,
  setConfirmation,
  setReservationConfirmed,
  resumeBooking,
  cancelBooking,
  setSupplierPaid,
  setBookingDueDate,
  cancelTripLines,
  setTourDetails,
  setCarDetails,
  setAfterBooking,
  startModify,
  type BookingDetail,
  type BookingStage,
  type ConfirmationEdit,
} from '@/lib/salesforce/bookings'
import { loadStepDates, type StepDates } from '@/lib/salesforce/step-dates'
import { listBookingFiles, removeBookingFile, sameUser, type BookingFile } from '@/lib/salesforce/booking-files'
import { chatContext, listChat, postChat } from '@/lib/salesforce/booking-chat'
import { chatRecipient, slackPing, type ChatMessage } from '@/lib/booking-chat'
import { slackDirectMessage, type SlackResult } from '@/lib/slack'
import { getEnv } from '@/lib/env'
import { taskDate } from '@/lib/task-date'
import { changeNotice, type BookingFacts } from '@/lib/booking-changes'
import { getTripHeader } from '@/lib/salesforce/trip'

class NoteFullError extends Error {}

const SF_ID = /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/

/**
 * What a drawer save returns. Server action errors reach the browser without their message in
 * production, so a refusal comes back as a value: `error` is the Salesforce rule's message in
 * the reader's language (completion checks, spec section E), or a generic "could not save".
 */
export type DrawerResult = { ok: true; detail: BookingDetail | null } | { ok: false; error: string }

async function drawerSave(bookingId: string, save: (session: Awaited<ReturnType<typeof getSession>>) => Promise<void>): Promise<DrawerResult> {
  if (!SF_ID.test(bookingId)) return { ok: false, error: strings(await getLocale()).errors.notFound }
  const session = await getSession()
  try {
    await save(session)
  } catch (error) {
    const locale = await getLocale()
    const rule = refusedBecause(error)
    if (rule) return { ok: false, error: ruleMessage(rule, locale) }
    if (error instanceof NoteFullError) return { ok: false, error: strings(locale).booking.noteFull }
    if (error instanceof RangeError) return { ok: false, error: strings(locale).booking.tooLong }
    if (error instanceof AfterBookingError) return { ok: false, error: strings(locale).booking.after.errors[error.reason] }
    console.error('[my-work] save failed', error instanceof Error ? error.message : error)
    return { ok: false, error: strings(locale).errors.saveFailed }
  }
  revalidatePath('/my-work')
  return { ok: true, detail: await getBookingDetail(session.sf, bookingId) }
}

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
 * A completion check that refuses the move comes back as `error`.
 */
export async function moveStage(bookingId: string, stage: BookingStage): Promise<DrawerResult> {
  return drawerSave(bookingId, (session) => setBookingStage(session.sf, bookingId, stage).then(() => undefined))
}

export async function saveNote(bookingId: string, note: string): Promise<DrawerResult> {
  return drawerSave(bookingId, (session) => setBookingNote(session.sf, bookingId, note))
}

export async function saveConfirmation(bookingId: string, edit: ConfirmationEdit): Promise<DrawerResult> {
  return drawerSave(bookingId, (session) => setConfirmation(session.sf, bookingId, edit))
}

/** Back to the main stage the booking paused from (field history), or Book. */
export async function resume(bookingId: string): Promise<DrawerResult> {
  return drawerSave(bookingId, (session) => resumeBooking(session.sf, bookingId).then(() => undefined))
}

/**
 * Move to Modify, with what changed added to the note in the same save. Salesforce
 * (IWBBookingModify) gives the trip owner a Task quoting it.
 */
export async function modify(bookingId: string, whatChanged: string): Promise<DrawerResult> {
  return drawerSave(bookingId, async (session) => {
    if (!whatChanged.trim()) throw new RangeError('empty')
    const current = await getBookingDetail(session.sf, bookingId)
    const note = withModifyLine(current?.note ?? null, new Date().toISOString().slice(0, 10), whatChanged)
    if (note === null) throw new NoteFullError()
    await startModify(session.sf, bookingId, note)
  })
}

/** A tour's meeting point and guide WhatsApp / phone for this trip. */
export async function saveTourDetails(bookingId: string, change: { meetingPoint: string; contactPhone: string; guideName: string }): Promise<DrawerResult> {
  return drawerSave(bookingId, async (session) => {
    const before = await getBookingDetail(session.sf, bookingId)
    await setTourDetails(session.sf, bookingId, change)
    if (before) await noticeChange(bookingId, factsOf(before), { ...factsOf(before), meetingPoint: change.meetingPoint })
  })
}

/** The facts the client was told, as the line holds them. */
function factsOf(detail: BookingDetail): BookingFacts {
  return { serviceDate: detail.serviceDate, time: detail.fromTime, meetingPoint: detail.tourMeetingPoint, dropOffPoint: detail.dropOffPoint }
}

/**
 * Derek (Dec 17 2026): a change to a date, time or meeting point after the trip was built must
 * reach the builder at once, so the client's itinerary text is fixed. It goes in the booking's
 * conversation (and a Slack ping where set up).
 */
async function noticeChange(bookingId: string, before: BookingFacts, after: BookingFacts): Promise<void> {
  const text = changeNotice(before, after)
  if (!text) return
  try {
    await sendChat(bookingId, text)
  } catch (error) {
    console.error('[my-work] change notice not posted', error instanceof Error ? error.message : error)
  }
}

/** A car service's pickup and drop-off points and driver for this trip. */
export async function saveCarDetails(
  bookingId: string,
  change: { pickupPoint: string; dropOffPoint: string; driverName: string; contactPhone: string },
): Promise<DrawerResult> {
  return drawerSave(bookingId, async (session) => {
    const before = await getBookingDetail(session.sf, bookingId)
    await setCarDetails(session.sf, bookingId, change)
    if (before) await noticeChange(bookingId, factsOf(before), { ...factsOf(before), meetingPoint: change.pickupPoint, dropOffPoint: change.dropOffPoint })
  })
}

/**
 * What the booker records after booking. The line's type is read here, not taken from the
 * browser, so only that type's fields are written.
 */
export async function saveAfterBooking(bookingId: string, edit: AfterBookingEdit): Promise<DrawerResult> {
  return drawerSave(bookingId, async (session) => {
    const current = await getBookingDetail(session.sf, bookingId)
    if (!current) throw new Error('not found')
    const trip = current.tripId ? await getTripHeader(session.sf, current.tripId) : null
    await setAfterBooking(session.sf, bookingId, current.componentType || current.recordType, edit, {
      serviceDate: current.serviceDate,
      toDate: current.toDate,
      departureDate: trip?.departureDate ?? null,
    })
    await noticeChange(bookingId, factsOf(current), {
      ...factsOf(current),
      serviceDate: edit.serviceDate?.trim() || current.serviceDate,
      time: edit.bookedTime?.trim() || current.fromTime,
    })
  })
}

/**
 * After "Email partner" opened the booker's mail: log a completed Email task on the line and
 * move it to Waiting on Partner (field history keeps the stage it came from, so Resume works).
 */
export async function emailedPartner(bookingId: string, subject: string): Promise<DrawerResult> {
  return drawerSave(bookingId, async (session) => {
    const { logPartnerEmail } = await import('@/lib/salesforce/tasks')
    await logPartnerEmail(session.sf, bookingId, session.salesforceUserId, subject)
    const current = await getBookingDetail(session.sf, bookingId)
    if (current && current.stage !== 'Waiting on Partner') await setBookingStage(session.sf, bookingId, 'Waiting on Partner')
  })
}

/**
 * Cancel this line: supplier cancellation amount, reason (a "Cancelled:" line in the note), status
 * Cancelled. Salesforce gives the trip owner a client-refund Task. The line leaves My tasks.
 */
export async function cancelLine(bookingId: string, amountText: string, reason: string): Promise<DrawerResult> {
  const t = (await getStrings()).booking.cancel
  if (!reason.trim()) return { ok: false, error: t.needReason }
  const amount = parseAmount(amountText)
  if (amount === 'bad') return { ok: false, error: t.badAmount }
  return drawerSave(bookingId, async (session) => {
    const current = await getBookingDetail(session.sf, bookingId)
    const note = withCancelLine(current?.note ?? null, new Date().toISOString().slice(0, 10), reason)
    if (note === null) throw new NoteFullError()
    await cancelBooking(session.sf, bookingId, { amount, note })
  })
}

/**
 * Cancel the whole trip (liaison and owners): every open line Cancelled with the reason in its
 * note. Salesforce tasks the trip owner (client refund) and each booker (supplier side).
 */
export async function cancelTrip(tripId: string, reason: string): Promise<{ ok: true; cancelled: number } | { ok: false; error: string }> {
  const t = await getStrings()
  if (!SF_ID.test(tripId)) return { ok: false, error: t.errors.notFound }
  if (!reason.trim()) return { ok: false, error: t.booking.cancel.needReason }
  const session = await getSession()
  if (!session.can.reassign) return { ok: false, error: t.booking.cancel.notAllowed }
  try {
    const day = new Date().toISOString().slice(0, 10)
    const cancelled = await cancelTripLines(session.sf, tripId, (note) => withCancelLineForced(note, day, reason))
    revalidatePath('/my-work')
    revalidatePath(`/trips/${tripId}/bookings`)
    return { ok: true, cancelled }
  } catch (error) {
    console.error('[my-work] cancel trip failed', error instanceof Error ? error.message : error)
    return { ok: false, error: t.errors.saveFailed }
  }
}

/** "Deposit paid" / "Balance paid": a date (ticking fills in today), or null to clear. */
export async function markSupplierPaid(bookingId: string, which: 'deposit' | 'balance', on: string | null): Promise<DrawerResult> {
  if (which !== 'deposit' && which !== 'balance') return { ok: false, error: (await getStrings()).errors.saveFailed }
  return drawerSave(bookingId, (session) => setSupplierPaid(session.sf, bookingId, which, on))
}

/** Change the current step's due date (lasts until the next stage change). */
export async function changeDueDate(bookingId: string, due: string): Promise<DrawerResult> {
  return drawerSave(bookingId, (session) => setBookingDueDate(session.sf, bookingId, due))
}

/** Every step's date (reached / due / expected), loaded when a drawer opens. One Apex call. */
export async function loadStepDatesAction(bookingId: string): Promise<StepDates | null> {
  if (!SF_ID.test(bookingId)) return null
  const session = await getSession()
  try {
    return await loadStepDates(session.sf, bookingId)
  } catch (error) {
    console.error('[my-work] step dates failed', error instanceof Error ? error.message : error)
    return null
  }
}

/** The "Confirmed" tick: stamps now, or clears. */
export async function markConfirmed(bookingId: string, confirmed: boolean): Promise<DrawerResult> {
  return drawerSave(bookingId, (session) => setReservationConfirmed(session.sf, bookingId, confirmed ? new Date() : null))
}

/**
 * "Allergies checked": adds a dated line with the booker's name to the Note, which is what
 * Allergies_Checked_Before_Leaving_Book looks for (no new field).
 */
export async function checkAllergies(bookingId: string): Promise<DrawerResult> {
  return drawerSave(bookingId, async (session) => {
    const current = await getBookingDetail(session.sf, bookingId)
    const today = new Date().toISOString().slice(0, 10)
    const note = withAllergiesLine(current?.note ?? null, today, session.name)
    if (note === null) throw new NoteFullError()
    await setBookingNote(session.sf, bookingId, note)
  })
}

/** The booking's files, loaded when its drawer opens (not preloaded: subrequest budget). */
export async function loadBookingFiles(bookingId: string): Promise<BookingFile[] | null> {
  if (!SF_ID.test(bookingId)) return null
  const session = await getSession()
  try {
    return mark(await listBookingFiles(session.sf, bookingId), session.salesforceUserId)
  } catch (error) {
    console.error('[my-work] files failed', error instanceof Error ? error.message : error)
    return null
  }
}

/** Remove a file the signed-in user uploaded. */
export async function deleteBookingFile(bookingId: string, documentId: string): Promise<{ ok: boolean; files: BookingFile[] | null }> {
  if (!SF_ID.test(bookingId) || !/^069[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/.test(documentId)) return { ok: false, files: null }
  const session = await getSession()
  try {
    await removeBookingFile(session.sf, bookingId, documentId, session.salesforceUserId)
  } catch (error) {
    console.error('[my-work] remove file failed', error instanceof Error ? error.message : error)
    const files = await listBookingFiles(session.sf, bookingId).catch(() => null)
    return { ok: false, files: files && mark(files, session.salesforceUserId) }
  }
  return { ok: true, files: mark(await listBookingFiles(session.sf, bookingId), session.salesforceUserId) }
}

function mark(files: BookingFile[], userId: string): BookingFile[] {
  return files.map((file) => ({ ...file, mine: sameUser(file.createdById, userId) }))
}

// ---------------------------------------------------------------------------------------
// The booking conversation (Peter, Dec 15 2026): Chatter posts on the line, shown in the
// drawer; each new message pings the other side in Slack (lib/booking-chat.ts).
// ---------------------------------------------------------------------------------------

export type ChatResult =
  | { ok: true; messages: ChatMessage[]; slack: SlackResult | 'nobody' | null }
  | { ok: false; error: string }

export async function loadChat(bookingId: string): Promise<ChatResult> {
  if (!SF_ID.test(bookingId)) return { ok: false, error: strings(await getLocale()).errors.notFound }
  const session = await getSession()
  try {
    return { ok: true, messages: await listChat(session.sf, bookingId), slack: null }
  } catch (error) {
    console.error('[my-work] chat load failed', error instanceof Error ? error.message : error)
    return { ok: false, error: strings(await getLocale()).errors.saveFailed }
  }
}

export async function sendChat(bookingId: string, text: string): Promise<ChatResult> {
  const locale = await getLocale()
  if (!SF_ID.test(bookingId)) return { ok: false, error: strings(locale).errors.notFound }
  const session = await getSession()
  try {
    await postChat(session.sf, bookingId, String(text))
  } catch (error) {
    if (error instanceof RangeError) return { ok: false, error: strings(locale).booking.tooLong }
    console.error('[my-work] chat post failed', error instanceof Error ? error.message : error)
    return { ok: false, error: strings(locale).errors.saveFailed }
  }
  // The ping is best effort: the message is saved on the booking either way.
  let slack: SlackResult | 'nobody' = 'nobody'
  try {
    const context = await chatContext(session.sf, bookingId, session.salesforceUserId)
    const to = context ? chatRecipient({ posterId: session.salesforceUserId, assigneeId: context.assigneeId, tripOwnerId: context.tripOwnerId }) : null
    const email = to && context ? context.emails.get(to.slice(0, 15)) : undefined
    if (context && email) {
      const env = getEnv()
      slack = await slackDirectMessage(
        env.SLACK_BOT_TOKEN,
        email,
        slackPing({
          from: context.names.get(session.salesforceUserId.slice(0, 15)) ?? '',
          client: context.client,
          line: context.line,
          serviceDate: context.serviceDate ? taskDate(context.serviceDate) : null,
          text: String(text),
          url: `${env.APP_URL}/my-work?scope=all&line=${bookingId}`,
        }),
      )
    }
  } catch (error) {
    console.error('[my-work] chat ping failed', error instanceof Error ? error.message : error)
    slack = 'failed'
  }
  return { ok: true, messages: await listChat(session.sf, bookingId), slack }
}
