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
  /** The line's photos' public links, in their order (the first is its main photo). */
  photoUrls: string[]
}

const RANK: Record<string, number> = { tour: 0, sight: 1, stay: 2, drinks: 3, lunch: 3, dinner: 3, gelato: 3, note: 3, car: 4, rail: 4, travel: 4 }

const sameUrl = (a: string, b: string) => a.replace(/&amp;/g, '&').trim() === b.replace(/&amp;/g, '&').trim()

/**
 * Pure: the best photo per day, as Journey's JSON keys. No photo is used on two days (Peter, Dec
 * 17 2026: the same lunch table on days 3 and 4): a day takes its best item's first photo not used
 * yet, then that item's other photos, then the next item's. Only when every photo of a day is
 * already used does it repeat its best one. `fixed` days (picked by hand) keep theirs and count
 * as used.
 */
export function pickDayCovers(lines: readonly CoverLine[], fixed: Record<string, string> = {}): Record<string, string> {
  const byDay = new Map<number, Array<{ rank: number; order: number; urls: string[] }>>()
  for (const line of lines) {
    if (line.day === null || line.hidden || line.alternative || line.photoUrls.length === 0) continue
    const list = byDay.get(line.day) ?? []
    list.push({ rank: RANK[kindOf(line.recordTypeName)] ?? 3, order: line.order ?? Number.MAX_SAFE_INTEGER, urls: line.photoUrls })
    byDay.set(line.day, list)
  }
  const used: string[] = Object.values(fixed)
  const isUsed = (url: string) => used.some((u) => sameUrl(u, url))
  const covers: Record<string, string> = {}
  for (const day of [...byDay.keys()].sort((a, b) => a - b)) {
    const key = `day_${day}`
    if (fixed[key]) continue
    const ranked = byDay.get(day)!.sort((a, b) => a.rank - b.rank || a.order - b.order)
    const candidates = ranked.flatMap((item) => item.urls)
    const pick = candidates.find((url) => !isUsed(url)) ?? candidates[0]
    covers[key] = pick
    used.push(pick)
  }
  return covers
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

const same = sameUrl

/**
 * Pure: the covers to store. Hand-picked days (a link that is none of the trip's line photos)
 * stay; every other day takes the app's pick; a day with no pick keeps what it had.
 */
export function handPickedCovers(stored: Record<string, string>, linePhotos: readonly string[]): Record<string, string> {
  return Object.fromEntries(Object.entries(stored).filter(([, url]) => !linePhotos.some((photo) => same(photo, url))))
}

export function mergeDayCovers(stored: Record<string, string>, picks: Record<string, string>, linePhotos: readonly string[]): Record<string, string> {
  const fixed = handPickedCovers(stored, linePhotos)
  const merged: Record<string, string> = { ...stored }
  for (const [day, url] of Object.entries(picks)) if (!fixed[day]) merged[day] = url
  const dayNumber = (key: string) => Number(key.slice(4))
  return Object.fromEntries(Object.entries(merged).sort(([a], [b]) => dayNumber(a) - dayNumber(b)))
}

/** Pure: the stored JSON already says this (ignoring key order and escaped ampersands). */
export function sameCovers(a: Record<string, string>, b: Record<string, string>): boolean {
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((key) => b[key] !== undefined && same(a[key], b[key]))
}
