/**
 * A city's Recommendation rows: the places the client's digital itinerary lists in its
 * Recommendations section (Hide In Itinerary Day By Day on, parked on Day 1). Templates carry
 * them (48–246 per template); a trip built from scratch, or a city swapped in at the Start step,
 * gets them from the city's bundle (IWB_City_Bundle_Item__mdt, the IWBCityRecommendations Apex,
 * which skips places already on the trip). Pure, so it is unit-tested.
 */

import type { PlanCity } from './build-layout'

/** Cities of a Start-step plan that the template does not cover (swapped in): they need their bundle. */
export function swappedInCities(plan: readonly PlanCity[]): string[] {
  return [...new Set(plan.filter((city) => city.segment === null).map((city) => city.whereToGoId))]
}

/**
 * Lines the itinerary shows only in its Recommendations section, never on a day. The Build tab
 * keeps them out of the day view: on Day 1 they made one "place" row of ~200 places that a single
 * Remove deleted (Dec 10 2026, trip 006P100000gIMpvIAG lost its 199 that way).
 */
export function splitParked<T extends { hideDayByDay?: boolean }>(lines: readonly T[]): { dayLines: T[]; parked: T[] } {
  const dayLines: T[] = []
  const parked: T[] = []
  for (const line of lines) (line.hideDayByDay ? parked : dayLines).push(line)
  return { dayLines, parked }
}
