/**
 * The library the planning AI may choose from (lib/trip-plan.ts): for each city of the confirmed
 * route, its hotels, transfer suppliers, experiences and dinner restaurants, under short codes
 * (H1, T1, E1, R1…), plus the tours of day-trip places mentioned on the call.
 *
 * Dec 16 2026 (Derek's testing):
 * - Fetched in five queries for all cities together: one set of queries per city ran "Plan the
 *   days" past the Workers subrequest limit.
 * - It learns from use: how often the team booked each supplier or item in that city (past two
 *   years, TEST trips left out) ranks it first and is shown to the AI as "booked N×", so the
 *   suppliers the team always uses (Venice Water Taxi for Venice transfers) win by default.
 *
 * Archived duplicates and TBD placeholders are left out. Lists are capped so a big city does not
 * crowd out the rest.
 */

import type { LibraryRef } from '../trip-plan'
import { normalise } from '../place-expansion'
import { stripHtml } from '../html-text'
import { soqlString, type SalesforceClient } from './client'
import { loadCityLibraryTexts } from './itinerary-text'
import { STAY_RECORD_TYPES, TRANSFER_RECORD_TYPES } from './library'

const CAP = { hotel: 60, transfer: 15, experience: 200, restaurant: 100, general: 80, dayTrip: 50 } as const
export const MAX_DAY_TRIPS = 8
const archived = (name: string) => /^z\s*archive\b/i.test(name) || /\bduplicate\b/i.test(name) || /\bTBD\b/i.test(name)
const list = (values: readonly string[]) => values.map(soqlString).join(',')
const short = (id: string | null | undefined) => (id ?? '').slice(0, 15)

/** Line record types that count as a transfer when learning which supplier the team uses ("Lodging to Airport", "Airport To Lodging", "Private Road Transfer"…). */
const TRANSFER_LINE_TYPES = /transfer|taxi|boat|water|driver|airport|station|\bport\b/i

export interface LibraryRows {
  suppliers: Array<{ Id: string; Name: string; Rating: string | null; Label: string | null; CityId: string; Kind: 'hotel' | 'transfer' }>
  activities: Array<{ Id: string; Name: string; Tags: string | null; SupplierId: string | null; CityId: string; SupplierName?: string | null }>
  picks: Array<{ ActivityId: string | null; ItemName: string | null; CityId: string | null }>
  /** Lines booked: supplier, activity, city, line record type and how many. */
  usage: Array<{ SupplierId: string | null; ActivityId: string | null; CityId: string | null; RecordType: string | null; Count: number }>
  /** Supplier names for used suppliers not in `suppliers` (transfer companies of another record type). */
  usedSuppliers: Array<{ Id: string; Name: string }>
  /** Library text per place, keyed "activity:<id15>" / "supplier:<id15>" (lib/itinerary-text.ts). */
  texts?: ReadonlyMap<string, string>
}

/** Common words that say nothing about what an item is. */
const STOP = new Set(
  'about above after again along also among around because been before being below between both bring could during each enjoy every experience from great have here into just local makes more most much only other our over really should some such take than that their them then there these they this those through tour tours trip under until very visit what when where which while will with would your youll'.split(' '),
)
const words = (text: string) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[a-z]{5,}/g) ?? []

/**
 * Pure: what the planner sees of an item's library text (Peter, Dec 17 2026: a limoncello tasting
 * heard on the call is in Sorrento Vibes' text, not its name). The opening words, plus the words
 * of the text that were also said on the call (only words most items don't share).
 */
export function aboutText(text: string | null | undefined, heard: ReadonlySet<string>, common: ReadonlySet<string> = new Set()): string | null {
  const plain = stripHtml(text ?? '').replace(/\s+/g, ' ').trim()
  if (!plain) return null
  const opening = plain.length > 140 ? `${plain.slice(0, 140).replace(/\s+\S*$/, '')}…` : plain
  const shown = new Set(words(opening))
  const said = [...new Set(words(plain))].filter((w) => heard.has(w) && !shown.has(w) && !STOP.has(w) && !common.has(w)).slice(0, 6)
  return `“${opening}”${said.length ? ` mentions: ${said.join(', ')}` : ''}`
}

/** Words of the call, for aboutText. */
export function heardWords(transcript: string): Set<string> {
  return new Set(words(transcript))
}

/** Pure: the rows from Salesforce as coded library items, best first in each city and kind. */
export function assembleLibrary(
  rows: LibraryRows,
  route: ReadonlyArray<{ id: string; name: string }>,
  dayTrips: ReadonlyArray<{ id: string; name: string }> = [],
  transcript = '',
): LibraryRef[] {
  const heard = heardWords(transcript)
  // Words in more than one text in ten (and at least 5) say nothing about one item.
  const df = new Map<string, number>()
  for (const text of rows.texts?.values() ?? []) for (const w of new Set(words(stripHtml(text)))) df.set(w, (df.get(w) ?? 0) + 1)
  const common = new Set([...df].filter(([, n]) => n >= 5 && n > (rows.texts?.size ?? 0) / 10).map(([w]) => w))
  const textOf = (activityId: string | null, supplierId: string | null) =>
    (activityId && rows.texts?.get(`activity:${short(activityId)}`)) || (supplierId && rows.texts?.get(`supplier:${short(supplierId)}`)) || null
  const about = (activityId: string | null, supplierId: string | null) => aboutText(textOf(activityId, supplierId), heard, common)
  const used = new Map<string, number>() // "city|id" → times booked
  const usedTransfers = new Map<string, Map<string, number>>() // city → supplier → times
  for (const u of rows.usage) {
    const city = short(u.CityId)
    if (!city) continue
    for (const id of [u.SupplierId, u.ActivityId]) if (id) used.set(`${city}|${short(id)}`, (used.get(`${city}|${short(id)}`) ?? 0) + u.Count)
    if (u.SupplierId && TRANSFER_LINE_TYPES.test(u.RecordType ?? '')) {
      const forCity = usedTransfers.get(city) ?? new Map<string, number>()
      forCity.set(short(u.SupplierId), (forCity.get(short(u.SupplierId)) ?? 0) + u.Count)
      usedTransfers.set(city, forCity)
    }
  }
  const timesUsed = (cityId: string, id: string) => used.get(`${short(cityId)}|${short(id)}`) ?? 0
  const pickRank = new Map<string, number>()
  rows.picks.forEach((p, i) => {
    const city = short(p.CityId)
    if (p.ActivityId) pickRank.set(`${city}|${short(p.ActivityId)}`, pickRank.get(`${city}|${short(p.ActivityId)}`) ?? i + 1)
    if (p.ItemName) pickRank.set(`${city}|name:${normalise(p.ItemName)}`, pickRank.get(`${city}|name:${normalise(p.ItemName)}`) ?? i + 1)
  })
  const isPick = (cityId: string, a: { Id: string; Name: string }) =>
    pickRank.get(`${short(cityId)}|${short(a.Id)}`) ?? pickRank.get(`${short(cityId)}|name:${normalise(a.Name)}`) ?? null
  const usedLabel = (n: number) => (n > 0 ? `booked ${n}×` : null)
  const dedupe = <T extends { Id: string; Name: string }>(items: T[]) => {
    const byName = new Map<string, T>()
    for (const item of items) {
      const key = normalise(item.Name)
      const kept = byName.get(key)
      if (!kept || item.Id < kept.Id) byName.set(key, item)
    }
    return [...byName.values()]
  }

  const refs: LibraryRef[] = []
  const n = { H: 0, T: 0, E: 0, R: 0, G: 0 }
  const seen = new Set<string>()
  const add = (ref: Omit<LibraryRef, 'ref'>, prefix: keyof typeof n) => {
    if (seen.has(`${prefix}|${ref.id}`)) return
    seen.add(`${prefix}|${ref.id}`)
    refs.push({ ref: `${prefix}${++n[prefix]}`, ...ref })
  }
  const inCity = <T extends { CityId: string }>(items: T[], cityId: string) => items.filter((i) => short(i.CityId) === short(cityId))

  for (const city of route) {
    const hotels = dedupe(inCity(rows.suppliers, city.id).filter((s) => s.Kind === 'hotel' && !archived(s.Name)))
      .sort((a, b) => timesUsed(city.id, b.Id) - timesUsed(city.id, a.Id))
      .slice(0, CAP.hotel)
    for (const h of hotels)
      add({ id: h.Id, name: h.Name, kind: 'hotel', cityId: city.id, city: city.name, supplierId: h.Id, detail: [usedLabel(timesUsed(city.id, h.Id)), h.Rating, h.Label].filter(Boolean).join(', ') || null }, 'H')

    const transferIds = new Map<string, { Id: string; Name: string }>()
    for (const s of inCity(rows.suppliers, city.id).filter((s) => s.Kind === 'transfer' && !archived(s.Name))) transferIds.set(short(s.Id), s)
    for (const id of usedTransfers.get(short(city.id))?.keys() ?? []) {
      const known = rows.usedSuppliers.find((s) => short(s.Id) === id) ?? rows.suppliers.find((s) => short(s.Id) === id)
      if (known && !archived(known.Name) && !transferIds.has(id)) transferIds.set(id, known)
    }
    const transferUse = (id: string) => usedTransfers.get(short(city.id))?.get(short(id)) ?? 0
    for (const t of [...transferIds.values()].sort((a, b) => transferUse(b.Id) - transferUse(a.Id) || a.Name.localeCompare(b.Name)).slice(0, CAP.transfer))
      add({ id: t.Id, name: t.Name, kind: 'transfer', cityId: city.id, city: city.name, supplierId: t.Id, detail: usedLabel(transferUse(t.Id)) }, 'T')

    const ranked = (items: LibraryRows['activities']) =>
      dedupe(items.filter((a) => !archived(a.Name))).sort(
        (a, b) => (isPick(city.id, a) ?? Infinity) - (isPick(city.id, b) ?? Infinity) || timesUsed(city.id, b.Id) - timesUsed(city.id, a.Id) || a.Name.localeCompare(b.Name),
      )
    const activities = inCity(rows.activities, city.id)
    for (const e of ranked(activities.filter((a) => a.SupplierId)).slice(0, CAP.experience))
      add(
        {
          id: e.Id,
          name: e.Name,
          kind: 'experience',
          cityId: city.id,
          city: city.name,
          supplierId: e.SupplierId,
          detail: [e.SupplierName && !normalise(e.Name).includes(normalise(e.SupplierName)) ? `by ${e.SupplierName}` : null, isPick(city.id, e) ? 'IWB pick' : null, usedLabel(timesUsed(city.id, e.Id))].filter(Boolean).join(', ') || null,
          about: about(e.Id, e.SupplierId),
        },
        'E',
      )
    const dinners = activities.filter((a) => /\bdinner\b/i.test(a.Tags ?? ''))
    for (const r of ranked(dinners).slice(0, CAP.restaurant))
      add({ id: r.Id, name: r.Name, kind: 'restaurant', cityId: city.id, city: city.name, supplierId: r.SupplierId, detail: usedLabel(timesUsed(city.id, r.Id)) }, 'R')
    // General "What to do" items with no company (Peter, Dec 17 2026): "Aperitivo Rooftop" for a
    // rooftop bar heard on the call, when no one bar is named.
    for (const g of ranked(activities.filter((a) => !a.SupplierId && !dinners.includes(a))).slice(0, CAP.general))
      add({ id: g.Id, name: g.Name, kind: 'general', cityId: city.id, city: city.name, supplierId: null, detail: usedLabel(timesUsed(city.id, g.Id)), about: about(g.Id, null) }, 'G')
  }

  // Day-trip places (Dec 16 2026): their tours only, after the route's.
  const routeIds = new Set(route.map((c) => short(c.id)))
  for (const place of dayTrips.filter((p) => !routeIds.has(short(p.id))).slice(0, MAX_DAY_TRIPS)) {
    const tours = dedupe(inCity(rows.activities, place.id).filter((a) => a.SupplierId && !archived(a.Name)))
      .sort((a, b) => timesUsed(place.id, b.Id) - timesUsed(place.id, a.Id) || a.Name.localeCompare(b.Name))
      .slice(0, CAP.dayTrip)
    for (const e of tours)
      add({ id: e.Id, name: e.Name, kind: 'experience', cityId: place.id, city: place.name, supplierId: e.SupplierId, detail: usedLabel(timesUsed(place.id, e.Id)), about: about(e.Id, e.SupplierId), dayTrip: true }, 'E')
  }
  return refs
}

export async function loadPlanLibrary(
  client: SalesforceClient,
  cities: ReadonlyArray<{ id: string; name: string }>,
  dayTrips: ReadonlyArray<{ id: string; name: string }> = [],
  /** The call(s), so each item shows the words of its library text that were said on the call. */
  transcript = '',
): Promise<LibraryRef[]> {
  const route = cities.filter((city, i) => cities.findIndex((c) => c.id === city.id) === i)
  if (route.length === 0) return []
  const trips = dayTrips.filter((p, i) => !route.some((c) => c.id === p.id) && dayTrips.findIndex((q) => q.id === p.id) === i).slice(0, MAX_DAY_TRIPS)
  const routeIds = route.map((c) => c.id)
  const allIds = [...routeIds, ...trips.map((p) => p.id)]
  const [suppliers, activities, picks, usage, texts] = await Promise.all([
    client.soql<{ Id: string; Name: string; sugati__S_Rating__c: string | null; sugati__S_S_Recommended_Label__c: string | null; sugati__S_Where_to_go__c: string; RecordType: { Name: string } | null }>(
      `SELECT Id, Name, sugati__S_Rating__c, sugati__S_S_Recommended_Label__c, sugati__S_Where_to_go__c, RecordType.Name
       FROM sugati__Supplier__c
       WHERE sugati__S_Where_to_go__c IN (${list(routeIds)}) AND RecordType.Name IN (${list([...STAY_RECORD_TYPES, ...TRANSFER_RECORD_TYPES])})
       ORDER BY sugati__S_Rating__c DESC NULLS LAST, Name`,
    ),
    // Route cities: every item, general ones with no company too. Day-trip places: their tours.
    client.soql<{ Id: string; Name: string; Labels_Tags__c: string | null; sugati__WH_Supplier__c: string | null; sugati__WH_Supplier__r: { Name: string } | null; sugati__WH_Where_to_go__c: string }>(
      `SELECT Id, Name, Labels_Tags__c, sugati__WH_Supplier__c, sugati__WH_Supplier__r.Name, sugati__WH_Where_to_go__c
       FROM sugati__Activity__c
       WHERE sugati__WH_Archive__c = false
         AND (sugati__WH_Where_to_go__c IN (${list(routeIds)}) OR (sugati__WH_Where_to_go__c IN (${list(allIds)}) AND sugati__WH_Supplier__c != null))
       ORDER BY Name`,
    ),
    client.soql<{ Activity_Id__c: string | null; Item_Name__c: string | null; City_Id__c: string | null }>(
      `SELECT Activity_Id__c, Item_Name__c, City_Id__c FROM IWB_City_Bundle_Item__mdt
       WHERE City_Id__c IN (${list([...routeIds, ...routeIds.map(short)])})
       ORDER BY DeveloperName`,
    ),
    loadUsage(client, allIds),
    loadCityLibraryTexts(client, allIds).catch((error) => {
      console.error('library texts not loaded for the planner', error)
      return new Map<string, string>()
    }),
  ])
  const known = new Set(suppliers.map((s) => short(s.Id)))
  const missing = [...new Set(usage.map((u) => u.SupplierId).filter((id): id is string => Boolean(id) && !known.has(short(id))))].slice(0, 150)
  const usedSuppliers = missing.length
    ? await client.soql<{ Id: string; Name: string }>(`SELECT Id, Name FROM sugati__Supplier__c WHERE Id IN (${list(missing)})`).catch(() => [])
    : []
  const stays = new Set(STAY_RECORD_TYPES)
  return assembleLibrary(
    {
      suppliers: suppliers.map((s) => ({
        Id: s.Id,
        Name: s.Name,
        Rating: s.sugati__S_Rating__c,
        Label: s.sugati__S_S_Recommended_Label__c,
        CityId: s.sugati__S_Where_to_go__c,
        Kind: stays.has(s.RecordType?.Name ?? '') ? 'hotel' : 'transfer',
      })),
      activities: activities.map((a) => ({ Id: a.Id, Name: a.Name, Tags: a.Labels_Tags__c, SupplierId: a.sugati__WH_Supplier__c, SupplierName: a.sugati__WH_Supplier__r?.Name ?? null, CityId: a.sugati__WH_Where_to_go__c })),
      picks: picks.map((p) => ({ ActivityId: p.Activity_Id__c, ItemName: p.Item_Name__c, CityId: p.City_Id__c })),
      usage,
      usedSuppliers,
      texts,
    },
    route,
    trips,
    transcript,
  )
}

/** How often each supplier and item was booked per city, on real trips of the past two years. Empty if the query fails. */
async function loadUsage(client: SalesforceClient, cityIds: readonly string[]): Promise<LibraryRows['usage']> {
  try {
    const rows = await client.soql<{ sup: string | null; act: string | null; city: string | null; rt: string | null; n: number }>(
      `SELECT sugati__SB_Supplier__c sup, sugati__SB_What_to_do__c act, sugati__SB_Where_to_go__c city, RecordType.Name rt, COUNT(Id) n
       FROM sugati__Supplier_Booking__c
       WHERE sugati__SB_Where_to_go__c IN (${list(cityIds)}) AND CreatedDate = LAST_N_DAYS:730
         AND (NOT sugati__SB_Opportunity__r.Name LIKE 'TEST%')
       GROUP BY sugati__SB_Supplier__c, sugati__SB_What_to_do__c, sugati__SB_Where_to_go__c, RecordType.Name
       LIMIT 2000`,
    )
    return rows.map((r) => ({ SupplierId: r.sup, ActivityId: r.act, CityId: r.city, RecordType: r.rt, Count: Number(r.n) || 0 }))
  } catch (error) {
    console.error('library usage not loaded', error)
    return []
  }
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

/** Airports to the city whose drivers meet clients there (Derek, Dec 17 2026: Milan airport → La Morra uses a Milan driver). */
const AIRPORT_CITY: Record<string, string> = {
  MXP: 'Milan', LIN: 'Milan', BGY: 'Milan', FCO: 'Rome', CIA: 'Rome', VCE: 'Venice', TSF: 'Venice', NAP: 'Naples', FLR: 'Florence',
  PSA: 'Pisa', BLQ: 'Bologna', TRN: 'Turin', VRN: 'Verona', GOA: 'Genoa', CTA: 'Catania', PMO: 'Palermo', BRI: 'Bari', OLB: 'Olbia', CAG: 'Cagliari',
}
const AIRPORT_NAMES: Array<[RegExp, string]> = [
  [/malpensa|linate|bergamo|orio al serio|milan|milano/i, 'Milan'],
  [/fiumicino|ciampino|rome|roma/i, 'Rome'],
  [/marco polo|treviso|venice|venezia/i, 'Venice'],
  [/naples|napoli|capodichino/i, 'Naples'],
  [/florence|firenze|peretola/i, 'Florence'],
  [/pisa/i, 'Pisa'],
  [/bologna/i, 'Bologna'],
  [/turin|torino/i, 'Turin'],
  [/catania/i, 'Catania'],
  [/palermo/i, 'Palermo'],
]

/** The city of an airport the plan names ("MXP", "Milan Malpensa Airport"), or null when it is not an airport. */
export function airportCity(place: string | null): string | null {
  const text = (place ?? '').trim()
  if (!text) return null
  const code = text.toUpperCase().match(/\b([A-Z]{3})\b/)?.[1]
  if (code && AIRPORT_CITY[code]) return AIRPORT_CITY[code]
  if (!/airport|aeroporto|malpensa|linate|fiumicino|ciampino|marco polo|capodichino|peretola/i.test(text)) return null
  return AIRPORT_NAMES.find(([pattern]) => pattern.test(text))?.[1] ?? null
}

/**
 * Arrival and departure transfers from or to an airport: a transfer company the team uses in the
 * airport's city, the most-booked one unless the AI already picked one of them. Returns the changes made, for the review task.
 */
export async function useAirportDrivers(
  client: SalesforceClient,
  items: Array<{ kind: string; from: string | null; to: string | null; city: string | null; supplierId: string | null; libraryId: string | null; libraryName: string | null; note: string | null; arranged: boolean }>,
): Promise<number> {
  const wanted = items
    .filter((i) => i.kind === 'transfer' && i.arranged)
    .map((i) => ({ item: i, city: airportCity(i.from) ?? airportCity(i.to) }))
    .filter((w): w is { item: (typeof items)[number]; city: string } => Boolean(w.city))
  if (wanted.length === 0) return 0
  const ITALIAN: Record<string, string> = { Milan: 'Milano', Rome: 'Roma', Venice: 'Venezia', Naples: 'Napoli', Florence: 'Firenze', Turin: 'Torino', Genoa: 'Genova' }
  const canonical = new Map<string, string>()
  for (const w of wanted) {
    canonical.set(w.city.toLowerCase(), w.city)
    if (ITALIAN[w.city]) canonical.set(ITALIAN[w.city].toLowerCase(), w.city)
  }
  const found = await client.soql<{ Id: string; Name: string }>(
    `SELECT Id, Name FROM sugati__Where_to_go__c WHERE Name IN (${list([...canonical.keys()])})`,
  )
  const cities = found.map((c) => ({ Id: c.Id, Name: canonical.get(c.Name.toLowerCase()) ?? c.Name }))
  if (cities.length === 0) return 0
  const usage = await loadUsage(client, cities.map((c) => c.Id))
  const best = new Map<string, string>() // city name (lower) → supplier id
  const usedThere = new Map<string, Set<string>>() // city name (lower) → transfer suppliers booked there
  for (const city of cities) {
    const counts = new Map<string, number>()
    for (const u of usage)
      if (u.SupplierId && short(u.CityId) === short(city.Id) && TRANSFER_LINE_TYPES.test(u.RecordType ?? ''))
        counts.set(u.SupplierId, (counts.get(u.SupplierId) ?? 0) + u.Count)
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]
    if (top) best.set(city.Name.toLowerCase(), top[0])
    usedThere.set(city.Name.toLowerCase(), new Set([...counts.keys()].map(short)))
  }
  const ids = [...new Set(best.values())]
  if (ids.length === 0) return 0
  const suppliers = await client.soql<{ Id: string; Name: string }>(`SELECT Id, Name FROM sugati__Supplier__c WHERE Id IN (${list(ids)})`)
  const nameOf = new Map(suppliers.map((s) => [short(s.Id), s.Name]))
  let changed = 0
  for (const { item, city } of wanted) {
    const id = best.get(city.toLowerCase())
    const name = id ? nameOf.get(short(id)) : undefined
    // A company the team already uses in that city (picked by the AI or heard on the call) stays.
    if (!id || !name || archived(name) || usedThere.get(city.toLowerCase())?.has(short(item.supplierId))) continue
    item.supplierId = id
    item.libraryId = id
    item.libraryName = name
    item.note = [item.note, `Driver from ${city}, where the client lands or starts.`].filter(Boolean).join(' ')
    changed++
  }
  return changed
}
