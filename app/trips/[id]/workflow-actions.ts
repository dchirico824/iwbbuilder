'use server'

import { revalidatePath } from 'next/cache'

import { getSession } from '@/lib/auth/session'
import { approveItinerary, sendItinerary, sendPricing, type SendItineraryResult, type SendPricingResult } from '@/lib/salesforce/workflow'
import { writeTripSummary, type SummaryWriteStatus } from '@/lib/salesforce/trip-summary'

const SF_ID = /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/

export type WorkflowActionResult = { ok: true } | { ok: false; error: string }

/** Send itinerary (trip builders only). Never automatic: the panel shows the recipient and asks first. */
export async function sendItineraryAction(
  tripId: string,
  email: { subject: string; body: string; recipientId: string },
): Promise<(SendItineraryResult & { summary?: SummaryWriteStatus | 'failed' }) | { sent: false; reason: 'error'; detail: string }> {
  try {
    const session = await getSession()
    if (!session.can.build) return { sent: false, reason: 'error', detail: 'Not allowed to send itineraries' }
    if (!SF_ID.test(tripId) || !SF_ID.test(email.recipientId)) return { sent: false, reason: 'error', detail: 'invalid' }
    // The journey summary goes on the itinerary just before the email, unless someone edited it
    // by hand (the Preview tab replaces that only when the builder confirms). It never blocks
    // the send.
    let summary: SummaryWriteStatus | 'failed' | undefined
    const result = await sendItinerary(
      session.sf,
      tripId,
      {
        subject: String(email.subject).slice(0, 250),
        body: String(email.body).slice(0, 30000),
        recipientId: email.recipientId,
      },
      async () => {
        try {
          summary = (await writeTripSummary(session.sf, tripId)).status
        } catch (error) {
          console.error('trip summary not written', error)
          summary = 'failed'
        }
      },
    )
    if (result.sent) revalidatePath(`/trips/${tripId}`, 'layout')
    return summary ? { ...result, summary } : result
  } catch (error) {
    return { sent: false, reason: 'error', detail: error instanceof Error ? error.message : String(error) }
  }
}

/** Send pricing (trip builders only): prices on the itinerary, the email, Pricing Sent. Never automatic. */
export async function sendPricingAction(
  tripId: string,
  email: { subject: string; body: string; recipientId: string },
): Promise<SendPricingResult | { sent: false; reason: 'error'; detail: string }> {
  try {
    const session = await getSession()
    if (!session.can.build || !session.can.seePricing) return { sent: false, reason: 'error', detail: 'Not allowed to send pricing' }
    if (!SF_ID.test(tripId) || !SF_ID.test(email.recipientId)) return { sent: false, reason: 'error', detail: 'invalid' }
    const result = await sendPricing(session.sf, tripId, {
      subject: String(email.subject).slice(0, 250),
      body: String(email.body).slice(0, 30000),
      recipientId: email.recipientId,
    })
    if (result.sent) revalidatePath(`/trips/${tripId}`, 'layout')
    return result
  } catch (error) {
    return { sent: false, reason: 'error', detail: error instanceof Error ? error.message : String(error) }
  }
}

/** The client approved the itinerary (Itinerary Sent → Itinerary Approved). */
export async function approveItineraryAction(tripId: string): Promise<WorkflowActionResult> {
  try {
    const session = await getSession()
    if (!session.can.build) return { ok: false, error: 'Not allowed' }
    if (!SF_ID.test(tripId)) return { ok: false, error: 'invalid' }
    if (!(await approveItinerary(session.sf, tripId))) return { ok: false, error: 'The trip is not at Itinerary Sent.' }
    revalidatePath(`/trips/${tripId}`, 'layout')
    return { ok: true }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}
