/**
 * Start step layout: template + chosen cities/nights → the trip's days.
 *
 * Pure (no Salesforce), so the Start panel can count lines in the browser and the server can
 * lay out the same thing when it writes.
 *
 * What a template looks like (measured on the live templates, Dec 9 2026):
 * - A city's STAY is its Accommodation line: Rome from day 2 for 3 nights, Sorrento from
 *   day 5 for 4 nights. That, not `Where to go`, is the reliable city block. Day trips
 *   (Capri from Sorrento) carry their own `Where to go` but sit inside the host city's days.
 * - Days before the first stay (day 1: the international flight, and every city's
 *   recommendation pool) are trip-level.
 * - A stay's last day is the next city's arrival day. Lines on that day that belong to the
 *   city being left (check out, taxi to the station, the train) travel with that city.
 *
 * Nights rule (open question for Derek, see the PR): arrival day and departure day are always
 * kept. Fewer nights drop the template's middle days from the end; more nights add empty days
 * before departure. Days are never repeated, because repeating copies tours and dinners.
 */

export interface LayoutLine {
  id: string
  day: number | null
  order: number | null
  recordTypeName: string
  whereToGoId: string | null
  whereToGoName: string | null
  nights: number | null
  fromDate: string | null
  toDate: string | null
  choiceId: string | null
  optionNumber: number | null
}

export interface StaySegment {
  whereToGoId: string
  whereToGoName: string
  startDay: number
  nights: number
}

export interface PlanCity {
  /** Index into the template's segments, or null for a city swapped in (starts empty). */
  segment: number | null
  whereToGoId: string
  whereToGoName: string
  nights: number
}

export interface PlannedLine<T extends LayoutLine = LayoutLine> {
  line: T
  day: number
  fromDate: string | null
  toDate: string | null
}

const ACCOMMODATION = 'Accommodation'

/** Salesforce Ids are case-sensitive and grow with creation time: compare code units, not locale. */
function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/** The template's stays, in order. Alternatives of one stay (same city, same day) count once. */
export function deriveSegments(lines: readonly LayoutLine[]): StaySegment[] {
  const seen = new Set<string>()
  const segments: StaySegment[] = []
  for (const line of lines) {
    if (line.recordTypeName !== ACCOMMODATION || !line.whereToGoId || line.day === null) continue
    if (!line.nights || line.nights < 1) continue
    const key = `${line.whereToGoId}|${line.day}`
    if (seen.has(key)) continue
    seen.add(key)
    segments.push({
      whereToGoId: line.whereToGoId,
      whereToGoName: line.whereToGoName ?? '',
      startDay: line.day,
      nights: line.nights,
    })
  }
  return segments.sort((a, b) => a.startDay - b.startDay)
}

export type Placement = { kind: 'pre'; day: number } | { kind: 'segment'; segment: number; rel: number } | { kind: 'none' }

/** Which stay a template line belongs to, and on which day of it (0 = arrival). */
export function placeLine(line: LayoutLine, segments: readonly StaySegment[]): Placement {
  if (line.day === null) return { kind: 'none' }
  if (segments.length === 0) return { kind: 'pre', day: line.day }
  if (line.day < segments[0].startDay) return { kind: 'pre', day: line.day }

  let index = 0
  for (let i = 0; i < segments.length; i++) if (segments[i].startDay <= line.day) index = i
  const segment = segments[index]
  const rel = line.day - segment.startDay

  // Arrival day of a later stay: lines of the city being left stay with that city.
  if (rel === 0 && index > 0) {
    const previous = segments[index - 1]
    if (line.whereToGoId === previous.whereToGoId && previous.startDay + previous.nights === line.day) {
      return { kind: 'segment', segment: index - 1, rel: previous.nights }
    }
  }
  return { kind: 'segment', segment: index, rel }
}

/**
 * A template day of a stay (rel) → the new day of that stay, or null if trimmed.
 * `templateNights` = the stay's nights in the template, `nights` = the chosen nights.
 */
export function mapStayDay(rel: number, templateNights: number, nights: number): number | null {
  if (rel <= 0) return 0
  if (rel >= templateNights) return nights + (rel - templateNights) // departure day and after
  return rel <= nights - 1 ? rel : null
}

/** The plan the template itself describes: every stay, its own nights. */
export function defaultPlan(segments: readonly StaySegment[]): PlanCity[] {
  return segments.map((segment, index) => ({
    segment: index,
    whereToGoId: segment.whereToGoId,
    whereToGoName: segment.whereToGoName,
    nights: segment.nights,
  }))
}

export function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

function daysBetween(from: string | null, to: string | null): number {
  if (!from || !to) return 0
  const diff = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000
  return Number.isFinite(diff) && diff > 0 ? Math.round(diff) : 0
}

/** First day of each planned city, after the template's trip-level days. */
export function cityStartDays(segments: readonly StaySegment[], plan: readonly PlanCity[]): number[] {
  const preDays = segments.length > 0 ? segments[0].startDay - 1 : 0
  const starts: number[] = []
  let cursor = preDays + 1
  for (const city of plan) {
    starts.push(cursor)
    cursor += Math.max(1, city.nights)
  }
  return starts
}

/** Total days of the laid-out trip (the last city's departure day). */
export function totalDays(segments: readonly StaySegment[], plan: readonly PlanCity[]): number {
  const starts = cityStartDays(segments, plan)
  if (plan.length === 0) return segments.length > 0 ? segments[0].startDay - 1 : 0
  return starts[starts.length - 1] + Math.max(1, plan[plan.length - 1].nights)
}

/**
 * Lay out the trip. Returns the lines to create, ordered by new day and then the template's
 * own order, each with its new day and dates (dates only when the trip has a departure date).
 */
export function layoutTrip<T extends LayoutLine>(
  lines: readonly T[],
  plan: readonly PlanCity[],
  departureDate: string | null,
): PlannedLine<T>[] {
  const segments = deriveSegments(lines)
  const starts = cityStartDays(segments, plan)
  const planBySegment = new Map<number, number>()
  plan.forEach((city, index) => {
    if (city.segment !== null && !planBySegment.has(city.segment)) planBySegment.set(city.segment, index)
  })

  // Trip-level recommendations for a city that was removed from the plan are dropped with it.
  const keptCities = new Set(plan.map((city) => city.whereToGoId))
  const droppedCities = new Set(segments.map((s) => s.whereToGoId).filter((id) => !keptCities.has(id)))

  const planned: PlannedLine<T>[] = []
  for (const line of lines) {
    const placement = placeLine(line, segments)
    let day: number | null = null
    let stayNights: number | null = null

    if (placement.kind === 'pre') {
      if (line.whereToGoId && droppedCities.has(line.whereToGoId)) continue
      day = placement.day
    } else if (placement.kind === 'segment') {
      const planIndex = planBySegment.get(placement.segment)
      if (planIndex === undefined) continue // city removed
      const city = plan[planIndex]
      const segment = segments[placement.segment]
      const rel = mapStayDay(placement.rel, segment.nights, city.nights)
      if (rel === null) continue // trimmed
      day = starts[planIndex] + rel
      const isTheStay =
        line.recordTypeName === ACCOMMODATION && placement.rel === 0 && line.whereToGoId === segment.whereToGoId
      if (isTheStay) stayNights = city.nights
    }
    if (day === null) continue

    const fromDate = departureDate ? addDays(departureDate, day - 1) : null
    const length = stayNights ?? daysBetween(line.fromDate, line.toDate)
    planned.push({ line, day, fromDate, toDate: fromDate ? addDays(fromDate, length) : null })
  }

  return planned.sort(
    (a, b) =>
      a.day - b.day ||
      (a.line.order ?? Number.MAX_SAFE_INTEGER) - (b.line.order ?? Number.MAX_SAFE_INTEGER) ||
      compareIds(a.line.id, b.line.id),
  )
}

/**
 * Split planned lines for writing: options of one slot become a group whose oldest template
 * line is created first, because the oldest line in a choice group is the one the client sees
 * as included (spec, "What the digital itinerary actually uses: creation order").
 */
export function groupOptions<T extends LayoutLine>(
  planned: readonly PlannedLine<T>[],
): { singles: PlannedLine<T>[]; groups: Array<{ included: PlannedLine<T>; alternatives: PlannedLine<T>[] }> } {
  const byChoice = new Map<string, PlannedLine<T>[]>()
  const singles: PlannedLine<T>[] = []
  for (const item of planned) {
    const choice = item.line.choiceId
    if (!choice) {
      singles.push(item)
      continue
    }
    const members = byChoice.get(choice) ?? []
    members.push(item)
    byChoice.set(choice, members)
  }

  const groups: Array<{ included: PlannedLine<T>; alternatives: PlannedLine<T>[] }> = []
  for (const members of byChoice.values()) {
    if (members.length === 1) {
      singles.push(members[0])
      continue
    }
    const [included, ...rest] = [...members].sort((a, b) => compareIds(a.line.id, b.line.id))
    rest.sort((a, b) => (a.line.optionNumber ?? 0) - (b.line.optionNumber ?? 0) || compareIds(a.line.id, b.line.id))
    groups.push({ included, alternatives: rest })
  }
  return { singles, groups }
}

/** One stay of a trip started without a template: a TBD hotel in the city for its nights. */
export interface BlankStay {
  whereToGoId: string
  day: number
  nights: number
  fromDate: string | null
  toDate: string | null
}

/**
 * "Start without a template" (Peter, Dec 11 2026): the plan's cities back to back from day 1,
 * each a TBD hotel stay, so the day view has its days and cities to build on.
 */
export function blankStays(plan: readonly PlanCity[], departureDate: string | null): BlankStay[] {
  const starts = cityStartDays([], plan)
  return plan.map((city, index) => {
    const nights = Math.max(1, city.nights)
    const fromDate = departureDate ? addDays(departureDate, starts[index] - 1) : null
    return { whereToGoId: city.whereToGoId, day: starts[index], nights, fromDate, toDate: fromDate ? addDays(fromDate, nights) : null }
  })
}
