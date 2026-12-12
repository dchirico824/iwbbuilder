/**
 * Library text for a line's client description (sugati__SB_Itinerary_Description__c).
 *
 * Sugati's "Refresh all" copies the place's Itinerary Text (sugati__Itinerary_Text__c, the IWB
 * library: Status Approved, Holiday Type "Generic") into the line. Rows are keyed by exactly one
 * of Supplier (hotels), What to do (activities) or Transfer Option. Hotel texts carry "Why
 * consider this stay", Highlights and the "Explore the property" link, which template copies
 * lack (meeting notes, Dec 10 2026). Pure, so the choices below are unit-tested.
 *
 * Which line gets which text:
 * - a stay (Accommodation): its supplier's text;
 * - otherwise the Transfer Option's text, then the activity's, then the supplier's.
 *
 * The trip-wide refresh, and the Start step, use the library text for stays, tours and the city
 * lines (City Info, Free Time, Notes with a library place). Peter's review (Dec 11 2026): template
 * "Welcome to Rome" lines carried an old aperitivo paragraph the library text no longer has, and
 * builders should not have to refresh each line. Measured on the Dec 10 test trip, the library
 * texts for trains, transfers and the generic lunch / aperitivo slots are generic ("Trenitalia
 * operates…") while the template text is about this trip ("Frecciarossa: Roma Termini →
 * Firenze"), so those keep the template's text. Any line can still be refreshed on its own from
 * its details card.
 */

import { kindOf } from './day-view'

export type LibraryField = 'supplier' | 'activity' | 'transfer'

export interface LibraryKey {
  field: LibraryField
  id: string
}

/** What a line needs for its library text. */
export interface TextSource {
  recordTypeName: string
  supplierId: string | null
  activityId: string | null
  transferOptionId?: string | null
}

export function libraryKey(line: TextSource): LibraryKey | null {
  if (kindOf(line.recordTypeName) === 'stay') return line.supplierId ? { field: 'supplier', id: line.supplierId } : null
  if (line.transferOptionId) return { field: 'transfer', id: line.transferOptionId }
  if (line.activityId) return { field: 'activity', id: line.activityId }
  if (line.supplierId) return { field: 'supplier', id: line.supplierId }
  return null
}

/** Every key a line could use: its own first, then the fallbacks (one query reads them all). */
export function candidateKeys(line: TextSource): LibraryKey[] {
  if (kindOf(line.recordTypeName) === 'stay') return line.supplierId ? [{ field: 'supplier', id: line.supplierId }] : []
  const keys: LibraryKey[] = []
  if (line.transferOptionId) keys.push({ field: 'transfer', id: line.transferOptionId })
  if (line.activityId) keys.push({ field: 'activity', id: line.activityId })
  if (line.supplierId) keys.push({ field: 'supplier', id: line.supplierId })
  return keys
}

/** One Itinerary Text row, as read from Salesforce. */
export interface LibraryTextRow {
  /** The record Id, when read for an update ("update the library too"). */
  id?: string
  supplierId: string | null
  activityId: string | null
  transferOptionId: string | null
  status: string | null
  language: string | null
  /** Rows tied to a room type, hotel or stage are variants, not the place's text. */
  variant: boolean
  message: string | null
  lastModified: string
}

export type LibraryTexts = Map<string, string>

const keyOf = (field: LibraryField, id: string) => `${field}:${id.slice(0, 15)}`

/**
 * The row per place: Approved, English or no language, not a variant, not blank. If a place has
 * two, the one with no language wins (IWB's), then the newest.
 */
export function pickRows(rows: readonly LibraryTextRow[]): Map<string, LibraryTextRow> {
  const best = new Map<string, LibraryTextRow>()
  const rank = (row: LibraryTextRow) => (row.language ? 1 : 0)
  for (const row of rows) {
    if (row.status !== 'Approved' || row.variant || !row.message?.trim()) continue
    if (row.language && row.language !== 'English') continue
    const field: LibraryField | null = row.supplierId ? 'supplier' : row.activityId ? 'activity' : row.transferOptionId ? 'transfer' : null
    if (!field) continue
    const key = keyOf(field, (row.supplierId ?? row.activityId ?? row.transferOptionId)!)
    const current = best.get(key)
    if (!current || rank(row) < rank(current) || (rank(row) === rank(current) && row.lastModified > current.lastModified)) {
      best.set(key, row)
    }
  }
  return best
}

/** The text per place (see pickRows for which row wins). */
export function pickTexts(rows: readonly LibraryTextRow[]): LibraryTexts {
  return new Map([...pickRows(rows)].map(([key, row]) => [key, row.message!.trim()]))
}

/**
 * "Update the library too" (meeting notes, Dec 11 2026): the place whose library text a line's
 * edit goes to is the line's own place (libraryKey), never a fallback, so a tour's edit never
 * rewrites its operator's text. Returns the row to update (the one Build reads), or null when
 * the place has no text yet and a new row is needed.
 */
export function libraryRowToUpdate(key: LibraryKey, rows: readonly LibraryTextRow[]): LibraryTextRow | null {
  return pickRows(rows).get(keyOf(key.field, key.id)) ?? null
}

/** Formatting the plain-text box cannot keep (links, bold, headings, lists). */
export function hasRichFormatting(html: string | null | undefined): boolean {
  return /<(a\s|strong|b>|b\s|h[1-6]|ul|ol|li|em>|i>)/i.test(html ?? '')
}

export function libraryTextFor(line: TextSource, texts: LibraryTexts): string | null {
  for (const key of candidateKeys(line)) {
    const text = texts.get(keyOf(key.field, key.id))
    if (text) return text
  }
  return null
}

/** Record types whose library text is a place guide, not a generic slot text. */
const CITY_TEXT_RECORD_TYPES = new Set(['City Info', 'Free Time', 'Notes'])

/** Stays, tours and city lines: the lines the trip-wide refresh touches (see the file comment). */
export function inTripRefresh(line: TextSource): boolean {
  const kind = kindOf(line.recordTypeName)
  return kind === 'stay' || kind === 'tour' || CITY_TEXT_RECORD_TYPES.has(line.recordTypeName)
}

/** Sugati's trigger can set the text in the same save as the insert: allow a minute. */
const CREATION_WINDOW_MS = 60_000

/**
 * Whether a line's description changed after it was created, from the field history of
 * sugati__SB_Itinerary_Description__c (tracked in the org). Long text history has no old or new
 * value, only the time, so any change later than the creation window counts as an edit — in the
 * app, in Sugati's planner or by an earlier refresh.
 */
export function editedAfterCreation(createdDate: string, historyDates: readonly string[]): boolean {
  const created = Date.parse(createdDate)
  return historyDates.some((date) => Date.parse(date) - created > CREATION_WINDOW_MS)
}

export interface RefreshLine extends TextSource {
  id: string
  description: string | null
}

export interface RefreshPlan {
  /** Lines whose description would change, with their new text. */
  changes: Array<{ lineId: string; description: string }>
  /** Lines left alone because their text was edited after they were created. */
  kept: string[]
  /** Lines with no library text. */
  noText: number
  /** Lines already showing their library text. */
  unchanged: number
}

const same = (a: string | null, b: string) => (a ?? '').replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim()

/**
 * What a refresh would do. `edited` is the set of lines edited after creation, or null when that
 * could not be read (then every line counts as possibly edited and is kept unless forced).
 */
export function planRefresh(
  lines: readonly RefreshLine[],
  texts: LibraryTexts,
  edited: ReadonlySet<string> | null,
  options: { overwriteEdited?: boolean } = {},
): RefreshPlan {
  const plan: RefreshPlan = { changes: [], kept: [], noText: 0, unchanged: 0 }
  for (const line of lines) {
    const text = libraryTextFor(line, texts)
    if (!text) plan.noText += 1
    else if (same(line.description, text)) plan.unchanged += 1
    else if (!options.overwriteEdited && line.description?.trim() && (edited === null || edited.has(line.id))) plan.kept.push(line.id)
    else plan.changes.push({ lineId: line.id, description: text })
  }
  return plan
}

/**
 * Template lines for the Start step with the library text in place of the template's (older)
 * description, for the lines the trip-wide refresh covers (inTripRefresh). Other lines keep the
 * template's wording, which is about this trip.
 */
export function withLibraryTexts<T extends TextSource & { itineraryDescription: string | null }>(
  lines: readonly T[],
  texts: LibraryTexts,
): T[] {
  return lines.map((line) => {
    if (!inTripRefresh(line)) return line
    const text = libraryTextFor(line, texts)
    return text ? { ...line, itineraryDescription: text } : line
  })
}
