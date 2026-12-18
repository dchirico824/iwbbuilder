'use server'

import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { fillEmptyClientText } from '@/lib/ai-client-text'
import { writeTripSummary } from '@/lib/salesforce/trip-summary'

import { getSession } from '@/lib/auth/session'
import { layoutTrip, type PlanCity } from '@/lib/build-layout'
import {
  addOption,
  createLine,
  createPlannedLines,
  moveLines,
  removeLines,
  reorderRows,
  setLinePlace,
  setLinesNotes,
  setLinesTime,
  setLinesTransport,
  setLinesWhen,
  setLineRoomType,
  setLineTourContact,
  setLineAtAGlance,
  setLinesDescription,
  setDayTitle,
  setPlaces,
  updateLineText,
} from '@/lib/salesforce/build-save'
import { libraryTextFor, inTripRefresh, withLibraryTexts, type TextSource } from '@/lib/itinerary-text'
import { loadLibraryTexts, planLibraryRefresh, saveLibraryText } from '@/lib/salesforce/itinerary-text'
import { swappedInCities } from '@/lib/city-recommendations'
import { DAY_TITLE_RECORD_TYPE, isMenuLine, kindOf, MENU_LINES, PLACE_KINDS, PRICED_KINDS, RECORD_TYPE_FOR_KIND, type RowKind } from '@/lib/day-view'
import {
  carrierSuggestions,
  loadDayLines,
  countLines,
  loadLibrary,
  loadRoomTypes,
  recordTypeId,
  searchTransportPlaces,
  tbdSupplierId,
  type LibraryPlace,
} from '@/lib/salesforce/day-lines'
import { soqlString, type SalesforceClient } from '@/lib/salesforce/client'
import { loadTemplateForStart, type StartLine } from '@/lib/salesforce/templates'
import { getTripHeader } from '@/lib/salesforce/trip'
import { searchSuppliers, setLineSupplier, type SupplierOption } from '@/lib/salesforce/suppliers'
import type { LineWhen } from '@/lib/line-times'
import type { NoteChange } from '@/lib/line-notes'
import type { TransportChange } from '@/lib/line-transport'
import type { NewItemInput, RankedSimilar } from '@/lib/new-library-item'
import { DuplicateItemError, createLibraryItem, findSimilar, supplierRecordTypeId } from '@/lib/salesforce/new-library-item'
import { SUPPLIER_RECORD_TYPE, checkNewItem, supplierFields, type NewSupplierInput } from '@/lib/new-library-item'
import { adoptLinePhotos } from '@/lib/salesforce/library-photo'
import { coordsFromMapsUrl, isGoogleMapsUrl } from '@/lib/line-media'
import { addCityBundle, buildBlankTrip, createReviewTask, setDepartureIfEmpty } from '@/lib/salesforce/call-draft'
import { draftFromTranscript } from '@/lib/draft-transcript'
import { callTodos, dayTripPlaces, draftNote, MAX_TRANSCRIPT_CHARS, type MatchedDraft } from '@/lib/transcript-draft'
import { listCities } from '@/lib/salesforce/library'
import { markCallsUsed, removeRecordedCall } from '@/lib/call-queue'
import { callsByIds, callsTranscript, draftFromCalls, type CallSourceInfo } from '@/lib/fathom-calls'
import { planTrip, type PlannedTrip } from '@/lib/plan-draft'
import { buildFromPlan } from '@/lib/salesforce/plan-build'
import { applyAnswers, type ItemPicks, type PlanAnswers, type TripPlan } from '@/lib/trip-plan'
import { getEnv } from '@/lib/env'
import { lineImageUrl } from '@/lib/line-media'
import { claudeJson } from '@/lib/ai/claude'
import { stripHtml, toHtml } from '@/lib/html-text'
import { addLessons } from '@/lib/salesforce/ai-lessons'
import { FEEDBACK_SCHEMA, FEEDBACK_SYSTEM, feedbackPrompt, parseProposal, type FeedbackChange, type FeedbackLine, type FeedbackProposal } from '@/lib/trip-feedback'

const SF_ID = /^[a-zA-Z0-9]{15,18}$/

/** The template's lines, for the Start panel to lay out and count in the browser. */
export async function loadStartTemplate(templateId: string): Promise<StartLine[]> {
  const session = await getSession()
  if (!session.can.build || !SF_ID.test(templateId)) return []
  return loadTemplateForStart(session.sf, templateId)
}

export type BuildDaysResult =
  | { ok: true; created: number }
  | { ok: false; error: 'notEmpty' | 'invalid' | 'failed'; detail?: string }

/**
 * Lay the template out on an empty trip. Re-reads the template here rather than trusting the
 * browser's copy, and refuses a trip that already has lines so a double click or a second tab
 * cannot copy the template twice.
 */
export async function buildDays(tripId: string, templateId: string, plan: PlanCity[]): Promise<BuildDaysResult> {
  const session = await getSession()
  if (!session.can.build || !SF_ID.test(tripId) || !SF_ID.test(templateId)) return { ok: false, error: 'invalid' }
  const valid =
    Array.isArray(plan) &&
    plan.length > 0 &&
    plan.length <= 20 &&
    plan.every(
      (city) =>
        Number.isInteger(city.nights) &&
        city.nights >= 1 &&
        city.nights <= 30 &&
        SF_ID.test(city.whereToGoId) &&
        (city.segment === null || (Number.isInteger(city.segment) && city.segment >= 0)),
    )
  if (!valid) return { ok: false, error: 'invalid' }

  const client = session.sf
  const [trip, [existing]] = await Promise.all([
    getTripHeader(client, tripId),
    client.soql<{ expr0: number }>(
      `SELECT COUNT(Id) FROM sugati__Supplier_Booking__c WHERE sugati__SB_Opportunity__c = ${soqlString(tripId)}`,
    ),
  ])
  if (!trip) return { ok: false, error: 'invalid' }
  if ((existing?.expr0 ?? 0) > 0) return { ok: false, error: 'notEmpty' }

  try {
    // Hotels, tours and city lines get their library text (links, highlights, current wording)
    // instead of the template's older copy (lib/itinerary-text.ts).
    const template = await loadTemplateForStart(client, templateId)
    const lines = withLibraryTexts(template, await loadLibraryTexts(client, template.filter(inTripRefresh)))
    const planned = layoutTrip(lines, plan, trip.departureDate ?? null)
    const created = await createPlannedLines(client, tripId, planned)
    // Cities swapped in for the template's get their Recommendations bundle (the template's own
    // cities came with theirs).
    for (const cityId of swappedInCities(plan)) await addCityBundle(client, tripId, cityId)
    revalidatePath(`/trips/${tripId}`, 'layout')
    return { ok: true, created }
  } catch (error) {
    console.error('buildDays failed', error)
    return { ok: false, error: 'failed', detail: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * "Start without a template" (Peter, Dec 11 2026): the cities and nights the builder chose, each a
 * TBD hotel stay back to back from day 1, plus each city's Recommendations bundle. Needs the
 * trip's departure date (the stays' dates give Sugati their nights). Refuses a trip with lines.
 */
export async function buildBlankDays(
  tripId: string,
  plan: PlanCity[],
  /** Built from a call (Draft from a call): its draft, for the named items and the review task. */
  call?: { draft: MatchedDraft; source: CallSourceInfo },
): Promise<BuildDaysResult> {
  const session = await getSession()
  if (!session.can.build || !SF_ID.test(tripId)) return { ok: false, error: 'invalid' }
  const result = await buildBlankTrip(session.sf, tripId, plan, call?.draft?.extras)
  if (result.ok && call?.draft) {
    // The builder's prompt: an open task with the call notes and what to pick, book or ask.
    const title = call.source.title?.slice(0, 200) || 'call notes'
    const urls = (call.source.urls ?? []).filter((url) => /^https:\/\/([a-z0-9-]+\.)*fathom\.(video|ai)\//.test(url)).slice(0, 5)
    try {
      const trip = await getTripHeader(session.sf, tripId)
      await createReviewTask(session.sf, {
        tripId,
        ownerId: session.salesforceUserId,
        title,
        note: draftNote(call.draft, { title: call.source.title, urls }),
        todos: [...(result.todos ?? []), ...callTodos(call.draft, Boolean(trip?.departureDate))],
      })
    } catch (error) {
      console.error('call review task not saved', tripId, error)
    }
    const ids = (call.source.recordingIds ?? []).filter((id) => Number.isInteger(id)).slice(0, 5)
    await markCallsUsed(getEnv().SF_TOKENS, ids, tripId)
  }
  if (result.ok) revalidatePath(`/trips/${tripId}`, 'layout')
  return result.ok ? { ok: true, created: result.created } : result
}

// ---------------------------------------------------------------------------------------
// Step 2: the day view's edits. Each returns the trip's Sugati line count afterwards, so the
// toast can show "before → after".
// ---------------------------------------------------------------------------------------

export type EditResult = { ok: true; lineCount: number; lineId?: string } | { ok: false; error: string }

async function builder() {
  const session = await getSession()
  if (!session.can.build) throw new Error('Not allowed to build')
  return session
}

async function finish(tripId: string, client: SalesforceClient, lineId?: string): Promise<EditResult> {
  revalidatePath(`/trips/${tripId}`, 'layout')
  // The client's journey summary follows the trip: rewritten after the response is sent, so the
  // edit is not slower, and never over a summary someone edited by hand (lib/trip-summary.ts).
  after(() =>
    writeTripSummary(client, tripId).catch((error) => console.error('trip summary not written', error)),
  )
  return { ok: true, lineCount: await countLines(client, tripId), lineId }
}

async function attempt(tripId: string, run: (client: SalesforceClient) => Promise<string | void>): Promise<EditResult> {
  try {
    if (!SF_ID.test(tripId)) return { ok: false, error: 'invalid' }
    const session = await builder()
    const lineId = await run(session.sf)
    return finish(tripId, session.sf, lineId ?? undefined)
  } catch (error) {
    console.error('build edit failed', error)
    return { ok: false, error: error instanceof Error ? error.message : 'failed' }
  }
}

const ids = (values: readonly string[]) => {
  if (!values.every((value) => SF_ID.test(value))) throw new Error('invalid id')
  return values
}

export async function libraryFor(whereToGoId: string, kind: RowKind): Promise<LibraryPlace[]> {
  const session = await builder()
  if (!SF_ID.test(whereToGoId)) return []
  return loadLibrary(session.sf, whereToGoId, kind)
}

export interface Slot {
  day: number
  kind: RowKind
  whereToGoId: string | null
  fromDate: string | null
  toDate: string | null
}

function placeFields(place: LibraryPlace): { supplierId?: string; activityId?: string } {
  ids([place.id])
  return place.field === 'supplier'
    ? { supplierId: place.id }
    : { activityId: place.id, ...(place.supplierId ? { supplierId: ids([place.supplierId])[0] } : {}) }
}

/**
 * The library text for a stay or tour about to be put on a line (a hotel's links and highlights),
 * or undefined. Other kinds keep what they get today.
 */
async function placeText(client: SalesforceClient, kind: RowKind, place: LibraryPlace): Promise<string | undefined> {
  if (kind !== 'stay' && kind !== 'tour' && kind !== 'sight') return undefined
  const source: TextSource = { recordTypeName: RECORD_TYPE_FOR_KIND[kind], supplierId: null, activityId: null, ...placeFields(place) }
  return libraryTextFor(source, await loadLibraryTexts(client, [source])) ?? undefined
}

/**
 * A city's Recommendations bundle on the trip (lib/city-recommendations.ts). IWBCityRecommendations
 * skips places already there, so calling it again adds nothing. A failure never stops the edit.
 */
/** "Include": resolve the row's TBD line to this place, or create the row's first line. */
export async function includePlace(tripId: string, slot: Slot, place: LibraryPlace, tbdLineId: string | null) {
  return attempt(tripId, async (client) => {
    const description = await placeText(client, slot.kind, place)
    // A stay in a city brings that city's Recommendations (a trip built from scratch has none).
    if (slot.kind === 'stay' && slot.whereToGoId) await addCityBundle(client, tripId, slot.whereToGoId)
    if (tbdLineId) {
      await setLinePlace(client, tripId, ids([tbdLineId])[0], { supplierId: null, activityId: null, ...placeFields(place), title: place.name, description })
      // Photos added while it was TBD go with it into the library (Derek, Dec 18 2026).
      await adoptLinePhotos(client, tbdLineId, place.id)
      return tbdLineId
    }
    return createLine(client, {
      tripId,
      recordTypeId: await recordTypeId(client, RECORD_TYPE_FOR_KIND[slot.kind]),
      day: slot.day,
      fromDate: slot.fromDate ?? undefined,
      toDate: slot.toDate ?? slot.fromDate ?? undefined,
      whereToGoId: slot.whereToGoId ?? undefined,
      itineraryTitle: place.name,
      itineraryDescription: description,
      ...placeFields(place),
    })
  })
}

/** "+ Client option": an alternative to the row's included line (created after it). */
export async function addClientOption(tripId: string, slot: Slot, includedLineId: string, place: LibraryPlace) {
  return attempt(tripId, async (client) => {
    const [base] = await client.soql<{ RecordTypeId: string; sugati__SB_Opportunity__c: string }>(
      `SELECT RecordTypeId, sugati__SB_Opportunity__c FROM sugati__Supplier_Booking__c WHERE Id = ${soqlString(ids([includedLineId])[0])}`,
    )
    if (!base || base.sugati__SB_Opportunity__c.slice(0, 15) !== tripId.slice(0, 15)) throw new Error('Line is not on this trip')
    return addOption(client, includedLineId, {
      tripId,
      recordTypeId: base.RecordTypeId,
      day: slot.day,
      fromDate: slot.fromDate ?? undefined,
      toDate: slot.toDate ?? slot.fromDate ?? undefined,
      whereToGoId: slot.whereToGoId ?? undefined,
      itineraryTitle: place.name,
      itineraryDescription: await placeText(client, slot.kind, place),
      ...placeFields(place),
    })
  })
}

export async function removeRow(tripId: string, lineIds: string[]) {
  return attempt(tripId, async (client) => {
    await removeLines(client, tripId, ids(lineIds))
  })
}

export async function moveRow(tripId: string, lineIds: string[], toDay: number) {
  return attempt(tripId, async (client) => {
    if (!Number.isInteger(toDay) || toDay < 1 || toDay > 60) throw new Error('invalid day')
    await moveLines(client, tripId, ids(lineIds), toDay)
  })
}

export async function reorderDayRows(tripId: string, rows: string[][]) {
  return attempt(tripId, async (client) => {
    await reorderRows(client, tripId, rows.map((row) => ids(row)))
  })
}

export async function savePlaces(
  tripId: string,
  slot: Slot,
  existing: Array<{ lineId: string; activityId: string | null }>,
  wanted: Array<{ activityId: string; name: string }>,
) {
  return attempt(tripId, async (client) => {
    ids(existing.map((line) => line.lineId))
    ids(wanted.map((place) => place.activityId))
    // Each new pick gets its place's library text (a bar's own line, not the slot's generic one).
    const recordTypeName = RECORD_TYPE_FOR_KIND[slot.kind]
    const texts = await loadLibraryTexts(
      client,
      wanted.map((place) => ({ recordTypeName, supplierId: null, activityId: place.activityId })),
    )
    await setPlaces(
      client,
      {
        tripId,
        day: slot.day,
        recordTypeId: await recordTypeId(client, RECORD_TYPE_FOR_KIND[slot.kind]),
        whereToGoId: slot.whereToGoId ?? undefined,
        fromDate: slot.fromDate ?? undefined,
      },
      existing,
      wanted.map((place) => ({
        activityId: place.activityId,
        name: String(place.name),
        description: libraryTextFor({ recordTypeName, supplierId: null, activityId: place.activityId }, texts),
      })),
    )
  })
}

/**
 * A note or city line with no library item ("Welcome to Cortona", Derek Dec 17 2026) becomes a new
 * City Info item in the line's city, so the next trip finds it in the library search; the line
 * links to it and its own photos move onto it (Derek, Dec 18 2026).
 */
async function ensureCityInfoItem(client: SalesforceClient, lineId: string, title: string, whereToGoId: string, extra: Record<string, unknown> = {}): Promise<string> {
  const name = title.replace(/\s+/g, ' ').trim().slice(0, 80)
  if (!name) throw new Error('NO_TITLE')
  const activityId = await client.create('sugati__Activity__c', {
    Name: name,
    sugati__WH_Where_to_go__c: whereToGoId,
    sugati__S_WH_Excursion_Categories__c: 'City Info',
    Labels_Tags__c: 'City Info',
    ...extra,
  })
  await client.update('sugati__Supplier_Booking__c', lineId, { sugati__SB_What_to_do__c: activityId })
  await adoptLinePhotos(client, lineId, activityId)
  return activityId
}

/**
 * Save a line's title and client text. With `alsoLibrary` ("This trip and the library", meeting
 * notes Dec 11 2026) the new text also becomes the place's library text, so later trips get it;
 * the default is this trip only. The library place is read from the line here, not trusted from
 * the browser.
 */
export async function saveText(tripId: string, lineId: string, title: string, description: string, alsoLibrary = false) {
  return attempt(tripId, async (client) => {
    const [id] = ids([lineId])
    await updateLineText(client, tripId, id, { title: String(title).slice(0, 255), description: String(description) })
    if (alsoLibrary !== true || !String(description).trim()) return
    const [line] = await client.soql<Record<string, unknown>>(
      `SELECT RecordType.Name, sugati__SB_Supplier__c, sugati__SB_Supplier__r.Name, sugati__SB_What_to_do__c, sugati__SB_Transfer_Car_Hire_Option__c, sugati__SB_Where_to_go__c
       FROM sugati__Supplier_Booking__c WHERE Id = ${soqlString(id)} AND sugati__SB_Opportunity__c = ${soqlString(tripId)}`,
    )
    if (!line) throw new Error('That line is not on this trip')
    // A TBD placeholder supplier is not a place: its text must never become library text.
    const tbd = /\bTBD\b/i.test(((line.sugati__SB_Supplier__r as { Name?: string } | null)?.Name as string) ?? '')
    // A line with no library item ("Welcome to Cortona", a note): it becomes a new City Info item
    // in the line's city, so the next trip finds it in the library search (Derek, Dec 17 2026).
    const recordTypeName = ((line.RecordType as { Name?: string } | null)?.Name as string) ?? ''
    if (!line.sugati__SB_What_to_do__c && (tbd || !line.sugati__SB_Supplier__c) && ['note', 'sight'].includes(kindOf(recordTypeName)) && line.sugati__SB_Where_to_go__c) {
      line.sugati__SB_What_to_do__c = await ensureCityInfoItem(client, id, String(title), line.sugati__SB_Where_to_go__c as string)
    }
    const saved = await saveLibraryText(
      client,
      {
        recordTypeName: ((line.RecordType as { Name?: string } | null)?.Name as string) ?? '',
        supplierId: tbd ? null : ((line.sugati__SB_Supplier__c as string) ?? null),
        activityId: (line.sugati__SB_What_to_do__c as string) ?? null,
        transferOptionId: (line.sugati__SB_Transfer_Car_Hire_Option__c as string) ?? null,
        whereToGoId: (line.sugati__SB_Where_to_go__c as string) ?? null,
      },
      String(description),
    )
    if (!saved) throw new Error('NO_LIBRARY_PLACE')
  })
}

/**
 * Train preferences. The preferred departure is the line's From time (Peter, Dec 9 2026);
 * only the class, which has no field, goes in the Booking Note; "Queue for the booking team"
 * is the Research flag.
 */
export async function saveRail(tripId: string, lineId: string, departureTime: string, travelClass: string, queue: boolean) {
  return attempt(tripId, async (client) => {
    await updateLineText(client, tripId, ids([lineId])[0], {
      fromTime: departureTime,
      bookingNote: travelClass ? `Class: ${travelClass}` : '',
      needsResearch: queue,
    })
  })
}

/**
 * "+ Add line": priced kinds start on the TBD supplier in Research, rail starts in Research,
 * notes start with a title. Place kinds create nothing until places are ticked.
 */
export async function addLine(tripId: string, slot: Slot, title: string, choice?: string) {
  return attempt(tripId, async (client) => {
    if (PLACE_KINDS.includes(slot.kind)) return
    // A walk or taxi is a Transfer with no supplier: nothing to book (Derek, Dec 17 2026).
    const menu = choice && isMenuLine(choice) ? MENU_LINES[choice] : null
    const priced = PRICED_KINDS.includes(slot.kind) && choice !== 'walkTaxi'
    const recordType = slot.kind === 'note' && title === 'Check Out' ? 'Check Out' : RECORD_TYPE_FOR_KIND[slot.kind]
    let typeId: string | null = null
    for (const name of menu?.recordTypes ?? [recordType]) {
      typeId = await recordTypeId(client, name).catch(() => null)
      if (typeId) break
    }
    if (!typeId) throw new Error(`No Supplier Booking record type ${menu?.recordTypes.join(' or ') ?? recordType}`)
    const id = await createLine(client, {
      tripId,
      recordTypeId: typeId,
      day: slot.day,
      fromDate: slot.fromDate ?? undefined,
      toDate: slot.toDate ?? slot.fromDate ?? undefined,
      whereToGoId: slot.whereToGoId ?? undefined,
      supplierId: priced ? ((await tbdSupplierId(client, slot.kind)) ?? undefined) : undefined,
      needsResearch: priced || slot.kind === 'rail' ? true : undefined,
      itineraryTitle: title || undefined,
    })
    // Welcome, time zone, walk or taxi: the AI writes a first client text to edit.
    if (menu?.aiText && id) await fillEmptyClientText(client, tripId, id).catch((error) => console.error('client text not written', error))
    return id
  })
}
/** Drag-and-drop reorder of a timed row: its From time follows its new place in the day. */
export async function setRowTime(tripId: string, lineIds: string[], time: string) {
  return attempt(tripId, async (client) => {
    await setLinesTime(client, tripId, ids(lineIds), time)
  })
}
/**
 * "Clear the lines and start again": only on TEST- trips (CLAUDE.md rule 5), checked here on
 * the server from the trip's name, not trusted from the page. The lines go to the Salesforce
 * recycle bin, so the Start panel shows again.
 */
export async function clearTestTrip(tripId: string) {
  return attempt(tripId, async (client) => {
    const trip = await getTripHeader(client, tripId)
    if (!trip || !trip.name.startsWith('TEST-')) throw new Error('Only TEST- trips can be cleared here')
    const lines = await client.soql<{ Id: string }>(
      `SELECT Id FROM sugati__Supplier_Booking__c WHERE sugati__SB_Opportunity__c = ${soqlString(tripId)}`,
    )
    if (lines.length > 0) await client.deleteMany(lines.map((line) => line.Id))
  })
}
/** The "When" of a row: From/To date and time on every line of it; Day follows From Date. */
export async function saveWhen(tripId: string, lineIds: string[], when: LineWhen) {
  return attempt(tripId, async (client) => {
    const trip = await getTripHeader(client, tripId)
    await setLinesWhen(client, tripId, ids(lineIds), when, trip?.departureDate ?? null)
  })
}

/** A transport row's From/To and travel details, on every line of the row. */
export async function saveTransport(tripId: string, lineIds: string[], change: TransportChange) {
  return attempt(tripId, async (client) => {
    await setLinesTransport(client, tripId, ids(lineIds), change)
  })
}

/** The transport From/To picker's search: stations and airports, plus cities for To. */
export async function transportPlaces(query: string, withCities: boolean) {
  const session = await builder()
  return searchTransportPlaces(session.sf, String(query).slice(0, 80), Boolean(withCities))
}

export async function carriers(): Promise<string[]> {
  const session = await builder()
  return carrierSuggestions(session.sf)
}

/** Internal notes (Sugati's Notes), per line: only the lines whose note changed. */
export async function saveNotes(tripId: string, changes: NoteChange[]) {
  return attempt(tripId, async (client) => {
    const valid = ids(changes.map((change) => change.lineId))
    await setLinesNotes(
      client,
      tripId,
      changes.filter((change) => valid.includes(change.lineId)).map((change) => ({
        lineId: change.lineId,
        notes: typeof change.notes === 'string' ? change.notes : null,
      })),
    )
  })
}
/**
 * Add a city's whole recommendation bundle (IWB_City_Bundle_Item__mdt) in one click. The rule
 * lives in Salesforce: the IWBCityRecommendations invocable Apex creates the lines in bundle
 * order and skips places already on the trip.
 */
export async function addCityRecommendations(tripId: string, cityId: string, day: number) {
  return attempt(tripId, async (client) => {
    ids([cityId])
    if (!client.apex) throw new Error('Salesforce actions are not available')
    await client.apex('IWBCityRecommendations', { tripId, cityId, day: Math.max(1, Math.floor(Number(day) || 1)) })
  })
}
/** A hotel's Sugati room types, for the Room type box. */
export async function roomTypesFor(supplierId: string): Promise<Array<{ id: string; name: string }>> {
  if (!SF_ID.test(supplierId)) return []
  const session = await builder()
  return loadRoomTypes(session.sf, supplierId)
}

/** Save a stay's room type: the text, and the Sugati room type when it matches one. */
export async function saveRoomType(tripId: string, lineId: string, roomType: string, roomTypeId: string | null) {
  return attempt(tripId, async (client) => {
    ids([lineId])
    if (roomTypeId) ids([roomTypeId])
    await setLineRoomType(client, tripId, lineId, String(roomType), roomTypeId)
  })
}
/** Save a tour's meeting / pickup point, contact phone and guide name on this trip's line. */
export async function saveTourContact(tripId: string, lineId: string, pickupPoint: string, contactPhone: string, guideName?: string) {
  return attempt(tripId, async (client) => {
    ids([lineId])
    await setLineTourContact(client, tripId, lineId, {
      pickupPoint: String(pickupPoint),
      contactPhone: String(contactPhone),
      ...(guideName !== undefined ? { guideName: String(guideName) } : {}),
    })
  })
}
export async function saveAtAGlance(tripId: string, lineId: string, text: string) {
  return attempt(tripId, async (client) => {
    ids([lineId])
    await setLineAtAGlance(client, tripId, lineId, String(text).slice(0, 1000))
  })
}
/** Suppliers for a row's kind, in the line's city unless "all cities", matching the search. */
export async function suppliersFor(kind: RowKind, whereToGoId: string | null, text: string): Promise<SupplierOption[]> {
  if (whereToGoId && !SF_ID.test(whereToGoId)) return []
  const session = await builder()
  return searchSuppliers(session.sf, { kind, whereToGoId, text: String(text).slice(0, 80) })
}

/** Switch a line's supplier, or "" for no supplier (Derek, Dec 17 2026); refused while the line has a Supplier Cost. */
export async function changeSupplier(tripId: string, lineId: string, supplierId: string) {
  return attempt(tripId, async (client) => {
    ids(supplierId ? [lineId, supplierId] : [lineId])
    await setLineSupplier(client, tripId, lineId, supplierId || null)
    if (!supplierId) return
    await adoptLineToSupplier(client, lineId, supplierId)
    // A new hotel brings its own library text, unless the line's text was edited by hand.
    const plan = await planLibraryRefresh(client, tripId, { lineIds: [lineId] })
    await setLinesDescription(client, tripId, plan.changes)
    // No library text for the new supplier (Derek, Dec 17 2026: Hotel – TBD → Hilton Airport stayed empty): the AI writes it.
    if (plan.changes.length === 0) await fillEmptyClientText(client, tripId, lineId).catch((error) => console.error('client text not written', error))
  })
}

// ---------------------------------------------------------------------------------------
// "Refresh text from library" (lib/itinerary-text.ts): the client text Sugati's "Refresh all"
// would give each line, without overwriting text someone edited.
// ---------------------------------------------------------------------------------------

export type LibraryRefreshPreview =
  | { ok: true; changes: number; kept: number; noText: number; unchanged: number }
  | { ok: false; error: string }

/** What the trip-wide refresh would do (stays, tours and city lines), for the confirm dialog. */
export async function previewLibraryRefresh(tripId: string): Promise<LibraryRefreshPreview> {
  try {
    if (!SF_ID.test(tripId)) return { ok: false, error: 'invalid' }
    const session = await builder()
    const plan = await planLibraryRefresh(session.sf, tripId)
    return { ok: true, changes: plan.changes.length, kept: plan.kept.length, noText: plan.noText, unchanged: plan.unchanged }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'failed' }
  }
}

/** Trip-wide refresh: stays, tours and city lines whose text nobody edited. Re-plans on the server. */
export async function refreshTripText(tripId: string) {
  return attempt(tripId, async (client) => {
    const plan = await planLibraryRefresh(client, tripId)
    await setLinesDescription(client, tripId, plan.changes)
  })
}

export type LineRefreshResult =
  | (EditResult & { ok: true; description?: string })
  | { ok: false; error: string }

/**
 * One line's refresh (details card), any type. A line whose text was edited after it was created
 * comes back as 'edited' unless `overwriteEdited` (the card asks first).
 */
export async function refreshLineText(tripId: string, lineId: string, overwriteEdited = false): Promise<LineRefreshResult> {
  const state: { outcome: 'edited' | 'noText' | 'unchanged' | null; description?: string } = { outcome: null }
  const result = await attempt(tripId, async (client) => {
    const plan = await planLibraryRefresh(client, tripId, { lineIds: ids([lineId]), overwriteEdited: Boolean(overwriteEdited) })
    if (plan.kept.length > 0) state.outcome = 'edited'
    else if (plan.noText > 0) {
      // No library text: the AI writes some rather than leave the line empty (Derek, Dec 17 2026).
      const written = await fillEmptyClientText(client, tripId, lineId, Boolean(overwriteEdited)).catch(() => null)
      if (written) state.description = written
      else state.outcome = 'noText'
    }
    else if (plan.unchanged > 0) state.outcome = 'unchanged'
    else {
      await setLinesDescription(client, tripId, plan.changes)
      state.description = plan.changes[0]?.description
    }
    return lineId
  })
  if (state.outcome) return { ok: false, error: state.outcome }
  return result.ok ? { ...result, description: state.description } : result
}
// ---------------------------------------------------------------------------------------
// "Not in the library? Add it" (lib/new-library-item.ts): search every city for a similar name
// first (Derek: no duplicates), then create the item so the panel can put it on the day.
// ---------------------------------------------------------------------------------------

export async function similarLibraryItems(kind: RowKind, name: string, cityId: string | null): Promise<RankedSimilar[]> {
  if (cityId && !SF_ID.test(cityId)) return []
  const session = await builder()
  return findSimilar(session.sf, kind, String(name).slice(0, 80), cityId)
}

export type NewLibraryItemResult =
  | { ok: true; place: LibraryPlace }
  | { ok: false; error: 'duplicate'; matches: RankedSimilar[] }
  | { ok: false; error: string }

export async function addLibraryItem(kind: RowKind, input: NewItemInput, confirmDuplicate = false): Promise<NewLibraryItemResult> {
  try {
    if (!SF_ID.test(String(input.whereToGoId))) return { ok: false, error: 'INVALID_CITY' }
    if (input.supplierId) ids([input.supplierId])
    const session = await builder()
    const clean: NewItemInput = {
      name: String(input.name ?? ''),
      whereToGoId: String(input.whereToGoId),
      address: input.address ? String(input.address) : undefined,
      phone: input.phone ? String(input.phone) : undefined,
      email: input.email ? String(input.email) : undefined,
      website: input.website ? String(input.website) : undefined,
      rating: input.rating ? String(input.rating) : undefined,
      neighborhood: input.neighborhood ? String(input.neighborhood) : undefined,
      meetingPoint: input.meetingPoint ? String(input.meetingPoint) : undefined,
      mapUrl: input.mapUrl ? String(input.mapUrl) : undefined,
      extraCategories: Array.isArray(input.extraCategories) ? input.extraCategories.map(String) : undefined,
      supplierId: input.supplierId ? String(input.supplierId) : undefined,
      newSupplier: input.newSupplier
        ? {
            name: String(input.newSupplier.name ?? ''),
            phone: input.newSupplier.phone ? String(input.newSupplier.phone) : undefined,
            email: input.newSupplier.email ? String(input.newSupplier.email) : undefined,
            website: input.newSupplier.website ? String(input.newSupplier.website) : undefined,
          }
        : undefined,
      description: input.description ? String(input.description).slice(0, 30000) : undefined,
    }
    const place = await createLibraryItem(session.sf, kind, clean, { confirmDuplicate: confirmDuplicate === true })
    return { ok: true, place }
  } catch (error) {
    if (error instanceof DuplicateItemError) return { ok: false, error: 'duplicate', matches: error.matches }
    console.error('new library item failed', error)
    return { ok: false, error: error instanceof Error ? error.message : 'failed' }
  }
}

/** A day's title (the day's Day Summary line); a blank title removes it. */
export async function saveDayTitle(tripId: string, day: number, title: string, fromDate: string | null, whereToGoId: string | null) {
  return attempt(tripId, async (client) => {
    if (whereToGoId) ids([whereToGoId])
    const date = fromDate && /^\d{4}-\d{2}-\d{2}$/.test(fromDate) ? fromDate : null
    const id = await setDayTitle(client, tripId, Number(day), String(title ?? ''), {
      recordTypeId: await recordTypeId(client, DAY_TITLE_RECORD_TYPE),
      fromDate: date,
      whereToGoId,
    })
    return id ?? undefined
  })
}

// ---------------------------------------------------------------------------------------
// "Draft from a call" (Peter, Dec 12 2026): a pasted transcript, or a Fathom call the builder
// picks (Dec 14: calls no longer build on their own), fills the Start-without-a-template form.
// The AI only proposes; the builder confirms.
// ---------------------------------------------------------------------------------------

export type CallDraftResult = { ok: true; draft: MatchedDraft } | { ok: false; error: 'invalid' | 'empty' | 'failed'; detail?: string }

/** Read a pasted transcript or notes and propose cities, nights and the call's facts. Writes nothing. */
export async function draftFromText(tripId: string, text: string): Promise<CallDraftResult> {
  const session = await getSession()
  if (!session.can.build || !SF_ID.test(tripId) || typeof text !== 'string') return { ok: false, error: 'invalid' }
  if (text.trim().length < 40) return { ok: false, error: 'empty' }
  try {
    return { ok: true, draft: await draftFromTranscript(session.sf, text.slice(0, MAX_TRANSCRIPT_CHARS)) }
  } catch (error) {
    console.error('draftFromText failed', error)
    return { ok: false, error: 'failed', detail: error instanceof Error ? error.message : String(error) }
  }
}

export type FathomDraftResult =
  | { ok: true; draft: MatchedDraft; source: CallSourceInfo; missing: string[] }
  | { ok: false; error: 'invalid' | 'gone' | 'failed'; detail?: string }

/** "Build from these calls": draft one or several recent Fathom calls together. Writes nothing. */
export async function draftFromFathomCalls(tripId: string | null, recordingIds: number[]): Promise<FathomDraftResult> {
  const session = await getSession()
  const ids = Array.isArray(recordingIds) ? recordingIds.filter((id) => Number.isInteger(id)).slice(0, 5) : []
  if (!session.can.build || (tripId !== null && !SF_ID.test(tripId)) || ids.length === 0) return { ok: false, error: 'invalid' }
  const env = getEnv()
  const keys = { kv: env.SF_TOKENS, apiKey: env.FATHOM_API_KEY, companyDomain: env.ALLOWED_EMAIL_DOMAIN }
  try {
    const calls = await callsByIds(ids, keys)
    if (calls.length === 0) return { ok: false, error: 'gone' }
    const result = await draftFromCalls(session.sf, calls, keys)
    if (!result) return { ok: false, error: 'gone' }
    return { ok: true, ...result }
  } catch (error) {
    console.error('draftFromFathomCalls failed', error)
    return { ok: false, error: 'failed', detail: error instanceof Error ? error.message : String(error) }
  }
}

/** "Not a trip call": take it off the list. */
export async function dismissFathomCall(recordingId: number): Promise<void> {
  const session = await getSession()
  if (!session.can.build || !Number.isInteger(recordingId)) return
  // Off every list: the webhook's copy goes, and a call read from Fathom is marked as not a trip.
  await removeRecordedCall(getEnv().SF_TOKENS, recordingId)
  await markCallsUsed(getEnv().SF_TOKENS, [recordingId], 'dismissed')
}

/** Use the date said on the call as the trip's departure date, only if the trip has none. */
export async function applyCallDeparture(tripId: string, date: string): Promise<boolean> {
  const session = await getSession()
  if (!session.can.build || !SF_ID.test(tripId) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false
  const done = await setDepartureIfEmpty(session.sf, tripId, date)
  if (done) revalidatePath(`/trips/${tripId}`, 'layout')
  return done
}

// ---------------------------------------------------------------------------------------
// "Review the plan" (Peter, Dec 16 2026, from Derek's audit): plan every day with the library,
// answer the questions, then build. Nothing is written until "Build this plan".
// ---------------------------------------------------------------------------------------

export type PlanResult =
  | { ok: true; planned: PlannedTrip; sources: string[]; missing: string[] }
  | { ok: false; error: 'invalid' | 'gone' | 'failed'; detail?: string }

/** Plan the confirmed route day by day from the call(s) or pasted notes. Writes nothing. */
export async function planFromCall(
  tripId: string,
  input: {
    source: CallSourceInfo & { text?: string }
    route: PlanCity[]
    draft: MatchedDraft
    /** "Change the plan": the current plan (with the builder's answers applied) and their typed changes. */
    revise?: { plan: TripPlan; instructions: string } | null
  },
): Promise<PlanResult> {
  const session = await getSession()
  if (!session.can.build || !SF_ID.test(tripId) || !Array.isArray(input?.route) || input.route.length === 0) return { ok: false, error: 'invalid' }
  const env = getEnv()
  const keys = { kv: env.SF_TOKENS, apiKey: env.FATHOM_API_KEY, companyDomain: env.ALLOWED_EMAIL_DOMAIN }
  try {
    let transcript = ''
    let sources: string[] = []
    let missing: string[] = []
    const ids = (input.source.recordingIds ?? []).filter((id) => Number.isInteger(id)).slice(0, 5)
    if (ids.length > 0) {
      const read = await callsTranscript(await callsByIds(ids, keys), keys)
      transcript = read.text
      sources = read.used.map((call) => `${call.title}${call.date ? ` (${call.date})` : ''}`)
      missing = read.missing
    } else if (typeof input.source.text === 'string' && input.source.text.trim().length >= 40) {
      transcript = input.source.text.slice(0, MAX_TRANSCRIPT_CHARS)
      sources = ['Pasted notes or transcript']
    }
    if (!transcript) return { ok: false, error: 'gone' }
    const [trip, cities] = await Promise.all([getTripHeader(session.sf, tripId), listCities(session.sf)])
    const route = input.route.filter((c) => SF_ID.test(c.whereToGoId)).map((c) => ({ whereToGoId: c.whereToGoId, name: c.whereToGoName, nights: c.nights }))
    const planned = await planTrip(session.sf, {
      transcript: transcript.slice(0, MAX_TRANSCRIPT_CHARS),
      route,
      departureDate: trip?.departureDate ?? null,
      facts: draftNote(input.draft, {}),
      revise:
        input.revise && Array.isArray(input.revise.plan?.days) && String(input.revise.instructions ?? '').trim()
          ? { plan: input.revise.plan, instructions: String(input.revise.instructions).trim().slice(0, 2000) }
          : null,
      dayTrips: dayTripPlaces(Array.isArray(input.draft?.otherPlaces) ? input.draft.otherPlaces.map(String) : [], cities, route.map((c) => c.whereToGoId)),
    })
    if (transcript.length > MAX_TRANSCRIPT_CHARS) missing.push(`the end of the transcript (read ${MAX_TRANSCRIPT_CHARS.toLocaleString()} of ${transcript.length.toLocaleString()} characters)`)
    return { ok: true, planned, sources, missing }
  } catch (error) {
    console.error('planFromCall failed', error)
    return { ok: false, error: 'failed', detail: error instanceof Error ? error.message : String(error) }
  }
}

/** "Build this plan": the confirmed plan as lines, the review task, and the calls marked as used. */
export async function buildPlannedTrip(
  tripId: string,
  input: { plan: TripPlan; answers: PlanAnswers; picks?: ItemPicks; route: PlanCity[]; warnings: string[]; call: { draft: MatchedDraft; source: CallSourceInfo } },
): Promise<BuildDaysResult> {
  const session = await getSession()
  if (!session.can.build || !SF_ID.test(tripId)) return { ok: false, error: 'invalid' }
  const route = input.route.filter((c) => SF_ID.test(c.whereToGoId)).map((c) => ({ whereToGoId: c.whereToGoId, name: c.whereToGoName }))
  const plan = applyAnswers(input.plan, input.answers ?? {}, input.picks ?? {})
  const result = await buildFromPlan(session.sf, tripId, plan, route)
  if (!result.ok) return result
  const later = input.plan.questions
    .filter((q) => {
      const answer = (input.answers ?? {})[q.id]
      return answer === undefined || answer === 'later' || (typeof answer === 'object' && !answer?.supplierId)
    })
    .map((q) => `Decision left for later: ${q.text}`)
  const urls = (input.call.source.urls ?? []).filter((url) => /^https:\/\/([a-z0-9-]+\.)*fathom\.(video|ai)\//.test(url)).slice(0, 5)
  try {
    await createReviewTask(session.sf, {
      tripId,
      ownerId: session.salesforceUserId,
      title: input.call.source.title?.slice(0, 200) || 'call notes',
      note: draftNote(input.call.draft, { title: input.call.source.title, urls }),
      todos: [...later, ...result.todos, ...(input.warnings ?? []).map((w) => `Check: ${w}`).slice(0, 15), ...callTodos(input.call.draft, true)],
    })
  } catch (error) {
    console.error('call review task not saved', tripId, error)
  }
  await markCallsUsed(getEnv().SF_TOKENS, (input.call.source.recordingIds ?? []).filter((id) => Number.isInteger(id)).slice(0, 5), tripId)
  // The journey summary right after the build (Derek, Dec 17 2026: it was empty on built trips).
  after(() => writeTripSummary(session.sf, tripId).catch((error) => console.error('trip summary not written', error)))
  revalidatePath(`/trips/${tripId}`, 'layout')
  return { ok: true, created: result.created }
}

// ---------------------------------------------------------------------------------------
// Derek's Dec 17 notes, batch 2: editing items. Read a library place before adding it; see,
// remove and paste a line's photos; correct a place's address and map pin for good; save a
// line with no library item as a new one.
// ---------------------------------------------------------------------------------------

/** A library place's client text, to read before "Add to day". */
export async function placePreview(kind: RowKind, place: { id: string; field: 'supplier' | 'activity'; supplierId: string | null }): Promise<string | null> {
  if (!SF_ID.test(String(place?.id)) || (place.supplierId && !SF_ID.test(place.supplierId))) return null
  const session = await builder()
  const source: TextSource = {
    recordTypeName: RECORD_TYPE_FOR_KIND[kind] ?? 'Excursion',
    supplierId: place.field === 'supplier' ? place.id : place.supplierId,
    activityId: place.field === 'activity' ? place.id : null,
  }
  const texts = await loadLibraryTexts(session.sf, [source])
  return libraryTextFor(source, texts)
}

export interface LinePhoto {
  id: string
  url: string | null
}

/** Every photo on a line (Supplier Booking Images), in order. */
export async function linePhotos(tripId: string, lineId: string): Promise<LinePhoto[]> {
  if (!SF_ID.test(tripId) || !SF_ID.test(lineId)) return []
  const session = await builder()
  const rows = await session.sf.soql<{ Id: string; sugati__SBI_Is_External_Image__c: boolean | null; sugati__SBI_External_Image_URL__c: string | null; sugati__S_SBI_Image_URL__c: string | null }>(
    `SELECT Id, sugati__SBI_Is_External_Image__c, sugati__SBI_External_Image_URL__c, sugati__S_SBI_Image_URL__c
     FROM sugati__SupplierBookingImage__c
     WHERE sugati__SBI_Supplier_Booking__c = ${soqlString(lineId)} AND sugati__SBI_Supplier_Booking__r.sugati__SB_Opportunity__c = ${soqlString(tripId)}
     ORDER BY sugati__SBI_Order__c NULLS LAST, CreatedDate LIMIT 30`,
  )
  return rows.map((row) => ({ id: row.Id, url: lineImageUrl(row) }))
}

/** Take a photo off this trip's line (the library's file stays for other trips). */
export async function removeLinePhoto(tripId: string, lineId: string, imageId: string) {
  return attempt(tripId, async (client) => {
    ids([lineId, imageId])
    const [row] = await client.soql<{ Id: string }>(
      `SELECT Id FROM sugati__SupplierBookingImage__c WHERE Id = ${soqlString(imageId)}
       AND sugati__SBI_Supplier_Booking__c = ${soqlString(lineId)} AND sugati__SBI_Supplier_Booking__r.sugati__SB_Opportunity__c = ${soqlString(tripId)}`,
    )
    if (!row) throw new Error('That photo is not on this line')
    await client.deleteMany([row.Id])
  })
}

/**
 * Correct a place's address and Google Maps link in the library (Derek, Dec 17 2026: "a lot of
 * Google points don't line up"), so this trip and every later one show the right place. A tour or
 * place (What to do) keeps both; a hotel or supplier keeps its street, and a full Google Maps link's
 * coordinates as its pin. A note or city line with no library item yet becomes a City Info item
 * with them (Derek, Dec 18 2026: "it should save as the component it is").
 */
export async function saveLocation(tripId: string, lineId: string, change: { address: string; mapUrl: string }) {
  return attempt(tripId, async (client) => {
    ids([lineId])
    const address = String(change?.address ?? '').replace(/\s+/g, ' ').trim().slice(0, 255)
    const mapUrl = String(change?.mapUrl ?? '').trim()
    if (mapUrl && !isGoogleMapsUrl(mapUrl)) throw new Error('MAP_URL')
    const [line] = await client.soql<{
      RecordType: { Name: string } | null
      sugati__SB_What_to_do__c: string | null
      sugati__SB_Supplier__c: string | null
      sugati__SB_Supplier__r: { Name: string } | null
      sugati__SB_Itinerary_Title__c: string | null
      sugati__SB_Where_to_go__c: string | null
    }>(
      `SELECT RecordType.Name, sugati__SB_What_to_do__c, sugati__SB_Supplier__c, sugati__SB_Supplier__r.Name, sugati__SB_Itinerary_Title__c, sugati__SB_Where_to_go__c
       FROM sugati__Supplier_Booking__c
       WHERE Id = ${soqlString(lineId)} AND sugati__SB_Opportunity__c = ${soqlString(tripId)}`,
    )
    if (!line) throw new Error('That line is not on this trip')
    const placeFields = {
      ...(address ? { Address__c: address } : {}),
      ...(mapUrl ? { sugati_journey__WH_Google_Map_URL__c: mapUrl.slice(0, 255) } : {}),
    }
    const realSupplier = line.sugati__SB_Supplier__c && !/\bTBD\b/i.test(line.sugati__SB_Supplier__r?.Name ?? '')
    const kind = kindOf(line.RecordType?.Name ?? '')
    if (line.sugati__SB_What_to_do__c && kind !== 'stay') {
      await client.update('sugati__Activity__c', line.sugati__SB_What_to_do__c, placeFields)
    } else if (realSupplier) {
      const pin = mapUrl ? coordsFromMapsUrl(mapUrl) : null
      if (mapUrl && !pin && !address) throw new Error('SHORT_MAP_URL')
      await client.update('sugati__Supplier__c', line.sugati__SB_Supplier__c!, {
        ...(address ? { sugati__S_Street__c: address } : {}),
        ...(pin ? { sugati__S_Latitude__c: String(pin.lat), sugati__S_Longitude__c: String(pin.lng) } : {}),
      })
    } else if (['note', 'sight'].includes(kind) && line.sugati__SB_Where_to_go__c) {
      await ensureCityInfoItem(client, lineId, line.sugati__SB_Itinerary_Title__c ?? '', line.sugati__SB_Where_to_go__c, placeFields)
    } else throw new Error('NO_LIBRARY_PLACE')
  })
}

/** A stay's own photos follow it to the hotel it now has (not a TBD placeholder). */
async function adoptLineToSupplier(client: SalesforceClient, lineId: string, supplierId: string) {
  const [line] = await client.soql<{ RecordType: { Name: string } | null; sugati__SB_What_to_do__c: string | null; sugati__SB_Supplier__r: { Name: string } | null }>(
    `SELECT RecordType.Name, sugati__SB_What_to_do__c, sugati__SB_Supplier__r.Name FROM sugati__Supplier_Booking__c WHERE Id = ${soqlString(lineId)}`,
  )
  if (!line || /\bTBD\b/i.test(line.sugati__SB_Supplier__r?.Name ?? '')) return
  if (kindOf(line.RecordType?.Name ?? '') === 'stay' || !line.sugati__SB_What_to_do__c) await adoptLinePhotos(client, lineId, supplierId)
}

/**
 * "+ New supplier" in a line's supplier picker (Derek, Dec 18 2026: "supplier is TBD … but there is
 * nowhere to make your own"): the supplier goes into the library for every builder and onto this
 * line, as "Use" does.
 */
export async function addSupplierToLine(tripId: string, lineId: string, kind: RowKind, input: NewSupplierInput & { whereToGoId?: string }) {
  return attempt(tripId, async (client) => {
    ids([lineId])
    const name = String(input?.name ?? '')
    const supplier = { name, phone: input?.phone ? String(input.phone) : undefined, email: input?.email ? String(input.email) : undefined, website: input?.website ? String(input.website) : undefined }
    // The same checks as a tour's new supplier in "Not in the library? Add it".
    const problem = checkNewItem('tour', { name: 'x', whereToGoId: 'x', newSupplier: supplier })
    if (problem) throw new Error(`INVALID_${problem.toUpperCase()}`)
    const [line] = await client.soql<{ sugati__SB_Where_to_go__c: string | null }>(
      `SELECT sugati__SB_Where_to_go__c FROM sugati__Supplier_Booking__c WHERE Id = ${soqlString(lineId)} AND sugati__SB_Opportunity__c = ${soqlString(tripId)}`,
    )
    if (!line) throw new Error('That line is not on this trip')
    const recordType = SUPPLIER_RECORD_TYPE[kind] ?? SUPPLIER_RECORD_TYPE.tour!
    const supplierId = await client.create(
      'sugati__Supplier__c',
      supplierFields({ ...supplier, recordTypeId: await supplierRecordTypeId(client, recordType), whereToGoId: line.sugati__SB_Where_to_go__c }),
    )
    await setLineSupplier(client, tripId, lineId, supplierId)
    await adoptLineToSupplier(client, lineId, supplierId)
    return lineId
  })
}

/**
 * A hotel's or supplier's contact details (Derek, Dec 18 2026), saved on the supplier in the
 * library, so the booking team and every later trip have them. Not on a TBD placeholder.
 */
export async function saveSupplierContact(tripId: string, lineId: string, change: { phone: string; email: string; website: string }) {
  return attempt(tripId, async (client) => {
    ids([lineId])
    const phone = String(change?.phone ?? '').trim().slice(0, 40)
    const email = String(change?.email ?? '').trim().slice(0, 80)
    const website = String(change?.website ?? '').trim()
    const problem = checkNewItem('stay', { name: 'xx', whereToGoId: 'x', email, website })
    if (problem) throw new Error(`INVALID_${problem.toUpperCase()}`)
    const [line] = await client.soql<{ sugati__SB_Supplier__c: string | null; sugati__SB_Supplier__r: { Name: string } | null }>(
      `SELECT sugati__SB_Supplier__c, sugati__SB_Supplier__r.Name FROM sugati__Supplier_Booking__c
       WHERE Id = ${soqlString(lineId)} AND sugati__SB_Opportunity__c = ${soqlString(tripId)}`,
    )
    if (!line) throw new Error('That line is not on this trip')
    if (!line.sugati__SB_Supplier__c || /\bTBD\b/i.test(line.sugati__SB_Supplier__r?.Name ?? '')) throw new Error('NO_LIBRARY_PLACE')
    const fields = supplierFields({ name: line.sugati__SB_Supplier__r?.Name ?? 'x', recordTypeId: '', whereToGoId: null, phone, email, website })
    await client.update('sugati__Supplier__c', line.sugati__SB_Supplier__c, {
      sugati__S_Phone__c: phone || null,
      sugati__S_Email__c: email || null,
      sugati__S_Website__c: (fields.sugati__S_Website__c as string | undefined) ?? null,
    })
    return lineId
  })
}

// ---------------------------------------------------------------------------------------
// "Tell the AI what went wrong" (Derek, Dec 17 2026, batch 4): the builder's feedback → proposed
// line changes to review, then applied; the general lessons are kept for future plans.
// ---------------------------------------------------------------------------------------

export type FeedbackResult = { ok: true; proposal: FeedbackProposal } | { ok: false; error: string }

/** Read the whole trip (Recommendations lines and client options too) and propose fixes. Writes nothing. */
export async function proposeTripFixes(tripId: string, feedback: string): Promise<FeedbackResult> {
  try {
    if (!SF_ID.test(tripId)) return { ok: false, error: 'invalid' }
    const text = String(feedback ?? '').trim().slice(0, 4000)
    if (text.length < 5) return { ok: false, error: 'empty' }
    const session = await builder()
    const [trip, lines] = await Promise.all([getTripHeader(session.sf, tripId), loadDayLines(session.sf, tripId)])
    const rows: FeedbackLine[] = lines.slice(0, 400).map((l) => ({
      id: l.id,
      day: l.day,
      type: l.recordTypeName,
      title: l.title,
      supplier: l.supplierName,
      place: l.activityName,
      time: l.fromTime,
      text: l.description ? stripHtml(l.description) : null,
      recommendationsOnly: Boolean(l.hideDayByDay),
      option: l.optionNumber ?? null,
    }))
    const raw = await claudeJson({
      apiKey: getEnv().ANTHROPIC_API_KEY,
      system: FEEDBACK_SYSTEM,
      user: feedbackPrompt(trip?.name ?? tripId, rows, text),
      schema: FEEDBACK_SCHEMA as unknown as Record<string, unknown>,
      effort: 'medium',
      maxTokens: 16000,
    })
    const maxDay = Math.max(1, ...lines.map((l) => l.day ?? 1)) + 1
    return { ok: true, proposal: parseProposal(raw, new Set(lines.map((l) => l.id)), maxDay) }
  } catch (error) {
    console.error('proposeTripFixes failed', error)
    return { ok: false, error: error instanceof Error ? error.message : 'failed' }
  }
}

/** Apply the changes the builder kept, and save the lessons they kept. */
export async function applyTripFixes(tripId: string, changes: FeedbackChange[], lessons: string[]): Promise<EditResult & { lessonsSaved?: number }> {
  const session = await builder().catch(() => null)
  const result = await attempt(tripId, async (client) => {
    const list = Array.isArray(changes) ? changes.slice(0, 40) : []
    const removes = list.filter((c) => c.action === 'remove').map((c) => c.lineId)
    for (const change of list) {
      if (change.action === 'update') {
        ids([change.lineId])
        const time = change.time && /^([01]\d|2[0-3]):[0-5]\d$/.test(change.time) ? change.time : undefined
        await updateLineText(client, tripId, change.lineId, {
          ...(change.title ? { title: String(change.title).slice(0, 255) } : {}),
          ...(change.clientText ? { description: toHtml(String(change.clientText).slice(0, 3000)) } : {}),
          ...(time ? { fromTime: time } : {}),
        })
      } else if (change.action === 'move' && Number.isInteger(change.day)) {
        await moveLines(client, tripId, ids([change.lineId]), change.day)
      }
    }
    if (removes.length > 0) await removeLines(client, tripId, ids(removes))
  })
  if (!result.ok) return result
  let lessonsSaved = 0
  const kept = (Array.isArray(lessons) ? lessons : []).map(String).filter((l) => l.trim())
  if (kept.length > 0 && session) lessonsSaved = await addLessons(session.sf, kept, session.name ?? '').catch((error) => {
    console.error('lessons not saved', error)
    return 0
  })
  return { ...result, lessonsSaved }
}
