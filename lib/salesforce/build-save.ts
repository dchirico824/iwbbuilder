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

function lineToFields(line: NewLine, order: number): Record<string, unknown> {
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
  if (line.bookingNote) fields.Booking_Note__c = line.bookingNote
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
  const order = await nextOrder(client, option.tripId)

  const fields = {
    ...lineToFields(option, order),
    sugati__S_SB_Supplier_Booking_Choice__c: choiceId,
    sugati__S_SB_Option_Number__c: optionNumber,
  }
  assertNoPriceFields(fields)
  return client.create(SUPPLIER_BOOKING, fields)
}

/** Lines per insert call: Sugati's trigger and the IWB Flows run per batch, so keep it modest. */
const BATCH = 100

/**
 * Start step: write a laid-out template onto an empty trip, in bulk.
 *
 * One line at a time would be ~2 API calls per line (300+ for a big template), past what one
 * request may make. So Order is stamped here from one `nextOrder` read, the lines go in with
 * sObject Collections, and option groups are written in two passes: every included option
 * (the oldest template line in its group) first, the alternatives after — creation order is
 * what makes a line the included one, and it cannot be changed later (spec, Dec 9 2026).
 * Alternatives share their slot's Order, as the planner's do. Prices are never copied.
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
    const fields = toFields(item, orderOfSlot.get(alternative.group) ?? next++)
    fields.sugati__S_SB_Supplier_Booking_Choice__c = choiceIds[alternative.group]
    fields.sugati__S_SB_Option_Number__c = alternative.optionNumber
    secondPass.push(fields)
  }

  let created = 0
  for (const records of [firstPass, secondPass]) {
    for (let start = 0; start < records.length; start += BATCH) {
      const batch = records.slice(start, start + BATCH)
      batch.forEach(assertNoPriceFields)
      created += (await client.createMany(SUPPLIER_BOOKING, batch)).length
    }
  }
  return created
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

  // Sequential rather than parallel: these are writes to one trip and ordering matters more
  // than latency here.
  for (const [index, lineId] of orderedLineIds.entries()) {
    const fields = { sugati__SB_Order__c: base + index }
    assertNoPriceFields(fields)
    await client.update(SUPPLIER_BOOKING, lineId, fields)
  }
}
