/**
 * Reads and writes the trip's journey summary (lib/trip-summary.ts) on its digital itinerary
 * settings (sugati_journey__Itinerary_Configuration__c). The app never creates that record: the
 * site does, the first time the itinerary link is opened (docs/workflow.md).
 */

import { soqlString, type SalesforceClient } from './client'
import { loadPreviewLines } from './day-lines'
import { getTripHeader } from './trip'
import {
  markSummary,
  sameSummary,
  summaryHtml,
  summaryState,
  tripOverview,
  unmarked,
  type SummaryLine,
  type SummaryState,
} from '../trip-summary'

const CONFIG = 'sugati_journey__Itinerary_Configuration__c'

export interface TripSummaryDraft {
  configId: string | null
  /** The summary the app would write, or null when the trip has no stays or days yet. */
  html: string | null
  /** What the itinerary shows now (the app's marker removed). */
  current: string | null
  state: SummaryState
  /** The itinerary already shows `html`. */
  upToDate: boolean
}

/** `loaded`: the trip's departure date and client-visible lines, when the caller has them already. */
export async function draftTripSummary(
  client: SalesforceClient,
  tripId: string,
  loaded?: { departureDate: string | null; lines: readonly SummaryLine[] },
): Promise<TripSummaryDraft> {
  const [departureDate, lines, [row], [fallback]] = await Promise.all([
    loaded ? loaded.departureDate : getTripHeader(client, tripId).then((trip) => trip?.departureDate ?? null),
    loaded ? loaded.lines : loadPreviewLines(client, tripId),
    client.soql<Record<string, unknown>>(
      `SELECT sugati_journey__Itinerary_Configuration__c, sugati_journey__Itinerary_Configuration__r.sugati_journey__Trip_Summary_Content__c
       FROM Opportunity WHERE Id = ${soqlString(tripId)}`,
    ),
    client.soql<{ sugati_journey__Trip_Summary_Content__c: string | null }>(
      `SELECT sugati_journey__Trip_Summary_Content__c FROM ${CONFIG} WHERE sugati_journey__Is_Default__c = true LIMIT 1`,
    ),
  ])
  if (!row) throw new Error('Trip not found')
  const configId = (row.sugati_journey__Itinerary_Configuration__c as string) ?? null
  const stored =
    ((row.sugati_journey__Itinerary_Configuration__r as { sugati_journey__Trip_Summary_Content__c?: string } | null)
      ?.sugati_journey__Trip_Summary_Content__c as string) ?? null
  const overview = tripOverview(lines, departureDate)
  const html = overview && overview.stays.length > 0 ? summaryHtml(overview) : null
  return {
    configId,
    html,
    current: stored ? unmarked(stored) : null,
    state: summaryState(stored, fallback?.sugati_journey__Trip_Summary_Content__c ?? null),
    upToDate: html !== null && sameSummary(stored, html),
  }
}

export type SummaryWriteStatus = 'written' | 'upToDate' | 'edited' | 'noConfig' | 'empty'

/**
 * Write the summary to the itinerary. A summary edited by hand is left alone ('edited') unless
 * `replaceEdited` — the builder confirmed on the Preview tab.
 */
export async function writeTripSummary(
  client: SalesforceClient,
  tripId: string,
  options: { replaceEdited?: boolean } = {},
): Promise<{ status: SummaryWriteStatus; draft: TripSummaryDraft }> {
  const draft = await draftTripSummary(client, tripId)
  if (!draft.configId) return { status: 'noConfig', draft }
  if (!draft.html) return { status: 'empty', draft }
  if (draft.upToDate) return { status: 'upToDate', draft }
  if (draft.state === 'edited' && !options.replaceEdited) return { status: 'edited', draft }
  await client.update(CONFIG, draft.configId, { sugati_journey__Trip_Summary_Content__c: markSummary(draft.html) })
  return { status: 'written', draft }
}
