/**
 * The beta digital itinerary (Peter, Dec 18 2026): the trip as a travel magazine, one chapter per
 * city, with a Scroll | Magazine (page-turn) switch. It sits beside Sugati's digital itinerary and
 * replaces nothing.
 *
 * Built from the same client-visible lines and rows as the Preview tab (lib/preview.ts), so it shows
 * exactly what the client would: no prices, no internal notes, alternatives named only.
 */

import { buildPreview, buildRecommendations, type PreviewItem, type PreviewLine, type RecommendationGroup } from './preview'
import { stripHtml } from './html-text'
import { PRICED_KINDS, type RowKind } from './day-view'

export interface MagItem {
  /** "9:15 am", "9:15–10:00 am", or a soft label ("Lunch", "Evening") when the line has no time. */
  time: string
  title: string
  /** Plain client text, paragraphs separated by blank lines. */
  text: string
  /** Short red label: "Private", "Table reserved", "Optional". */
  tag: string | null
  /** A tour or experience: set larger, the day's headline. */
  lead: boolean
  /** Transfers, check-outs and similar: set smaller. */
  quiet: boolean
  image: string | null
  alternatives: string[]
  /** Places for a lunch / aperitivo / dinner ideas item. */
  places: string[]
}

export interface MagDay {
  day: number
  date: string | null
  title: string
  city: string | null
  image: string | null
  image2: string | null
  items: MagItem[]
}

export interface MagStay {
  name: string
  text: string
  image: string | null
  nights: number | null
}

export interface MagChapter {
  city: string
  nights: number | null
  image: string | null
  stays: MagStay[]
  days: MagDay[]
}

export interface Magazine {
  title: string
  names: string[]
  pax: number | null
  departureDate: string | null
  returnDate: string | null
  nights: number | null
  intro: string[]
  consultant: string | null
  cover: string | null
  /** Days before the first city (the flight out), shown before chapter one. */
  prelude: MagDay[]
  chapters: MagChapter[]
  recommendations: RecommendationGroup[]
}

export interface MagazineInput {
  trip: { name: string; departureDate: string | null; returnDate: string | null; nights: number | null; pax: number | null } | null
  names: string[]
  lines: readonly PreviewLine[]
  /** The Your Journey summary (HTML) the itinerary shows. */
  summaryHtml: string | null
  consultant: string | null
}

const QUIET_KINDS: readonly RowKind[] = ['car', 'rail', 'travel']
const SOFT_TIME: Partial<Record<RowKind, string>> = { lunch: 'Lunch', drinks: 'Evening', dinner: 'Dinner', gelato: 'Any time', stay: 'Stay' }

/** "15:00–16:00" → "3:00–4:00 pm"; "09:15" → "9:15 am". */
export function clockRange(range: string | null | undefined): string | null {
  if (!range) return null
  const parts = range.split('–').map((hhmm) => {
    const [h, m] = hhmm.split(':').map(Number)
    if (Number.isNaN(h)) return null
    return { text: `${h % 12 || 12}:${String(m || 0).padStart(2, '0')}`, half: h < 12 ? 'am' : 'pm' }
  })
  if (parts.some((p) => !p)) return range
  const [a, b] = parts as { text: string; half: string }[]
  if (b && a.half === b.half) return `${a.text}–${b.text} ${b.half}`
  return parts.map((p) => `${p!.text} ${p!.half}`).join('–')
}

function tagFor(item: PreviewItem, text: string): string | null {
  if (/\(optional\)/i.test(item.type === 'ideas' ? '' : item.title)) return 'Optional'
  if (item.kind === 'dinner' && /reserv/i.test(`${item.type === 'ideas' ? '' : item.title} ${text}`)) return 'Table reserved'
  if (item.kind === 'tour' && /\bprivate\b/i.test(`${item.type === 'ideas' ? '' : item.title} ${text}`)) return 'Private'
  return null
}

function toItem(item: PreviewItem): MagItem {
  if (item.type === 'ideas') {
    const what = item.kind === 'lunch' ? 'Lunch' : item.kind === 'dinner' ? 'Dinner' : item.kind === 'drinks' ? 'Aperitivo' : 'Ideas'
    return {
      time: SOFT_TIME[item.kind] ?? '',
      title: `${what} ideas${item.city ? ` in ${item.city}` : ''}`,
      text: '',
      tag: null,
      lead: false,
      quiet: false,
      image: null,
      alternatives: [],
      places: item.places.map((p) => (p.neighborhood ? `${p.name} (${p.neighborhood})` : p.name)),
    }
  }
  const text = stripHtml(item.html)
  return {
    time: clockRange(item.time ?? null) ?? SOFT_TIME[item.kind] ?? '',
    title: item.title.replace(/\s*\(optional\)\s*/i, ' ').trim(),
    text,
    tag: tagFor(item, text),
    lead: item.kind === 'tour',
    quiet: QUIET_KINDS.includes(item.kind) || /check[- ]?out/i.test(item.title),
    image: item.type === 'main' ? item.imageUrl ?? null : null,
    alternatives: item.type === 'main' ? item.alternatives : [],
    places: [],
  }
}

/** The city a day belongs to: its stay's city, else the city most of its lines name. */
function dayCity(dayLines: readonly PreviewLine[]): string | null {
  const stay = dayLines.find((l) => l.recordTypeName === 'Accommodation' && l.whereToGoName)
  if (stay) return stay.whereToGoName
  const counts = new Map<string, number>()
  for (const l of dayLines) if (l.whereToGoName) counts.set(l.whereToGoName, (counts.get(l.whereToGoName) ?? 0) + 1)
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}

export function buildMagazine(input: MagazineInput): Magazine {
  const { trip, lines } = input
  const byId = new Map(lines.map((l) => [l.id, l]))
  const days = buildPreview(lines)

  const magDays: MagDay[] = days.map((d) => {
    const dayLines = lines.filter((l) => l.day === d.day && !l.hideDayByDay)
    const items = d.items.map(toItem)
    // Headline photo: the day's tour, then its stay, then anything with a photo.
    const withImage = d.items.filter((i): i is Extract<PreviewItem, { type: 'main' }> => i.type === 'main' && Boolean(i.imageUrl))
    const ranked = [...withImage].sort((a, b) => rank(a.kind) - rank(b.kind))
    return {
      day: d.day,
      date: d.date,
      title: d.title || items.find((i) => i.lead)?.title || items[0]?.title || `Day ${d.day}`,
      city: dayCity(dayLines),
      image: ranked[0]?.imageUrl ?? null,
      image2: ranked.find((i) => i.kind !== ranked[0]?.kind && i.kind !== 'stay')?.imageUrl ?? null,
      items,
    }
  })

  // Chapters: runs of days in the same city. Days before the first city (the flight out) open the
  // magazine; a day with no city of its own (a travel day) stays with the chapter it ends in.
  const prelude: MagDay[] = []
  const chapters: MagChapter[] = []
  for (const day of magDays) {
    const last = chapters[chapters.length - 1]
    if (!day.city) {
      if (last) last.days.push(day)
      else prelude.push(day)
      continue
    }
    if (last && last.city === day.city) last.days.push(day)
    else chapters.push({ city: day.city, nights: null, image: null, stays: [], days: [day] })
  }
  for (const chapter of chapters) {
    const dayNums = new Set(chapter.days.map((d) => d.day))
    const stayItems = days
      .filter((d) => dayNums.has(d.day))
      .flatMap((d) => d.items)
      .filter((i): i is Extract<PreviewItem, { type: 'main' }> => i.type === 'main' && i.kind === 'stay')
    chapter.stays = stayItems.map((s) => {
      const line = s.lineId ? byId.get(s.lineId) : undefined
      return { name: s.title, text: stripHtml(s.html), image: s.imageUrl ?? null, nights: line?.nights ?? null }
    })
    const nights = chapter.stays.reduce((n, s) => n + (s.nights ?? 0), 0)
    chapter.nights = nights || null
    // Opener: a tour photo from the chapter (the city at its best), else any day photo.
    chapter.image = chapter.days.find((d) => d.image && d.items.some((i) => i.lead && i.image === d.image))?.image ?? chapter.days.find((d) => d.image)?.image ?? chapter.stays[0]?.image ?? null
  }

  const intro = stripHtml(input.summaryHtml)
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean)

  return {
    title: trip?.name ?? '',
    names: input.names,
    pax: trip?.pax ?? null,
    departureDate: trip?.departureDate ?? null,
    returnDate: trip?.returnDate ?? null,
    nights: trip?.nights ?? null,
    intro,
    consultant: input.consultant,
    cover: chapters[0]?.image ?? magDays.find((d) => d.image)?.image ?? null,
    prelude,
    chapters,
    recommendations: buildRecommendations(lines),
  }
}

function rank(kind: RowKind): number {
  return kind === 'tour' ? 0 : kind === 'stay' ? 1 : PRICED_KINDS.includes(kind) ? 3 : 2
}
