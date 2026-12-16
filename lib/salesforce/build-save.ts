/**
 * The Build tab's save layer. This is the ONLY module in the app permitted to write
 * Supplier Bookings.
 *
 * It deliberately cannot write prices. Decision #6 says pricing, invoices and Stripe stay
 * in Sugati and the app only writes lines — and phase 0 proved the point empirically: a
 * Supplier Cost inserted with SC_Cost__c = 1500 leaves every total at zero, because the
 * per-traveller Individual Booking Detail records that carry the real money are only created
 * by Sugati's own planner save path, which is not callable from outside the package.
 *
 * So writing a price here would not merely break a convention, it would silently produce a
 * line that looks priced and is worth nothing. FORBIDDEN_FIELD_PREFIXES below is enforced on
 * every payload, with a test to match.
 */

import { soqlString, type SalesforceClient } from './client'
import { assertNoPriceFields } from './guards'
import {
  SUPPLIER_BOOKING,
  SUPPLIER_BOOKING_CHOICE,
  ensureChoiceGroup,
  nextOptionNumber,
  nextOrder,
} from './stamping'
import type { StartLine } from './templates'
import { groupOptions, type PlannedLine } from '../build-layout'
import { checkWhen, dayForDate, toSalesforceTime, type LineWhen } from '../line-times'
import { NOTES_MAX, type NoteChange } from '../line-notes'
import { transportFields, type TransportChange } from '../line-transport'

export {
  FORBIDDEN_OBJECTS,
  FORBIDDEN_FIELD_PREFIXES,
  PriceWriteAttemptedError,
  assertNoPriceFields,
} from './guards'

export interface NewLine {
  tripId: string
  /** Supplier Booking record type id — Accommodation, Private Road Transfer, Recommendation… */
  recordTypeId: string
  day: number
  fromDate?: string
  toDate?: string
  /** Set for priced lines sourced from a Supplier. */
  supplierId?: string
  /** Set for lines sourced from an Activity (experiences, recommendations). */
  activityId?: string
  whereToGoId?: string
  rooms?: number
  vehicles?: number
  /** Flags the line for the Italian team before Contract Signed. */
  needsResearch?: boolean
  /**
   * The template's own wording, copied as-is. Sugati only generates a generic title on insert
   * ("Private Car Service"), and recommendations get none, so without these a template loses
   * the text that makes it worth starting from.
   */
  itineraryTitle?: string
  itineraryDescription?: string
  itineraryAtAGlance?: string
  bookingNote?: string
}

/** Booking_Note__c holds 255 characters (Peter, Dec 16 2026: a long AI note failed the whole build). */
export const BOOKING_NOTE_MAX = 255
export function fitNote(note: string): string {
  return note.length <= BOOKING_NOTE_MAX ? note : `${note.slice(0, BOOKING_NOTE_MAX - 1).trimEnd()}…`
}

export function lineToFields(line: NewLine, order: number): Record<string, unknown> {
  const fields: Record<string, unknown> = {
    RecordTypeId: line.recordTypeId,
    sugati__SB_Opportunity__c: line.tripId,
    sugati__SB_Day__c: line.day,
    sugati__SB_Order__c: order,
    sugati__SB_Show_in_Itinerary__c: true,
  }
  if (line.fromDate) fields.sugati__SB_From_Date__c = line.fromDate
  if (line.toDate) fields.sugati__SB_To_Date__c = line.toDate
  if (line.supplierId) fields.sugati__SB_Supplier__c = line.supplierId
  if (line.activityId) fields.sugati__SB_What_to_do__c = line.activityId
  if (line.whereToGoId) fields.sugati__SB_Where_to_go__c = line.whereToGoId
  if (line.rooms !== undefined) fields.sugati__SB_No_of_Rooms__c = line.rooms
  if (line.vehicles !== undefined) fields.sugati__SB_Total_Vehicle__c = line.vehicles
  if (line.needsResearch !== undefined) fields.Needs_Research__c = line.needsResearch
  if (line.itineraryTitle) fields.sugati__SB_Itinerary_Title__c = line.itineraryTitle
  if (line.itineraryDescription) fields.sugati__SB_Itinerary_Description__c = line.itineraryDescription
  if (line.itineraryAtAGlance) fields.sugati__SB_Itinerary_At_A_Glance__c = line.itineraryAtAGlance
  if (line.bookingNote) fields.Booking_Note__c = fitNote(line.bookingNote)
  return fields
}

/**
 * Create a line. Itinerary text, booking stage, due date and the task fields are all filled
 * in by Sugati's trigger and the IWB Flows — phase 0 confirmed they fire on API inserts — so
 * we deliberately do not set them here.
 */
export async function createLine(client: SalesforceClient, line: NewLine): Promise<string> {
  const order = await nextOrder(client, line.tripId)
  const fields = lineToFields(line, order)
  assertNoPriceFields(fields)
  return client.create(SUPPLIER_BOOKING, fields)
}

/**
 * "Add option": a second choice for the same slot. Costs are not copied — an option line
 * does not always need its own cost (Trip Builder decision #1), and we could not write one
 * meaningfully anyway.
 */
export async function addOption(
  client: SalesforceClient,
  baseLineId: string,
  option: Omit<NewLine, 'tripId' | 'day'> & { tripId: string; day: number },
): Promise<string> {
  const choiceId = await ensureChoiceGroup(client, baseLineId)
  const optionNumber = await nextOptionNumber(client, choiceId)
  // An alternative sits one above its slot's Order, so the client itinerary shows the included
  // option in the day (ALTERNATIVE_ORDER_OFFSET).
  const [base] = await client.soql<{ sugati__SB_Order__c: number | null }>(
    `SELECT sugati__SB_Order__c FROM ${SUPPLIER_BOOKING} WHERE Id = ${soqlString(baseLineId)}`,
  )
  const order = (base?.sugati__SB_Order__c ?? (await nextOrder(client, option.tripId))) + ALTERNATIVE_ORDER_OFFSET

  const fields = {
    ...lineToFields(option, order),
    sugati__S_SB_Supplier_Booking_Choice__c: choiceId,
    sugati__S_SB_Option_Number__c: optionNumber,
  }
  assertNoPriceFields(fields)
  return client.create(SUPPLIER_BOOKING, fields)
}

/**
 * The client itinerary shows, in the day, the option of a slot with the LOWEST Order, and options
 * that share an Order come out in no fixed order (tested on the Dec 10 test trip, Dec 11 2026:
 * with every option on one Order, Journey showed option 2 in the day on day 9, and a different
 * pick each time on day 2). So an alternative sits one above its slot's Order, and the included
 * option (the oldest line, which the Build tab and the trip total also treat as included) is the
 * one the client sees. Alternatives are nested under it, so their own Order places nothing.
 */
export const ALTERNATIVE_ORDER_OFFSET = 1

/**
 * The Order for each line of a row placed at `order`: the oldest line of each choice group (and
 * every line not in one) gets `order`, the other options `order + 1`.
 */
export function slotOrders(lines: ReadonlyArray<{ Id: string; choiceId?: string | null }>, order: number): Map<string, number> {
  const oldest = new Map<string, string>()
  for (const line of lines) {
    if (!line.choiceId) continue
    const current = oldest.get(line.choiceId)
    if (!current || compareIds(line.Id, current) < 0) oldest.set(line.choiceId, line.Id)
  }
  return new Map(
    lines.map((line) => [line.Id, line.choiceId && oldest.get(line.choiceId) !== line.Id ? order + ALTERNATIVE_ORDER_OFFSET : order]),
  )
}

const compareIds = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/** Lines per insert call: Sugati's trigger and the IWB Flows run per batch, so keep it modest. */
const BATCH = 200

/**
 * Start step: write a laid-out template onto an empty trip, in bulk.
 *
 * One line at a time would be ~2 API calls per line (300+ for a big template), past what one
 * request may make. So Order is stamped here from one `nextOrder` read, the lines go in with
 * sObject Collections, and option groups are written in two passes: every included option
 * (the oldest template line in its group) first, the alternatives after — creation order is
 * what makes a line the included one, and it cannot be changed later (spec, Dec 9 2026).
 * Alternatives sit one above their slot's Order (ALTERNATIVE_ORDER_OFFSET). Prices are never copied.
 */
export async function createPlannedLines(
  client: SalesforceClient,
  tripId: string,
  planned: readonly PlannedLine<StartLine>[],
): Promise<number> {
  if (planned.length === 0) return 0
  const base = await nextOrder(client, tripId)
  const { groups } = groupOptions(planned)

  const groupOf = new Map<string, number>()
  const alternativeOf = new Map<string, { group: number; optionNumber: number }>()
  groups.forEach((group, index) => {
    groupOf.set(group.included.line.id, index)
    group.alternatives.forEach((alt, position) =>
      alternativeOf.set(alt.line.id, { group: index, optionNumber: position + 2 }),
    )
  })

  const choiceIds =
    groups.length > 0 ? await client.createMany(SUPPLIER_BOOKING_CHOICE, groups.map(() => ({}))) : []

  const toFields = (item: PlannedLine<StartLine>, order: number): Record<string, unknown> =>
    lineToFields(
      {
        tripId,
        recordTypeId: item.line.recordTypeId,
        day: item.day,
        fromDate: item.fromDate ?? undefined,
        toDate: item.toDate ?? undefined,
        supplierId: item.line.supplierId ?? undefined,
        activityId: item.line.activityId ?? undefined,
        whereToGoId: item.line.whereToGoId ?? undefined,
        itineraryTitle: item.line.itineraryTitle ?? undefined,
        itineraryDescription: item.line.itineraryDescription ?? undefined,
        itineraryAtAGlance: item.line.itineraryAtAGlance ?? undefined,
        bookingNote: item.line.bookingNote ?? undefined,
      },
      order,
    )

  const orderOfSlot = new Map<number, number>() // group index -> Order of its included line
  const firstPass: Array<Record<string, unknown>> = []
  const secondPass: Array<Record<string, unknown>> = []
  let next = base

  for (const item of planned) {
    if (alternativeOf.has(item.line.id)) continue
    const fields = toFields(item, next)
    const group = groupOf.get(item.line.id)
    if (group !== undefined) {
      fields.sugati__S_SB_Supplier_Booking_Choice__c = choiceIds[group]
      fields.sugati__S_SB_Option_Number__c = 1
      orderOfSlot.set(group, next)
    }
    next += 1
    firstPass.push(fields)
  }
  for (const item of planned) {
    const alternative = alternativeOf.get(item.line.id)
    if (!alternative) continue
    const slot = orderOfSlot.get(alternative.group)
    const fields = toFields(item, slot !== undefined ? slot + ALTERNATIVE_ORDER_OFFSET : next++)
    fields.sugati__S_SB_Supplier_Booking_Choice__c = choiceIds[alternative.group]
    fields.sugati__S_SB_Option_Number__c = alternative.optionNumber
    secondPass.push(fields)
  }

  // All or nothing: each call is allOrNone, and if any later call fails the lines this run
  // already created (and its choice groups) are deleted, so a trip is never left half-built
  // (Dec 9 2026: a build stopped after Day 1 and left the trip unable to start again).
  const createdIds: string[] = []
  try {
    for (const records of [firstPass, secondPass]) {
      for (let start = 0; start < records.length; start += BATCH) {
        const batch = records.slice(start, start + BATCH)
        batch.forEach(assertNoPriceFields)
        createdIds.push(...(await client.createMany(SUPPLIER_BOOKING, batch)))
      }
    }
  } catch (error) {
    const undo = [...createdIds, ...choiceIds]
    if (undo.length > 0) {
      try {
        await client.deleteMany(undo)
      } catch (cleanup) {
        throw new BuildFailedError(error, createdIds.length, cleanup)
      }
    }
    throw new BuildFailedError(error, 0)
  }
  return createdIds.length
}

/** A Start-step build that failed; `leftBehind` > 0 only if the clean-up failed too. */
export class BuildFailedError extends Error {
  constructor(
    readonly cause: unknown,
    readonly leftBehind: number,
    readonly cleanupError?: unknown,
  ) {
    const reason = cause instanceof Error ? cause.message : String(cause)
    super(
      leftBehind > 0
        ? `${reason} — and ${leftBehind} lines could not be removed again`
        : `${reason} — nothing was created`,
    )
    this.name = 'BuildFailedError'
  }
}

/** Write one field set to many lines in bulk: one call per 200 lines, never one per line. */
/**
 * Internal notes (sugati__SB_Notes__c), one per line as in Sugati's planner: only the lines whose
 * note changed, in one bulk update. Staff only; the client never sees them.
 */
export async function setLinesNotes(client: SalesforceClient, tripId: string, changes: readonly NoteChange[]): Promise<number> {
  if (changes.length === 0) return 0
  for (const change of changes) {
    if ((change.notes ?? '').length > NOTES_MAX) throw new Error('Note is too long')
  }
  const rows = await ownedLines(client, tripId, changes.map((change) => change.lineId))
  const owned = new Set(rows.map((row) => row.Id))
  await updateLines(
    client,
    changes.filter((change) => owned.has(change.lineId)).map((change) => ({ id: change.lineId, fields: { sugati__SB_Notes__c: change.notes } })),
  )
  return changes.length
}

/**
 * A transport row's details (From/To, carrier, flight no., check-in, terminals, booking ref) on
 * every line of the row, like its When: a slot's options share the journey. One bulk update.
 */
export async function setLinesTransport(
  client: SalesforceClient,
  tripId: string,
  lineIds: readonly string[],
  change: TransportChange,
): Promise<number> {
  const fields = transportFields(change)
  if (Object.keys(fields).length === 0) return 0
  const rows = await ownedLines(client, tripId, lineIds)
  await updateLines(client, rows.map((row) => ({ id: row.Id, fields: { ...fields } })))
  return rows.length
}

async function updateLines(client: SalesforceClient, updates: ReadonlyArray<{ id: string; fields: Record<string, unknown> }>) {
  updates.forEach((update) => assertNoPriceFields(update.fields))
  if (updates.length > 0) await client.updateMany(SUPPLIER_BOOKING, updates)
}

/** Flag or unflag a line for pre-signing research (spec-tasks.md section B). */
export async function setResearchFlag(
  client: SalesforceClient,
  lineId: string,
  needsResearch: boolean,
): Promise<void> {
  await client.update(SUPPLIER_BOOKING, lineId, { Needs_Research__c: needsResearch })
}

/**
 * Reorder lines within a day. Takes line ids in their new order and renumbers them from the
 * day's current lowest Order, so the day's lines keep their place relative to the rest of the
 * trip's trip-wide counter.
 *
 * TODO(phase-0 planner half): if the planner turns out to renumber the whole trip on reorder
 * rather than just the day, this follows it. See stamping.ts.
 */
export async function reorderDay(
  client: SalesforceClient,
  tripId: string,
  orderedLineIds: readonly string[],
): Promise<void> {
  if (orderedLineIds.length === 0) return

  const rows = await client.soql<{ Id: string; sugati__SB_Order__c: number | null }>(
    `SELECT Id, sugati__SB_Order__c FROM ${SUPPLIER_BOOKING}
     WHERE Id IN (${orderedLineIds.map(soqlString).join(',')})`,
  )
  const existing = rows
    .map((row) => row.sugati__SB_Order__c)
    .filter((order): order is number => order !== null)
  const base = existing.length > 0 ? Math.min(...existing) : await nextOrder(client, tripId)

  await updateLines(
    client,
    orderedLineIds.map((id, index) => ({ id, fields: { sugati__SB_Order__c: base + index } })),
  )
}

// ---------------------------------------------------------------------------------------
// Step 2: editing lines from the day view. Every function checks that the lines it touches
// belong to the trip it was given, so a forged line Id cannot reach another trip.
// ---------------------------------------------------------------------------------------

interface OwnedLine {
  Id: string
  sugati__SB_Order__c: number | null
  sugati__S_SB_Supplier_Booking_Choice__c?: string | null
  sugati__SB_Day__c: number | null
  sugati__SB_From_Date__c: string | null
  sugati__SB_To_Date__c: string | null
}

async function ownedLines(client: SalesforceClient, tripId: string, lineIds: readonly string[]): Promise<OwnedLine[]> {
  if (lineIds.length === 0) return []
  const rows = await client.soql<OwnedLine>(
    `SELECT Id, sugati__SB_Order__c, sugati__S_SB_Supplier_Booking_Choice__c, sugati__SB_Day__c, sugati__SB_From_Date__c, sugati__SB_To_Date__c FROM ${SUPPLIER_BOOKING}
     WHERE sugati__SB_Opportunity__c = ${soqlString(tripId)} AND Id IN (${lineIds.map(soqlString).join(',')})`,
  )
  if (rows.length !== new Set(lineIds).size) throw new Error('Some lines are not on this trip')
  return rows
}

/** Remove lines (a row's Sugati lines). They go to the Salesforce recycle bin. */
export async function removeLines(client: SalesforceClient, tripId: string, lineIds: readonly string[]): Promise<number> {
  const rows = await ownedLines(client, tripId, lineIds)
  await client.deleteMany(rows.map((row) => row.Id))
  return rows.length
}

function shiftDate(isoDate: string | null, days: number): string | null {
  if (!isoDate) return null
  const date = new Date(`${isoDate}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

/**
 * Move lines to another day (any city, decision 13). Dates shift by the same number of days,
 * and the lines go to the end of their new day as one slot (alternatives one above, slotOrders).
 */
export async function moveLines(
  client: SalesforceClient,
  tripId: string,
  lineIds: readonly string[],
  toDay: number,
): Promise<void> {
  const rows = await ownedLines(client, tripId, lineIds)
  const order = await nextOrder(client, tripId)
  const orders = slotOrders(rows.map((row) => ({ Id: row.Id, choiceId: row.sugati__S_SB_Supplier_Booking_Choice__c })), order)
  await updateLines(
    client,
    rows.map((row) => {
      const delta = toDay - (row.sugati__SB_Day__c ?? toDay)
      const fields: Record<string, unknown> = { sugati__SB_Day__c: toDay, sugati__SB_Order__c: orders.get(row.Id) ?? order }
      const from = shiftDate(row.sugati__SB_From_Date__c, delta)
      const to = shiftDate(row.sugati__SB_To_Date__c, delta)
      if (from) fields.sugati__SB_From_Date__c = from
      if (to) fields.sugati__SB_To_Date__c = to
      return { id: row.Id, fields }
    }),
  )
}

/** Point a line at a real place: a TBD line being resolved ("Include"). Prices untouched. */
export async function setLinePlace(
  client: SalesforceClient,
  tripId: string,
  lineId: string,
  place: { supplierId?: string | null; activityId?: string | null; title: string; description?: string | null },
): Promise<void> {
  await ownedLines(client, tripId, [lineId])
  const fields: Record<string, unknown> = { sugati__SB_Itinerary_Title__c: place.title }
  // The place's library text, when it has one (a hotel's links and highlights).
  if (place.description) fields.sugati__SB_Itinerary_Description__c = place.description
  if (place.supplierId !== undefined) fields.sugati__SB_Supplier__c = place.supplierId
  if (place.activityId !== undefined) fields.sugati__SB_What_to_do__c = place.activityId
  assertNoPriceFields(fields)
  await client.update(SUPPLIER_BOOKING, lineId, fields)
}

/** Edit a line's client text, booking note or research flag. */
export async function updateLineText(
  client: SalesforceClient,
  tripId: string,
  lineId: string,
  change: { title?: string; description?: string; bookingNote?: string; needsResearch?: boolean; fromTime?: string },
): Promise<void> {
  await ownedLines(client, tripId, [lineId])
  const fields: Record<string, unknown> = {}
  if (change.fromTime !== undefined) {
    // Sugati keeps the time twice: a Time field and a text "HH:MM" one (both filled on real lines).
    const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(change.fromTime) ? change.fromTime : null
    if (change.fromTime && !time) throw new Error(`Not a time: ${change.fromTime}`)
    fields.sugati__S_SB_From_Time__c = time ? `${time}:00.000Z` : null
    fields.sugati__SB_From_Time__c = time
  }
  if (change.title !== undefined) fields.sugati__SB_Itinerary_Title__c = change.title
  if (change.description !== undefined) fields.sugati__SB_Itinerary_Description__c = change.description
  if (change.bookingNote !== undefined) fields.Booking_Note__c = change.bookingNote.slice(0, BOOKING_NOTE_MAX)
  if (change.needsResearch !== undefined) fields.Needs_Research__c = change.needsResearch
  if (Object.keys(fields).length === 0) return
  assertNoPriceFields(fields)
  await client.update(SUPPLIER_BOOKING, lineId, fields)
}

/**
 * Tick and untick a recommendation's places for one day. Places already on the day stay as they
 * are; new ones are added; unticked ones are removed. Then the slot's places become ONE slot
 * with options, as Sugati's own options are (Peter and Derek, Dec 10 2026): the oldest line is
 * option 1 — the one the client itinerary shows in the day — and the rest are options 2..n, in
 * the order they were picked. Before, every pick was its own line and
 * the itinerary listed seven aperitivo bars one after another. Returns how many lines were added
 * and removed.
 */
export async function setPlaces(
  client: SalesforceClient,
  slot: { tripId: string; day: number; recordTypeId: string; whereToGoId?: string; fromDate?: string },
  existing: ReadonlyArray<{ lineId: string; activityId: string | null }>,
  wanted: ReadonlyArray<{ activityId: string; name: string; description?: string | null }>,
): Promise<{ added: number; removed: number }> {
  const wantedIds = new Set(wanted.map((place) => place.activityId))
  const have = new Set(existing.map((line) => line.activityId).filter(Boolean) as string[])
  const toRemove = existing.filter((line) => line.activityId && !wantedIds.has(line.activityId)).map((l) => l.lineId)
  const kept = existing.filter((line) => line.activityId && wantedIds.has(line.activityId)).map((l) => l.lineId)
  const toAdd = wanted.filter((place) => !have.has(place.activityId))

  if (toRemove.length > 0) await removeLines(client, slot.tripId, toRemove)
  let created: string[] = []
  if (toAdd.length > 0) {
    const base = await nextOrder(client, slot.tripId)
    const records = toAdd.map((place, index) => {
      const fields = lineToFields(
        {
          tripId: slot.tripId,
          recordTypeId: slot.recordTypeId,
          day: slot.day,
          fromDate: slot.fromDate,
          toDate: slot.fromDate,
          activityId: place.activityId,
          whereToGoId: slot.whereToGoId,
          itineraryTitle: place.name,
          itineraryDescription: place.description ?? undefined,
        },
        base + index,
      )
      assertNoPriceFields(fields)
      return fields
    })
    created = await client.createMany(SUPPLIER_BOOKING, records)
  }
  if (toAdd.length > 0 || toRemove.length > 0) await groupAsOptions(client, slot.tripId, [...kept, ...created])
  return { added: toAdd.length, removed: toRemove.length }
}

/**
 * Make these lines one slot with options: one Supplier Booking Choice, option 1 the oldest line
 * (creation order decides the included option, docs/spec-trip-builder.md), the rest 2..n by
 * creation, one above option 1's Order so the client itinerary shows option 1 in the day
 * (ALTERNATIVE_ORDER_OFFSET). Only lines whose fields change are written. A single line is left
 * as it is. Returns how many lines were written.
 */
export async function groupAsOptions(client: SalesforceClient, tripId: string, lineIds: readonly string[]): Promise<number> {
  if (lineIds.length < 2) return 0
  const rows = await client.soql<{
    Id: string
    sugati__SB_Order__c: number | null
    sugati__S_SB_Supplier_Booking_Choice__c: string | null
    sugati__S_SB_Option_Number__c: number | null
  }>(
    `SELECT Id, sugati__SB_Order__c, sugati__S_SB_Supplier_Booking_Choice__c, sugati__S_SB_Option_Number__c FROM ${SUPPLIER_BOOKING}
     WHERE sugati__SB_Opportunity__c = ${soqlString(tripId)} AND Id IN (${lineIds.map(soqlString).join(',')})`,
  )
  if (rows.length !== new Set(lineIds).size) throw new Error('Some lines are not on this trip')
  const sorted = [...rows].sort((a, b) => compareIds(a.Id, b.Id))
  const included = sorted[0]
  const choiceId =
    included.sugati__S_SB_Supplier_Booking_Choice__c ??
    sorted.find((row) => row.sugati__S_SB_Supplier_Booking_Choice__c)?.sugati__S_SB_Supplier_Booking_Choice__c ??
    (await client.create(SUPPLIER_BOOKING_CHOICE, {}))
  const order = included.sugati__SB_Order__c ?? (await nextOrder(client, tripId))
  const changes = sorted
    .map((row, index) => {
      const fields: Record<string, unknown> = {}
      if (row.sugati__S_SB_Supplier_Booking_Choice__c !== choiceId) fields.sugati__S_SB_Supplier_Booking_Choice__c = choiceId
      if (row.sugati__S_SB_Option_Number__c !== index + 1) fields.sugati__S_SB_Option_Number__c = index + 1
      const wanted = index === 0 ? order : order + ALTERNATIVE_ORDER_OFFSET
      if (row.sugati__SB_Order__c !== wanted) fields.sugati__SB_Order__c = wanted
      return { id: row.Id, fields }
    })
    .filter((change) => Object.keys(change.fields).length > 0)
  await updateLines(client, changes)
  return changes.length
}

/**
 * Library text (lib/itinerary-text.ts) on many lines at once: only the lines given, each checked
 * to be on the trip, one bulk update. Never a price.
 */
export async function setLinesDescription(
  client: SalesforceClient,
  tripId: string,
  changes: ReadonlyArray<{ lineId: string; description: string }>,
): Promise<number> {
  if (changes.length === 0) return 0
  await ownedLines(client, tripId, changes.map((change) => change.lineId))
  await updateLines(
    client,
    changes.map((change) => ({ id: change.lineId, fields: { sugati__SB_Itinerary_Description__c: change.description } })),
  )
  return changes.length
}

/**
 * Reorder a day's rows (Move up / Move down). Each row gets one Order (its alternatives one
 * above, slotOrders), so the options of a slot stay together; rows are renumbered from the day's
 * lowest Order.
 */
export async function reorderRows(
  client: SalesforceClient,
  tripId: string,
  rows: ReadonlyArray<readonly string[]>,
): Promise<void> {
  const all = rows.flat()
  if (all.length === 0) return
  const current = await ownedLines(client, tripId, all)
  const orders = current.map((r) => r.sugati__SB_Order__c).filter((o): o is number => o !== null)
  const base = orders.length > 0 ? Math.min(...orders) : await nextOrder(client, tripId)
  // Only lines whose Order changes are written: fewer records through Sugati's triggers,
  // so a drag saves faster.
  const now = new Map(current.map((r) => [r.Id, r.sugati__SB_Order__c]))
  const choiceOf = new Map(current.map((r) => [r.Id, r.sugati__S_SB_Supplier_Booking_Choice__c ?? null]))
  const changes = rows.flatMap((lineIds, index) => {
    const orders = slotOrders(lineIds.map((id) => ({ Id: id, choiceId: choiceOf.get(id) })), base + index)
    return lineIds
      .filter((id) => now.get(id) !== orders.get(id))
      .map((id) => ({ id, fields: { sugati__SB_Order__c: orders.get(id) } }))
  })
  if (changes.length > 0) await updateLines(client, changes)
}

/** Set the From time on many lines at once (a dragged timed row), one call per 200 lines. */
export async function setLinesTime(client: SalesforceClient, tripId: string, lineIds: readonly string[], time: string): Promise<void> {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error(`Not a time: ${time}`)
  const rows = await ownedLines(client, tripId, lineIds)
  await updateLines(
    client,
    rows.map((row) => ({ id: row.Id, fields: { sugati__S_SB_From_Time__c: `${time}:00.000Z`, sugati__SB_From_Time__c: time } })),
  )
}

/**
 * Set a row's From/To date and time (the Trip Planning screen's "when"). Applies to every
 * line of the row — a slot's options share it. The line's Day follows its From Date when the
 * trip has a departure date, so Day and date never disagree (decision #12 orders a day by
 * From date/time). One ownership read and one bulk update, whatever the number of lines.
 */
export async function setLinesWhen(
  client: SalesforceClient,
  tripId: string,
  lineIds: readonly string[],
  when: LineWhen,
  departureDate: string | null,
): Promise<{ day: number | null }> {
  const problem = checkWhen(when)
  if (problem) throw new Error(`Invalid date/time: ${problem}`)
  const rows = await ownedLines(client, tripId, lineIds)
  const day = dayForDate(departureDate, when.fromDate)
  const fields: Record<string, unknown> = {
    sugati__SB_From_Date__c: when.fromDate,
    sugati__SB_To_Date__c: when.toDate,
    sugati__S_SB_From_Time__c: toSalesforceTime(when.fromTime),
    sugati__S_SB_To_Time__c: toSalesforceTime(when.toTime),
    // Sugati also keeps the times as "HH:mm" text; keep the two in step.
    sugati__SB_From_Time__c: when.fromTime,
    sugati__SB_To_Time__c: when.toTime,
  }
  if (day !== null && day >= 1) fields.sugati__SB_Day__c = day
  await updateLines(client, rows.map((row) => ({ id: row.Id, fields: { ...fields } })))
  return { day: day !== null && day >= 1 ? day : null }
}
/**
 * A stay's room type (meeting notes, Dec 10): the text on the line (sugati__SB_Room_Type__c) and,
 * when it is one of the hotel's Sugati room types, the link to it (sugati__SB_Selected_Room_Type__c).
 */
export async function setLineRoomType(
  client: SalesforceClient,
  tripId: string,
  lineId: string,
  roomType: string,
  roomTypeId: string | null,
): Promise<void> {
  await ownedLines(client, tripId, [lineId])
  await client.update(SUPPLIER_BOOKING, lineId, {
    sugati__SB_Room_Type__c: roomType.trim().slice(0, 255) || null,
    sugati__SB_Selected_Room_Type__c: roomTypeId,
  })
}
/** A tour's meeting / pickup point and contact phone for this trip (meeting notes, Dec 10). */
/**
 * A line's At a glance text (Peter's Dec 11 review). IWBItineraryGlance (Apex) writes it for app
 * lines and stops managing a line once someone writes their own text; a blank text hands it back
 * to the Apex, which fills it again on this save.
 */
export async function setLineAtAGlance(client: SalesforceClient, tripId: string, lineId: string, text: string): Promise<void> {
  await ownedLines(client, tripId, [lineId])
  // One paragraph per line, as the At a glance text Salesforce writes ("Hotel" / "Stay: …" / "Room type: …").
  const paragraphs = text.split(/\n+/).map((part) => part.replace(/\s+/g, ' ').trim()).filter(Boolean)
  await client.update(SUPPLIER_BOOKING, lineId, {
    sugati__SB_Itinerary_At_A_Glance__c: paragraphs.length > 0 ? paragraphs.map((part) => `<p>${escapeHtml(part)}</p>`).join('') : null,
  })
}

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export async function setLineTourContact(
  client: SalesforceClient,
  tripId: string,
  lineId: string,
  change: { pickupPoint: string; contactPhone: string; guideName?: string },
): Promise<void> {
  await ownedLines(client, tripId, [lineId])
  await client.update(SUPPLIER_BOOKING, lineId, {
    sugati__SB_Pickup_Point__c: change.pickupPoint.trim().slice(0, 255) || null,
    sugati__SB_Phone_No__c: change.contactPhone.trim().slice(0, 40) || null,
    ...(change.guideName !== undefined ? { IWB_Guide_Name__c: change.guideName.trim().slice(0, 120) || null } : {}),
  })
}
/**
 * A day's title (lib/day-view.ts, DAY_TITLE_RECORD_TYPE): the day's one "Day Summary" line, its
 * Itinerary Title. Creates it first in the day (Order one below the day's lowest), updates it, or
 * removes it when the title is cleared. Hidden from the itinerary's At a glance list, where the
 * title would repeat. Never priced, and not a bookable record type (IWBBookingWork.BOOKABLE).
 */
export async function setDayTitle(
  client: SalesforceClient,
  tripId: string,
  day: number,
  title: string,
  where: { recordTypeId: string; fromDate?: string | null; whereToGoId?: string | null },
): Promise<string | null> {
  if (!Number.isInteger(day) || day < 1 || day > 60) throw new Error('invalid day')
  const text = title.replace(/\s+/g, ' ').trim().slice(0, 255)
  const rows = await client.soql<{ Id: string; RecordTypeId: string; sugati__SB_Order__c: number | null }>(
    `SELECT Id, RecordTypeId, sugati__SB_Order__c FROM ${SUPPLIER_BOOKING}
     WHERE sugati__SB_Opportunity__c = ${soqlString(tripId)} AND sugati__SB_Day__c = ${day}`,
  )
  const own = rows.filter((row) => row.RecordTypeId.slice(0, 15) === where.recordTypeId.slice(0, 15))
  const others = rows.filter((row) => !own.includes(row))
  if (!text) {
    if (own.length > 0) await client.deleteMany(own.map((row) => row.Id))
    return null
  }
  if (own.length > 0) {
    const [keep, ...extra] = own
    await client.update(SUPPLIER_BOOKING, keep.Id, { sugati__SB_Itinerary_Title__c: text })
    if (extra.length > 0) await client.deleteMany(extra.map((row) => row.Id))
    return keep.Id
  }
  const orders = others.map((row) => row.sugati__SB_Order__c).filter((order): order is number => order !== null)
  const order = (orders.length > 0 ? Math.min(...orders) : await nextOrder(client, tripId)) - 1
  const fields = {
    ...lineToFields(
      {
        tripId,
        recordTypeId: where.recordTypeId,
        day,
        fromDate: where.fromDate ?? undefined,
        toDate: where.fromDate ?? undefined,
        whereToGoId: where.whereToGoId ?? undefined,
        itineraryTitle: text,
      },
      order,
    ),
    sugati__SB_Hide_In_Itinerary_At_A_Glance__c: true,
  }
  assertNoPriceFields(fields)
  return client.create(SUPPLIER_BOOKING, fields)
}
