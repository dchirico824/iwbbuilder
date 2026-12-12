/**
 * My tasks "By trip" (Peter, Dec 11 2026: task lists per client project, in categories "like how
 * we have in Asana"): each trip with its trip-level tasks first, then its booking lines by
 * category, each line keeping its nested tasks. Pure and tested; the trip facts come from one
 * query (lib/salesforce/trip-heads.ts).
 */

import type { CombinedWork, LineGroup } from './combined-work'
import type { AppTask } from './tasks'

export type Category = 'lodging' | 'cars' | 'trains' | 'restaurants' | 'tours' | 'flights' | 'other'

export const CATEGORY_ORDER: readonly Category[] = ['lodging', 'cars', 'trains', 'restaurants', 'tours', 'flights', 'other']

/** A booking line's category from its component type (the record type's label). */
export function categoryOf(componentType: string | null): Category {
  const type = (componentType ?? '').toLowerCase()
  if (/accommodation|hotel|apartment|villa|lodging|room/.test(type)) return 'lodging'
  if (/flight|ferry|aircraft|jet|sea plane/.test(type)) return 'flights'
  if (/rail|train/.test(type)) return 'trains'
  if (/transfer|car|boat|driver|taxi|tuck/.test(type)) return 'cars'
  if (/dinner|lunch|aperitivo|restaurant|breakfast|food|wine/.test(type)) return 'restaurants'
  if (/tour|excursion|experience|activity|meet/.test(type)) return 'tours'
  return 'other'
}

export interface TripHead {
  id: string
  name: string
  clientName: string | null
  departureDate: string | null
  returnDate: string | null
}

export interface TripGroup {
  tripId: string
  head: TripHead
  /** Open tasks on the trip itself (not on a line). */
  tripTasks: AppTask[]
  categories: Array<{ category: Category; groups: LineGroup[] }>
  /** Lines (not dimmed ones) and tasks still open in this trip. */
  open: number
  /** Who holds the trip's lines, by name. */
  bookers: string[]
}

export interface ByTrip {
  trips: TripGroup[]
  /** Tasks with no trip at all. */
  noTrip: AppTask[]
}

/**
 * The one list (combineWork) regrouped by trip. Trips depart soonest first (no date last);
 * within a category, lines keep their order (earliest due first).
 */
export function byTrip(work: CombinedWork, heads: Readonly<Record<string, TripHead>>): ByTrip {
  const trips = new Map<string, TripGroup>()
  const tripFor = (id: string, fallbackName: string | null): TripGroup => {
    let group = trips.get(id)
    if (!group) {
      group = {
        tripId: id,
        head: heads[id] ?? { id, name: fallbackName ?? id, clientName: null, departureDate: null, returnDate: null },
        tripTasks: [],
        categories: [],
        open: 0,
        bookers: [],
      }
      trips.set(id, group)
    }
    return group
  }
  const noTrip: AppTask[] = []

  for (const line of work.groups) {
    const tripId = line.line.tripId
    if (!tripId) continue
    const trip = tripFor(tripId, line.line.tripName)
    const category = categoryOf(line.line.componentType)
    let bucket = trip.categories.find((c) => c.category === category)
    if (!bucket) {
      bucket = { category, groups: [] }
      trip.categories.push(bucket)
    }
    bucket.groups.push(line)
    trip.open += (line.context ? 0 : 1) + line.tasks.length
    const booker = line.line.assigneeName
    if (booker && !line.context && !trip.bookers.includes(booker)) trip.bookers.push(booker)
  }
  for (const task of work.other) {
    if (task.tripId) {
      const trip = tripFor(task.tripId, task.tripName)
      trip.tripTasks.push(task)
      trip.open += 1
    } else noTrip.push(task)
  }
  for (const trip of trips.values()) trip.categories.sort((a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category))
  const sorted = [...trips.values()].sort(
    (a, b) => (a.head.departureDate ?? '9999').localeCompare(b.head.departureDate ?? '9999') || a.head.name.localeCompare(b.head.name),
  )
  return { trips: sorted, noTrip }
}
