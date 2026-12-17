/**
 * Reads and writes the trip's journey summary (lib/trip-summary.ts) on its digital itinerary
 * settings (sugati_journey__Itinerary_Configuration__c). The app never creates that record: the
 * site does, the first time the itinerary link is opened (docs/workflow.md).
 */

import { soqlString, type SalesforceClient } from './client'
import { loadPreviewLines } from './day-lines'
import { getTripHeader } from './trip'
import { handPickedCovers, mergeDayCovers, parseDayCovers, pickDayCovers, sameCovers, type CoverLine } from '../day-cover'
import {
  markSummary,
  sameSummary,
  hotelNeighbourhood,
  sameShape,
  stayLine,
  summaryState,
  templateFormatHtml,
  tripOverview,
  tripShape,
  unmarked,
  type SummaryLine,
  type SummaryState,
  type TripOverview,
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
  // The template's format (Peter, Dec 11 2026); nothing until the trip has a stay.
  const overview = tripOverview(lines, departureDate)
  const html = overview && overview.stays.length > 0 ? await composeSummary(client, overview, lines) : null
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
  return saveDraft(client, await draftTripSummary(client, tripId), options)
}

/** writeTripSummary for a draft already made (Preview builds one from the lines it loaded anyway). */
export async function saveDraft(
  client: SalesforceClient,
  draft: TripSummaryDraft,
  options: { replaceEdited?: boolean } = {},
): Promise<{ status: SummaryWriteStatus; draft: TripSummaryDraft }> {
  if (!draft.configId) return { status: 'noConfig', draft }
  if (!draft.html) return { status: 'empty', draft }
  if (draft.upToDate) return { status: 'upToDate', draft }
  if (draft.state === 'edited' && !options.replaceEdited) return { status: 'edited', draft }
  await client.update(CONFIG, draft.configId, { sugati_journey__Trip_Summary_Content__c: markSummary(draft.html) })
  return { status: 'written', draft: { ...draft, current: draft.html, state: 'ours', upToDate: true } }
}

/**
 * The summary for a trip with stays: a live template's own hand-written summary, word for word,
 * when the trip is that template unchanged (same stays and nights, same included tours);
 * otherwise one in the template's format, with each hotel's neighbourhood. Four reads.
 */
async function composeSummary(client: SalesforceClient, overview: TripOverview, lines: readonly SummaryLine[]): Promise<string> {
  const copied = await templateSummary(client, lines)
  if (copied) return copied

  const cities = [...new Set(overview.stays.map((stay) => stay.city))]
  const hotelLines = overview.stays.map((stay) => stayLine(stay, lines))
  const supplierIds = [...new Set(hotelLines.map((line) => line?.supplierId).filter((id): id is string => Boolean(id)))]
  const [areas, suppliers] = await Promise.all([
    client.soql<{ city: string; area: string }>(
      `SELECT sugati__WH_Where_to_go__r.Name city, Neighborhood__c area FROM sugati__Activity__c
       WHERE Neighborhood__c != null AND sugati__WH_Where_to_go__r.Name IN (${cities.map(soqlString).join(',')})
       GROUP BY sugati__WH_Where_to_go__r.Name, Neighborhood__c`,
    ),
    supplierIds.length > 0
      ? client.soql<{ Id: string; sugati__S_Street__c: string | null }>(
          `SELECT Id, sugati__S_Street__c FROM sugati__Supplier__c WHERE Id IN (${supplierIds.map(soqlString).join(',')})`,
        )
      : Promise.resolve([]),
  ])
  const street = new Map(suppliers.map((row) => [row.Id.slice(0, 15), row.sugati__S_Street__c]))
  return templateFormatHtml(overview, lines, {
    neighbourhood: (stay) => {
      const line = hotelLines[overview.stays.indexOf(stay)]
      return hotelNeighbourhood(
        { address: line?.supplierId ? (street.get(line.supplierId.slice(0, 15)) ?? null) : null, description: line?.description ?? null },
        areas.filter((row) => row.city === stay.city).map((row) => row.area),
      )
    },
  })
}

/** A live template's own summary when the trip is that template unchanged, else null. */
async function templateSummary(client: SalesforceClient, lines: readonly SummaryLine[]): Promise<string | null> {
  const shape = tripShape(lines)
  if (!shape) return null
  const templates = await client.soql<Record<string, unknown>>(
    `SELECT Id, sugati_journey__Itinerary_Configuration__r.sugati_journey__Trip_Summary_Content__c FROM Opportunity
     WHERE sugati__O_Is_Template__c = true AND sugati__O_Template_Live__c = true AND sugati_journey__Itinerary_Configuration__c != null`,
  )
  const summaryOf = new Map(
    templates
      .map((row) => [
        row.Id as string,
        ((row.sugati_journey__Itinerary_Configuration__r as { sugati_journey__Trip_Summary_Content__c?: string } | null)
          ?.sugati_journey__Trip_Summary_Content__c as string) ?? '',
      ] as const)
      // Only templates someone wrote a summary for (IWB's generic text starts "Italy With Bella specializes").
      .filter(([, html]) => html.trim() && !/Italy With Bella specializes exclusively/i.test(html)),
  )
  if (summaryOf.size === 0) return null
  const rows = await client.soql<Record<string, unknown>>(
    `SELECT Id, sugati__SB_Opportunity__c, sugati__SB_Day__c, RecordType.Name, sugati__SB_Where_to_go__c, sugati__SB_Where_to_go__r.Name,
       sugati__SB_Night__c, sugati__S_SB_Supplier_Booking_Choice__c, sugati__SB_What_to_do__c, sugati__SB_Hide_In_Itinerary_Day_By_Day__c
     FROM sugati__Supplier_Booking__c
     WHERE sugati__SB_Opportunity__c IN (${[...summaryOf.keys()].map(soqlString).join(',')})
       AND sugati__SB_Show_in_Itinerary__c = true AND RecordType.Name IN ('Accommodation', 'Excursion', 'Tour')`,
  )
  for (const [templateId, html] of summaryOf) {
    const templateLines: SummaryLine[] = rows
      .filter((row) => row.sugati__SB_Opportunity__c === templateId)
      .map((row) => ({
        id: row.Id as string,
        day: (row.sugati__SB_Day__c as number) ?? null,
        recordTypeName: ((row.RecordType as { Name?: string } | null)?.Name as string) ?? '',
        whereToGoId: (row.sugati__SB_Where_to_go__c as string) ?? null,
        whereToGoName: ((row.sugati__SB_Where_to_go__r as { Name?: string } | null)?.Name as string) ?? null,
        nights: (row.sugati__SB_Night__c as number) ?? null,
        choiceId: (row.sugati__S_SB_Supplier_Booking_Choice__c as string) ?? null,
        title: null,
        activityName: null,
        supplierName: null,
        activityId: (row.sugati__SB_What_to_do__c as string) ?? null,
        hideDayByDay: Boolean(row.sugati__SB_Hide_In_Itinerary_Day_By_Day__c),
      }))
    if (sameShape(shape, tripShape(templateLines))) return unmarked(html)
  }
  return null
}


/**
 * Fill a blank journey summary (Peter, Dec 17 2026: "Your Journey" empty). The site creates the
 * itinerary settings only when the link is first opened, after the app's write at build time was
 * skipped, and copies the default settings' summary, which has been blank since Dec 15. So each
 * trip page load checks, in one read, whether the settings exist with a blank or default
 * summary, and only then writes the app's summary. A hand-edited summary is never touched.
 */
export async function fillBlankSummary(client: SalesforceClient, tripId: string): Promise<SummaryWriteStatus | 'notBlank'> {
  const [row] = await client.soql<Record<string, unknown>>(
    `SELECT sugati_journey__Itinerary_Configuration__c, sugati_journey__Itinerary_Configuration__r.sugati_journey__Trip_Summary_Content__c
     FROM Opportunity WHERE Id = ${soqlString(tripId)}`,
  )
  if (!row?.sugati_journey__Itinerary_Configuration__c) return 'noConfig'
  const stored = (row.sugati_journey__Itinerary_Configuration__r as { sugati_journey__Trip_Summary_Content__c?: string | null } | null)?.sugati_journey__Trip_Summary_Content__c ?? null
  // Ours or hand-edited: nothing to do here (Build and Send keep ours current).
  if (stored?.trim() && (MARKED.test(stored) || !(await isDefaultSummary(client, stored)))) return 'notBlank'
  return (await writeTripSummary(client, tripId)).status
}

const MARKED = /^\s*<!--\s*iwb/i

async function isDefaultSummary(client: SalesforceClient, stored: string): Promise<boolean> {
  const [fallback] = await client.soql<{ sugati_journey__Trip_Summary_Content__c: string | null }>(
    `SELECT sugati_journey__Trip_Summary_Content__c FROM ${CONFIG} WHERE sugati_journey__Is_Default__c = true LIMIT 1`,
  )
  return summaryState(stored, fallback?.sugati_journey__Trip_Summary_Content__c ?? null) === 'default'
}

/**
 * Fill each day's cover photo on the digital itinerary (lib/day-cover.ts). Four reads and at
 * most one write; nothing before the itinerary settings exist.
 */
export async function refreshDayCovers(client: SalesforceClient, tripId: string): Promise<'noConfig' | 'upToDate' | 'written'> {
  const [row] = await client.soql<Record<string, unknown>>(
    `SELECT sugati_journey__Itinerary_Configuration__c, sugati_journey__Itinerary_Configuration__r.sugati_journey__Day_Cover_Image_JSON__c
     FROM Opportunity WHERE Id = ${soqlString(tripId)}`,
  )
  const configId = (row?.sugati_journey__Itinerary_Configuration__c as string) ?? null
  if (!configId) return 'noConfig'
  const stored = parseDayCovers(
    (row.sugati_journey__Itinerary_Configuration__r as { sugati_journey__Day_Cover_Image_JSON__c?: string | null } | null)?.sugati_journey__Day_Cover_Image_JSON__c,
  )
  const lines = await client.soql<Record<string, unknown>>(
    `SELECT Id, sugati__SB_Day__c, sugati__SB_Order__c, RecordType.Name, sugati__SB_Hide_In_Itinerary_Day_By_Day__c, sugati__S_SB_Option_Number__c,
       (SELECT sugati__SBI_Attachement_Id__c, sugati__SBI_Is_External_Image__c, sugati__SBI_External_Image_URL__c
        FROM sugati__SupplierBookingImages__r ORDER BY sugati__SBI_Order__c NULLS LAST LIMIT 4)
     FROM sugati__Supplier_Booking__c
     WHERE sugati__SB_Opportunity__c = ${soqlString(tripId)} AND sugati__SB_Show_in_Itinerary__c = true`,
  )
  type Image = { sugati__SBI_Attachement_Id__c?: string | null; sugati__SBI_Is_External_Image__c?: boolean; sugati__SBI_External_Image_URL__c?: string | null }
  const imagesOf = (line: Record<string, unknown>) => (line.sugati__SupplierBookingImages__r as { records?: Image[] } | null)?.records ?? []
  const fileIds = [...new Set(lines.flatMap(imagesOf).map((image) => (image && !image.sugati__SBI_Is_External_Image__c ? image.sugati__SBI_Attachement_Id__c?.trim() : null)).filter((id): id is string => Boolean(id) && /^06[89]/.test(id!)))]
  const versions = fileIds.filter((id) => id.startsWith('068'))
  const documents = fileIds.filter((id) => id.startsWith('069'))
  const clauses = [versions.length ? `ContentVersionId IN (${versions.map(soqlString).join(',')})` : null, documents.length ? `ContentDocumentId IN (${documents.map(soqlString).join(',')})` : null].filter(Boolean)
  const links = clauses.length
    ? await client.soql<{ ContentVersionId: string; ContentDocumentId: string; ContentDownloadUrl: string | null }>(
        `SELECT ContentVersionId, ContentDocumentId, ContentDownloadUrl FROM ContentDistribution WHERE ${clauses.join(' OR ')}`,
      )
    : []
  // A photo with no public link is skipped (Journey needs one); the next best line is used.
  const publicUrl = new Map<string, string>()
  for (const link of links)
    if (link.ContentDownloadUrl)
      for (const id of [link.ContentVersionId, link.ContentDocumentId]) {
        if (!publicUrl.has(id.slice(0, 15))) publicUrl.set(id.slice(0, 15), link.ContentDownloadUrl)
      }
  const photoUrl = (image: Image | null) => {
    if (!image) return null
    if (image.sugati__SBI_Is_External_Image__c) return /^https:\/\//i.test(image.sugati__SBI_External_Image_URL__c ?? '') ? image.sugati__SBI_External_Image_URL__c!.trim() : null
    return publicUrl.get((image.sugati__SBI_Attachement_Id__c ?? '').trim().slice(0, 15)) ?? null
  }
  const coverLines: CoverLine[] = lines.map((line) => ({
    day: (line.sugati__SB_Day__c as number) ?? null,
    order: (line.sugati__SB_Order__c as number) ?? null,
    recordTypeName: (line.RecordType as { Name?: string } | null)?.Name ?? '',
    hidden: Boolean(line.sugati__SB_Hide_In_Itinerary_Day_By_Day__c),
    alternative: Number(line.sugati__S_SB_Option_Number__c ?? 1) > 1,
    photoUrls: imagesOf(line).map(photoUrl).filter((url): url is string => url !== null),
  }))
  const linePhotos = coverLines.flatMap((line) => line.photoUrls)
  const next = mergeDayCovers(stored, pickDayCovers(coverLines, handPickedCovers(stored, linePhotos)), linePhotos)
  if (sameCovers(stored, next)) return 'upToDate'
  await client.update(CONFIG, configId, { sugati_journey__Day_Cover_Image_JSON__c: JSON.stringify(next) })
  return 'written'
}
