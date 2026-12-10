/**
 * The task app's view of Supplier Bookings: the Italian team's queue and the booking drawer.
 *
 * Separate from build-save.ts on purpose. The Build tab creates lines; the task app moves
 * them through stages. Same record, different job, different guards.
 *
 * The rule that shapes this whole module: **Salesforce owns the due date.** Moving a booking
 * to a new stage writes `Booking_Stage__c` and nothing else — `IWB_Booking_Stage_Due_Date`
 * recomputes `Booking_Action_By__c` from the stage (docs/spec-tasks.md section A). The app
 * never writes a due date, so after any stage change the caller must re-read the record to
 * see the new one.
 */

import { soqlString, type SalesforceClient } from './client'
import { assertNoDueDateWrite, assertNoPriceFields } from './guards'
import type { BookingDetail, BookingStage, BookingSummary } from './booking-types'
import { OPEN_BOOKING_STAGES, type BookerRow } from '../team-load'

export const SUPPLIER_BOOKING = 'sugati__Supplier_Booking__c'

export { BOOKING_STAGES } from './booking-types'
export type { BookingStage, BookingSummary, BookingDetail } from './booking-types'

const SUMMARY_FIELDS = `Id, Name, Task_Title__c, Booking_Stage__c, Booking_Action_By__c,
   sugati__SB_Component_Name__c, sugati__SB_Supplier_Name__c, sugati__SB_Opportunity__c,
   sugati__SB_Opportunity__r.Name, Trip_Stage__c, sugati__SB_From_Date__c, Needs_Research__c`

function toSummary(row: Record<string, unknown>): BookingSummary {
  const trip = row['sugati__SB_Opportunity__r'] as { Name?: string } | null
  return {
    id: row.Id as string,
    name: row.Name as string,
    taskTitle: (row.Task_Title__c as string) ?? null,
    stage: (row.Booking_Stage__c as string) ?? null,
    dueDate: (row.Booking_Action_By__c as string) ?? null,
    componentType: (row.sugati__SB_Component_Name__c as string) ?? '',
    supplierName: (row.sugati__SB_Supplier_Name__c as string) ?? null,
    tripId: (row.sugati__SB_Opportunity__c as string) ?? null,
    tripName: trip?.Name ?? null,
    tripStage: (row.Trip_Stage__c as string) ?? null,
    serviceDate: (row.sugati__SB_From_Date__c as string) ?? null,
    needsResearch: row.Needs_Research__c === true,
  }
}

/**
 * A booker's queue: their bookings, soonest first.
 *
 * Booking Complete is excluded — it is the terminal stage and the daily sweep moves lines
 * there once their service date passes, so leaving them in would bury live work.
 */
export async function listMyWork(
  client: SalesforceClient,
  userId: string,
): Promise<BookingSummary[]> {
  const rows = await client.soql<Record<string, unknown>>(
    `SELECT ${SUMMARY_FIELDS}
     FROM ${SUPPLIER_BOOKING}
     WHERE Booking_Assignee__c = ${soqlString(userId)}
       AND Booking_Stage__c != null
       AND Booking_Stage__c != 'Booking Complete'
     ORDER BY Booking_Action_By__c NULLS LAST, sugati__SB_From_Date__c NULLS LAST`,
  )
  return rows.map(toSummary)
}

/**
 * Lines the trip builder flagged for research before the contract is signed. Per spec
 * section B this is the only work that reaches the Italian team pre-signing, so it is a
 * separate list rather than mixed into the queue.
 */
export async function listResearchQueue(client: SalesforceClient): Promise<BookingSummary[]> {
  const rows = await client.soql<Record<string, unknown>>(
    `SELECT ${SUMMARY_FIELDS}
     FROM ${SUPPLIER_BOOKING}
     WHERE Needs_Research__c = true
       AND Booking_Stage__c = 'Research'
     ORDER BY Booking_Action_By__c NULLS LAST`,
  )
  return rows.map(toSummary)
}

export async function getBookingDetail(
  client: SalesforceClient,
  bookingId: string,
): Promise<BookingDetail | null> {
  const [row] = await client.soql<Record<string, unknown>>(
    `SELECT ${SUMMARY_FIELDS}, Booking_Note__c, Supplier_Contact_Details__c,
            Final_Details_Draft__c, sugati__SB_To_Date__c, Booking_Assignee__c,
            sugati__SB_Where_to_go__r.Name, RecordType.Name
     FROM ${SUPPLIER_BOOKING}
     WHERE Id = ${soqlString(bookingId)}`,
  )
  if (!row) return null
  // The Book by rule behind the due date (IWB_Book_By_Rule__mdt), shown read-only in the drawer.
  const recordType = (row['RecordType'] as { Name?: string } | null)?.Name ?? null
  const [rule] = recordType
    ? await client.soql<{ Rule_Label__c: string | null }>(
        `SELECT Rule_Label__c FROM IWB_Book_By_Rule__mdt WHERE Component_Type__c = ${soqlString(recordType)} LIMIT 1`,
      )
    : []
  const whereToGo = row['sugati__SB_Where_to_go__r'] as { Name?: string } | null
  return {
    ...toSummary(row),
    note: (row.Booking_Note__c as string) ?? null,
    supplierContact: (row.Supplier_Contact_Details__c as string) ?? null,
    finalDetails: (row.Final_Details_Draft__c as string) ?? null,
    toDate: (row.sugati__SB_To_Date__c as string) ?? null,
    assigneeId: (row.Booking_Assignee__c as string) ?? null,
    whereToGoName: whereToGo?.Name ?? null,
    bookByRule: rule?.Rule_Label__c ?? null,
  }
}

async function write(
  client: SalesforceClient,
  bookingId: string,
  fields: Record<string, unknown>,
): Promise<void> {
  assertNoPriceFields(fields)
  assertNoDueDateWrite(fields)
  await client.update(SUPPLIER_BOOKING, bookingId, fields)
}

/**
 * Move a booking to a new stage.
 *
 * Writes the stage and nothing else, then re-reads so the caller sees the due date the Flow
 * computed rather than an optimistic guess. This is phase 2b's "done when": Book → Confirm
 * and the due date updates by itself.
 */
export async function setBookingStage(
  client: SalesforceClient,
  bookingId: string,
  stage: BookingStage,
): Promise<BookingDetail | null> {
  await write(client, bookingId, { Booking_Stage__c: stage })
  return getBookingDetail(client, bookingId)
}

export async function assignBooking(
  client: SalesforceClient,
  bookingId: string,
  userId: string | null,
): Promise<void> {
  await write(client, bookingId, { Booking_Assignee__c: userId })
}

export async function setBookingNote(
  client: SalesforceClient,
  bookingId: string,
  note: string,
): Promise<void> {
  await write(client, bookingId, { Booking_Note__c: note })
}

/** The booking pool's load for the liaison view (lib/team-load.ts). Read-only. */
export async function loadTeamLoad(client: SalesforceClient): Promise<{ bookers: BookerRow[]; openByUser: Record<string, number>; fallback: { name: string; open: number } | null }> {
  const rows = await client.soql<{ MasterLabel: string; Username__c: string | null; Active__c: boolean; Capacity__c: number | null }>(
    `SELECT MasterLabel, Username__c, Active__c, Capacity__c FROM IWB_Booker__mdt`,
  )
  const [fallbackSetting] = await client.soql<{ Value__c: string | null }>(
    `SELECT Value__c FROM IWB_Setting__mdt WHERE DeveloperName = 'Lane_Fallback_Booker'`,
  )
  const usernames = [...rows.map((row) => row.Username__c), fallbackSetting?.Value__c].filter(Boolean) as string[]
  const users = usernames.length
    ? await client.soql<{ Id: string; Name: string; Username: string }>(
        `SELECT Id, Name, Username FROM User WHERE Username IN (${usernames.map(soqlString).join(',')})`,
      )
    : []
  const byUsername = new Map(users.map((u) => [u.Username.toLowerCase(), u]))
  const counts = await client.soql<{ a: string; n: number }>(
    `SELECT Booking_Assignee__c a, COUNT(Id) n FROM ${SUPPLIER_BOOKING}
     WHERE Booking_Assignee__c != null AND Booking_Stage__c IN (${OPEN_BOOKING_STAGES.map(soqlString).join(',')})
     GROUP BY Booking_Assignee__c`,
  )
  const openByUser = Object.fromEntries(counts.map((row) => [row.a, row.n]))
  const fallbackUser = fallbackSetting?.Value__c ? byUsername.get(fallbackSetting.Value__c.toLowerCase()) : undefined
  return {
    bookers: rows.map((row) => ({
      name: row.MasterLabel,
      userId: row.Username__c ? (byUsername.get(row.Username__c.toLowerCase())?.Id ?? null) : null,
      active: Boolean(row.Active__c),
      capacity: row.Capacity__c ?? 0,
    })),
    openByUser,
    fallback: fallbackUser ? { name: fallbackUser.Name, open: openByUser[fallbackUser.Id] ?? 0 } : null,
  }
}