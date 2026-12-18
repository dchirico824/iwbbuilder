/**
 * "Not in the library? Add it" (meeting notes, Dec 11 2026): a builder adds a hotel, transfer
 * company, tour or place that the library does not have yet, from Build's line panel, and it goes
 * on the day at once. Derek's worry is duplicates, so the panel searches every city for names like
 * it first, and the server refuses an exact match in the same city unless the builder confirms.
 *
 * Which record the new item is, per kind of row (fields that already exist; no new schema):
 * - stay: a Supplier, record type Lodging (IWB's hotel import, Dec 3 2026), with its contact fields;
 * - car: a Supplier, record type Transfer;
 * - tour: an Activity ("What to do") with its Supplier: an existing one, or a new Supplier of
 *   record type Activity. Build's tour library only lists activities that have a supplier;
 * - lunch / drinks / gelato / dinner: an Activity with no supplier (a recommendation nobody
 *   invoices), tagged so the slot's library filter finds it (Labels_Tags__c + Excursion Categories).
 *
 * Pure, so the rules are unit-tested; lib/salesforce/new-library-item.ts does the reads and writes.
 */

import type { RowKind } from './day-view'
import { coordsFromMapsUrl, isGoogleMapsUrl } from './line-media'
import { normalise } from './place-expansion'

export type NewItemObject = 'supplier' | 'activity'

/** The kinds of row that can take a new library item. */
export const NEW_ITEM_KINDS: readonly RowKind[] = ['stay', 'car', 'tour', 'lunch', 'drinks', 'gelato', 'dinner', 'sight']

export function objectFor(kind: RowKind): NewItemObject | null {
  if (kind === 'stay' || kind === 'car') return 'supplier'
  if (NEW_ITEM_KINDS.includes(kind)) return 'activity'
  return null
}

/** Supplier record type for a new stay / transfer, and for a tour's new supplier. */
export const SUPPLIER_RECORD_TYPE: Partial<Record<RowKind, string>> = {
  stay: 'Lodging',
  car: 'Transfer',
  tour: 'Activity',
}

/** The category (and tag) a new place gets so the slot's library lists it. */
export const PLACE_CATEGORY: Partial<Record<RowKind, string>> = {
  lunch: 'Lunch',
  drinks: 'Aperitivo',
  gelato: 'Gelato',
  dinner: 'Dinner',
  // A city line is City Info, never an attraction (Derek, Dec 18 2026: "Welcome to Florence" saved
  // as "New attraction" and was refused). Attractions are added from the Also a… list.
  sight: 'City Info',
}

/** Extra categories a builder can add to a place (existing Excursion Categories values). */
export const EXTRA_CATEGORIES = [
  'Restaurant',
  'Pizza',
  'Street Food',
  'Wine Bar',
  'Rooftop Bar',
  'Cafe & Sweets',
  'Bakery/Pastry',
  'Food Experience',
  'Do & See',
  'Museum',
  'Church',
  'Viewpoint',
  'Walk',
  'Shopping',
  'Attraction',
] as const

export interface NewSupplierInput {
  name: string
  phone?: string
  email?: string
  website?: string
}

export interface NewItemInput {
  name: string
  whereToGoId: string
  address?: string
  phone?: string
  email?: string
  website?: string
  /** Stays: stars, "1"–"5". */
  rating?: string
  /** Places and tours. */
  neighborhood?: string
  /** Tours: the usual meeting point. */
  meetingPoint?: string
  /** Tours and places: the Google Maps link (Share → Copy link). */
  mapUrl?: string
  /** Places: categories added to the slot's own one. */
  extraCategories?: string[]
  /** Tours: the existing supplier that runs it … */
  supplierId?: string
  /** … or a new one. */
  newSupplier?: NewSupplierInput
  /** Client text: becomes the item's library text, and the line's. */
  description?: string
}

export type NewItemProblem = 'name' | 'city' | 'email' | 'website' | 'mapUrl' | 'rating' | 'supplier' | 'supplierEmail' | 'supplierWebsite'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const clean = (value: string | undefined) => (value ?? '').trim()

/** A website as Salesforce's URL field takes it: "www.x.it" becomes "https://www.x.it". */
export function normaliseWebsite(value: string | undefined): string {
  const text = clean(value)
  if (!text) return ''
  return /^https?:\/\//i.test(text) ? text : `https://${text}`
}

function validWebsite(value: string | undefined): boolean {
  const text = normaliseWebsite(value)
  if (!text) return true
  try {
    const url = new URL(text)
    return url.hostname.includes('.') && text.length <= 255
  } catch {
    return false
  }
}

/** The first thing wrong with the form, or null. */
export function checkNewItem(kind: RowKind, input: NewItemInput): NewItemProblem | null {
  if (clean(input.name).length < 2 || clean(input.name).length > 80) return 'name'
  if (!clean(input.whereToGoId)) return 'city'
  if (clean(input.email) && !EMAIL.test(clean(input.email))) return 'email'
  if (!validWebsite(input.website)) return 'website'
  if (clean(input.mapUrl) && !isGoogleMapsUrl(clean(input.mapUrl))) return 'mapUrl'
  if (clean(input.rating) && !/^[1-5]$/.test(clean(input.rating))) return 'rating'
  if (kind === 'tour') {
    if (!clean(input.supplierId) && !clean(input.newSupplier?.name)) return 'supplier'
    if (!clean(input.supplierId) && input.newSupplier) {
      if (clean(input.newSupplier.name).length < 2) return 'supplier'
      if (clean(input.newSupplier.email) && !EMAIL.test(clean(input.newSupplier.email))) return 'supplierEmail'
      if (!validWebsite(input.newSupplier.website)) return 'supplierWebsite'
    }
  }
  return null
}

const STOP_WORDS = new Set(['the', 'and', 'del', 'della', 'delle', 'dei', 'di', 'da', 'la', 'il', 'lo', 'le', 'hotel', 'ristorante', 'bar', 'trattoria', 'osteria'])

/** The words a duplicate search looks for: the two longest that say something. */
export function searchWords(name: string): string[] {
  const words = normalise(name)
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 3 && !STOP_WORDS.has(word))
  return [...new Set(words)].sort((a, b) => b.length - a.length).slice(0, 2)
}

/**
 * How alike two names are, 0–1: shared words over the shorter name's words ("Hotel Artemide" and
 * "Artemide" = 1). Generic words (hotel, ristorante…) do not count.
 */
export function nameSimilarity(a: string, b: string): number {
  const words = (text: string) => new Set(normalise(text).split(/[^a-z0-9]+/).filter((w) => w.length >= 2 && !STOP_WORDS.has(w)))
  const left = words(a)
  const right = words(b)
  if (left.size === 0 || right.size === 0) return normalise(a) === normalise(b) ? 1 : 0
  let shared = 0
  for (const word of left) if (right.has(word)) shared++
  return shared / Math.min(left.size, right.size)
}

export interface SimilarItem {
  id: string
  name: string
  cityId: string | null
  cityName: string | null
  /** Supplier record type, or "Place" / "Tour" for activities. */
  type: string | null
  /** Activities: the supplier behind a tour, written on the line with it. */
  supplierId?: string | null
}

export interface RankedSimilar extends SimilarItem {
  sameCity: boolean
  /** Same name (ignoring case, accents and punctuation) in the same city: a duplicate. */
  exact: boolean
}

/** Candidates worth showing (similarity ≥ 0.5), same city and closest first, at most 8. */
export function rankSimilar(name: string, cityId: string | null, candidates: readonly SimilarItem[]): RankedSimilar[] {
  const key = normalise(name).replace(/[^a-z0-9]/g, '')
  const city = cityId?.slice(0, 15) ?? null
  return candidates
    .map((item) => {
      const sameCity = Boolean(city && item.cityId?.slice(0, 15) === city)
      return {
        ...item,
        sameCity,
        exact: sameCity && normalise(item.name).replace(/[^a-z0-9]/g, '') === key,
        score: nameSimilarity(name, item.name),
      }
    })
    .filter((item) => item.score >= 0.5)
    .sort((a, b) => Number(b.exact) - Number(a.exact) || Number(b.sameCity) - Number(a.sameCity) || b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, 8)
    .map(({ score: _score, ...item }) => item)
}

/** Salesforce fields for a new Supplier (a stay, a transfer company, or a tour's operator). */
export function supplierFields(input: {
  name: string
  recordTypeId: string
  whereToGoId: string | null
  address?: string
  phone?: string
  email?: string
  website?: string
  rating?: string
  /** A full Google Maps link's coordinates become the supplier's pin (a short link has none). */
  mapUrl?: string
}): Record<string, unknown> {
  const fields: Record<string, unknown> = {
    Name: clean(input.name).slice(0, 80),
    RecordTypeId: input.recordTypeId,
    // IWB's suppliers are paid in euros (Lodging / Activity / Transfer imports).
    sugati__S_Supplier_Currency__c: 'EUR',
  }
  if (input.whereToGoId) fields.sugati__S_Where_to_go__c = input.whereToGoId
  if (clean(input.address)) fields.sugati__S_Street__c = clean(input.address).slice(0, 255)
  if (clean(input.phone)) fields.sugati__S_Phone__c = clean(input.phone).slice(0, 40)
  if (clean(input.email)) fields.sugati__S_Email__c = clean(input.email).slice(0, 80)
  if (clean(input.website)) fields.sugati__S_Website__c = normaliseWebsite(input.website)
  if (clean(input.rating)) fields.sugati__S_Rating__c = clean(input.rating)
  const pin = clean(input.mapUrl) ? coordsFromMapsUrl(clean(input.mapUrl)) : null
  if (pin) {
    fields.sugati__S_Latitude__c = String(pin.lat)
    fields.sugati__S_Longitude__c = String(pin.lng)
  }
  return fields
}

/** Salesforce fields for a new Activity: a tour (with its supplier) or a recommendation place. */
export function activityFields(kind: RowKind, input: NewItemInput, supplierId: string | null): Record<string, unknown> {
  const fields: Record<string, unknown> = {
    Name: clean(input.name).slice(0, 80),
    sugati__WH_Where_to_go__c: input.whereToGoId,
  }
  if (supplierId) fields.sugati__WH_Supplier__c = supplierId
  if (clean(input.address)) fields.Address__c = clean(input.address)
  if (clean(input.phone)) fields.Phone__c = clean(input.phone).slice(0, 40)
  if (clean(input.website)) fields.Website__c = normaliseWebsite(input.website)
  if (clean(input.neighborhood)) fields.Neighborhood__c = clean(input.neighborhood).slice(0, 255)
  if (kind === 'tour' && clean(input.meetingPoint)) fields.Meeting_Point__c = clean(input.meetingPoint).slice(0, 255)
  if (clean(input.mapUrl) && isGoogleMapsUrl(clean(input.mapUrl))) fields.sugati_journey__WH_Google_Map_URL__c = clean(input.mapUrl).slice(0, 255)
  const own = PLACE_CATEGORY[kind]
  if (own) {
    const extras = (input.extraCategories ?? []).filter((c) => (EXTRA_CATEGORIES as readonly string[]).includes(c))
    const categories = [...new Set([own, ...extras])]
    // Both, as IWB's import keeps them: the slot's library filters on the tag text.
    fields.sugati__S_WH_Excursion_Categories__c = categories.join(';')
    fields.Labels_Tags__c = categories.join(', ').slice(0, 255)
  }
  return fields
}
