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
/**
 * What the small inline map shows (meeting notes, Dec 10: "embed a map in Build so trip
 * builders see where a place is relative to the rest of the day"): the place's coordinates
 * as "lat,lng" when it has them, else its name, address and city as a search. Null when there
 * is nothing to go on. Same order of sources as mapsUrl.
 */
export function mapQuery(...sources: ReadonlyArray<MapSource | null | undefined>): string | null {
  for (const source of sources) {
    const lat = coordinate(source?.latitude)
    const lng = coordinate(source?.longitude)
    if (lat !== null && lng !== null) return `${lat},${lng}`
  }
  for (const source of sources) {
    if (!source?.name?.trim()) continue
    const address = source.address?.trim() ?? ''
    const city = source.city?.trim() && !address.toLowerCase().includes(source.city.trim().toLowerCase()) ? source.city.trim() : ''
    return [source.name.trim(), address, city].filter(Boolean).join(', ')
  }
  return null
}

/** The coordinates in a mapQuery, or null when it is a name search. */
export function queryPoint(query: string | null | undefined): { lat: number; lng: number } | null {
  const match = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(query ?? '')
  return match ? { lat: Number(match[1]), lng: Number(match[2]) } : null
}

/**
 * Google Maps' keyless embed (the "Share > Embed a map" form, no API key): the place, or the
 * walking route to it from `from` when given.
 */
export function mapEmbedUrl(query: string, from?: string | null): string {
  if (from) {
    return `https://maps.google.com/maps?saddr=${encodeURIComponent(from)}&daddr=${encodeURIComponent(query)}&dirflg=w&output=embed`
  }
  return `https://maps.google.com/maps?q=${encodeURIComponent(query)}&z=15&output=embed`
}

/** Straight-line distance in km between two mapQuery values, or null unless both have coordinates. */
export function distanceKm(a: string | null | undefined, b: string | null | undefined): number | null {
  const p = queryPoint(a)
  const q = queryPoint(b)
  if (!p || !q) return null
  const rad = (deg: number) => (deg * Math.PI) / 180
  const dLat = rad(q.lat - p.lat)
  const dLng = rad(q.lng - p.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(p.lat)) * Math.cos(rad(q.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** "350 m" under a kilometre, else "1.2 km". */
export function formatDistance(km: number): string {
  return km < 1 ? `${Math.max(10, Math.round((km * 1000) / 10) * 10)} m` : `${km.toFixed(1)} km`
}

/** A Google Maps link a builder pasted (Share → Copy link, or the address bar). */
export function isGoogleMapsUrl(url: string): boolean {
  return /^https:\/\/(www\.)?(google\.[a-z.]+\/maps|maps\.google\.[a-z.]+|maps\.app\.goo\.gl|goo\.gl\/maps)/i.test(url.trim())
}

/**
 * The coordinates in a full Google Maps link ("…/@41.9022,12.4539,17z", "?q=41.9,12.45",
 * "!3d41.90!4d12.45"), so a hotel's pin can be saved on its supplier. A short maps.app.goo.gl
 * link carries none: null.
 */
export function coordsFromMapsUrl(url: string): { lat: number; lng: number } | null {
  const text = decodeURIComponent(url.trim())
  const patterns = [/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/, /@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/, /[?&](?:q|query|ll)=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/]
  for (const pattern of patterns) {
    const match = pattern.exec(text)
    if (!match) continue
    const lat = Number(match[1])
    const lng = Number(match[2])
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0)) return { lat, lng }
  }
  return null
}
