/**
 * Each day's photo on the digital itinerary (Peter, Dec 17 2026: days showed a car or a water
 * taxi because Journey uses the first item of the day that has a photo). Journey also reads a
 * per-day cover from the itinerary settings (sugati_journey__Day_Cover_Image_JSON__c,
 * {"day_1": "<public file link>", …}), filled by hand on older trips and empty on new ones. The
 * app fills it: per day, a tour first, then other activities (city guides, classes), then the
 * hotel, then meals and notes, and transport only when the day has nothing else.
 *
 * A day whose cover is not a photo of one of the trip's lines was picked by hand in Sugati and
 * is kept. A cover that is a line photo is the app's (or the first-item default) and follows the
 * rule as the trip changes.
 */

import { kindOf } from './day-view'

export interface CoverLine {
  day: number | null
  order: number | null
  recordTypeName: string
  hidden: boolean
  /** Option 2+ of a choice: not what the client sees in the day. */
  alternative: boolean
  /** The line's first photo's public link, or null. */
  photoUrl: string | null
}

const RANK: Record<string, number> = { tour: 0, sight: 1, stay: 2, drinks: 3, lunch: 3, dinner: 3, gelato: 3, note: 3, car: 4, rail: 4, travel: 4 }

/** Pure: the best photo per day, as Journey's JSON keys. */
export function pickDayCovers(lines: readonly CoverLine[]): Record<string, string> {
  const best = new Map<number, { rank: number; order: number; url: string }>()
  for (const line of lines) {
    if (line.day === null || line.hidden || line.alternative || !line.photoUrl) continue
    const rank = RANK[kindOf(line.recordTypeName)] ?? 3
    const order = line.order ?? Number.MAX_SAFE_INTEGER
    const current = best.get(line.day)
    if (!current || rank < current.rank || (rank === current.rank && order < current.order)) best.set(line.day, { rank, order, url: line.photoUrl })
  }
  return Object.fromEntries([...best].sort(([a], [b]) => a - b).map(([day, pick]) => [`day_${day}`, pick.url]))
}

/** Pure: Journey's stored JSON ("{}", blank or { "day_1": "…" }), tolerant of HTML-escaped ampersands. */
export function parseDayCovers(stored: string | null | undefined): Record<string, string> {
  if (!stored?.trim()) return {}
  try {
    const value = JSON.parse(stored) as unknown
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).filter((e): e is [string, string] => /^day_\d+$/.test(e[0]) && typeof e[1] === 'string' && e[1].trim() !== ''))
  } catch {
    return {}
  }
}

const same = (a: string, b: string) => a.replace(/&amp;/g, '&').trim() === b.replace(/&amp;/g, '&').trim()

/**
 * Pure: the covers to store. Hand-picked days (a link that is none of the trip's line photos)
 * stay; every other day takes the app's pick; a day with no pick keeps what it had.
 */
export function mergeDayCovers(stored: Record<string, string>, picks: Record<string, string>, linePhotos: readonly string[]): Record<string, string> {
  const merged: Record<string, string> = { ...stored }
  for (const [day, url] of Object.entries(picks)) {
    const current = stored[day]
    const handPicked = current !== undefined && !linePhotos.some((photo) => same(photo, current))
    if (!handPicked) merged[day] = url
  }
  const dayNumber = (key: string) => Number(key.slice(4))
  return Object.fromEntries(Object.entries(merged).sort(([a], [b]) => dayNumber(a) - dayNumber(b)))
}

/** Pure: the stored JSON already says this (ignoring key order and escaped ampersands). */
export function sameCovers(a: Record<string, string>, b: Record<string, string>): boolean {
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((key) => b[key] !== undefined && same(a[key], b[key]))
}
