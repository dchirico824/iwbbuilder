/**
 * The Salesforce side of "Draft from a call": find the client's trip, lay out the days, and leave
 * the call's notes on the trip.
 *
 * `buildBlankTrip` is the body of the Build tab's "Start without a template" (moved here from
 * app/trips/[id]/build/actions.ts so the Fathom webhook can run it too). Business rules stay in
 * Salesforce: this only writes the TBD stays and calls the same Apex the Build tab calls.
 */

import { blankStays, type PlanCity } from '../build-layout'
import { defaultSupplierFor, dinnerTitle, FIRST_NIGHT_DINNER, SUPPLIER_DEFAULTS } from '../build-defaults'
import { extrasForPlan, matchLibraryName, planExtraLines, type ExtraKind } from '../call-extras'
import { RECORD_TYPE_FOR_KIND, type RowKind } from '../day-view'
import { libraryTextFor, type TextSource } from '../itinerary-text'
import { ARRIVE_BY, type CityExtras } from '../transcript-draft'
import { lineToFields, type NewLine } from './build-save'
import { soqlString, type SalesforceClient } from './client'
import { loadLibrary, tbdSupplierId, type LibraryPlace } from './day-lines'
import { loadLibraryTexts } from './itinerary-text'
import { nextOrder, SUPPLIER_BOOKING } from './stamping'
import { newTaskFields } from '../tasks'
import { getTripHeader } from './trip'

const SF_ID = /^[a-zA-Z0-9]{15,18}$/

export type BlankBuildResult =
  | { ok: true; created: number }
  | { ok: false; error: 'notEmpty' | 'invalid' | 'failed'; detail?: string }

export function validPlan(plan: unknown): plan is PlanCity[] {
  return (
    Array.isArray(plan) &&
    plan.length > 0 &&
    plan.length <= 20 &&
    plan.every((city) => Number.isInteger(city?.nights) && city.nights >= 1 && city.nights <= 30 && SF_ID.test(city?.whereToGoId))
  )
}

export async function countTripLines(client: SalesforceClient, tripId: string): Promise<number> {
  const [row] = await client.soql<{ expr0: number }>(
    `SELECT COUNT(Id) FROM sugati__Supplier_Booking__c WHERE sugati__SB_Opportunity__c = ${soqlString(tripId)}`,
  )
  return row?.expr0 ?? 0
}

/** A city's Recommendations bundle (Apex). A failure here never stops the build. */
export async function addCityBundle(client: SalesforceClient, tripId: string, cityId: string) {
  try {
    if (!client.apex || !SF_ID.test(cityId)) return
    await client.apex('IWBCityRecommendations', { tripId, cityId, day: 1 })
  } catch (error) {
    console.error('city recommendations not added', cityId, error)
  }
}

/**
 * TBD hotel stays back to back from day 1, plus each city's Recommendations. Refuses a trip with
 * lines. With `extras` from a call (Dec 12–14 2026, Derek's build standard, docs/build-standard.md):
 * - a hotel agreed on the call and found in the city's library replaces TBD;
 * - agreed tours go on the stay's days: the library item (the company's default supplier's own
 *   items first), or a TBD tour with the name;
 * - train, transfer or ferry legs on travel days, with the default supplier where there is one;
 * - each city's first night gets "Dinner Reservations — <restaurant>": the one agreed on the call,
 *   else the company default for the city (section 6), marked proposed.
 * `todos` are the builder's review items, in the standard's flag words. All lines go in one
 * insert, so a long trip stays inside the Workers subrequest limit.
 */
export async function buildBlankTrip(
  client: SalesforceClient,
  tripId: string,
  plan: PlanCity[],
  extras?: readonly CityExtras[],
): Promise<BlankBuildResult & { todos?: string[] }> {
  if (!SF_ID.test(tripId) || !validPlan(plan)) return { ok: false, error: 'invalid' }
  const [trip, existing] = await Promise.all([getTripHeader(client, tripId), countTripLines(client, tripId)])
  if (!trip) return { ok: false, error: 'invalid' }
  if (!trip.departureDate) return { ok: false, error: 'invalid', detail: 'NO_DEPARTURE' }
  if (existing > 0) return { ok: false, error: 'notEmpty' }

  try {
    const stays = blankStays(plan, trip.departureDate)
    const clean = validExtras(extras)
    const fromCall = clean.length > 0
    const perStay = extrasForPlan(plan, clean)
    const extraLines = planExtraLines(plan, stays, clean)
    const cityName = (id: string) => plan.find((city) => city.whereToGoId === id)?.whereToGoName ?? ''

    // Company defaults this trip can use (Derek's sections 3 and 6).
    // A transfer goes by the city it leaves (Rome → Stefano Rome Cabs), then the one it reaches.
    const defaultFor = (line: { kind: ExtraKind; whereToGoId: string; fromWhereToGoId?: string; title: string }) =>
      (line.fromWhereToGoId ? defaultSupplierFor(line.kind, cityName(line.fromWhereToGoId), line.title) : null) ??
      defaultSupplierFor(line.kind, cityName(line.whereToGoId), line.title)
    const wantedDefaults = new Set(extraLines.map((line) => defaultFor(line)?.supplier).filter((n): n is string => Boolean(n)))
    const firstStay = new Map<string, number>()
    stays.forEach((stay, index) => (firstStay.has(stay.whereToGoId) ? null : firstStay.set(stay.whereToGoId, index)))
    const dinnerWanted = fromCall
      ? [...firstStay.entries()].map(([cityId, index]) => ({
          cityId,
          index,
          named: perStay[index]?.firstNightDinner ?? null,
          fallback: FIRST_NIGHT_DINNER[cityName(cityId)] ?? null,
        }))
      : []

    const kinds = new Set<RowKind>(['stay', ...extraLines.map((line) => line.kind)])
    const typeNames = [...[...kinds].map((kind) => RECORD_TYPE_FOR_KIND[kind]), ...(dinnerWanted.length ? [DINNER_RECORD_TYPE] : [])]
    const [types, tbd, defaults] = await Promise.all([
      recordTypeIds(client, typeNames),
      tbdSuppliers(client, [...kinds]),
      suppliersByName(client, [...wantedDefaults]),
    ])

    // The library: hotels for every city of a call (the shortlist), tours where named, dinners.
    const libraries = new Map<string, LibraryPlace[]>()
    const hotelCities = new Set(fromCall ? plan.map((city) => city.whereToGoId) : [])
    const tourCities = new Set(extraLines.filter((line) => line.lookUp).map((line) => line.whereToGoId))
    const namedDinnerCities = new Set(dinnerWanted.filter((d) => d.named).map((d) => d.cityId))
    const tourDefaultIds = [...defaults.entries()].filter(([name]) => SUPPLIER_DEFAULTS.some((d) => d.kind === 'tour' && d.supplier === name)).map(([, id]) => id)
    const [defaultDinners, defaultTours] = await Promise.all([
      dinnersByName(client, dinnerWanted.filter((d) => !d.named && d.fallback).map((d) => ({ cityId: d.cityId, name: d.fallback! }))),
      activitiesOfSuppliers(client, tourDefaultIds),
      ...[...hotelCities].map(async (city) => libraries.set(`stay:${city}`, await loadLibrary(client, city, 'stay'))),
      ...[...tourCities].map(async (city) => libraries.set(`tour:${city}`, await loadLibrary(client, city, 'tour'))),
      ...[...namedDinnerCities].map(async (city) => libraries.set(`dinner:${city}`, await loadLibrary(client, city, 'dinner'))),
    ])

    const todos: string[] = []
    const lines: NewLine[] = []
    const sources: Array<{ line: NewLine; source: TextSource; proposedTable?: boolean }> = []
    const nightsLabel = (nights: number) => `${nights} night${nights === 1 ? '' : 's'}`

    stays.forEach((stay, index) => {
      const extra = perStay[index]
      const spoken = extra?.hotel ?? null
      const library = libraries.get(`stay:${stay.whereToGoId}`) ?? []
      const hotel = spoken ? matchLibraryName(spoken, library) : null
      const line: NewLine = {
        tripId,
        recordTypeId: types.get(RECORD_TYPE_FOR_KIND.stay)!,
        day: stay.day,
        fromDate: stay.fromDate ?? undefined,
        toDate: stay.toDate ?? undefined,
        whereToGoId: stay.whereToGoId,
        ...(hotel ? { supplierId: hotel.id, itineraryTitle: hotel.name } : tbd.get('stay') ? { supplierId: tbd.get('stay')! } : {}),
        // A hotel named on the call but not in the library: keep the name for the team.
        ...(spoken && !hotel ? { bookingNote: `Client named: ${spoken}` } : {}),
      }
      if (hotel) sources.push({ line, source: { recordTypeName: RECORD_TYPE_FOR_KIND.stay, supplierId: hotel.id, activityId: null } })
      lines.push(line)
      if (!fromCall) return
      const where = `${cityName(stay.whereToGoId)} (${nightsLabel(stay.nights)}, from day ${stay.day})`
      if (hotel) {
        todos.push(`Room selection needed — ${where}: ${hotel.name} is proposed (for “${spoken}”). Pick the room type and rooms, subject to availability`)
        return
      }
      const examples = (extra?.hotelExamples ?? []).map((name) => matchLibraryName(name, library)?.name ?? `${name} (not in the library)`)
      const shortlist = hotelShortlist(library, examples)
      const options = [
        spoken ? `“${spoken}” was named on the call but isn't in the library.` : null,
        examples.length ? `Given as examples on the call: ${examples.join(', ')}.` : null,
        shortlist.length ? `${examples.length ? 'Other saved' : 'Saved'} options: ${shortlist.join('; ')}.` : examples.length ? null : 'No saved hotels for this city: missing library item.',
      ].filter(Boolean)
      todos.push(`Hotel choice needed — ${where}: ${options.join(' ')}`)
    })

    for (const extra of extraLines) {
      const city = cityName(extra.whereToGoId)
      const fallback = defaultFor(extra)
      const fallbackId = fallback ? (defaults.get(fallback.supplier) ?? null) : null
      let place: LibraryPlace | null = null
      if (extra.lookUp) {
        // The default supplier's own saved items first, then the city's whole library.
        const own = fallbackId ? [...(libraries.get(`tour:${extra.whereToGoId}`) ?? []), ...defaultTours].filter((item) => item.supplierId === fallbackId) : []
        place = matchLibraryName(extra.title, own) ?? matchLibraryName(extra.title, libraries.get(`tour:${extra.whereToGoId}`) ?? [])
      }
      const priced = extra.kind === 'tour' || extra.kind === 'car'
      const supplierId = place ? place.supplierId : extra.lookUp ? (tbd.get('tour') ?? null) : (fallbackId ?? (priced ? (tbd.get(extra.kind) ?? null) : null))
      const line: NewLine = {
        tripId,
        recordTypeId: types.get(RECORD_TYPE_FOR_KIND[extra.kind])!,
        day: extra.day,
        fromDate: extra.date ?? undefined,
        toDate: extra.date ?? undefined,
        whereToGoId: extra.whereToGoId,
        ...(supplierId ? { supplierId } : {}),
        ...(place
          ? { activityId: place.id, itineraryTitle: place.name }
          : {
              needsResearch: priced || extra.kind === 'rail' ? true : undefined,
              itineraryTitle: extra.lookUp ? titleCase(extra.title) : extra.title,
              // Sugati renames a new Rail line "Train": keep the leg (or the tour as said) for the team.
              bookingNote: extra.lookUp ? `Client asked for: ${extra.title}` : extra.title,
            }),
      }
      if (place) sources.push({ line, source: { recordTypeName: RECORD_TYPE_FOR_KIND.tour, supplierId: place.supplierId, activityId: place.id } })
      lines.push(line)

      const leg = extra.title.charAt(0).toLowerCase() + extra.title.slice(1)
      if (extra.lookUp && place) todos.push(`Schedule needed — ${city}, day ${extra.day}: ${place.name} (from the library, for “${extra.title}”). Set the time, subject to availability`)
      else if (extra.lookUp && fallback)
        todos.push(`Supplier confirmation needed — ${city}, day ${extra.day}: “${extra.title}” isn't in the library. ${city} tours usually go to ${fallback.supplier}: check they offer it, or pick a saved alternative`)
      else if (extra.lookUp) todos.push(`Missing library item — ${city}, day ${extra.day}: “${extra.title}”. Find a saved alternative or a supplier`)
      else if (fallbackId) todos.push(`Schedule needed — day ${extra.day}: ${leg} with ${fallback!.supplier} (company default). Set the time`)
      else todos.push(`Supplier confirmation needed — day ${extra.day}: ${leg}. Pick the ${extra.kind === 'travel' ? 'ferry operator' : extra.kind === 'rail' ? 'train' : 'driver'}`)
    }

    for (const dinner of dinnerWanted) {
      const stay = stays[dinner.index]
      const city = cityName(dinner.cityId)
      const restaurant = dinner.named
        ? matchLibraryName(dinner.named, libraries.get(`dinner:${dinner.cityId}`) ?? [])
        : (defaultDinners.get(dinner.cityId) ?? null)
      if (!restaurant) {
        todos.push(
          dinner.named
            ? `Missing library item — ${city}, day ${stay.day}: “${dinner.named}” (first-night dinner from the call) isn't in the library`
            : dinner.fallback
              ? `Missing library item — ${city}, day ${stay.day}: the first-night default ${dinner.fallback} isn't in the library. Pick a saved restaurant`
              : `Dinner choice needed — ${city}, day ${stay.day}: no company default for the first night. Pick a saved restaurant`,
        )
        continue
      }
      const line: NewLine = {
        tripId,
        recordTypeId: types.get(DINNER_RECORD_TYPE)!,
        day: stay.day,
        fromDate: stay.fromDate ?? undefined,
        toDate: stay.fromDate ?? undefined,
        whereToGoId: dinner.cityId,
        activityId: restaurant.id,
        ...(restaurant.supplierId ? { supplierId: restaurant.supplierId } : {}),
        itineraryTitle: dinnerTitle(restaurant.name),
      }
      sources.push({ line, source: { recordTypeName: DINNER_RECORD_TYPE, supplierId: null, activityId: restaurant.id }, proposedTable: true })
      lines.push(line)
      todos.push(`Schedule needed — ${city}, day ${stay.day}: ${dinnerTitle(restaurant.name)} (${dinner.named ? 'agreed on the call' : 'company default'}, proposed). Set the time`)
    }

    if (sources.length > 0) {
      const texts = await loadLibraryTexts(client, sources.map((s) => s.source))
      for (const { line, source, proposedTable } of sources) {
        const text = libraryTextFor(source, texts) ?? undefined
        line.itineraryDescription = proposedTable ? withProposedTable(text) : text
      }
    }

    const base = await nextOrder(client, tripId)
    const ids = await client.createMany(SUPPLIER_BOOKING, lines.map((line, index) => lineToFields(line, base + index)))
    // Sugati retitles a new Dinner Reservation ("Dinner Reservation — X") and replaces its text with
    // the restaurant's: put back the standard's title and the proposed-table line (one update).
    const dinners = sources.filter((s) => s.proposedTable).map((s) => ({ index: lines.indexOf(s.line), line: s.line }))
    if (dinners.length > 0 && ids.length === lines.length) {
      await client.updateMany(
        SUPPLIER_BOOKING,
        dinners.map(({ index, line }) => ({
          id: ids[index],
          fields: { sugati__SB_Itinerary_Title__c: line.itineraryTitle, sugati__SB_Itinerary_Description__c: line.itineraryDescription },
        })),
      )
    }
    for (const cityId of new Set(plan.map((city) => city.whereToGoId))) await addCityBundle(client, tripId, cityId)
    return { ok: true, created: lines.length, todos }
  } catch (error) {
    console.error('buildBlankTrip failed', error)
    return { ok: false, error: 'failed', detail: error instanceof Error ? error.message : String(error) }
  }
}

const DINNER_RECORD_TYPE = 'Dinner Reservation'

/** Section 6: proposed status and who pays, in ordinary text after the restaurant's own description. */
export const PROPOSED_TABLE = 'Proposed table reservation, confirmed once your itinerary is agreed. Meals are paid directly at the restaurant.'

function withProposedTable(text: string | undefined): string {
  if (!text) return PROPOSED_TABLE
  return /<\/?[a-z][^>]*>/i.test(text) ? `${text}<p>${PROPOSED_TABLE}</p>` : `${text}\n\n${PROPOSED_TABLE}`
}

/** "pasta making class" → "Pasta Making Class"; short words stay low except first. */
function titleCase(value: string): string {
  const small = new Set(['a', 'an', 'and', 'at', 'by', 'for', 'from', 'in', 'of', 'on', 'or', 'the', 'to', 'with', 'di', 'del', 'della'])
  return value
    .split(' ')
    .map((word, i) => (i > 0 && small.has(word.toLowerCase()) ? word.toLowerCase() : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(' ')
}

/**
 * Up to three more saved hotels for the shortlist (besides the call's examples): recommended
 * first, then by rating. Archived duplicates ("zArchive - …") are left out.
 */
export function hotelShortlist(library: readonly LibraryPlace[], examples: readonly string[] = []): string[] {
  return [...library]
    .filter((hotel) => !examples.includes(hotel.name) && !/^z\s*archive\b/i.test(hotel.name) && !/\bduplicate\b/i.test(hotel.name))
    .sort((a, b) => Number(b.tags.length > 0) - Number(a.tags.length > 0))
    .map((hotel) => {
      const about = [hotel.rating, hotel.detail, ...hotel.tags].filter(Boolean)
      return about.length ? `${hotel.name} (${about.join(', ')})` : hotel.name
    })
    .slice(0, 3)
}

/** Supplier ids by exact name (the company defaults). */
async function suppliersByName(client: SalesforceClient, names: readonly string[]): Promise<Map<string, string>> {
  if (names.length === 0) return new Map()
  const rows = await client.soql<{ Id: string; Name: string }>(
    `SELECT Id, Name FROM sugati__Supplier__c WHERE Name IN (${names.map(soqlString).join(',')}) ORDER BY CreatedDate`,
  )
  const ids = new Map<string, string>()
  for (const row of rows) if (!ids.has(row.Name)) ids.set(row.Name, row.Id)
  return ids
}

/** The default suppliers' saved activities, wherever they are filed (e.g. Pompeii under Naples). */
async function activitiesOfSuppliers(client: SalesforceClient, supplierIds: readonly string[]): Promise<LibraryPlace[]> {
  if (supplierIds.length === 0) return []
  const rows = await client.soql<{ Id: string; Name: string; sugati__WH_Supplier__c: string | null }>(
    `SELECT Id, Name, sugati__WH_Supplier__c FROM sugati__Activity__c
     WHERE sugati__WH_Supplier__c IN (${supplierIds.map(soqlString).join(',')}) ORDER BY CreatedDate`,
  )
  return rows
    .filter((row) => !/\bTBD\b/i.test(row.Name))
    .map((row) => ({ id: row.Id, name: row.Name, detail: null, rating: null, tags: [], field: 'activity' as const, supplierId: row.sugati__WH_Supplier__c }))
}

/** The default first-night restaurants by exact name in their city (oldest record wins). */
async function dinnersByName(client: SalesforceClient, wanted: ReadonlyArray<{ cityId: string; name: string }>): Promise<Map<string, LibraryPlace>> {
  if (wanted.length === 0) return new Map()
  const rows = await client.soql<{ Id: string; Name: string; sugati__WH_Where_to_go__c: string; sugati__WH_Supplier__c: string | null }>(
    `SELECT Id, Name, sugati__WH_Where_to_go__c, sugati__WH_Supplier__c FROM sugati__Activity__c
     WHERE Name IN (${[...new Set(wanted.map((w) => w.name))].map(soqlString).join(',')})
       AND sugati__WH_Where_to_go__c IN (${[...new Set(wanted.map((w) => w.cityId))].map(soqlString).join(',')})
     ORDER BY CreatedDate`,
  )
  const found = new Map<string, LibraryPlace>()
  for (const w of wanted) {
    const row = rows.find((r) => r.Name === w.name && r.sugati__WH_Where_to_go__c.slice(0, 15) === w.cityId.slice(0, 15))
    if (row) found.set(w.cityId, { id: row.Id, name: row.Name, detail: null, rating: null, tags: [], field: 'activity', supplierId: row.sugati__WH_Supplier__c })
  }
  return found
}

/** Extras from the browser or KV: keep only well-formed entries. */
export function validExtras(extras: unknown): CityExtras[] {
  if (!Array.isArray(extras)) return []
  const names = (value: unknown, max: number): string[] =>
    Array.isArray(value)
      ? value.filter((name: unknown): name is string => typeof name === 'string' && name.trim() !== '').map((name) => name.trim().slice(0, 120)).slice(0, max)
      : []
  const one = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, 120) : null)
  return extras
    .filter((extra) => extra && typeof extra === 'object' && SF_ID.test(extra.whereToGoId))
    .slice(0, 20)
    .map((extra) => ({
      whereToGoId: extra.whereToGoId as string,
      hotel: one(extra.hotel),
      experiences: names(extra.experiences, 10),
      arriveBy: ARRIVE_BY.includes(extra.arriveBy) ? extra.arriveBy : 'unknown',
      hotelExamples: names(extra.hotelExamples, 5),
      optionalExperiences: names(extra.optionalExperiences, 10),
      firstNightDinner: one(extra.firstNightDinner),
    }))
}

/** Several record type ids in one query, by name. */
async function recordTypeIds(client: SalesforceClient, names: readonly string[]): Promise<Map<string, string>> {
  const rows = await client.soql<{ Id: string; Name: string }>(
    `SELECT Id, Name FROM RecordType WHERE SobjectType = 'sugati__Supplier_Booking__c' AND IsActive = true
     AND Name IN (${names.map(soqlString).join(',')})`,
  )
  const ids = new Map(rows.map((row) => [row.Name, row.Id]))
  for (const name of names) if (!ids.has(name)) throw new Error(`No Supplier Booking record type ${name}`)
  return ids
}

/** The "– TBD" placeholder suppliers the kinds need, one query each (they are few). */
async function tbdSuppliers(client: SalesforceClient, kinds: readonly RowKind[]): Promise<Map<RowKind, string>> {
  const wanted = kinds.filter((kind) => kind === 'stay' || kind === 'tour' || kind === 'car')
  const found = new Map<RowKind, string>()
  await Promise.all(
    wanted.map(async (kind) => {
      const id = await tbdSupplierId(client, kind)
      if (id) found.set(kind, id)
    }),
  )
  return found
}

export interface CandidateTrip {
  id: string
  name: string
  departureDate: string | null
  lineCount: number
}

/**
 * Open trips whose booking contact has one of these emails, newest first, with their line
 * counts. Closed (won/lost) trips are left out: a repeat client's old trip is not the one the
 * call was about.
 */
export async function openTripsForEmails(client: SalesforceClient, emails: readonly string[]): Promise<CandidateTrip[]> {
  const wanted = [...new Set(emails.map((email) => email.trim().toLowerCase()).filter((email) => email.includes('@')))].slice(0, 20)
  if (wanted.length === 0) return []
  const rows = await client.soql<{ Id: string; Name: string; sugati__O_Departure_Date__c: string | null }>(
    `SELECT Id, Name, sugati__O_Departure_Date__c FROM Opportunity
     WHERE IsClosed = false AND sugati__O_Booking_Contact__r.Email IN (${wanted.map(soqlString).join(',')})
     ORDER BY CreatedDate DESC LIMIT 10`,
  )
  if (rows.length === 0) return []
  const counts = await client.soql<{ sugati__SB_Opportunity__c: string; expr0: number }>(
    `SELECT sugati__SB_Opportunity__c, COUNT(Id) FROM sugati__Supplier_Booking__c
     WHERE sugati__SB_Opportunity__c IN (${rows.map((row) => soqlString(row.Id)).join(',')})
     GROUP BY sugati__SB_Opportunity__c`,
  )
  const byTrip = new Map(counts.map((row) => [row.sugati__SB_Opportunity__c, row.expr0]))
  return rows.map((row) => ({
    id: row.Id,
    name: row.Name,
    departureDate: row.sugati__O_Departure_Date__c ?? null,
    lineCount: byTrip.get(row.Id) ?? 0,
  }))
}

/** Set the departure date only when the trip has none (never overwrite what someone entered). */
export async function setDepartureIfEmpty(client: SalesforceClient, tripId: string, date: string): Promise<boolean> {
  const trip = await getTripHeader(client, tripId)
  if (!trip || trip.departureDate) return false
  await client.update('Opportunity', tripId, { sugati__O_Departure_Date__c: date })
  return true
}

/**
 * The builder's prompt after a draft (Peter, Dec 12 2026: "return a prompt somewhere for the
 * builder to add details or prompt questions about using certain suppliers"): an open task on the
 * trip, owned by whoever built it, due today, with the call notes as its description and one
 * subtask per thing to pick, book or ask. It shows in My tasks and on the trip like any task.
 */
export async function createReviewTask(
  client: SalesforceClient,
  input: { tripId: string; ownerId: string; title: string; note: string; todos: readonly string[]; today?: string },
): Promise<string> {
  const due = input.today ?? new Date().toISOString().slice(0, 10)
  const parentId = await client.create(
    'Task',
    newTaskFields({ subject: `Review call draft: ${input.title}`.slice(0, 255), ownerId: input.ownerId, dueDate: due, notes: input.note.slice(0, 32000), relatedId: input.tripId }),
  )
  const todos = [...new Set(input.todos)].slice(0, 40)
  if (todos.length > 0) {
    await client.createMany(
      'Task',
      todos.map((todo) =>
        newTaskFields({ subject: todo.slice(0, 255), ownerId: input.ownerId, dueDate: due, notes: '', relatedId: input.tripId, parentId }),
      ),
    )
  }
  return parentId
}

/** The acting user's Salesforce Id, by username (the webhook has no session). */
export async function userIdFor(client: SalesforceClient, username: string): Promise<string | null> {
  const [row] = await client.soql<{ Id: string }>(`SELECT Id FROM User WHERE Username = ${soqlString(username)} AND IsActive = true LIMIT 1`)
  return row?.Id ?? null
}

/** The trip's booking contact email, to put that client's calls first. */
export async function tripClientEmail(client: SalesforceClient, tripId: string): Promise<string | null> {
  const [row] = await client.soql<{ sugati__O_Booking_Contact__r: { Email?: string | null } | null }>(
    `SELECT sugati__O_Booking_Contact__r.Email FROM Opportunity WHERE Id = ${soqlString(tripId)}`,
  )
  return row?.sugati__O_Booking_Contact__r?.Email?.toLowerCase() ?? null
}
