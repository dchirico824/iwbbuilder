/**
 * Named hotels, tours and travel from a call, laid onto the drafted days (Peter, Dec 12 2026:
 * "check the library and if a match use it").
 *
 * Pure: the name match and where each line goes. A name matches a library item only when every
 * meaningful word of it is in the item's name ("Vatican tour" → "Vatican Museums & Sistine Chapel
 * Tour"); IWB's own picks win a tie. No match: a TBD line titled with the name, flagged for the
 * team. Flights are left to the call notes: Build has no flight line type (Peter to choose one).
 */

import { addDays, type BlankStay, type PlanCity } from './build-layout'
import type { CityExtras } from './transcript-draft'

/** Words that do not identify a place. */
const NOISE = new Set([
  'the', 'a', 'an', 'of', 'in', 'at', 'to', 'and', 'with', 'for', 'on', 'di', 'del', 'della', 'da', 'il', 'la', 'le', 'lo',
  'hotel', 'resort', 'private', 'tour', 'tours', 'visit', 'guided', 'experience', 'excursion', 'trip', 'day', 'half', 'full',
])

function words(name: string): string[] {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 1)
}

/** Singular-ish: "museums" meets "museum", "classes" meets "class". */
function stem(word: string): string {
  if (/(ss|ch|sh|x)es$/.test(word)) return word.slice(0, -2)
  return word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word
}

export interface Named {
  id: string
  name: string
  iwbPick?: number | null
}

/** The library item a spoken name refers to, or null when unsure. */
export function matchLibraryName<T extends Named>(spoken: string, items: readonly T[]): T | null {
  const wanted = [...new Set(words(spoken).filter((word) => !NOISE.has(word)).map(stem))]
  if (wanted.length === 0) return null
  const hits = items
    .map((item) => {
      const have = new Set(words(item.name).map(stem))
      return { item, ok: wanted.every((word) => have.has(word)), extra: have.size - wanted.length }
    })
    .filter((hit) => hit.ok)
  if (hits.length === 0) return null
  // IWB's picks first, then the closest name (fewest extra words).
  hits.sort((a, b) => (a.item.iwbPick ?? Infinity) - (b.item.iwbPick ?? Infinity) || a.extra - b.extra || a.item.name.localeCompare(b.item.name))
  return hits[0].item
}

export type ExtraKind = 'tour' | 'rail' | 'car' | 'travel'

/** A line to add beside the stays. `spoken` is looked up in the library for stays and tours. */
export interface ExtraLine {
  kind: ExtraKind
  day: number
  date: string | null
  whereToGoId: string
  /** The name as said (tours), or the travel line's title. */
  title: string
  /** Look this up in the city's library (tours only). */
  lookUp: boolean
  /** Travel legs: the city left (company defaults go by where a transfer starts). */
  fromWhereToGoId?: string
}

/** The extras for each stay, by position; extras follow their city if the builder reordered the plan. */
export function extrasForPlan(plan: readonly PlanCity[], extras: readonly CityExtras[] | undefined): Array<CityExtras | null> {
  const unused = [...(extras ?? [])]
  return plan.map((city) => {
    const index = unused.findIndex((extra) => extra.whereToGoId === city.whereToGoId)
    return index === -1 ? null : unused.splice(index, 1)[0]
  })
}

const TRAVEL_KIND: Partial<Record<CityExtras['arriveBy'], ExtraKind>> = { train: 'rail', car: 'car', ferry: 'travel' }
const TRAVEL_WORD: Partial<Record<CityExtras['arriveBy'], string>> = { train: 'Train', car: 'Private transfer', ferry: 'Ferry' }

/**
 * Tours go on the stay's full days in order (the day after arrival onwards), more than one a day
 * only when there are more tours than days; a one-night stay gets them on its arrival day. The
 * travel line goes on the arrival day, in the city arrived at.
 */
export function planExtraLines(plan: readonly PlanCity[], stays: readonly BlankStay[], extras: readonly CityExtras[] | undefined): ExtraLine[] {
  const perStay = extrasForPlan(plan, extras)
  const lines: ExtraLine[] = []
  stays.forEach((stay, index) => {
    const extra = perStay[index]
    if (!extra) return
    const travel = index > 0 ? TRAVEL_KIND[extra.arriveBy] : undefined
    if (travel) {
      lines.push({
        kind: travel,
        day: stay.day,
        date: stay.fromDate,
        whereToGoId: stay.whereToGoId,
        title: `${TRAVEL_WORD[extra.arriveBy]} from ${plan[index - 1].whereToGoName} to ${plan[index].whereToGoName}`,
        lookUp: false,
        fromWhereToGoId: plan[index - 1].whereToGoId,
      })
    }
    const fullDays = Math.max(1, stay.nights - 1)
    extra.experiences.forEach((name, n) => {
      const offset = stay.nights > 1 ? 1 + (n % fullDays) : 0
      lines.push({
        kind: 'tour',
        day: stay.day + offset,
        date: stay.fromDate ? addDays(stay.fromDate, offset) : null,
        whereToGoId: stay.whereToGoId,
        title: name,
        lookUp: true,
      })
    })
  })
  return lines
}
