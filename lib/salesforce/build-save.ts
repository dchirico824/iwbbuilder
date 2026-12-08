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
import { SUPPLIER_BOOKING, ensureChoiceGroup, nextOptionNumber, nextOrder } from './stamping'

/** Objects that hold money. The Build tab never touches them. */
export const FORBIDDEN_OBJECTS = [
  'sugati__Supplier_Cost__c',
  'sugati__Individual_Booking_Detail__c',
  'sugati__Supplier_Cost_Payment__c',
  'sugati__Price_Breakdown__c',
] as const

/** Field prefixes that carry money or roll up to it. */
export const FORBIDDEN_FIELD_PREFIXES = [
  'sugati__SC_',
  'sugati__S_SC_',
  'sugati__S_SB_Total_',
  'sugati__SB_Total_Margin',
  'sugati__SB_Cost',
  'sugati__SB_Sell',
  'sugati__SB_Marked_Up_Cost',
  'sugati__SB_Option_Price',
  'sugati__S_SB_Selling_Price',
  'sugati__SB_Selling_Price',
] as const

export class PriceWriteAttemptedError extends Error {
  constructor(fields: string[]) {
    super(
      `Build tab tried to write pricing fields: ${fields.join(', ')}. Pricing stays in Sugati (decision #6); see docs/phase0-findings.md.`,
    )
    this.name = 'PriceWriteAttemptedError'
  }
}

/** Throws if a payload contains anything price-shaped. Called on every write. */
export function assertNoPriceFields(fields: Record<string, unknown>): void {
  const offenders = Object.keys(fields).filter((key) =>
    FORBIDDEN_FIELD_PREFIXES.some((prefix) => key.startsWith(prefix)),
  )
  if (offenders.length > 0) throw new PriceWriteAttemptedError(offenders)
}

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
