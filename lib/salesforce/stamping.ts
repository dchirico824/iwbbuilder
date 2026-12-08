/**
 * The three things Sugati does NOT do for us on an API write.
 *
 * Phase 0 (docs/phase0-findings.md on the phase-0 branch) established that a Supplier Booking
 * inserted through the REST API comes out looking like a planner line in most respects —
 * Sugati's SupplierBookingTrigger2 and the IWB Flows both fire — EXCEPT:
 *
 *   1. SB_Order__c is left null. Nothing orders the line.
 *   2. S_SB_Option_Number__c is stamped 1 on every line, even a second option in the same
 *      choice group. Sugati never increments it.
 *   3. Supplier_Booking_Choice__c is never created.
 *
 * Everything below is therefore PROVISIONAL. The planner half of phase 0 — a human doing the
 * same four actions in Sugati's Trip Planner — will establish how the planner itself stamps
 * these, and this file is the only place that has to change when it does. Nothing else in the
 * app may stamp these fields.
 */

import { soqlString, type SalesforceClient } from './client'

export const SUPPLIER_BOOKING = 'sugati__Supplier_Booking__c'
export const SUPPLIER_BOOKING_CHOICE = 'sugati__Supplier_Booking_Choice__c'

/**
 * Next value for SB_Order__c.
 *
 * Phase 0 read the planner's own numbering off two real trips: Order is a trip-wide creation
 * counter running 1..N across ALL days, not restarting per day, and it is not unique — on a
 * 118-line trip the value 1 appears on both day 3 and day 9. Within a day the planner sorts
 * by it. So max+1 reproduces what the planner would have done next.
 *
 * TODO(phase-0 planner half): confirm the planner still increments trip-wide when a line is
 * inserted into the MIDDLE of a day rather than appended. If it renumbers instead, this
 * becomes a renumber-the-day operation and reorderDay() in build-save.ts changes with it.
 */
export async function nextOrder(client: SalesforceClient, tripId: string): Promise<number> {
  const rows = await client.soql<{ expr0: number | null }>(
    `SELECT MAX(sugati__SB_Order__c) FROM ${SUPPLIER_BOOKING}
     WHERE sugati__SB_Opportunity__c = ${soqlString(tripId)}`,
  )
  return (rows[0]?.expr0 ?? 0) + 1
}

/**
 * Next option number within a choice group.
 *
 * Sugati stamps 1 regardless, so without this two options both claim "option 1" and the
 * planner, pricing and the Journey itinerary have no way to tell which is included.
 *
 * TODO(phase-0 planner half): Trip Builder spec open question #2 — does swapping the option
 * number actually make a line the "included" one in planner, pricing and Journey, or is
 * inclusion driven by something else? If something else, this function is not enough.
 */
export async function nextOptionNumber(client: SalesforceClient, choiceId: string): Promise<number> {
  const rows = await client.soql<{ expr0: number | null }>(
    `SELECT MAX(sugati__S_SB_Option_Number__c) FROM ${SUPPLIER_BOOKING}
     WHERE sugati__S_SB_Supplier_Booking_Choice__c = ${soqlString(choiceId)}`,
  )
  return (rows[0]?.expr0 ?? 0) + 1
}

/**
 * Return the line's choice group, creating one and back-linking the line as option 1 if it
 * has none. Supplier_Booking_Choice__c carries no data of its own (Id, Name, CurrencyIsoCode)
 * — it is purely a grouping key.
 *
 * TODO(phase-0 planner half): check whether the planner's "Add option" button names the
 * choice record or sets anything on it. If it does, match that here.
 */
export async function ensureChoiceGroup(
  client: SalesforceClient,
  baseLineId: string,
): Promise<string> {
  const [line] = await client.soql<{ sugati__S_SB_Supplier_Booking_Choice__c: string | null }>(
    `SELECT sugati__S_SB_Supplier_Booking_Choice__c FROM ${SUPPLIER_BOOKING}
     WHERE Id = ${soqlString(baseLineId)}`,
  )
  if (!line) throw new Error(`Supplier Booking ${baseLineId} not found`)

  const existing = line.sugati__S_SB_Supplier_Booking_Choice__c
  if (existing) return existing

  const choiceId = await client.create(SUPPLIER_BOOKING_CHOICE, {})
  await client.update(SUPPLIER_BOOKING, baseLineId, {
    sugati__S_SB_Supplier_Booking_Choice__c: choiceId,
    sugati__S_SB_Option_Number__c: 1,
  })
  return choiceId
}
