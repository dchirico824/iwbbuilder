/**
 * The per-trip journey summary: the overview at the top of Sugati's client itinerary
 * (sugati_journey__Itinerary_Configuration__c.sugati_journey__Trip_Summary_Content__c, shown as
 * "Journey Summary"). The site copies IWB's generic "Italy With Bella specializes exclusively in
 * Italy…" text into every trip; Derek wants an overview of THIS trip instead (meeting notes,
 * Dec 10 2026): "3 nights in Rome: private driving tour, Vatican… 3 nights in Florence: …".
 *
 * Built from what the client sees on the days: the stays (city, nights, hotel) from the included
 * Accommodation lines, each stay's included tours and excursions, and the first and last day.
 * Pure, so it is unit-tested. The text is for the client, so it is English (IWB writes to clients
 * in English), like the itinerary email in lib/workflow.ts.
 */

import { decodeEntities } from './html-text'
import { isDayTitle, kindOf, type RowKind } from './day-view'

export interface SummaryLine {
  id: string
  day: number | null
  recordTypeName: string
  whereToGoId: string | null
  whereToGoName: string | null
  nights: number | null
  choiceId: string | null
  title: string | null
  activityName: string | null
  supplierName: string | null
  /** Journey shows these under Recommendations, not on a day. */
  hideDayByDay?: boolean
  /** Position within the day (Sugati's Order) and From time "HH:MM", for the outline's order. */
  order?: number | null
  fromTime?: string | null
}

export interface SummaryStay {
  city: string
  nights: number | null
  startDay: number
  hotel: string | null
  tours: string[]
}

export interface TripOverview {
  totalDays: number
  firstDay: { day: number; date: string | null; what: string | null }
  lastDay: { day: number; date: string | null; what: string | null }
  stays: SummaryStay[]
}

const compareIds = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/** The lines the client sees on a day, with each option group reduced to its included line. */
function includedDayLines(lines: readonly SummaryLine[]): Array<SummaryLine & { day: number }> {
  const visible = lines.filter((line): line is SummaryLine & { day: number } => line.day !== null && !line.hideDayByDay)
  const firstOfChoice = new Map<string, string>()
  for (const line of visible) {
    if (!line.choiceId) continue
    const current = firstOfChoice.get(line.choiceId)
    if (!current || compareIds(line.id, current) < 0) firstOfChoice.set(line.choiceId, line.id)
  }
  return visible.filter((line) => !line.choiceId || firstOfChoice.get(line.choiceId) === line.id)
}

const label = (line: SummaryLine) => clean(line.title || line.activityName || line.supplierName || '')
/** "Donna Camilla Savelli Hotel (3 nights)" → "Donna Camilla Savelli Hotel". */
const clean = (text: string) => decodeEntities(text).replace(/\s*\(\d+\s+nights?\)\s*$/i, '').trim()

const TRAVEL_KINDS: readonly RowKind[] = ['car', 'rail', 'travel']

/** What a first or last day is about: its transfer or train if it has one, else its first titled line. */
function dayHeadline(dayLines: readonly SummaryLine[]): string | null {
  const titled = dayLines.filter((line) => line.title?.trim())
  const travel = titled.find((line) => TRAVEL_KINDS.includes(kindOf(line.recordTypeName)))
  const pick = travel ?? titled.find((line) => !['lunch', 'drinks', 'gelato', 'dinner'].includes(kindOf(line.recordTypeName)))
  return pick ? label(pick) : null
}

function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

/** The trip as the summary tells it, or null when there is nothing on a day yet. */
export function tripOverview(lines: readonly SummaryLine[], departureDate: string | null): TripOverview | null {
  const dayLines = includedDayLines(lines)
  if (dayLines.length === 0) return null
  const days = dayLines.map((line) => line.day)
  const [first, last] = [Math.min(...days), Math.max(...days)]

  const stayLines = dayLines
    .filter((line) => kindOf(line.recordTypeName) === 'stay' && line.whereToGoName)
    .sort((a, b) => a.day - b.day || compareIds(a.id, b.id))
  const stays: SummaryStay[] = []
  for (const line of stayLines) {
    if (stays.some((stay) => stay.startDay === line.day && stay.city === line.whereToGoName)) continue
    stays.push({ city: line.whereToGoName!, nights: line.nights && line.nights > 0 ? line.nights : null, startDay: line.day, hotel: label(line) || null, tours: [] })
  }
  stays.forEach((stay, index) => {
    // A stay runs until its nights are up, or until the next stay starts when nights is blank.
    const end = stay.nights !== null ? stay.startDay + stay.nights : (stays[index + 1]?.startDay ?? last + 1)
    if (stay.nights === null && stays[index + 1]) stay.nights = stays[index + 1].startDay - stay.startDay
    const tours = dayLines
      .filter((line) => kindOf(line.recordTypeName) === 'tour' && line.day >= stay.startDay && line.day < end)
      .sort((a, b) => a.day - b.day || compareIds(a.id, b.id))
      .map(label)
      .filter(Boolean)
    stay.tours = [...new Set(tours)]
  })

  const on = (day: number) => dayLines.filter((line) => line.day === day).sort((a, b) => compareIds(a.id, b.id))
  const dateOf = (day: number) => (departureDate ? addDays(departureDate, day - 1) : null)
  return {
    totalDays: last - first + 1,
    firstDay: { day: first, date: dateOf(first), what: dayHeadline(on(first)) },
    lastDay: { day: last, date: dateOf(last), what: dayHeadline(on(last)) },
    stays,
  }
}

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function longDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
}

/** "A, B and C". */
function list(items: readonly string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

const nightsIn = (stay: SummaryStay) => (stay.nights ? `${stay.nights} night${stay.nights === 1 ? '' : 's'} in ${stay.city}` : stay.city)

/** The summary as HTML for Trip_Summary_Content__c (Journey renders it as rich text). */
export function summaryHtml(overview: TripOverview): string {
  const parts: string[] = []
  const route = overview.stays.map((stay, index) =>
    index === 0 || !stay.nights ? nightsIn(stay) : `${stay.nights} in ${stay.city}`,
  )
  parts.push(
    `<p>Your ${overview.totalDays}-day journey through Italy${route.length > 0 ? `: ${escape(list(route))}` : ''}.</p>`,
  )
  const dayLine = (heading: string, day: TripOverview['firstDay']) =>
    `<p><b>${escape(heading)}${day.date ? ` · ${escape(longDate(day.date))}` : ''}</b>${day.what ? `: ${escape(day.what)}` : ''}</p>`
  parts.push(dayLine(`Day ${overview.firstDay.day}`, overview.firstDay))
  for (const stay of overview.stays) {
    const details = [stay.hotel ? `${stay.hotel}.` : '', stay.tours.length > 0 ? `${list(stay.tours)}.` : ''].filter(Boolean).join(' ')
    parts.push(`<p><b>${escape(nightsIn(stay))}</b>${details ? `: ${escape(details)}` : ''}</p>`)
  }
  if (overview.lastDay.day !== overview.firstDay.day) parts.push(dayLine(`Day ${overview.lastDay.day}`, overview.lastDay))
  return parts.join('')
}

// ---------------------------------------------------------------------------------------
// The day-by-day outline (Dec 11 2026): what the summary is now. Derek's ChatGPT itineraries read
// "Day 2 — Arrive in Rome: private transfer to Donna Camilla Savelli Hotel; dinner at Evo
// Hosteria", one short entry a day, after a one-line intro.
// ---------------------------------------------------------------------------------------

export interface OutlineDay {
  day: number
  date: string | null
  title: string
  body: string
}

const RESERVATIONS = new Set(['Dinner Reservation', 'Lunch Reservation'])
const SKIPPED = new Set(['Check Out', 'Notes', 'City Info', 'City Guide', 'Time Zone Transition'])
const MAX_WORDS = 25

function byPosition(a: SummaryLine, b: SummaryLine): number {
  return (
    (a.fromTime && b.fromTime ? a.fromTime.localeCompare(b.fromTime) : 0) ||
    (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER) ||
    compareIds(a.id, b.id)
  )
}

/** "Dinner Reservation — Evo Hosteria" → "dinner at Evo Hosteria". */
function reservationPhrase(line: SummaryLine): string {
  const meal = line.recordTypeName.startsWith('Lunch') ? 'lunch' : 'dinner'
  const place = line.activityName || clean(line.title ?? '').replace(/^(dinner|lunch)\s+reservation\s*[—–:-]\s*/i, '')
  return place ? `${meal} at ${place}` : `${meal} reservation`
}

/** One day's sentence: its stay, transfers and trains, tours and reservations, in order. */
function dayBody(
  dayLines: readonly SummaryLine[],
  stayStarting: SummaryStay | null,
  city: string | null,
  /** The first stay's city, on days before it: where the international flight goes. */
  flyingTo: string | null,
): { text: string; booked: boolean } {
  const phrases: string[] = []
  for (const line of [...dayLines].sort(byPosition)) {
    const kind = kindOf(line.recordTypeName)
    if (isDayTitle(line) || SKIPPED.has(line.recordTypeName)) continue
    if (kind === 'stay') {
      if (stayStarting) phrases.push(`check in to ${stayStarting.hotel ?? `your hotel in ${stayStarting.city}`}`)
    } else if (RESERVATIONS.has(line.recordTypeName)) phrases.push(reservationPhrase(line))
    else if (kind === 'car' || kind === 'rail' || kind === 'travel' || kind === 'tour') {
      const text = label(line)
      if (text && text !== line.recordTypeName) phrases.push(text)
      else if (line.recordTypeName === 'Int Flight') phrases.push(flyingTo ? `international flight to ${flyingTo}` : 'international flight')
    }
  }
  if (phrases.length === 0) {
    // Nothing booked: say so, or use the day's free-time line ("Free Day to Explore").
    const free = dayLines.find((line) => line.recordTypeName === 'Free Time' && line.title?.trim())
    return { text: free ? `${clean(free.title!)}.` : city ? `Time to explore ${city} at your own pace.` : '', booked: false }
  }
  // Keep it short: whole phrases up to ~25 words.
  const kept: string[] = []
  let words = 0
  for (const phrase of phrases) {
    const count = phrase.split(/\s+/).length
    if (kept.length > 0 && words + count > MAX_WORDS) break
    kept.push(phrase)
    words += count
  }
  const sentence = kept.join('; ') + (kept.length < phrases.length ? '; and more' : '')
  return { text: `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}.`, booked: true }
}

function shortDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
}

/** Every day from the first to the last, with its heading and one sentence. */
export function journeyOutline(lines: readonly SummaryLine[], departureDate: string | null): { overview: TripOverview; days: OutlineDay[] } | null {
  const overview = tripOverview(lines, departureDate)
  if (!overview) return null
  const dayLines = includedDayLines(lines)
  const titles = new Map<number, string>()
  for (const line of lines) if (line.day !== null && isDayTitle(line) && line.title?.trim()) titles.set(line.day, clean(line.title))
  const stays = overview.stays
  const days: OutlineDay[] = []
  for (let day = overview.firstDay.day; day <= overview.lastDay.day; day++) {
    const on = dayLines.filter((line) => line.day === day)
    const starting = stays.find((stay) => stay.startDay === day) ?? null
    const current = [...stays].reverse().find((stay) => stay.startDay <= day && (stay.nights === null || day < stay.startDay + stay.nights)) ?? null
    const leaving = stays.find((stay) => stay.nights !== null && stay.startDay + stay.nights === day) ?? null
    const city = starting?.city ?? current?.city ?? null
    const body = dayBody(on, starting, city, stays[0] && day < stays[0].startDay ? stays[0].city : null)
    const title =
      titles.get(day) ??
      (starting && stays.indexOf(starting) === 0 ? `Arrive in ${starting.city}`
        : starting ? `${leaving ? `${leaving.city} to ` : 'Travel to '}${starting.city}`
        : day === overview.firstDay.day && !current ? 'Depart for Italy'
        : leaving && !current ? `Depart from ${leaving.city}`
        : city ? (body.booked ? city : `Free day in ${city}`)
        : `Day ${day}`)
    days.push({ day, date: departureDate ? addDays(departureDate, day - 1) : null, title, body: body.text })
  }
  return { overview, days }
}

/** The summary as HTML: a one-line intro, then one short entry per day. */
export function outlineHtml(outline: { overview: TripOverview; days: readonly OutlineDay[] }): string {
  const route = outline.overview.stays.map((stay, index) => (index === 0 || !stay.nights ? nightsIn(stay) : `${stay.nights} in ${stay.city}`))
  const intro = `<p>Your ${outline.overview.totalDays}-day journey through Italy${route.length > 0 ? `: ${escape(list(route))}` : ''}.</p>`
  const days = outline.days.map((day) => {
    const heading = `Day ${day.day}${day.date ? ` · ${shortDate(day.date)}` : ''} — ${day.title}`
    return `<p><strong>${escape(heading)}</strong>${day.body ? `<br>${escape(day.body)}` : ''}</p>`
  })
  return intro + days.join('')
}

// ---------------------------------------------------------------------------------------
// Hand-edit detection. What the app writes starts with a marker holding a hash of the text, so
// the next write can tell its own text (safe to replace) from a summary someone edited in
// Salesforce (kept unless the builder confirms). The marker is an HTML comment: the client never
// sees it.
// ---------------------------------------------------------------------------------------

const MARK = /^\s*<!--\s*iwb-trip-summary:([0-9a-f]{8})\s*-->/

const normalise = (html: string) => html.replace(/\s+/g, ' ').trim()

/** FNV-1a, 32 bits: enough to notice an edit, not a security measure. */
function hash(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

/** The HTML to store: the marker, then the summary. */
export function markSummary(html: string): string {
  return `<!-- iwb-trip-summary:${hash(normalise(html))} -->${html}`
}

/**
 * - empty: nothing there;
 * - default: IWB's generic text the site copies into every trip (the default configuration's);
 * - ours: written by the app and not changed since;
 * - edited: anything else — someone wrote or changed it by hand.
 */
export type SummaryState = 'empty' | 'default' | 'ours' | 'edited'

export function summaryState(current: string | null, defaultContent: string | null): SummaryState {
  if (!current?.trim()) return 'empty'
  if (defaultContent && normalise(current) === normalise(defaultContent)) return 'default'
  const mark = MARK.exec(current)
  if (mark && hash(normalise(current.slice(mark[0].length))) === mark[1]) return 'ours'
  return 'edited'
}

/** The summary without the app's marker, for comparing and showing. */
export function unmarked(html: string | null): string {
  return (html ?? '').replace(MARK, '')
}

export function sameSummary(current: string | null, html: string): boolean {
  return normalise(unmarked(current)) === normalise(html)
}
