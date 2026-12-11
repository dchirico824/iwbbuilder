/**
 * The trip workflow's reads and writes: the Send itinerary email, the digital itinerary's price
 * switch, and the stage moves. See lib/workflow.ts.
 */

import { soqlString, type SalesforceClient } from './client'
import { canApproveItinerary, canSendPricing, digitalItineraryUrl, emailBlocked, stageAfterSendingItinerary, stageAfterSendingPricing } from '../workflow'

export interface TripWorkflow {
  tripId: string
  name: string
  stage: string | null
  itineraryUrl: string
  /** The digital itinerary's settings record; created by the site the first time the link is opened. */
  configId: string | null
  showPricing: boolean | null
  /** Per person (IWB's setting) or summary: how the itinerary shows the price. */
  pricingMode: string | null
  /** Sugati's trip price (Amount) and currency, and the travellers count (per-person prices divide by it). */
  amount: number | null
  currency: string
  pax: number | null
  /** Who the itinerary goes to: the trip's Booking Contact, as the org's email buttons use. */
  contact: { id: string; name: string; firstName: string | null; email: string | null } | null
}

export async function loadWorkflow(client: SalesforceClient, tripId: string): Promise<TripWorkflow | null> {
  const [row] = await client.soql<Record<string, unknown>>(
    `SELECT Id, Name, StageName, Link_to_Digital_Itinerary__c, sugati_journey__Itinerary_Configuration__c,
       sugati_journey__Itinerary_Configuration__r.sugati_journey__Show_Pricing__c,
       sugati_journey__Itinerary_Configuration__r.sugati_journey__Pricing_Display_Mode__c,
       Amount, CurrencyIsoCode, sugati__O_Pax__c,
       sugati__O_Booking_Contact__c, sugati__O_Booking_Contact__r.Name, sugati__O_Booking_Contact__r.FirstName,
       sugati__O_Booking_Contact__r.Email
     FROM Opportunity WHERE Id = ${soqlString(tripId)}`,
  )
  if (!row) return null
  const config = row.sugati_journey__Itinerary_Configuration__r as {
    sugati_journey__Show_Pricing__c?: boolean
    sugati_journey__Pricing_Display_Mode__c?: string
  } | null
  const contact = row.sugati__O_Booking_Contact__r as { Name?: string; FirstName?: string; Email?: string } | null
  return {
    tripId,
    name: row.Name as string,
    stage: (row.StageName as string) ?? null,
    itineraryUrl: digitalItineraryUrl(tripId, (row.Link_to_Digital_Itinerary__c as string) ?? null),
    configId: (row.sugati_journey__Itinerary_Configuration__c as string) ?? null,
    showPricing: config ? Boolean(config.sugati_journey__Show_Pricing__c) : null,
    pricingMode: config?.sugati_journey__Pricing_Display_Mode__c ?? null,
    amount: typeof row.Amount === 'number' ? row.Amount : null,
    currency: (row.CurrencyIsoCode as string) ?? 'USD',
    pax: typeof row.sugati__O_Pax__c === 'number' ? row.sugati__O_Pax__c : null,
    contact: row.sugati__O_Booking_Contact__c
      ? {
          id: row.sugati__O_Booking_Contact__c as string,
          name: contact?.Name ?? '',
          firstName: contact?.FirstName ?? null,
          email: contact?.Email ?? null,
        }
      : null,
  }
}

export type SendItineraryResult =
  | { sent: true; stage: string | null }
  | { sent: false; reason: 'noContact' | 'noEmail' | 'testMode' | 'recipientChanged' | 'noConfig' | 'empty' }

/**
 * Send the itinerary email: the same way the org's email buttons send (the Send Email action,
 * as the signed-in user, to the Booking Contact, logged as an activity on the trip). Before
 * sending, the digital itinerary's price is switched off so pricing isn't shown early. Then the
 * trip moves to Itinerary Sent (never backwards).
 */
export async function sendItinerary(
  client: SalesforceClient,
  tripId: string,
  email: { subject: string; body: string; recipientId: string },
  /** Runs once every check has passed, just before the email: the trip summary is written here. */
  beforeSend?: () => Promise<void>,
): Promise<SendItineraryResult> {
  if (!email.subject.trim() || !email.body.trim()) return { sent: false, reason: 'empty' }
  const trip = await loadWorkflow(client, tripId)
  if (!trip) throw new Error('Trip not found')
  if (!trip.contact) return { sent: false, reason: 'noContact' }
  // The recipient the user confirmed must still be the trip's Booking Contact.
  if (trip.contact.id !== email.recipientId) return { sent: false, reason: 'recipientChanged' }
  const blocked = emailBlocked(trip.contact.email)
  if (blocked) return { sent: false, reason: blocked }
  if (!trip.configId) return { sent: false, reason: 'noConfig' }
  if (trip.showPricing !== false) {
    await client.update('sugati_journey__Itinerary_Configuration__c', trip.configId, { sugati_journey__Show_Pricing__c: false })
  }
  if (!client.action) throw new Error('This client cannot send email')
  if (beforeSend) await beforeSend()
  await client.action('emailSimple', {
    recipientId: trip.contact.id,
    relatedRecordId: tripId,
    emailSubject: email.subject.trim(),
    emailBody: email.body,
    senderType: 'CurrentUser',
    logEmailOnSend: true,
  })
  const next = stageAfterSendingItinerary(trip.stage)
  if (next) await client.update('Opportunity', tripId, { StageName: next })
  return { sent: true, stage: next ?? trip.stage }
}

/** The client approved the itinerary: Itinerary Sent → Itinerary Approved. */
export async function approveItinerary(client: SalesforceClient, tripId: string): Promise<boolean> {
  const trip = await loadWorkflow(client, tripId)
  if (!trip || !canApproveItinerary(trip.stage)) return false
  await client.update('Opportunity', tripId, { StageName: 'Itinerary Approved' })
  return true
}

export type SendPricingResult =
  | { sent: true; stage: string | null }
  | { sent: false; reason: 'noContact' | 'noEmail' | 'testMode' | 'recipientChanged' | 'noConfig' | 'empty' | 'noPrice' | 'wrongStage' }

/**
 * Send pricing: the same way as Send itinerary, after turning the itinerary's price ON. Only the
 * trip price shows (IWB's per-person or summary display): the Alternative Options section, which
 * prices each option, is switched off, so clients never see option price differences (#16).
 * Then the trip moves to Pricing Sent (never backwards).
 */
export async function sendPricing(
  client: SalesforceClient,
  tripId: string,
  email: { subject: string; body: string; recipientId: string },
): Promise<SendPricingResult> {
  if (!email.subject.trim() || !email.body.trim()) return { sent: false, reason: 'empty' }
  const trip = await loadWorkflow(client, tripId)
  if (!trip) throw new Error('Trip not found')
  if (!canSendPricing(trip.stage)) return { sent: false, reason: 'wrongStage' }
  if (!trip.amount) return { sent: false, reason: 'noPrice' }
  if (!trip.contact) return { sent: false, reason: 'noContact' }
  if (trip.contact.id !== email.recipientId) return { sent: false, reason: 'recipientChanged' }
  const blocked = emailBlocked(trip.contact.email)
  if (blocked) return { sent: false, reason: blocked }
  if (!trip.configId) return { sent: false, reason: 'noConfig' }
  await client.update('sugati_journey__Itinerary_Configuration__c', trip.configId, {
    sugati_journey__Show_Pricing__c: true,
    sugati_journey__Show_Alternative_Options__c: false,
  })
  if (!client.action) throw new Error('This client cannot send email')
  await client.action('emailSimple', {
    recipientId: trip.contact.id,
    relatedRecordId: tripId,
    emailSubject: email.subject.trim(),
    emailBody: email.body,
    senderType: 'CurrentUser',
    logEmailOnSend: true,
  })
  const next = stageAfterSendingPricing(trip.stage)
  if (next) await client.update('Opportunity', tripId, { StageName: next })
  return { sent: true, stage: next ?? trip.stage }
}