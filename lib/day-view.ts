/**
 * The Build tab's day view, as data: a trip's Supplier Booking lines → days → the rows the
 * client sees. Pure, so it is unit-tested and shared by the server page and the browser.
 *
 * Rows follow how the itinerary reads, not one row per Sugati line:
 * - priced components (stay, private car, tour): one row per option group — the included
 *   option (the oldest line in the group, spec "creation order") plus its alternatives;
 * - recommendation types (lunch, aperitivo, gelato, walk-in dinner): one row per type per
 *   day, listing its places (one Sugati line per place);
 * - rail and other travel, and notes: one row per line.
 */

import { decodeEntities } from './html-text'
import { deriveSegments, type LayoutLine } from './build-layout'
import { missingEnds, needsFromTo, type LineTransport, type MissingEnd } from './line-transport'

export interface DayLine extends LayoutLine {
  recordTypeId: string
  supplierId: string | null
  supplierName: string | null
  activityId: string | null
  activityName: string | null
  /** Labels_Tags__c of the line's activity, for the gluten-free check. */
  activityTags: string | null
  title: string | null
  description: string | null
  /** The line in the itinerary's At a glance table (sugati__SB_Itinerary_At_A_Glance__c, HTML). */
  atAGlance?: string | null
  bookingNote: string | null
  /** From time "HH:MM" (sugati__S_SB_From_Time__c): a train's preferred departure. */
  fromTime: string | null
  /** To time "HH:MM" (sugati__S_SB_To_Time__c). */
  toTime: string | null
  /** Internal notes (sugati__SB_Notes__c): staff only, never shown to the client. */
  notes: string | null
  /** From/To, carrier, flight no., check-in, terminals, booking ref (lib/line-transport.ts). */
  transport: LineTransport | null
  needsResearch: boolean
  stage: string | null
  /** First Supplier Booking Image, as a URL the browser can load (lib/line-media.ts). */
  imageUrl?: string | null
  /** Google Maps link for the place (lib/line-media.ts). */
  mapUrl?: string | null
  /** What Build's inline map shows: "lat,lng" or a name search (lib/line-media.ts). */
  mapQuery?: string | null
  /** The activity's address, else the supplier's street and city. */
  placeAddress?: string | null
  /** Supplier contact (Sugati Supplier Phone / Email / Website), staff only. */
  supplierPhone?: string | null
  supplierEmail?: string | null
  supplierWebsite?: string | null
  /** Room type for a stay (sugati__SB_Room_Type__c); blank means Standard. */
  roomType?: string | null
  /** The matching Sugati room type (sugati__SB_Selected_Room_Type__c), when one was picked. */
  roomTypeId?: string | null
  /** The line has a Supplier Cost (its supplier cannot be switched then). */
  hasCost?: boolean
  /** This trip's meeting / pickup point (sugati__SB_Pickup_Point__c). */
  pickupPoint?: string | null
  /** This trip's contact phone or WhatsApp (sugati__SB_Phone_No__c). */
  contactPhone?: string | null
  /** This trip's guide for a tour (IWB_Guide_Name__c). */
  guideName?: string | null
  /** From the place (Activity): its usual meeting point, guide / partner contact and phone. */
  placeMeetingPoint?: string | null
  placeGuideContact?: string | null
  placePhone?: string | null
  /** Recommendations section only (Hide In Itinerary Day By Day): kept out of the day view. */
  hideDayByDay?: boolean
}

export type RowKind = 'stay' | 'car' | 'tour' | 'lunch' | 'drinks' | 'gelato' | 'dinner' | 'rail' | 'travel' | 'sight' | 'note'

export const PRICED_KINDS: readonly RowKind[] = ['stay', 'car', 'tour']
export const PLACE_KINDS: readonly RowKind[] = ['lunch', 'drinks', 'gelato', 'dinner']

/**
 * The starting title of a stay or tour added with "+ Add line" (team notes, Dec 15 2026: a new
 * stay read "Hotel – TBD", the placeholder supplier's name). Client text, so English. Transfers
 * and trains keep no title: their At a glance is built from From/To, and a title would repeat it.
 */
export function newLineTitle(kind: RowKind, city: string | null): string | null {
  const noun = kind === 'stay' ? 'Hotel' : kind === 'tour' ? 'Private tour' : null
  if (!noun) return null
  return city?.trim() ? `${noun} in ${city.trim()}` : noun
}

const KIND_BY_RECORD_TYPE: Record<string, RowKind> = {
  Accommodation: 'stay',
  'Private Road Transfer': 'car',
  Transfer: 'car',
  'Private Speed Boat Transfer': 'car',
  'Private Transfer with Excursion': 'car',
  'Car Hire': 'car',
  Excursion: 'tour',
  Tour: 'tour',
  'Lunch Options': 'lunch',
  'Lunch Reservation': 'lunch',
  'Aperitivo Time': 'drinks',
  Recommendation: 'gelato',
  'Walk In Dinner Options': 'dinner',
  'Dinner Reservation': 'dinner',
  Rail: 'rail',
  Ferry: 'travel',
  'Dom Flights': 'travel',
  'Int Flight': 'travel',
  // City guides and attractions from the library (Peter's Dec 11 review): one line each, like notes.
  'City Info': 'sight',
}

/**
 * The extra "+ Add line" choices (Derek, Dec 17 2026: one per Sugati component): the record type,
 * the row kind it shows as, the title it starts with, and whether the AI writes its client text.
 * "Notes" falls back to Free Time where the org has no Notes record type.
 */
export const MENU_LINES = {
  note: { recordTypes: ['Notes', 'Free Time'], kind: 'note', title: 'Note', aiText: false },
  walkTaxi: { recordTypes: ['Transfer'], kind: 'note', title: 'Walk or Taxi to the Station', aiText: true },
  rental: { recordTypes: ['Car Hire'], kind: 'car', title: 'Rental Car', aiText: false },
  welcome: { recordTypes: ['City Info'], kind: 'sight', title: 'Welcome to {city}', aiText: true },
  timeZone: { recordTypes: ['Notes', 'Free Time'], kind: 'note', title: 'Time Zone Change', aiText: true },
  flight: { recordTypes: ['Int Flight'], kind: 'travel', title: 'Flight', aiText: false },
  ferry: { recordTypes: ['Ferry'], kind: 'travel', title: 'Ferry', aiText: false },
} as const satisfies Record<string, { recordTypes: readonly string[]; kind: RowKind; title: string; aiText: boolean }>

export type MenuLine = keyof typeof MENU_LINES
export const isMenuLine = (choice: string): choice is MenuLine => Object.prototype.hasOwnProperty.call(MENU_LINES, choice)

/** The title a menu line starts with ("Welcome to Cortona"). */
export function menuLineTitle(choice: MenuLine, city: string | null): string {
  const title: string = MENU_LINES[choice].title
  return title.includes('{city}') ? (city ? title.replace('{city}', city) : title.replace(' {city}', '')) : title
}

/** The Supplier Booking record type each "+ Add line" choice creates. */
export const RECORD_TYPE_FOR_KIND: Record<RowKind, string> = {
  stay: 'Accommodation',
  car: 'Private Road Transfer',
  tour: 'Excursion',
  lunch: 'Lunch Options',
  drinks: 'Aperitivo Time',
  gelato: 'Recommendation',
  dinner: 'Walk In Dinner Options',
  rail: 'Rail',
  travel: 'Ferry',
  sight: 'City Info',
  note: 'Free Time',
}

/**
 * Day titles (meeting notes, Dec 11 2026): one "Day Summary" line per day, its Itinerary Title the
 * day's title ("Arrive in Rome", "Florence at your pace"). The record type exists in the org
 * (unused until now); Sugati has no day object or day-title field. It is first in the day and is
 * not a row of its own in Build.
 */
export const DAY_TITLE_RECORD_TYPE = 'Day Summary'
export const isDayTitle = (line: { recordTypeName: string }) => line.recordTypeName === DAY_TITLE_RECORD_TYPE

/** The day's own title line, if it has one with a title. */
export function dayTitleLine<T extends { recordTypeName: string; title?: string | null }>(dayLines: readonly T[]): T | null {
  return dayLines.find((line) => isDayTitle(line)) ?? null
}

export function kindOf(recordTypeName: string): RowKind {
  return KIND_BY_RECORD_TYPE[recordTypeName] ?? 'note'
}

export type RowStatus =
  | { kind: 'tbd' }
  | { kind: 'included'; alternatives: number }
  | { kind: 'places'; count: number }
  | { kind: 'needsGlutenFree'; count: number }
  | { kind: 'research' }
  | { kind: 'note' }

export interface Row {
  key: string
  kind: RowKind
  recordTypeName: string
  /** Every Sugati line this row stands for (what "n Sugati lines" and Remove act on). */
  lineIds: string[]
  /** Priced rows: the included option, then alternatives in option order. */
  included: DayLine | null
  alternatives: DayLine[]
  /** Place rows: one line per place. Other rows: the single line. */
  lines: DayLine[]
  label: string
  status: RowStatus
}

export interface DayContext {
  /** A traveller on the trip is gluten-free (Dietary flag detail mentions gluten/coeliac). */
  glutenFree: boolean
}

const compareIds = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const isTbd = (line: DayLine) => /\bTBD\b/i.test(line.supplierName ?? '') || (!line.supplierId && !line.activityId)
const isGlutenFriendly = (line: DayLine) => /gluten|celiac|coeliac/i.test(`${line.activityTags ?? ''} ${line.activityName ?? ''}`)

/** Position within the day: From Date, then Sugati's Order, then creation. */
/**
 * Position within the day (decision 12): From Date, then From time when both lines have one,
 * then Sugati's Order, then creation. Most lines have no time; trains and flights do.
 */
/**
 * Order within one day. A line with no From date counts as on the day's date: otherwise a
 * dinner or tour with no date always sat above a hotel that has one, whatever its saved
 * Order, and a dragged row snapped back after saving.
 */
function positionIn(dayDate: string | null) {
  return (a: DayLine, b: DayLine): number =>
    (a.fromDate ?? dayDate ?? '').localeCompare(b.fromDate ?? dayDate ?? '') ||
    (a.fromTime && b.fromTime ? a.fromTime.localeCompare(b.fromTime) : 0) ||
    (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER) ||
    compareIds(a.id, b.id)
}

function byPosition(a: DayLine, b: DayLine): number {
  return (
    (a.fromDate ?? '').localeCompare(b.fromDate ?? '') ||
    (a.fromTime && b.fromTime ? a.fromTime.localeCompare(b.fromTime) : 0) ||
    (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER) ||
    compareIds(a.id, b.id)
  )
}

/** Move `dragged` to just before `target` in a list of row keys (drag-and-drop reorder). */
export function reorderKeys(keys: readonly string[], dragged: string, target: string): string[] {
  if (dragged === target || !keys.includes(dragged) || !keys.includes(target)) return [...keys]
  const rest = keys.filter((key) => key !== dragged)
  rest.splice(rest.indexOf(target), 0, dragged)
  return rest
}

const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
const fromMinutes = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`

/**
 * A From time for a timed row dropped between two neighbours, so the time agrees with the new
 * position: halfway between them, or 30 minutes after / before the only timed neighbour.
 * Null when neither neighbour has a time (the Order alone then decides).
 */
export function timeBetween(previous: string | null, next: string | null): string | null {
  if (previous && next) {
    const [a, b] = [toMinutes(previous), toMinutes(next)]
    return fromMinutes(Math.floor((a + Math.max(a, b)) / 2))
  }
  if (previous) return fromMinutes(Math.min(23 * 60 + 59, toMinutes(previous) + 30))
  if (next) return fromMinutes(Math.max(0, toMinutes(next) - 30))
  return null
}

/** The first From time among a row's lines. */
export function rowTime(row: Row): string | null {
  return row.lines.find((line) => line.fromTime)?.fromTime ?? null
}

export function lineLabel(line: DayLine): string {
  // Titles can hold HTML codes from imports ("Rome&#39;s"): show the characters.
  return decodeEntities(line.title || line.activityName || line.supplierName || line.recordTypeName)
}

/** The rows of one day, in itinerary order. */
export function buildRows(dayLines: readonly DayLine[], context: DayContext): Row[] {
  const rows: Array<Row & { first: DayLine }> = []
  const priced = new Map<string, DayLine[]>()
  const places = new Map<string, DayLine[]>()
  const dayDate = dayLines.map((l) => l.fromDate).filter((d): d is string => Boolean(d)).sort()[0] ?? null
  const position = positionIn(dayDate)

  for (const line of [...dayLines].sort(position)) {
    if (isDayTitle(line)) continue
    // A Transfer line with no supplier is a walk or taxi note (Derek, Dec 17 2026), not a car to book.
    const kind = line.recordTypeName === 'Transfer' && !line.supplierId ? 'note' : kindOf(line.recordTypeName)
    if (PRICED_KINDS.includes(kind)) {
      const key = line.choiceId ?? line.id
      priced.set(key, [...(priced.get(key) ?? []), line])
    } else if (PLACE_KINDS.includes(kind)) {
      places.set(line.recordTypeName, [...(places.get(line.recordTypeName) ?? []), line])
    } else {
      rows.push({
        key: line.id,
        kind,
        recordTypeName: line.recordTypeName,
        lineIds: [line.id],
        included: null,
        alternatives: [],
        lines: [line],
        label: lineLabel(line),
        status: kind === 'note' || kind === 'sight' ? { kind: 'note' } : line.needsResearch ? { kind: 'research' } : { kind: 'note' },
        first: line,
      })
    }
  }

  for (const [key, members] of priced) {
    const [included, ...alternatives] = [...members].sort((a, b) => compareIds(a.id, b.id))
    alternatives.sort((a, b) => (a.optionNumber ?? 0) - (b.optionNumber ?? 0) || compareIds(a.id, b.id))
    rows.push({
      key,
      kind: kindOf(included.recordTypeName),
      recordTypeName: included.recordTypeName,
      lineIds: members.map((m) => m.id),
      included,
      alternatives,
      lines: [included, ...alternatives],
      label: lineLabel(included),
      status: isTbd(included) ? { kind: 'tbd' } : { kind: 'included', alternatives: alternatives.length },
      first: [...members].sort(position)[0],
    })
  }

  for (const [recordTypeName, members] of places) {
    const withPlace = members.filter((line) => line.activityId)
    const count = withPlace.length
    const needsGf = context.glutenFree && count > 0 && !withPlace.some(isGlutenFriendly)
    rows.push({
      key: `places:${recordTypeName}`,
      kind: kindOf(recordTypeName),
      recordTypeName,
      lineIds: members.map((m) => m.id),
      included: null,
      alternatives: [],
      lines: members,
      // A place is its activity: on insert Sugati titles every Lunch Options line
      // "Lunch Options — <city>", so the title does not name the place.
      label: members.map((line) => line.activityName ?? lineLabel(line)).join(' · '),
      status: needsGf ? { kind: 'needsGlutenFree', count } : count === 0 ? { kind: 'tbd' } : { kind: 'places', count },
      first: members[0],
    })
  }

  return rows.sort((a, b) => position(a.first, b.first)).map(({ first: _first, ...row }) => row)
}

export function rowNeedsAttention(row: Row): boolean {
  return row.status.kind === 'tbd' || row.status.kind === 'needsGlutenFree' || rowMissingEnds(row) !== null
}

/** A train, transfer or ferry row with no From or To: see missingEnds. */
export function rowMissingEnds(row: Row): MissingEnd | null {
  const line = row.included ?? row.lines[0]
  return line && needsFromTo(line.recordTypeName) ? missingEnds(line.transport) : null
}

export interface DaySummary {
  day: number
  date: string | null
  title: string
  /** The builder's own day title (the day's Day Summary line), or null. */
  customTitle: string | null
  titleLineId: string | null
  whereToGoId: string | null
  cityName: string | null
  lineCount: number
  needsAttention: boolean
}

export interface CityGroup {
  whereToGoId: string | null
  cityName: string | null
  days: DaySummary[]
}

export function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

/**
 * The outline: every day from 1 to the last line's day, grouped by the city stay it falls in
 * (days before the first stay form their own group). A day's title is its first City Info
 * line, else its city.
 */
export function buildOutline(
  lines: readonly DayLine[],
  departureDate: string | null,
  context: DayContext,
): CityGroup[] {
  const segments = deriveSegments(lines)
  const byDay = new Map<number, DayLine[]>()
  for (const line of lines) if (line.day !== null) byDay.set(line.day, [...(byDay.get(line.day) ?? []), line])
  const lastDay = Math.max(0, ...byDay.keys(), ...segments.map((s) => s.startDay + s.nights))

  const groups: CityGroup[] = []
  for (let day = 1; day <= lastDay; day++) {
    const dayLines = byDay.get(day) ?? []
    // The stay a day belongs to: the latest one that has started (a departure day is the next
    // city's arrival day, so it belongs to the city being arrived in).
    let city = null as (typeof segments)[number] | null
    for (const candidate of segments) if (candidate.startDay <= day) city = candidate
    const own = dayTitleLine(dayLines)
    const info = [...dayLines].sort(byPosition).find((line) => line.recordTypeName === 'City Info' && line.title)
    const date = dayLines.find((line) => line.fromDate)?.fromDate ?? (departureDate ? addDays(departureDate, day - 1) : null)
    const summary: DaySummary = {
      day,
      date,
      // Before the first stay there is no city: fall back to the day's first non-place line
      // (the international flight), not the recommendation pool parked there.
      title:
        (own?.title?.trim() ? decodeEntities(own.title.trim()) : null) ??
        info?.title ??
        city?.whereToGoName ??
        [...dayLines].sort(byPosition).filter((line) => !PLACE_KINDS.includes(kindOf(line.recordTypeName))).map(lineLabel)[0] ??
        '',
      whereToGoId: city?.whereToGoId ?? null,
      cityName: city?.whereToGoName ?? null,
      customTitle: own?.title?.trim() ? decodeEntities(own.title.trim()) : null,
      titleLineId: own?.id ?? null,
      lineCount: dayLines.filter((line) => !isDayTitle(line)).length,
      needsAttention: buildRows(dayLines, context).some(rowNeedsAttention),
    }
    const last = groups[groups.length - 1]
    if (last && last.whereToGoId === summary.whereToGoId && last.days[last.days.length - 1]?.day === day - 1) {
      last.days.push(summary)
    } else {
      groups.push({ whereToGoId: summary.whereToGoId, cityName: summary.cityName, days: [summary] })
    }
  }
  return groups
}

/** Gluten-free from the trip's raised traveller flags (the Dietary flag's detail lines). */
export function hasGlutenFree(flags: ReadonlyArray<{ key: string; details: string[] }>): boolean {
  return flags.some((flag) => flag.key === 'Dietary' && flag.details.some((d) => /gluten|celiac|coeliac/i.test(d)))
}

/** The days a place (an activity or a supplier) is already on, for the "On Day n" badge. */
export function daysWithPlace(lines: readonly DayLine[], placeId: string): number[] {
  const days = lines
    .filter((line) => line.day !== null && (line.activityId === placeId || line.supplierId === placeId))
    .map((line) => line.day as number)
  return [...new Set(days)].sort((a, b) => a - b)
}
/**
 * Where a dragged row lands: just above or just below the row it was dropped on, as the drop
 * line showed. (reorderKeys always lands above, which made dragging down feel off by one.)
 */
export function placeKey(keys: readonly string[], dragged: string, target: string, position: 'before' | 'after'): string[] {
  if (dragged === target || !keys.includes(dragged) || !keys.includes(target)) return [...keys]
  const rest = keys.filter((key) => key !== dragged)
  rest.splice(rest.indexOf(target) + (position === 'after' ? 1 : 0), 0, dragged)
  return rest
}

/** Rows in a pending order (an optimistic move still saving); rows it does not name keep their place at the end. */
export function inOrder<T extends { key: string }>(rows: readonly T[], keys: readonly string[] | null): T[] {
  if (!keys) return [...rows]
  const rank = new Map(keys.map((key, index) => [key, index]))
  return [...rows].sort((a, b) => (rank.get(a.key) ?? keys.length) - (rank.get(b.key) ?? keys.length))
}
/**
 * A day's date with its weekday (Peter's Dec 11 review: "put the days of the week somewhere"):
 * 'short' = "Thu 12 Mar" for the outline, 'long' = "Thursday 12 March" for the day header.
 */
export function weekdayDate(iso: string, locale: 'en' | 'it', style: 'short' | 'long' = 'short'): string {
  const date = new Date(`${iso.slice(0, 10)}T12:00:00Z`)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleDateString(locale === 'it' ? 'it-IT' : 'en-GB', {
    weekday: style,
    day: 'numeric',
    month: style,
    timeZone: 'UTC',
  })
}

/**
 * The line of a multi-pick slot (several lunch / aperitivo places on one day) whose client text
 * the itinerary shows: Journey shows the option with the lowest Order, so the panel edits that
 * line's title and text.
 */
export function clientTextLine<T extends { id: string; order?: number | null }>(lines: readonly T[]): T | null {
  return (
    [...lines].sort(
      (a, b) => (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER) || compareIds(a.id, b.id),
    )[0] ?? null
  )
}
