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
import type { BookingDetail, BookingStage, BookingSummary, ConfirmationEdit } from './booking-types'
import { OPEN_BOOKING_STAGES, bookerOptions, type BookerOption, type BookerRow, type OpenTripLoad } from '../team-load'
import { RESUME_FALLBACK, isPause, pausedFrom } from '../my-work'
import { pickTime } from '../line-details'
import { withoutContactSentences } from '../tour-contact'
import { toAfterBookingFields, type AfterBookingEdit } from '../after-booking'

export const SUPPLIER_BOOKING = 'sugati__Supplier_Booking__c'

export { BOOKING_STAGES } from './booking-types'
export type { BookingStage, BookingSummary, BookingDetail, ConfirmationEdit } from './booking-types'

const SUMMARY_FIELDS = `Id, Name, Task_Title__c, Booking_Stage__c, Booking_Action_By__c,
   sugati__SB_Component_Name__c, sugati__SB_Supplier_Name__c, sugati__SB_Opportunity__c,
   sugati__SB_Opportunity__r.Name, Trip_Stage__c, sugati__SB_From_Date__c, Needs_Research__c,
   Booking_Assignee__c, Booking_Assignee__r.Name`

function toSummary(row: Record<string, unknown>): BookingSummary {
  const trip = row['sugati__SB_Opportunity__r'] as { Name?: string } | null
  const assignee = row['Booking_Assignee__r'] as { Name?: string } | null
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
    assigneeId: (row.Booking_Assignee__c as string) ?? null,
    assigneeName: assignee?.Name ?? null,
  }
}

/**
 * For paused lines: the main stage each paused from, read from Booking_Stage__c field history
 * in one query (spec: history is on). Lines with no main stage in their history are left out.
 */
export async function loadPausedFrom(client: SalesforceClient, bookingIds: readonly string[]): Promise<Record<string, string>> {
  if (bookingIds.length === 0) return {}
  const rows = await client.soql<{ ParentId: string; OldValue: string | null }>(
    `SELECT ParentId, OldValue FROM sugati__Supplier_Booking__History
     WHERE Field = 'Booking_Stage__c' AND ParentId IN (${bookingIds.map(soqlString).join(',')})
     ORDER BY CreatedDate DESC, Id DESC`,
  )
  const byLine = new Map<string, Array<{ oldValue: string | null }>>()
  for (const row of rows) {
    const list = byLine.get(row.ParentId) ?? []
    list.push({ oldValue: typeof row.OldValue === 'string' ? row.OldValue : null })
    byLine.set(row.ParentId, list)
  }
  const result: Record<string, string> = {}
  for (const [id, history] of byLine) {
    const from = pausedFrom(history)
    if (from) result[id] = from
  }
  return result
}

/** Adds `pausedFrom` to the paused rows (one history query for all of them). */
async function withPausedFrom<T extends BookingSummary>(client: SalesforceClient, rows: T[]): Promise<T[]> {
  const paused = rows.filter((row) => isPause(row.stage)).map((row) => row.id)
  if (paused.length === 0) return rows
  const from = await loadPausedFrom(client, paused)
  return rows.map((row) => (isPause(row.stage) ? { ...row, pausedFrom: from[row.id] ?? null } : row))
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
       AND sugati__SB_Booking_Status__c != 'Cancelled'
     ORDER BY Booking_Action_By__c NULLS LAST, sugati__SB_From_Date__c NULLS LAST`,
  )
  return withPausedFrom(client, rows.map(toSummary))
}

/**
 * All tasks: every assigned booking still open, across the whole team, soonest first. One query
 * however many bookers (Dec 11 2026: about 100 open lines), so the page stays inside Cloudflare's
 * subrequest budget. Lines with no assignee are left out: those are default Research lines on
 * trips not yet signed, not anyone's task.
 */
export async function listAllWork(client: SalesforceClient): Promise<BookingSummary[]> {
  const rows = await client.soql<Record<string, unknown>>(
    `SELECT ${SUMMARY_FIELDS}
     FROM ${SUPPLIER_BOOKING}
     WHERE Booking_Assignee__c != null
       AND Booking_Stage__c != null
       AND Booking_Stage__c != 'Booking Complete'
       AND sugati__SB_Booking_Status__c != 'Cancelled'
     ORDER BY Booking_Action_By__c NULLS LAST, sugati__SB_From_Date__c NULLS LAST`,
  )
  return withPausedFrom(client, rows.map(toSummary))
}

/**
 * Lines by Id, as queue rows (one query): the "context" lines My tasks shows dimmed because one
 * of the person's tasks is on them but the line is not theirs.
 */
export async function listLinesByIds(client: SalesforceClient, ids: readonly string[]): Promise<BookingSummary[]> {
  const unique = [...new Set(ids)].filter(Boolean).slice(0, 200)
  if (unique.length === 0) return []
  const rows = await client.soql<Record<string, unknown>>(
    `SELECT ${SUMMARY_FIELDS} FROM ${SUPPLIER_BOOKING} WHERE Id IN (${unique.map(soqlString).join(',')})`,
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

const DETAIL_FIELDS = `${SUMMARY_FIELDS}, Booking_Note__c, Supplier_Contact_Details__c,
            Final_Details_Draft__c, sugati__SB_To_Date__c,
            sugati__SB_Where_to_go__r.Name, RecordType.Name,
            sugati__SB_Reservation_Ref__c, sugati__SB_Reservation_Confirmed__c,
            sugati__SB_Ticket_No__c, sugati__SB_PNR__c, sugati__SB_Supplier_Voucher__c,
            sugati__S_SB_Service_Description__c, sugati__SB_Notes__c,
            sugati__SB_Supplier__r.sugati__S_Email__c, sugati__SB_Supplier__r.sugati__S_Phone__c,
            sugati__SB_Supplier__r.sugati__S_Mobile__c,
            sugati__SB_Pickup_Point__c, sugati__SB_Phone_No__c, IWB_Guide_Name__c,
            sugati__SB_What_to_do__r.Meeting_Point__c, sugati__SB_What_to_do__r.Guide_Partner_Contact__c,
            sugati__SB_Room_Type__c, sugati__SB_From_Time__c, sugati__SB_To_Time__c,
            sugati__S_SB_From_Time__c, sugati__S_SB_To_Time__c, sugati__SB_Night__c,
            sugati__SB_Room_Details__c, sugati__SB_No_of_Rooms__c, sugati__SB_Class__c, sugati__SB_Train__c,
            sugati__SB_Flight_No__c, sugati__SB_Vehicle__c, sugati__SB_Drop_off_Point__c, sugati__SB_Name_Of_Driver__c,
            sugati__S_SB_From_Place_Location__c, sugati__S_SB_To_Place_Location__c,
            sugati__SB_Opportunity__r.sugati__O_Pax__c, sugati__SB_Opportunity__r.sugati__O_Reference_Number__c,
            sugati__SB_Booking_Status__c, sugati__SB_Cancellation_Amt__c,
            IWB_Deposit_Paid_On__c, IWB_Balance_Paid_On__c,
            sugati__SB_Supplier__c, sugati__SB_Supplier__r.sugati__S_Website__c,
            sugati__SB_What_to_do__c, sugati__SB_What_to_do__r.Name,
            IWB_Actual_Cost__c, IWB_Actual_Cost_Currency__c, IWB_Seats__c, IWB_Card_Used__c`

export async function getBookingDetail(
  client: SalesforceClient,
  bookingId: string,
): Promise<BookingDetail | null> {
  return (await getBookingDetails(client, [bookingId]))[0] ?? null
}

/**
 * Several drawers at once, in at most three Salesforce calls however many lines (the lines, their
 * Book by rules, and stage history for paused ones). My tasks preloads drawers this way: one
 * call per drawer ran a long queue past Cloudflare's 50-subrequest limit (Dec 11 2026, a 62-line
 * queue made 83 calls and the page failed).
 */
export async function getBookingDetails(client: SalesforceClient, bookingIds: readonly string[]): Promise<BookingDetail[]> {
  const ids = [...new Set(bookingIds)].filter(Boolean)
  if (ids.length === 0) return []
  const rows: Array<Record<string, unknown>> = []
  // SOQL text stays well under its limit at 200 Ids a query.
  for (let start = 0; start < ids.length; start += 200) {
    const chunk = ids.slice(start, start + 200)
    rows.push(
      ...(await client.soql<Record<string, unknown>>(
        `SELECT ${DETAIL_FIELDS} FROM ${SUPPLIER_BOOKING} WHERE Id IN (${chunk.map(soqlString).join(',')})`,
      )),
    )
  }
  if (rows.length === 0) return []
  const recordTypes = [...new Set(rows.map((row) => (row['RecordType'] as { Name?: string } | null)?.Name).filter(Boolean))] as string[]
  const paused = rows.filter((row) => isPause((row.Booking_Stage__c as string) ?? null)).map((row) => row.Id as string)
  const [rules, pausedAt, costs] = await Promise.all([
    // The Book by rule behind the due date (IWB_Book_By_Rule__mdt), shown read-only in the drawer.
    recordTypes.length
      ? client.soql<{ Component_Type__c: string; Rule_Label__c: string | null }>(
          `SELECT Component_Type__c, Rule_Label__c FROM IWB_Book_By_Rule__mdt WHERE Component_Type__c IN (${recordTypes.map(soqlString).join(',')})`,
        )
      : Promise.resolve([]),
    loadPausedFrom(client, paused),
    // The priced cost and client price (Pricing tab's Supplier Costs), beside the actual cost paid.
    client
      .soql<Record<string, unknown>>(
        `SELECT sugati__SC_Supplier_Booking__c, sugati__SC_Cost__c, sugati__SC_Quantity__c, sugati__SC_Supplier_Currency__c,
                sugati__S_SC_Gross_Sell_Price_Booking_Currency__c, sugati__SC_Supplier_Booking__r.sugati__SB_Opportunity__r.CurrencyIsoCode
         FROM sugati__Supplier_Cost__c WHERE sugati__SC_Supplier_Booking__c IN (${ids.slice(0, 200).map(soqlString).join(',')})
         ORDER BY sugati__SC_Selected__c DESC, CreatedDate`,
      )
      .catch(() => [] as Array<Record<string, unknown>>),
  ])
  const pricedBy = new Map<string, NonNullable<BookingDetail['priced']>>()
  for (const cost of costs) {
    const lineId = cost.sugati__SC_Supplier_Booking__c as string
    if (pricedBy.has(lineId)) continue
    const unit = typeof cost.sugati__SC_Cost__c === 'number' ? cost.sugati__SC_Cost__c : null
    const qty = typeof cost.sugati__SC_Quantity__c === 'number' ? cost.sugati__SC_Quantity__c : 1
    const trip = ((cost.sugati__SC_Supplier_Booking__r as Record<string, unknown> | null)?.sugati__SB_Opportunity__r as { CurrencyIsoCode?: string } | null) ?? null
    pricedBy.set(lineId, {
      net: unit === null ? null : Math.round(unit * qty * 100) / 100,
      netCurrency: (cost.sugati__SC_Supplier_Currency__c as string) ?? null,
      sell: typeof cost.sugati__S_SC_Gross_Sell_Price_Booking_Currency__c === 'number' ? cost.sugati__S_SC_Gross_Sell_Price_Booking_Currency__c : null,
      sellCurrency: trip?.CurrencyIsoCode ?? null,
    })
  }
  const ruleFor = new Map<string, string | null>()
  for (const rule of rules) if (!ruleFor.has(rule.Component_Type__c)) ruleFor.set(rule.Component_Type__c, rule.Rule_Label__c)
  const byId = new Map(rows.map((row) => [row.Id as string, row]))
  return ids
    .map((id) => byId.get(id))
    .filter(Boolean)
    .map((row) => ({ ...toDetail(row!, ruleFor, pausedAt), priced: pricedBy.get(row!.Id as string) ?? null }))
}

function toDetail(row: Record<string, unknown>, ruleFor: Map<string, string | null>, pausedAt: Record<string, string>): BookingDetail {
  const recordType = (row['RecordType'] as { Name?: string } | null)?.Name ?? null
  const whereToGo = row['sugati__SB_Where_to_go__r'] as { Name?: string } | null
  const supplier = row['sugati__SB_Supplier__r'] as Record<string, string | null> | null
  const place = row['sugati__SB_What_to_do__r'] as Record<string, string | null> | null
  const summary = toSummary(row)
  return {
    ...summary,
    pausedFrom: isPause(summary.stage) ? (pausedAt[summary.id] ?? null) : null,
    note: (row.Booking_Note__c as string) ?? null,
    supplierContact: (row.Supplier_Contact_Details__c as string) ?? null,
    finalDetails: (row.Final_Details_Draft__c as string) ?? null,
    toDate: (row.sugati__SB_To_Date__c as string) ?? null,
    assigneeId: (row.Booking_Assignee__c as string) ?? null,
    whereToGoName: whereToGo?.Name ?? null,
    bookByRule: recordType ? (ruleFor.get(recordType) ?? null) : null,
    recordType,
    reservationRef: (row.sugati__SB_Reservation_Ref__c as string) ?? null,
    reservationConfirmed: (row.sugati__SB_Reservation_Confirmed__c as string) ?? null,
    ticketNo: (row.sugati__SB_Ticket_No__c as string) ?? null,
    pnr: (row.sugati__SB_PNR__c as string) ?? null,
    supplierVoucher: (row.sugati__SB_Supplier_Voucher__c as string) ?? null,
    serviceDescription: (row.sugati__S_SB_Service_Description__c as string) ?? null,
    internalNotes: (row.sugati__SB_Notes__c as string) ?? null,
    supplierEmail: supplier?.sugati__S_Email__c ?? null,
    supplierPhone: supplier?.sugati__S_Phone__c || supplier?.sugati__S_Mobile__c || null,
    tourMeetingPoint: (row.sugati__SB_Pickup_Point__c as string) ?? null,
    tourContactPhone: (row.sugati__SB_Phone_No__c as string) ?? null,
    tourGuideName: (row.IWB_Guide_Name__c as string) ?? null,
    libraryMeetingPoint: place?.Meeting_Point__c ?? null,
    libraryGuideContact: place?.Guide_Partner_Contact__c ?? null,
    roomType: (row.sugati__SB_Room_Type__c as string) ?? null,
    // Build writes the Time fields; older lines may only have Sugati's text ones (lib/line-details.ts).
    fromTime: pickTime(row.sugati__S_SB_From_Time__c, row.sugati__SB_From_Time__c),
    toTime: pickTime(row.sugati__S_SB_To_Time__c, row.sugati__SB_To_Time__c),
    nights: (row.sugati__SB_Night__c as number) ?? null,
    roomDetails: (row.sugati__SB_Room_Details__c as string) ?? null,
    rooms: (row.sugati__SB_No_of_Rooms__c as number) ?? null,
    travelClass: (row.sugati__SB_Class__c as string) ?? null,
    trainNumber: (row.sugati__SB_Train__c as string) ?? null,
    flightNumber: (row.sugati__SB_Flight_No__c as string) ?? null,
    vehicle: (row.sugati__SB_Vehicle__c as string) ?? null,
    dropOffPoint: (row.sugati__SB_Drop_off_Point__c as string) ?? null,
    driverName: (row.sugati__SB_Name_Of_Driver__c as string) ?? null,
    fromPlace: (row.sugati__S_SB_From_Place_Location__c as string) ?? null,
    toPlace: (row.sugati__S_SB_To_Place_Location__c as string) ?? null,
    tripPax: ((row['sugati__SB_Opportunity__r'] as Record<string, unknown> | null)?.sugati__O_Pax__c as number) ?? null,
    tripReference: ((row['sugati__SB_Opportunity__r'] as Record<string, unknown> | null)?.sugati__O_Reference_Number__c as string) ?? null,
    bookingStatus: (row.sugati__SB_Booking_Status__c as string) ?? null,
    cancellationAmount: (row.sugati__SB_Cancellation_Amt__c as number) ?? null,
    depositPaidOn: (row.IWB_Deposit_Paid_On__c as string) ?? null,
    balancePaidOn: (row.IWB_Balance_Paid_On__c as string) ?? null,
    supplierId: (row.sugati__SB_Supplier__c as string) ?? null,
    supplierWebsite: supplier?.sugati__S_Website__c ?? null,
    libraryId: (row.sugati__SB_What_to_do__c as string) ?? null,
    libraryName: place?.Name ?? null,
    actualCost: (row.IWB_Actual_Cost__c as number) ?? null,
    actualCostCurrency: (row.IWB_Actual_Cost_Currency__c as string) ?? null,
    seats: (row.IWB_Seats__c as string) ?? null,
    cardUsed: (row.IWB_Card_Used__c as string) ?? null,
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

/**
 * Reassign several lines at once (a trip's open lines): Booking_Assignee__c only, the same
 * guards as assignBooking, one Salesforce call per 200 lines.
 */
export async function assignBookings(client: SalesforceClient, bookingIds: readonly string[], userId: string): Promise<void> {
  const fields = { Booking_Assignee__c: userId }
  assertNoPriceFields(fields)
  assertNoDueDateWrite(fields)
  if (bookingIds.length === 0) return
  await client.updateMany(SUPPLIER_BOOKING, bookingIds.map((id) => ({ id, fields })))
}

/**
 * A trip's open lines (the stages a booker's load counts), optionally only those one person
 * holds. Ids only, for reassigning.
 */
export async function openLinesOnTrip(client: SalesforceClient, tripId: string, fromUserId: string | null = null): Promise<string[]> {
  const rows = await client.soql<{ Id: string }>(
    `SELECT Id FROM ${SUPPLIER_BOOKING}
     WHERE sugati__SB_Opportunity__c = ${soqlString(tripId)}
       AND Booking_Stage__c IN (${OPEN_BOOKING_STAGES.map(soqlString).join(',')})
       AND sugati__SB_Booking_Status__c != 'Cancelled'
       ${fromUserId ? `AND Booking_Assignee__c = ${soqlString(fromUserId)}` : ''}`,
  )
  return rows.map((row) => row.Id)
}

/** Who lines can be reassigned to (active bookers + the fallback). Three small queries. */
export async function loadBookerOptions(client: SalesforceClient): Promise<BookerOption[]> {
  const team = await loadBookerPool(client)
  return bookerOptions(team.bookers, team.fallback)
}

async function loadBookerPool(client: SalesforceClient): Promise<{ bookers: BookerRow[]; fallback: BookerOption | null }> {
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
  const fallbackUser = fallbackSetting?.Value__c ? byUsername.get(fallbackSetting.Value__c.toLowerCase()) : undefined
  return {
    bookers: rows.map((row) => ({
      name: row.MasterLabel,
      userId: row.Username__c ? (byUsername.get(row.Username__c.toLowerCase())?.Id ?? null) : null,
      active: Boolean(row.Active__c),
      capacity: row.Capacity__c ?? 0,
    })),
    fallback: fallbackUser ? { userId: fallbackUser.Id, name: fallbackUser.Name } : null,
  }
}

export async function setBookingNote(
  client: SalesforceClient,
  bookingId: string,
  note: string,
): Promise<void> {
  await write(client, bookingId, { Booking_Note__c: note })
}

/**
 * Resume a paused booking at the main stage it paused from (field history), or Book if the
 * history has none. Completion checks still apply to the move. Returns the stage it went to.
 */
export async function resumeBooking(client: SalesforceClient, bookingId: string): Promise<string> {
  const [row] = await client.soql<{ Booking_Stage__c: string | null }>(
    `SELECT Booking_Stage__c FROM ${SUPPLIER_BOOKING} WHERE Id = ${soqlString(bookingId)}`,
  )
  if (!row || !isPause(row.Booking_Stage__c)) throw new RangeError('not paused')
  const to = (await loadPausedFrom(client, [bookingId]))[bookingId] ?? RESUME_FALLBACK
  await write(client, bookingId, { Booking_Stage__c: to })
  return to
}

/**
 * Move to Modify with what changed: the note (with its "Modify:" line) and the stage in one
 * save, so IWBBookingModify's Task for the trip owner quotes it.
 */
export async function startModify(client: SalesforceClient, bookingId: string, note: string): Promise<void> {
  await write(client, bookingId, { Booking_Stage__c: 'Modify', Booking_Note__c: note })
}

/**
 * Save the reference, ticket number and PNR. Blank clears a field. Lengths are Salesforce's
 * (100, 255, 30); the field limits are checked here so the booker gets a clear message.
 */
export async function setConfirmation(client: SalesforceClient, bookingId: string, edit: ConfirmationEdit): Promise<void> {
  const clean = (value: string, max: number) => {
    const text = value.trim()
    if (text.length > max) throw new RangeError(`too long (max ${max})`)
    return text || null
  }
  await write(client, bookingId, {
    sugati__SB_Reservation_Ref__c: clean(edit.reservationRef, 100),
    sugati__SB_Ticket_No__c: clean(edit.ticketNo, 255),
    sugati__SB_PNR__c: clean(edit.pnr, 30),
  })
}

/**
 * A tour's confirmed meeting point and guide WhatsApp / phone for this trip: the same two line
 * fields Build's "This tour" box writes (no new fields). Phone fields hold 40 characters.
 */
export async function setTourDetails(
  client: SalesforceClient,
  bookingId: string,
  change: { meetingPoint: string; contactPhone: string; guideName: string },
): Promise<void> {
  if (change.meetingPoint.trim().length > 255 || change.contactPhone.trim().length > 40 || change.guideName.trim().length > 120) throw new RangeError('too long')
  // The confirmed details show under "Your details" on the client itinerary, so the builder's
  // earlier "Meeting point … Guide …" sentences come out of the client text (team notes, Dec 15 2026).
  const confirmed = Boolean(change.meetingPoint.trim() || change.guideName.trim() || change.contactPhone.trim())
  let description: string | null = null
  if (confirmed) {
    const [row] = await client.soql<{ sugati__SB_Itinerary_Description__c: string | null }>(
      `SELECT sugati__SB_Itinerary_Description__c FROM ${SUPPLIER_BOOKING} WHERE Id = ${soqlString(bookingId)}`,
    )
    description = withoutContactSentences(row?.sugati__SB_Itinerary_Description__c ?? null)
  }
  await write(client, bookingId, {
    sugati__SB_Pickup_Point__c: change.meetingPoint.trim() || null,
    sugati__SB_Phone_No__c: change.contactPhone.trim() || null,
    IWB_Guide_Name__c: change.guideName.trim() || null,
    ...(description !== null ? { sugati__SB_Itinerary_Description__c: description } : {}),
  })
}

/**
 * A car service's pickup / meeting point, drop-off point, driver name and phone for this trip
 * (team notes, Dec 12 2026: "no meeting point details" on private transfers). Existing Sugati
 * fields: the pickup point and phone are the same ones a tour's meeting point uses.
 */
export async function setCarDetails(
  client: SalesforceClient,
  bookingId: string,
  change: { pickupPoint: string; dropOffPoint: string; driverName: string; contactPhone: string },
): Promise<void> {
  if (
    change.pickupPoint.trim().length > 255 ||
    change.dropOffPoint.trim().length > 255 ||
    change.driverName.trim().length > 255 ||
    change.contactPhone.trim().length > 40
  )
    throw new RangeError('too long')
  await write(client, bookingId, {
    sugati__SB_Pickup_Point__c: change.pickupPoint.trim() || null,
    sugati__SB_Drop_off_Point__c: change.dropOffPoint.trim() || null,
    sugati__SB_Name_Of_Driver__c: change.driverName.trim() || null,
    sugati__SB_Phone_No__c: change.contactPhone.trim() || null,
  })
}

/**
 * What the booker records after booking: train number, class, arrival or booked time, coach and
 * seats, card used, actual cost. Which of these a line takes comes from its type
 * (lib/after-booking.ts); fields for boxes the line doesn't show are never written.
 */
export async function setAfterBooking(
  client: SalesforceClient,
  bookingId: string,
  componentType: string | null,
  edit: AfterBookingEdit,
  line?: { serviceDate: string | null; toDate: string | null; departureDate: string | null },
): Promise<void> {
  await write(client, bookingId, toAfterBookingFields(componentType, edit, line))
}

/**
 * Cancel one line (spec section H): status Cancelled, the supplier cancellation amount, and the
 * note with its "Cancelled:" line, in one save; Salesforce (IWBBookingCancel) tasks the trip owner.
 */
export async function cancelBooking(client: SalesforceClient, bookingId: string, change: { amount: number | null; note: string }): Promise<void> {
  await write(client, bookingId, {
    sugati__SB_Booking_Status__c: 'Cancelled',
    sugati__SB_Cancellation_Amt__c: change.amount,
    Booking_Note__c: change.note,
  })
}

/**
 * Cancel every open line on a trip (not complete, not already cancelled), each note getting the
 * "Cancelled:" line. One call for the lines, one per 200 to save. Returns how many.
 */
export async function cancelTripLines(client: SalesforceClient, tripId: string, noteFor: (note: string | null) => string): Promise<number> {
  const rows = await client.soql<{ Id: string; Booking_Note__c: string | null }>(
    `SELECT Id, Booking_Note__c FROM ${SUPPLIER_BOOKING}
     WHERE sugati__SB_Opportunity__c = ${soqlString(tripId)}
       AND Booking_Stage__c != null AND Booking_Stage__c != 'Booking Complete'
       AND sugati__SB_Booking_Status__c != 'Cancelled'`,
  )
  if (rows.length === 0) return 0
  const records = rows.map((row) => ({ id: row.Id, fields: { sugati__SB_Booking_Status__c: 'Cancelled', Booking_Note__c: noteFor(row.Booking_Note__c) } }))
  for (const record of records) {
    assertNoPriceFields(record.fields)
    assertNoDueDateWrite(record.fields)
  }
  await client.updateMany(SUPPLIER_BOOKING, records)
  return rows.length
}

/** Record (a date) or clear (null) the supplier deposit or the final payment. */
export async function setSupplierPaid(client: SalesforceClient, bookingId: string, which: 'deposit' | 'balance', on: string | null): Promise<void> {
  if (on !== null && !/^\d{4}-\d{2}-\d{2}$/.test(on)) throw new RangeError('not a date')
  await write(client, bookingId, { [which === 'deposit' ? 'IWB_Deposit_Paid_On__c' : 'IWB_Balance_Paid_On__c']: on })
}

/**
 * The booker changes the current step's due date (Peter, Dec 11 2026). The one place the app
 * writes Booking_Action_By__c: every other write still goes through assertNoDueDateWrite. The
 * due-date flow recalculates on the next stage change, so the change lasts for this step only.
 */
export async function setBookingDueDate(client: SalesforceClient, bookingId: string, due: string): Promise<void> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) throw new RangeError('not a date')
  await client.update(SUPPLIER_BOOKING, bookingId, { Booking_Action_By__c: due })
}

/** The "Confirmed" tick: stamps when (now), or clears it. */
export async function setReservationConfirmed(client: SalesforceClient, bookingId: string, at: Date | null): Promise<void> {
  await write(client, bookingId, { sugati__SB_Reservation_Confirmed__c: at ? at.toISOString() : null })
}

/** The booking pool's load for the liaison view (lib/team-load.ts). Read-only. */
export async function loadTeamLoad(client: SalesforceClient): Promise<{
  bookers: BookerRow[]
  openByUser: Record<string, number>
  fallback: { name: string; open: number } | null
  options: BookerOption[]
  tripsByUser: OpenTripLoad[]
}> {
  const pool = await loadBookerPool(client)
  const counts = await client.soql<{ a: string; t: string; n: string | null; c: number }>(
    `SELECT Booking_Assignee__c a, sugati__SB_Opportunity__c t, sugati__SB_Opportunity__r.Name n, COUNT(Id) c
     FROM ${SUPPLIER_BOOKING}
     WHERE Booking_Assignee__c != null AND Booking_Stage__c IN (${OPEN_BOOKING_STAGES.map(soqlString).join(',')})
       AND sugati__SB_Booking_Status__c != 'Cancelled'
     GROUP BY Booking_Assignee__c, sugati__SB_Opportunity__c, sugati__SB_Opportunity__r.Name`,
  )
  const openByUser: Record<string, number> = {}
  for (const row of counts) openByUser[row.a] = (openByUser[row.a] ?? 0) + row.c
  const tripsByUser = counts
    .filter((row) => row.t)
    .map((row) => ({ userId: row.a, tripId: row.t, tripName: row.n ?? row.t, open: row.c }))
    .sort((a, b) => a.tripName.localeCompare(b.tripName))
  return {
    bookers: pool.bookers,
    openByUser,
    fallback: pool.fallback ? { name: pool.fallback.name, open: openByUser[pool.fallback.userId] ?? 0 } : null,
    options: bookerOptions(pool.bookers, pool.fallback),
    tripsByUser,
  }
}
