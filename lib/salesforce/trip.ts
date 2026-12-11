/**
 * The merged trip page: one trip, read the same way by builders and bookers.
 *
 * Phase 3's "done when" is that both roles see the same trip, so everything here is
 * role-neutral. What differs by role is what the UI lets you *do* (see docs/roles.md), not
 * what it reads — except pricing, which bookers must not see and which this module does not
 * read at all.
 */

import { soqlString, type SalesforceClient } from './client'
import { completionFields } from '../checklist'
import type { FlaggableBooking, FlaggableTrip } from '../deadline-alerts'

export interface TripHeader extends FlaggableTrip {
  returnDate: string | null
  nights: number | null
  pax: number | null
  country: string | null
  reference: string | null
}

export interface ChecklistItem {
  id: string
  name: string
  question: string | null
  category: string | null
  dueDate: string | null
  complete: boolean
  status: string | null
  ownerId: string | null
  ownerName: string | null
}

export interface Traveller {
  id: string
  firstName: string | null
  lastName: string | null
  fullName: string
  dob: string | null
  ageAtDeparture: number | null
  occupancyType: string | null
  nationality: string | null
  isLead: boolean
  role: string | null
  /** Free text today (spec G); the multi-select replacement is still owed by Derek. */
  redFlags: string | null
}

export async function getTripHeader(
  client: SalesforceClient,
  tripId: string,
): Promise<TripHeader | null> {
  const [row] = await client.soql<Record<string, unknown>>(
    `SELECT Id, Name, StageName, sugati__O_Departure_Date__c, sugati__O_Return_Date__c,
            sugati__O_Booking_Date__c, sugati__O_Nights__c, sugati__O_Pax__c,
            sugati__O_Country__c, sugati__O_Reference_Number__c
     FROM Opportunity WHERE Id = ${soqlString(tripId)}`,
  )
  if (!row) return null
  return {
    id: row.Id as string,
    name: row.Name as string,
    stage: (row.StageName as string) ?? null,
    departureDate: (row.sugati__O_Departure_Date__c as string) ?? null,
    bookingDate: (row.sugati__O_Booking_Date__c as string) ?? null,
    returnDate: (row.sugati__O_Return_Date__c as string) ?? null,
    nights: (row.sugati__O_Nights__c as number) ?? null,
    pax: (row.sugati__O_Pax__c as number) ?? null,
    country: (row.sugati__O_Country__c as string) ?? null,
    reference: (row.sugati__O_Reference_Number__c as string) ?? null,
  }
}

/** Stages at which a supplier payment has already gone out. */
/**
 * Bookings in the shape the deadline-alert rules need.
 *
 * `paymentPaid` is the real record (Dec 11 2026, fields approved by Peter): the line's supplier
 * payment counts as paid once **Balance Paid On** (`IWB_Balance_Paid_On__c`) has a date. Sugati's
 * Supplier Payment Due Date is the final payment's date, so a deposit alone does not clear it.
 * (Before, "paid" was guessed from the stage: Confirm or later.)
 */
export async function getFlaggableBookings(
  client: SalesforceClient,
  tripId: string,
): Promise<FlaggableBooking[]> {
  const rows = await client.soql<Record<string, unknown>>(
    `SELECT Id, Booking_Stage__c, sugati__SB_Component_Name__c, Booking_Assignee__c,
            sugati__SB_Supplier_Payment_Due_Date__c, Publish_Final_Details__c,
            IWB_Deposit_Paid_On__c, IWB_Balance_Paid_On__c
     FROM sugati__Supplier_Booking__c
     WHERE sugati__SB_Opportunity__c = ${soqlString(tripId)}
       AND Booking_Stage__c != null`,
  )
  return rows.map(toFlaggableBooking)
}

/** The Supplier Booking fields the deadline alerts read; shared with My Workspace's bulk query. */
export const FLAGGABLE_BOOKING_FIELDS =
  'Id, Booking_Stage__c, sugati__SB_Component_Name__c, Booking_Assignee__c, sugati__SB_Supplier_Payment_Due_Date__c, Publish_Final_Details__c, IWB_Deposit_Paid_On__c, IWB_Balance_Paid_On__c'

export function toFlaggableBooking(row: Record<string, unknown>): FlaggableBooking {
  const stage = (row.Booking_Stage__c as string) ?? null
  return {
    id: row.Id as string,
    stage,
    componentType: (row.sugati__SB_Component_Name__c as string) ?? '',
    assigneeId: (row.Booking_Assignee__c as string) ?? null,
    paymentDueDate: (row.sugati__SB_Supplier_Payment_Due_Date__c as string) ?? null,
    paymentPaid: Boolean(row.IWB_Balance_Paid_On__c),
    depositPaid: Boolean(row.IWB_Deposit_Paid_On__c),
    finalDetailsDone: row.Publish_Final_Details__c === true,
  }
}

export async function listChecklist(
  client: SalesforceClient,
  tripId: string,
): Promise<ChecklistItem[]> {
  const rows = await client.soql<Record<string, unknown>>(
    `SELECT Id, Name, sugati__CLI_Question_Name__c, sugati__CLI_Question_Category__c,
            sugati__CLI_Calculated_Due_Date__c, sugati__CLI_Complete__c,
            sugati__CLI_Task_Status__c, sugati__CLI_User__c, sugati__CLI_User__r.Name
     FROM sugati__Checklist_Item__c
     WHERE sugati__CLI_Opportunity__c = ${soqlString(tripId)}
     ORDER BY sugati__CLI_Calculated_Due_Date__c NULLS LAST, Name`,
  )
  return rows.map((row) => {
    const owner = row['sugati__CLI_User__r'] as { Name?: string } | null
    return {
      id: row.Id as string,
      name: row.Name as string,
      question: (row.sugati__CLI_Question_Name__c as string) ?? null,
      category: (row.sugati__CLI_Question_Category__c as string) ?? null,
      dueDate: (row.sugati__CLI_Calculated_Due_Date__c as string) ?? null,
      complete: row.sugati__CLI_Complete__c === true,
      status: (row.sugati__CLI_Task_Status__c as string) ?? null,
      ownerId: (row.sugati__CLI_User__c as string) ?? null,
      ownerName: owner?.Name ?? null,
    }
  })
}

/**
 * Travellers, with the DOBs that tickets and trains need (spec section C) and whatever red
 * flags are recorded on the contact today.
 */
export async function listTravellers(
  client: SalesforceClient,
  tripId: string,
): Promise<Traveller[]> {
  const rows = await client.soql<Record<string, unknown>>(
    `SELECT Id, sugati__GM_First_Name__c, sugati__GM_Last_Name__c, sugati__GM_Name__c,
            sugati__GM_DOB__c, sugati__S_GM_Age_at_departure_date__c,
            sugati__GM_Occupancy_Type__c, sugati__GM_Nationality__c,
            sugati__GM_Lead_Passenger__c, sugati__Role__c,
            sugati__GM_Contact__r.Red_Flags__c
     FROM sugati__Group_Member__c
     WHERE sugati__GM_Opportunity__c = ${soqlString(tripId)}
     ORDER BY sugati__GM_Lead_Passenger__c DESC, sugati__GM_Last_Name__c`,
  )
  return rows.map((row) => {
    const contact = row['sugati__GM_Contact__r'] as { Red_Flags__c?: string } | null
    const first = (row.sugati__GM_First_Name__c as string) ?? null
    const last = (row.sugati__GM_Last_Name__c as string) ?? null
    return {
      id: row.Id as string,
      firstName: first,
      lastName: last,
      fullName: ((row.sugati__GM_Name__c as string) || [first, last].filter(Boolean).join(' ')).trim(),
      dob: (row.sugati__GM_DOB__c as string) ?? null,
      ageAtDeparture: (row.sugati__S_GM_Age_at_departure_date__c as number) ?? null,
      occupancyType: (row.sugati__GM_Occupancy_Type__c as string) ?? null,
      nationality: (row.sugati__GM_Nationality__c as string) ?? null,
      isLead: row.sugati__GM_Lead_Passenger__c === true,
      role: (row.sugati__Role__c as string) ?? null,
      redFlags: contact?.Red_Flags__c ?? null,
    }
  })
}

export interface TripSummary {
  id: string
  name: string
  stage: string | null
  departureDate: string | null
}

/**
 * The Trips list: real trips (never templates), newest change first, optionally filtered by
 * name. Capped at 50 — it is a way into a trip, not a report.
 */
export async function listTrips(client: SalesforceClient, query = ''): Promise<TripSummary[]> {
  const q = query.trim().slice(0, 80)
  // LIKE wildcards typed by the user are escaped so "50%" searches for the text "50%".
  // Quoted by hand: soqlString would double the backslash that escapes the wildcard.
  const escaped = q
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/[%_]/g, (c) => `\\${c}`)
  const like = q ? `AND Name LIKE '%${escaped}%'` : ''
  const rows = await client.soql<Record<string, unknown>>(
    `SELECT Id, Name, StageName, sugati__O_Departure_Date__c
     FROM Opportunity
     WHERE sugati__O_Is_Template__c = false ${like}
     ORDER BY LastModifiedDate DESC
     LIMIT 50`,
  )
  return rows.map((row) => ({
    id: row.Id as string,
    name: row.Name as string,
    stage: (row.StageName as string) ?? null,
    departureDate: (row.sugati__O_Departure_Date__c as string) ?? null,
  }))
}

/**
 * Tick or untick one of the trip's checklist items: Complete, Completed By (the user), Completed
 * Date, and Sugati's Task Status. The item must be on this trip.
 */
export async function setChecklistComplete(
  client: SalesforceClient,
  tripId: string,
  itemId: string,
  complete: boolean,
  userId: string,
  today: string,
): Promise<void> {
  const [item] = await client.soql<{ Id: string }>(
    `SELECT Id FROM sugati__Checklist_Item__c WHERE Id = ${soqlString(itemId)} AND sugati__CLI_Opportunity__c = ${soqlString(tripId)}`,
  )
  if (!item) throw new Error('That checklist item is not on this trip')
  await client.update('sugati__Checklist_Item__c', itemId, completionFields(complete, userId, today))
}