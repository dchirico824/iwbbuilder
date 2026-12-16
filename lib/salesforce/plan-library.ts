/**
 * The library the planning AI may choose from (lib/trip-plan.ts): for each city of the confirmed
 * route, its hotels, experiences and dinner restaurants, under short codes (H1, E1, R1…).
 * Archived duplicates are left out. Lists are capped so a big city does not crowd out the rest.
 */

import type { LibraryRef } from '../trip-plan'
import { soqlString, type SalesforceClient } from './client'
import { loadLibrary } from './day-lines'

const CAP = { hotel: 80, experience: 250, restaurant: 150 } as const
const archived = (name: string) => /^z\s*archive\b/i.test(name) || /\bduplicate\b/i.test(name)

export async function loadPlanLibrary(client: SalesforceClient, cities: ReadonlyArray<{ id: string; name: string }>): Promise<LibraryRef[]> {
  const unique = cities.filter((city, i) => cities.findIndex((c) => c.id === city.id) === i)
  const loaded = await Promise.all(
    unique.map(async (city) => {
      const [hotels, experiences, restaurants] = await Promise.all([
        loadLibrary(client, city.id, 'stay'),
        loadLibrary(client, city.id, 'tour'),
        loadLibrary(client, city.id, 'dinner'),
      ])
      return { city, hotels, experiences, restaurants }
    }),
  )
  const refs: LibraryRef[] = []
  const counters = { H: 0, E: 0, R: 0 }
  for (const { city, hotels, experiences, restaurants } of loaded) {
    for (const h of hotels.filter((p) => !archived(p.name)).slice(0, CAP.hotel))
      refs.push({ ref: `H${++counters.H}`, id: h.id, name: h.name, kind: 'hotel', cityId: city.id, city: city.name, supplierId: h.id, detail: [h.rating, ...h.tags].filter(Boolean).join(', ') || null })
    for (const e of experiences.filter((p) => !archived(p.name)).slice(0, CAP.experience))
      refs.push({ ref: `E${++counters.E}`, id: e.id, name: e.name, kind: 'experience', cityId: city.id, city: city.name, supplierId: e.supplierId, detail: e.iwbPick ? 'IWB pick' : null })
    for (const r of restaurants.filter((p) => !archived(p.name)).slice(0, CAP.restaurant))
      refs.push({ ref: `R${++counters.R}`, id: r.id, name: r.name, kind: 'restaurant', cityId: city.id, city: city.name, supplierId: r.supplierId, detail: r.detail })
  }
  return refs
}

/** Day-trip places get their tours only, fewer of them: the hotels and dinners come from the route. */
const DAY_TRIP_CAP = 60
export const MAX_DAY_TRIPS = 8

/**
 * Tours of the places mentioned on the call that are not on the route (Derek, Dec 16 2026: Ravello,
 * Positano, Capri, Umbria… tours were "not in the library" because only the overnight cities were
 * offered). Codes carry on from the route's (E…).
 */
export async function loadDayTripLibrary(
  client: SalesforceClient,
  places: ReadonlyArray<{ id: string; name: string }>,
  after: readonly LibraryRef[],
): Promise<LibraryRef[]> {
  const taken = new Set(after.map((r) => r.cityId))
  const unique = places.filter((p, i) => !taken.has(p.id) && places.findIndex((q) => q.id === p.id) === i).slice(0, MAX_DAY_TRIPS)
  const loaded = await Promise.all(unique.map(async (city) => ({ city, experiences: await loadLibrary(client, city.id, 'tour') })))
  const seenIds = new Set(after.map((r) => r.id))
  let n = after.filter((r) => r.ref.startsWith('E')).length
  const refs: LibraryRef[] = []
  for (const { city, experiences } of loaded) {
    for (const e of experiences.filter((p) => !archived(p.name) && !seenIds.has(p.id)).slice(0, DAY_TRIP_CAP))
      refs.push({ ref: `E${++n}`, id: e.id, name: e.name, kind: 'experience', cityId: city.id, city: city.name, supplierId: e.supplierId, detail: e.iwbPick ? 'IWB pick' : null, dayTrip: true })
  }
  return refs
}

/** Stations and airports by the names the plan uses ("Roma Termini", "FCO"). Unknown names are left out. */
export async function resolveStations(client: SalesforceClient, names: readonly string[]): Promise<Map<string, string>> {
  const wanted = [...new Set(names.map((n) => n.trim()).filter((n) => n.length >= 3))].slice(0, 30)
  if (wanted.length === 0) return new Map()
  const codes = wanted.filter((n) => /^[A-Z]{3}$/.test(n))
  const rows = await client.soql<{ Id: string; Name: string; sugati__AIR_IATA_Code__c: string | null }>(
    `SELECT Id, Name, sugati__AIR_IATA_Code__c FROM sugati__Airport__c
     WHERE Name IN (${wanted.map(soqlString).join(',')})${codes.length ? ` OR sugati__AIR_IATA_Code__c IN (${codes.map(soqlString).join(',')})` : ''}
     LIMIT 200`,
  )
  const found = new Map<string, string>()
  for (const name of wanted) {
    const row = rows.find((r) => r.Name.toLowerCase() === name.toLowerCase() || r.sugati__AIR_IATA_Code__c === name)
    if (row) found.set(name, row.Id)
  }
  return found
}
