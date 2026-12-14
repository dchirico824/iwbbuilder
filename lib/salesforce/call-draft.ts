/**
 * The Salesforce side of "Draft from a call": find the client's trip, lay out the days, and leave
 * the call's notes on the trip.
 *
 * `buildBlankTrip` is the body of the Build tab's "Start without a template" (moved here from
 * app/trips/[id]/build/actions.ts so the Fathom webhook can run it too). Business rules stay in
 * Salesforce: this only writes the TBD stays and calls the same Apex the Build tab calls.
 */

import { blankStays, type PlanCity } from '../build-layout'
import { extrasForPlan, matchLibraryName, planExtraLines } from '../call-extras'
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
 * lines. With `extras` from a call (Dec 12 2026): a named hotel found in the city's library
 * replaces TBD, named tours go on the stay's days (the library item, or a TBD tour with the name),
 * and train, transfer or ferry legs go on travel days. All lines go in one insert, so a long
 * trip stays inside the Workers subrequest limit.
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
    const perStay = extrasForPlan(plan, clean)
    const extraLines = planExtraLines(plan, stays, clean)
    const kinds = new Set<RowKind>(['stay', ...extraLines.map((line) => line.kind)])
    const [types, tbd] = await Promise.all([
      recordTypeIds(client, [...kinds].map((kind) => RECORD_TYPE_FOR_KIND[kind])),
      tbdSuppliers(client, [...kinds]),
    ])

    // The library, only for cities where something was named.
    const hotelCities = new Set(perStay.flatMap((extra) => (extra?.hotel ? [extra.whereToGoId] : [])))
    const tourCities = new Set(extraLines.filter((line) => line.lookUp).map((line) => line.whereToGoId))
    const libraries = new Map<string, LibraryPlace[]>()
    await Promise.all([
      ...[...hotelCities].map(async (city) => libraries.set(`stay:${city}`, await loadLibrary(client, city, 'stay'))),
      ...[...tourCities].map(async (city) => libraries.set(`tour:${city}`, await loadLibrary(client, city, 'tour'))),
    ])

    // What the builder still has to do on these lines (the call's review task).
    const todos: string[] = []
    const cityName = (id: string) => plan.find((city) => city.whereToGoId === id)?.whereToGoName ?? ''
    const lines: NewLine[] = []
    const sources: Array<{ line: NewLine; source: TextSource }> = []
    stays.forEach((stay, index) => {
      const spoken = perStay[index]?.hotel ?? null
      const hotel = spoken ? matchLibraryName(spoken, libraries.get(`stay:${stay.whereToGoId}`) ?? []) : null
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
      const where = `${cityName(stay.whereToGoId)} (${stay.nights} night${stay.nights === 1 ? '' : 's'})`
      if (hotel) todos.push(`${where}: confirm ${hotel.name} (from the library, for “${spoken}”)`)
      else if (spoken) todos.push(`${where}: find “${spoken}” (named on the call, not in the library) or pick another hotel`)
      else todos.push(`${where}: pick a hotel`)
      if (hotel) sources.push({ line, source: { recordTypeName: RECORD_TYPE_FOR_KIND.stay, supplierId: hotel.id, activityId: null } })
      lines.push(line)
    })
    for (const extra of extraLines) {
      const place = extra.lookUp ? matchLibraryName(extra.title, libraries.get(`tour:${extra.whereToGoId}`) ?? []) : null
      const priced = extra.kind === 'tour' || extra.kind === 'car'
      const line: NewLine = {
        tripId,
        recordTypeId: types.get(RECORD_TYPE_FOR_KIND[extra.kind])!,
        day: extra.day,
        fromDate: extra.date ?? undefined,
        toDate: extra.date ?? undefined,
        whereToGoId: extra.whereToGoId,
        ...(place
          ? { activityId: place.id, ...(place.supplierId ? { supplierId: place.supplierId } : {}), itineraryTitle: place.name }
          : {
              ...(priced && tbd.get(extra.kind) ? { supplierId: tbd.get(extra.kind)! } : {}),
              needsResearch: priced || extra.kind === 'rail' ? true : undefined,
              itineraryTitle: extra.title.charAt(0).toUpperCase() + extra.title.slice(1),
              // Sugati renames a new Rail line "Train": keep the leg (or the tour as said) for the team.
              bookingNote: extra.lookUp ? `Client asked for: ${extra.title}` : extra.title,
            }),
      }
      const city = cityName(extra.whereToGoId)
      if (extra.lookUp && place) todos.push(`${city}, day ${extra.day}: confirm ${place.name} (from the library, for “${extra.title}”)`)
      else if (extra.lookUp) todos.push(`${city}, day ${extra.day}: find a supplier for “${extra.title}” (not in the library)`)
      else todos.push(`Day ${extra.day}: book the ${extra.title.charAt(0).toLowerCase()}${extra.title.slice(1)}`)
      if (place) sources.push({ line, source: { recordTypeName: RECORD_TYPE_FOR_KIND.tour, supplierId: place.supplierId, activityId: place.id } })
      lines.push(line)
    }

    if (sources.length > 0) {
      const texts = await loadLibraryTexts(client, sources.map((s) => s.source))
      for (const { line, source } of sources) line.itineraryDescription = libraryTextFor(source, texts) ?? undefined
    }

    const base = await nextOrder(client, tripId)
    await client.createMany(SUPPLIER_BOOKING, lines.map((line, index) => lineToFields(line, base + index)))
    for (const cityId of new Set(plan.map((city) => city.whereToGoId))) await addCityBundle(client, tripId, cityId)
    return { ok: true, created: lines.length, todos }
  } catch (error) {
    console.error('buildBlankTrip failed', error)
    return { ok: false, error: 'failed', detail: error instanceof Error ? error.message : String(error) }
  }
}

/** Extras from the browser or KV: keep only well-formed entries. */
export function validExtras(extras: unknown): CityExtras[] {
  if (!Array.isArray(extras)) return []
  return extras
    .filter((extra) => extra && typeof extra === 'object' && SF_ID.test(extra.whereToGoId))
    .slice(0, 20)
    .map((extra) => ({
      whereToGoId: extra.whereToGoId as string,
      hotel: typeof extra.hotel === 'string' && extra.hotel.trim() ? extra.hotel.trim().slice(0, 120) : null,
      experiences: Array.isArray(extra.experiences)
        ? extra.experiences.filter((name: unknown): name is string => typeof name === 'string' && name.trim() !== '').map((name: string) => name.trim().slice(0, 120)).slice(0, 10)
        : [],
      arriveBy: ARRIVE_BY.includes(extra.arriveBy) ? extra.arriveBy : 'unknown',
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
