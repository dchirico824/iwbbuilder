/**
 * The client preview (step 5): the trip as the traveller reads it, Journey-style.
 *
 * Built from the same rows as the day view (lib/day-view.ts), so what the builder arranges
 * is what the preview shows:
 * - priced rows → the included option as the main item, alternatives named "Alternative".
 *   No prices and no price differences (decision 16: clients don't see them here);
 * - place rows → "Lunch ideas in Rome": the places with their neighbourhood, grouped by city;
 *   a generic line with no place keeps its own text;
 * - trains and other travel → route and time; notes → their text.
 */

import { buildRows, dayTitleLine, lineLabel, PLACE_KINDS, PRICED_KINDS, type DayLine, type RowKind } from './day-view'
import { decodeEntities, stripHtml } from './html-text'

export interface PreviewPlace {
  name: string
  neighborhood: string | null
  mapUrl?: string | null
}

export type PreviewItem =
  | { type: 'main'; kind: RowKind; title: string; html: string | null; alternatives: string[]; imageUrl?: string | null; mapUrl?: string | null; time?: string | null; lineId?: string }
  | { type: 'ideas'; kind: RowKind; city: string | null; places: PreviewPlace[]; lineId?: string }
  | { type: 'travel'; kind: RowKind; title: string; time: string | null; html: string | null; lineId?: string }
  | { type: 'note'; kind: RowKind; title: string; html: string | null; time?: string | null; lineId?: string }

export interface PreviewDay {
  day: number
  date: string | null
  /** The day's own title (its Day Summary line), as the client sees it. */
  title?: string | null
  items: PreviewItem[]
}

/** Lines the client sees: Sugati's "Show in Itinerary" on, "Hide In Itinerary Day By Day" off. */
export interface PreviewLine extends DayLine {
  activityNeighborhood: string | null
  atAGlance: string | null
  /**
   * Hide In Itinerary Day By Day: shown to the client, but in Journey's Recommendations
   * section rather than on a day. Templates park every city's places on day 1 this way.
   */
  hideDayByDay: boolean
  /** Hide In Itinerary At A Glance: left out of Journey's At a glance overview. */
  hideAtAGlance?: boolean
}

/** One line of the trip's At a glance overview, for the Preview tab's list. */
export interface GlanceRow {
  lineId: string
  day: number
  label: string
  text: string
  /** empty: no At a glance text; bare: it only repeats the line's title. */
  problem: 'empty' | 'bare' | null
}

/**
 * The whole trip's At a glance, day by day (team notes, Dec 15 2026: "where can we see and edit
 * itinerary at a glance"): every line the client sees on a day, a stay or tour by its included
 * option only, minus lines hidden from At a glance.
 */
export function glanceRows(lines: readonly PreviewLine[]): GlanceRow[] {
  const byDay = new Map<number, PreviewLine[]>()
  for (const line of lines) {
    if (line.day === null || line.hideDayByDay) continue
    byDay.set(line.day, [...(byDay.get(line.day) ?? []), line])
  }
  const out: GlanceRow[] = []
  for (const [day, dayLines] of [...byDay.entries()].sort((a, b) => a[0] - b[0])) {
    for (const row of buildRows(dayLines, { glutenFree: false })) {
      const shown = (PRICED_KINDS.includes(row.kind) && row.included ? [row.included] : row.lines) as PreviewLine[]
      for (const line of shown) {
        if (line.hideAtAGlance) continue
        const label = lineLabel(line)
        const text = stripHtml(line.atAGlance).trim()
        const problem = !text ? 'empty' : text.replace(/[.\s]+$/, '').toLowerCase() === label.trim().toLowerCase() ? 'bare' : null
        out.push({ lineId: line.id, day, label, text, problem })
      }
    }
  }
  return out
}

export interface RecommendationGroup {
  city: string | null
  /** The place's first tag (Lunch, Aperitivo, Attraction…), or null for untagged places. */
  topic: string | null
  places: PreviewPlace[]
}

/**
 * Journey's Recommendations section: lines shown to the client but hidden from the day-by-day
 * itinerary, by city, then by the place's first tag, in the template's order.
 */
export function buildRecommendations(lines: readonly PreviewLine[]): RecommendationGroup[] {
  const groups = new Map<string, RecommendationGroup>()
  for (const line of lines) {
    if (!line.hideDayByDay) continue
    const city = line.whereToGoName ?? null
    const topic = (line.activityTags ?? '').split(/[,;]/)[0]?.trim() || null
    const key = `${city ?? ''}|${topic ?? ''}`
    const group = groups.get(key) ?? { city, topic, places: [] }
    const name = line.activityName ?? lineLabel(line)
    if (!group.places.some((p) => p.name === name)) group.places.push({ name, neighborhood: line.activityNeighborhood })
    groups.set(key, group)
  }
  return [...groups.values()]
}

const textOf = (line: PreviewLine) => line.description || line.atAGlance || null

/**
 * A line's From–To time ("15:00–16:00"), or just its From time, or null. Shown on every item
 * that has one, not only trains and transfers: a free afternoon from 3 to 4 pm is the point.
 */
export function timeRange(line: Pick<DayLine, 'fromTime' | 'toTime'>): string | null {
  if (!line.fromTime) return null
  return line.toTime && line.toTime !== line.fromTime ? `${line.fromTime}–${line.toTime}` : line.fromTime
}

const withTime = (line: Pick<DayLine, 'fromTime' | 'toTime'>) => {
  const time = timeRange(line)
  return time ? { time } : {}
}

export function buildPreview(lines: readonly PreviewLine[]): PreviewDay[] {
  const byDay = new Map<number, PreviewLine[]>()
  for (const line of lines) {
    if (line.day === null || line.hideDayByDay) continue
    byDay.set(line.day, [...(byDay.get(line.day) ?? []), line])
  }

  return [...byDay.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([day, dayLines]) => {
      const items: PreviewItem[] = []
      for (const row of buildRows(dayLines, { glutenFree: false })) {
        const rowLines = row.lines as PreviewLine[]
        if (PRICED_KINDS.includes(row.kind) && row.included) {
          const included = row.included as PreviewLine
          items.push({
            type: 'main',
            kind: row.kind,
            title: lineLabel(included),
            html: textOf(included),
            alternatives: row.alternatives.map(lineLabel),
            ...(included.imageUrl ? { imageUrl: included.imageUrl } : {}),
            ...(included.mapUrl ? { mapUrl: included.mapUrl } : {}),
            ...withTime(included),
            lineId: included.id,
          })
        } else if (PLACE_KINDS.includes(row.kind)) {
          // Lines without a place (a template's generic "Lunch is your choice…") keep their text.
          for (const line of rowLines.filter((l) => !l.activityId || !l.activityTags)) {
            items.push({ type: 'note', kind: row.kind, title: lineLabel(line), html: textOf(line), ...withTime(line), lineId: line.id })
          }
          const places = rowLines.filter((l) => l.activityId && l.activityTags)
          const byCity = new Map<string, PreviewLine[]>()
          for (const line of places) {
            const key = line.whereToGoName ?? ''
            byCity.set(key, [...(byCity.get(key) ?? []), line])
          }
          for (const [city, cityLines] of byCity) {
            items.push({
              type: 'ideas',
              kind: row.kind,
              city: city || null,
              lineId: cityLines[0]?.id,
              places: cityLines.map((l) => ({ name: l.activityName ?? lineLabel(l), neighborhood: l.activityNeighborhood, ...(l.mapUrl ? { mapUrl: l.mapUrl } : {}) })),
            })
          }
        } else if (row.kind === 'rail' || row.kind === 'travel') {
          const line = rowLines[0]
          items.push({ type: 'travel', kind: row.kind, title: lineLabel(line), time: timeRange(line), html: textOf(line), lineId: line.id })
        } else {
          const line = rowLines[0]
          items.push({ type: 'note', kind: row.kind, title: lineLabel(line), html: textOf(line), ...withTime(line), lineId: line.id })
        }
      }
      const date = dayLines.find((l) => l.fromDate)?.fromDate ?? null
      const title = dayTitleLine(dayLines)?.title?.trim()
      return { day, date, title: title ? decodeEntities(title) : null, items }
    })
}

/**
 * Itinerary text is HTML (the IWB team's, or the app's own escaped paragraphs). Before it is
 * rendered: no scripts, styles, iframes, event handlers or javascript: links.
 */
export function safeHtml(html: string | null): string {
  if (!html) return ''
  return html
    .replace(/<\s*(script|style|iframe|object|embed)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|style|iframe|object|embed)[^>]*\/?>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*("|')\s*javascript:[^"']*\2/gi, '$1="#"')
}
