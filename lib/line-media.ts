/**
 * A line's photo and its Google Maps link (Derek: "can we see pictures or click links to see
 * the location?").
 *
 * Photo: the first of Sugati's Supplier Booking Images, the ones its digital itinerary shows.
 * Most are Salesforce Files, which need a Salesforce login, so they go through the app's
 * /api/line-image proxy; external images are used as they are (https only).
 *
 * Map: the activity's own Google Maps URL if it has one, else its coordinates, else the
 * supplier's, else a search for the place name and city.
 */

export interface LineImageRecord {
  sugati__SBI_Is_External_Image__c?: boolean | null
  sugati__SBI_External_Image_URL__c?: string | null
  sugati__S_SBI_Image_URL__c?: string | null
}

export const LINE_MEDIA_SOQL = `sugati__SB_What_to_do__r.sugati_journey__WH_Google_Map_URL__c,
       sugati__SB_What_to_do__r.sugati__WH_Location__Latitude__s, sugati__SB_What_to_do__r.sugati__WH_Location__Longitude__s,
       sugati__SB_What_to_do__r.Address__c,
       sugati__SB_Supplier__r.sugati__S_Latitude__c, sugati__SB_Supplier__r.sugati__S_Longitude__c,
       sugati__SB_Supplier__r.sugati__S_Street__c, sugati__SB_Supplier__r.sugati__S_City__c,
       sugati__SB_Supplier__r.sugati__S_Phone__c, sugati__SB_Supplier__r.sugati__S_Email__c, sugati__SB_Supplier__r.sugati__S_Website__c,
       (SELECT sugati__SBI_Is_External_Image__c, sugati__SBI_External_Image_URL__c, sugati__S_SBI_Image_URL__c
        FROM sugati__SupplierBookingImages__r ORDER BY sugati__SBI_Order__c NULLS LAST LIMIT 1)`

/** The photo URL the browser can load, or null. */
export function lineImageUrl(image: LineImageRecord | null | undefined): string | null {
  if (!image) return null
  if (image.sugati__SBI_Is_External_Image__c) {
    const url = image.sugati__SBI_External_Image_URL__c?.trim() ?? ''
    return /^https:\/\//i.test(url) ? url : null
  }
  const id = /\/download\/(068[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?)/.exec(image.sugati__S_SBI_Image_URL__c ?? '')?.[1]
  return id ? `/api/line-image/${id}` : null
}

export interface MapSource {
  googleMapUrl?: string | null
  latitude?: number | string | null
  longitude?: number | string | null
  address?: string | null
  name?: string | null
  city?: string | null
}

const coordinate = (value: number | string | null | undefined): number | null => {
  const n = typeof value === 'string' ? Number(value) : value
  return typeof n === 'number' && Number.isFinite(n) && n !== 0 ? n : null
}

/** Google Maps link for the first source that has something to go on, or null. */
export function mapsUrl(...sources: ReadonlyArray<MapSource | null | undefined>): string | null {
  for (const source of sources) {
    if (!source) continue
    const own = source.googleMapUrl?.trim()
    if (own && /^https:\/\/(www\.)?(google\.[a-z.]+\/maps|maps\.google\.[a-z.]+|maps\.app\.goo\.gl|goo\.gl\/maps)/i.test(own)) return own
    const lat = coordinate(source.latitude)
    const lng = coordinate(source.longitude)
    if (lat !== null && lng !== null) return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`
  }
  for (const source of sources) {
    const address = source?.address?.trim() ?? ''
    // Skip the city when the address already names it ("..., Rome" + "Rome").
    const city = source?.city?.trim() && !address.toLowerCase().includes(source.city.trim().toLowerCase()) ? source.city.trim() : ''
    const query = [source?.name?.trim(), address, city].filter(Boolean).join(', ')
    if (query && source?.name) return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`
  }
  return null
}
/**
 * Exact or approximate (meeting notes, Dec 10): a link to the place's own Google Maps URL or to
 * coordinates is exact; a search on the name and address is Google's best guess.
 */
export function mapPrecision(url: string): 'exact' | 'approximate' {
  try {
    const parsed = new URL(url)
    if (!/(^|\.)google\.[a-z.]+$/.test(parsed.hostname) || !parsed.pathname.startsWith('/maps/search')) return 'exact'
    const query = parsed.searchParams.get('query') ?? ''
    return /^\s*-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?\s*$/.test(query) ? 'exact' : 'approximate'
  } catch {
    return 'approximate'
  }
}