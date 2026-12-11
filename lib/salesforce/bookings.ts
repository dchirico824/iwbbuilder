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

export const SUPPLIER_BOOKING = 'sugati__Supplier_Booking__c'

export { BOOKING_STAGES } from './booking-types'
export type { BookingStage, BookingSummary, BookingDetail, ConfirmationEdit } from './booking-types'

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
     ORDER BY Booking_Action_By__c NULLS LAST, sugati__SB_From_Date__c NULLS LAST`,
  )
  return withPausedFrom(client, rows.map(toSummary))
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
            Final_Details_Draft__c, sugati__SB_To_Date__c, Booking_Assignee__c,
            sugati__SB_Where_to_go__r.Name, RecordType.Name,
            sugati__SB_Reservation_Ref__c, sugati__SB_Reservation_Confirmed__c,
            sugati__SB_Ticket_No__c, sugati__SB_PNR__c, sugati__SB_Supplier_Voucher__c,
            sugati__S_SB_Service_Description__c, sugati__SB_Notes__c,
            sugati__SB_Supplier__r.sugati__S_Email__c, sugati__SB_Supplier__r.sugati__S_Phone__c,
            sugati__SB_Supplier__r.sugati__S_Mobile__c`

export async function getBookingDetail(
  client: SalesforceClient,
  bookingId: string,
): Promise<BookingDetail | null> {
  return (await getBookingDetails(client, [bookingId]))[0] ?? null
}

/**
 * Many drawers at once in a fixed number of queries (the lines, their Book by rules, and the
 * pause history when one is paused), whatever the number of lines. My Work pre-loads its first
 * drawers this way: one query per drawer went past Cloudflare's 50 subrequests per request once a
 * booker had 25+ lines (Dec 11 2026, "Application error" on My tasks).
 */
export async function getBookingDetails(client: SalesforceClient, bookingIds: readonly string[]): Promise<BookingDetail[]> {
  const ids = [...new Set(bookingIds)]
  if (ids.length === 0) return []
  const rows: Array<Record<string, unknown>> = []
  for (let start = 0; start < ids.length; start += 200) {
    rows.push(
      ...(await client.soql<Record<string, unknown>>(
        `SELECT ${DETAIL_FIELDS}
     FROM ${SUPPLIER_BOOKING}
     WHERE Id IN (${ids.slice(start, start + 200).map(soqlString).join(',')})`,
      )),
    )
  }
  const recordTypeOf = (row: Record<string, unknown>) => (row['RecordType'] as { Name?: string } | null)?.Name ?? null
  const paused = rows.filter((row) => isPause((row.Booking_Stage__c as string) ?? null)).map((row) => row.Id as string)
  const recordTypes = [...new Set(rows.map(recordTypeOf).filter((name): name is string => Boolean(name)))]
  const [pausedFrom, rules] = await Promise.all([
    loadPausedFrom(client, paused),
    // The Book by rule behind the due date (IWB_Book_By_Rule__mdt), shown read-only in the drawer.
    recordTypes.length > 0
      ? client.soql<{ Component_Type__c: string; Rule_Label__c: string | null }>(
          `SELECT Component_Type__c, Rule_Label__c FROM IWB_Book_By_Rule__mdt WHERE Component_Type__c IN (${recordTypes.map(soqlString).join(',')})`,
        )
      : Promise.resolve([]),
  ])
  const ruleOf = new Map<string, string | null>()
  for (const rule of rules) if (!ruleOf.has(rule.Component_Type__c)) ruleOf.set(rule.Component_Type__c, rule.Rule_Label__c)
  const byId = new Map(rows.map((row) => [row.Id as string, row]))
  return bookingIds
    .map((id) => byId.get(id) ?? [...byId.values()].find((row) => (row.Id as string).slice(0, 15) === id.slice(0, 15)))
    .filter((row): row is Record<string, unknown> => Boolean(row))
    .map((row) => toDetail(row, pausedFrom[row.Id as string] ?? null, ruleOf.get(recordTypeOf(row) ?? '') ?? null))
}

function toDetail(row: Record<string, unknown>, pausedFrom: string | null, bookByRule: string | null): BookingDetail {
  const recordType = (row['RecordType'] as { Name?: string } | null)?.Name ?? null
  const whereToGo = row['sugati__SB_Where_to_go__r'] as { Name?: string } | null
  const supplier = row['sugati__SB_Supplier__r'] as Record<string, string | null> | null
  return {
    ...toSummary(row),
    pausedFrom: isPause((row.Booking_Stage__c as string) ?? null) ? pausedFrom : null,
    note: (row.Booking_Note__c as string) ?? null,
    supplierContact: (row.Supplier_Contact_Details__c as string) ?? null,
    finalDetails: (row.Final_Details_Draft__c as string) ?? null,
    toDate: (row.sugati__SB_To_Date__c as string) ?? null,
    assigneeId: (row.Booking_Assignee__c as string) ?? null,
    whereToGoName: whereToGo?.Name ?? null,
    bookByRule,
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
