/**
 * Build a trip from a confirmed plan (lib/trip-plan.ts): every day's items as Sugati lines, in one
 * insert. Library items keep their own supplier and library text; transport gets its stations and
 * the company default supplier (Derek's standard, section 3); a first-night dinner gets the
 * standard's title and proposed-table line.
 *
 * No client-facing placeholders (Derek's audit): an arranged tour not matched to the library is
 * not written, it goes to the review task. A hotel stay is always written, because Sugati counts
 * nights from it: one still to choose is Hotel – TBD, and the review task says so.
 */

import { addDays } from '../build-layout'
import { defaultSupplierFor, dinnerTitle } from '../build-defaults'
import { libraryTextFor, type TextSource } from '../itinerary-text'
import { DAY_TITLE_RECORD_TYPE } from '../day-view'
import { PLAN_KINDS, type PlanItem, type TripPlan } from '../trip-plan'
import { BOOKING_NOTE_MAX, lineToFields, type NewLine } from './build-save'
import { addCityBundle, countTripLines, PROPOSED_TABLE } from './call-draft'
import { soqlString, type SalesforceClient } from './client'
import { tbdSupplierId } from './day-lines'
import { loadLibraryTexts } from './itinerary-text'
import { resolveStations } from './plan-library'
import { nextOrder, SUPPLIER_BOOKING } from './stamping'
import { getTripHeader } from './trip'

const SF_ID = /^[a-zA-Z0-9]{15,18}$/

export type PlanBuildResult = { ok: true; created: number; todos: string[] } | { ok: false; error: 'notEmpty' | 'invalid' | 'failed'; detail?: string }

const LUNCH_TEXT = (city: string) => `Take lunch at your own pace. See Recommendations → ${city} → Lunch for our saved suggestions.`
const WALK_IN_TEXT = (city: string) => `Enjoy a walk-in dinner nearby, or reserve your own table at one of our listed spots. See Recommendations → ${city} → Dinner.`

export async function buildFromPlan(
  client: SalesforceClient,
  tripId: string,
  plan: TripPlan,
  route: ReadonlyArray<{ whereToGoId: string; name: string }>,
): Promise<PlanBuildResult> {
  if (!SF_ID.test(tripId) || !Array.isArray(plan?.days) || plan.days.length === 0 || plan.days.length > 60) return { ok: false, error: 'invalid' }
  const [trip, existing] = await Promise.all([getTripHeader(client, tripId), countTripLines(client, tripId)])
  if (!trip) return { ok: false, error: 'invalid' }
  if (!trip.departureDate) return { ok: false, error: 'invalid', detail: 'NO_DEPARTURE' }
  if (existing > 0) return { ok: false, error: 'notEmpty' }

  try {
    const cityId = new Map(route.map((c) => [c.name.toLowerCase(), c.whereToGoId]))
    const idOf = (name: string | null) => (name ? (cityId.get(name.toLowerCase()) ?? null) : null)
    const items = plan.days.flatMap((d) => d.items.map((item) => ({ ...item, day: d.day, dayCity: d.city })))
    const kinds = new Set(items.map((i) => i.kind))
    const todos: string[] = []

    // Library ids from the browser are checked against Salesforce before they are written.
    const [types, tbdHotel, tbdTour, stations, known, defaults] = await Promise.all([
      recordTypeIds(client, [...[...kinds].map((k) => PLAN_KINDS[k]), ...(plan.days.some((d) => d.title) ? [DAY_TITLE_RECORD_TYPE] : [])]),
      kinds.has('hotel') ? tbdSupplierId(client, 'stay') : Promise.resolve(null),
      kinds.has('tour') || kinds.has('dinner_reservation') ? tbdSupplierId(client, 'tour') : Promise.resolve(null),
      resolveStations(client, items.flatMap((i) => [i.from, i.to]).filter((n): n is string => Boolean(n))),
      knownLibraryIds(client, items),
      defaultSuppliers(client, items, route),
    ])

    const lines: NewLine[] = []
    const extra: Array<Record<string, unknown>> = []
    const sources: Array<{ index: number; source: TextSource; table?: boolean; fallback?: string | null }> = []
    const push = (line: NewLine, fields: Record<string, unknown> = {}) => {
      lines.push(line)
      extra.push(fields)
      return lines.length - 1
    }

    // Day titles (Derek, Dec 17 2026): one Day Summary line first on each day, like the Build tab's.
    const titled = new Set<number>()
    for (const item of items) {
      if (!titled.has(item.day)) {
        titled.add(item.day)
        const dayTitle = plan.days.find((d) => d.day === item.day)?.title
        if (dayTitle)
          push(
            { tripId, recordTypeId: types.get(DAY_TITLE_RECORD_TYPE)!, day: item.day, fromDate: addDays(trip.departureDate, item.day - 1), toDate: addDays(trip.departureDate, item.day - 1), whereToGoId: idOf(item.dayCity) ?? undefined, itineraryTitle: dayTitle.slice(0, 255) },
            { sugati__SB_Hide_In_Itinerary_At_A_Glance__c: true },
          )
      }
      const date = addDays(trip.departureDate, item.day - 1)
      const city = item.city ?? item.dayCity
      const where = idOf(city) ?? idOf(item.dayCity) ?? undefined
      const { libraryId, supplierId } = resolveIds(item, known)
      const base: NewLine = { tripId, recordTypeId: types.get(PLAN_KINDS[item.kind])!, day: item.day, fromDate: date, toDate: date, whereToGoId: where }
      const times = timeFields(item)

      switch (item.kind) {
        case 'hotel': {
          const nights = item.nights ?? 1
          // A hotel picked with "Pick a supplier" comes as the supplier.
          const hotelId = libraryId ?? supplierId
          // No title: Sugati names a stay from its hotel and nights ("Donna Camilla Savelli Hotel (3 nights)").
          const line: NewLine = { ...base, toDate: addDays(date, nights), ...(hotelId ? { supplierId: hotelId } : tbdHotel ? { supplierId: tbdHotel } : {}) }
          const index = push(line)
          if (hotelId) {
            sources.push({ index, source: { recordTypeName: PLAN_KINDS.hotel, supplierId: hotelId, activityId: null }, fallback: item.clientText })
            todos.push(`Room selection needed — ${city ?? ''} (${nights} night${nights === 1 ? '' : 's'}, from day ${item.day}): ${item.libraryName ?? item.title} is proposed. Pick the room type and rooms, subject to availability`)
          } else todos.push(`Hotel choice needed — ${city ?? ''} (${nights} night${nights === 1 ? '' : 's'}, from day ${item.day}): still Hotel – TBD.${item.note ? ` ${item.note}` : ''}`)
          break
        }
        case 'tour':
        case 'dinner_reservation': {
          if (!libraryId) {
            if (!item.arranged) break
            // Derek (Dec 16 2026): don't hold the build up. It goes in with the planner's title,
            // flagged for research, with the supplier the builder picked or Activity – TBD.
            const chosen = supplierId ?? tbdTour
            const named = item.kind === 'dinner_reservation' ? dinnerTitle(item.title) : item.title
            const title = item.optional ? optionalTitle(named) : named
            push({ ...base, ...(chosen ? { supplierId: chosen } : {}), itineraryTitle: title, itineraryDescription: item.clientText ?? undefined, needsResearch: true, bookingNote: [item.optional ? OPTIONAL_NOTE : null, item.note].filter(Boolean).join(' ') || undefined }, times)
            todos.push(
              `Not in the library — day ${item.day}${city ? `, ${city}` : ''}: “${title}” was added ${supplierId ? 'with the supplier picked at review' : 'as Activity – TBD'}. Add it to the library and confirm the supplier.${item.note ? ` ${item.note}` : ''}`,
            )
            break
          }
          const named = item.kind === 'dinner_reservation' ? dinnerTitle(item.libraryName ?? item.title) : (item.libraryName ?? item.title)
          const title = item.optional ? optionalTitle(named) : named
          const index = push({ ...base, activityId: libraryId, ...(supplierId ? { supplierId } : {}), itineraryTitle: title, ...(item.optional ? { bookingNote: OPTIONAL_NOTE } : {}) }, times)
          if (item.optional) todos.push(`Optional — day ${item.day}: ${title} was mentioned on the call as optional. Remove it if the client does not want it`)
          sources.push({ index, source: { recordTypeName: PLAN_KINDS[item.kind], supplierId, activityId: libraryId }, table: item.kind === 'dinner_reservation', fallback: item.clientText })
          todos.push(`Schedule needed — day ${item.day}: ${title}${item.startTime ? ` (proposed ${item.startTime})` : ''}. Set the time, subject to availability`)
          break
        }
        case 'local_transfer':
          // A walk or taxi (Derek, Dec 17 2026): a Transfer note with no supplier, so it never
          // takes a car service's photo or text, and nothing to book.
          push({ ...base, itineraryTitle: item.title, itineraryDescription: item.clientText ?? undefined, bookingNote: item.note || undefined }, times)
          break
        case 'transfer':
        case 'rail':
        case 'ferry':
        case 'car_hire':
        case 'flight':
        case 'domestic_flight': {
          const fallback = defaults.get(`${item.kind}:${(item.from && route.find((c) => item.from!.toLowerCase().includes(c.name.toLowerCase()))?.name) || item.dayCity || ''}`) ?? defaults.get(`${item.kind}:`) ?? null
          const tbd = item.kind === 'transfer' ? defaults.get('transfer:TBD') : undefined
          const from = item.from ? stations.get(item.from) : undefined
          const to = item.to ? stations.get(item.to) : undefined
          const transport: Record<string, unknown> = {
            ...(from ? { sugati__SB_Departure_Airport_l__c: from } : {}),
            ...(to ? { sugati__SB_Arrival_Airport_l__c: to } : {}),
            ...times,
          }
          const leg = [item.from, item.to].filter(Boolean).join(' → ')
          const note = [leg, item.note].filter(Boolean).join(' — ')
          // The line keeps the start of a long note; the review task keeps all of it.
          if (note.length > BOOKING_NOTE_MAX) todos.push(`Note — day ${item.day}: ${item.title}: ${note}`)
          push(
            {
              ...base,
              // The supplier picked or learned (most booked in the city) first, then the company default.
              ...(item.arranged && (supplierId ?? fallback ?? tbd) ? { supplierId: (supplierId ?? fallback ?? tbd)! } : {}),
              itineraryTitle: item.title,
              // The AI's text says the time and how long it takes (Derek, Dec 17 2026).
              itineraryDescription: item.clientText ?? undefined,
              needsResearch: item.arranged && item.kind !== 'flight' && item.kind !== 'domestic_flight' ? true : undefined,
              bookingNote: note || undefined,
            },
            transport,
          )
          if (item.arranged && (item.kind === 'rail' || item.kind === 'ferry') && (!from || !to))
            todos.push(`Schedule needed — day ${item.day}: ${item.title}. Set the ${!from ? 'departure' : 'arrival'} station${leg ? ` (${leg})` : ''} and the time`)
          else if (item.arranged && item.kind !== 'flight' && item.kind !== 'domestic_flight')
            todos.push(`${supplierId ?? fallback ? 'Schedule needed' : 'Supplier confirmation needed'} — day ${item.day}: ${item.title}${leg ? ` (${leg})` : ''}. ${supplierId ?? fallback ? 'Set the time' : 'Pick the supplier'}`)
          else if (item.kind === 'flight' || item.kind === 'domestic_flight') todos.push(`Add flight details — day ${item.day}: ${item.title}${leg ? ` (${leg})` : ''}`)
          break
        }
        case 'lunch_options':
          push({ ...base, itineraryTitle: 'Lunch Options', itineraryDescription: LUNCH_TEXT(city ?? 'this city') })
          break
        case 'walk_in_dinner':
          push({ ...base, itineraryTitle: 'Walk In Dinner Options', itineraryDescription: WALK_IN_TEXT(city ?? 'this city') })
          break
        default: {
          // checkout, city_info, aperitivo, free_time: the AI's title; its note stays internal.
          // A General idea from the library ("Aperitivo Rooftop", Peter, Dec 17 2026) links its
          // What to do and takes its library text, the AI's text when it has none.
          const index = push({ ...base, ...(libraryId ? { activityId: libraryId } : {}), itineraryTitle: (libraryId && item.libraryName) || item.title, itineraryDescription: item.clientText ?? undefined }, times)
          if (libraryId) sources.push({ index, source: { recordTypeName: PLAN_KINDS[item.kind], supplierId, activityId: libraryId }, fallback: item.clientText })
        }
      }
    }

    if (sources.length > 0) {
      const texts = await loadLibraryTexts(client, sources.map((s) => s.source))
      for (const { index, source, table, fallback } of sources) {
        // Library text first; the AI's text when the library has none (never an empty line).
        const text = libraryTextFor(source, texts) ?? fallback ?? undefined
        lines[index].itineraryDescription = table ? withTable(text) : text
      }
    }

    const order = await nextOrder(client, tripId)
    const ids = await client.createMany(SUPPLIER_BOOKING, lines.map((line, index) => ({ ...lineToFields(line, order + index), ...extra[index] })))
    // Sugati retitles new lines (Dinner Reservation, Rail…) and replaces their text on insert: put ours back.
    if (ids.length === lines.length) {
      await client.updateMany(
        SUPPLIER_BOOKING,
        lines
          .map((line, index) => ({ id: ids[index], line }))
          .filter(({ line }) => line.itineraryTitle || line.itineraryDescription)
          .map(({ id, line }) => ({
            id,
            fields: {
              ...(line.itineraryTitle ? { sugati__SB_Itinerary_Title__c: line.itineraryTitle } : {}),
              ...(line.itineraryDescription ? { sugati__SB_Itinerary_Description__c: line.itineraryDescription } : {}),
            },
          })),
      )
    }
    for (const id of new Set(route.map((c) => c.whereToGoId))) await addCityBundle(client, tripId, id)
    for (const d of plan.deferred) todos.push(`Not placed in the plan: ${d}`)
    return { ok: true, created: lines.length, todos }
  } catch (error) {
    console.error('buildFromPlan failed', error)
    return { ok: false, error: 'failed', detail: error instanceof Error ? error.message : String(error) }
  }
}

const OPTIONAL_NOTE = 'Optional: mentioned on the call as optional. Remove if the client does not want it.'

/** "St Mark's Basilica Tour (Optional)": the client sees it is optional (Peter, Dec 17 2026). */
export function optionalTitle(title: string): string {
  return /\(optional\)\s*$/i.test(title) ? title : `${title} (Optional)`.slice(0, 255)
}

function withTable(text: string | undefined): string {
  if (!text) return PROPOSED_TABLE
  return /<\/?[a-z][^>]*>/i.test(text) ? `${text}<p>${PROPOSED_TABLE}</p>` : `${text}\n\n${PROPOSED_TABLE}`
}

function timeFields(item: PlanItem): Record<string, unknown> {
  return {
    ...(item.startTime ? { sugati__S_SB_From_Time__c: `${item.startTime}:00.000Z`, sugati__SB_From_Time__c: item.startTime } : {}),
    ...(item.endTime ? { sugati__S_SB_To_Time__c: `${item.endTime}:00.000Z`, sugati__SB_To_Time__c: item.endTime } : {}),
  }
}

async function recordTypeIds(client: SalesforceClient, names: readonly string[]): Promise<Map<string, string>> {
  const rows = await client.soql<{ Id: string; Name: string }>(
    `SELECT Id, Name FROM RecordType WHERE SobjectType = 'sugati__Supplier_Booking__c' AND IsActive = true AND Name IN (${names.map(soqlString).join(',')})`,
  )
  const ids = new Map(rows.map((row) => [row.Name, row.Id]))
  for (const name of names) if (!ids.has(name)) throw new Error(`No Supplier Booking record type ${name}`)
  return ids
}

/**
 * A plan item's library and supplier ids, each the right object for its line (Derek, Dec 18 2026:
 * after "Change the plan" a supplier's id came through as a line's What to do, and Salesforce
 * refused the whole build: "id value of incorrect type … sugati__SB_What_to_do__c"). A hotel's or
 * transfer's library item is a supplier; any other line's is an activity. A supplier given as
 * another line's library item becomes its supplier instead. Unknown ids are dropped.
 */
export function resolveIds(
  item: Pick<PlanItem, 'kind' | 'libraryId' | 'supplierId'>,
  known: { activities: ReadonlySet<string>; suppliers: ReadonlySet<string> },
): { libraryId: string | null; supplierId: string | null } {
  const supplierKind = item.kind === 'hotel' || item.kind === 'transfer'
  const libraryIsSupplier = Boolean(item.libraryId && known.suppliers.has(item.libraryId))
  const libraryId = item.libraryId && (supplierKind ? libraryIsSupplier : known.activities.has(item.libraryId)) ? item.libraryId : null
  const supplierId = item.supplierId && known.suppliers.has(item.supplierId) ? item.supplierId : !supplierKind && libraryIsSupplier ? item.libraryId : null
  return { libraryId, supplierId }
}

/** Which of the plan's library and supplier ids really exist (a tampered or stale plan writes nothing unknown). */
async function knownLibraryIds(client: SalesforceClient, items: readonly PlanItem[]): Promise<{ activities: Set<string>; suppliers: Set<string> }> {
  const ids = [...new Set(items.flatMap((i) => [i.libraryId, i.supplierId]).filter((id): id is string => Boolean(id) && SF_ID.test(id!)))]
  if (ids.length === 0) return { activities: new Set(), suppliers: new Set() }
  const list = ids.map(soqlString).join(',')
  const [activities, suppliers] = await Promise.all([
    client.soql<{ Id: string }>(`SELECT Id FROM sugati__Activity__c WHERE Id IN (${list})`),
    client.soql<{ Id: string }>(`SELECT Id FROM sugati__Supplier__c WHERE Id IN (${list})`),
  ])
  // Each id the plan used, sorted by the object it really is (15- or 18-character).
  const sorted = (rows: ReadonlyArray<{ Id: string }>) => {
    const found = new Set(rows.flatMap((row) => [row.Id, row.Id.slice(0, 15)]))
    return new Set(ids.filter((id) => found.has(id) || found.has(id.slice(0, 15))))
  }
  return { activities: sorted(activities), suppliers: sorted(suppliers) }
}

/** Company default suppliers for the plan's transport (section 3), keyed "kind:City". */
async function defaultSuppliers(client: SalesforceClient, items: ReadonlyArray<PlanItem & { dayCity: string | null }>, route: ReadonlyArray<{ name: string }>) {
  const keys = new Map<string, string>() // key → supplier name
  for (const item of items) {
    if (item.kind === 'transfer') {
      const fromCity = route.find((c) => (item.from ?? '').toLowerCase().includes(c.name.toLowerCase()))?.name ?? item.dayCity ?? ''
      const def = defaultSupplierFor('car', fromCity)
      if (def) keys.set(`transfer:${fromCity}`, def.supplier)
    }
    if (item.kind === 'rail') keys.set('rail:', defaultSupplierFor('rail', '')?.supplier ?? 'Trenitalia')
    if (item.kind === 'car_hire') keys.set('car_hire:', 'Auto Europe')
  }
  const names = [...new Set(keys.values())]
  const rows = names.length
    ? await client.soql<{ Id: string; Name: string }>(`SELECT Id, Name FROM sugati__Supplier__c WHERE Name IN (${names.map(soqlString).join(',')}) ORDER BY CreatedDate`)
    : []
  const result = new Map<string, string>()
  for (const [key, name] of keys) {
    const row = rows.find((r) => r.Name === name)
    if (row) result.set(key, row.Id)
  }
  if (items.some((i) => i.kind === 'transfer')) {
    const tbd = await tbdSupplierId(client, 'car')
    if (tbd) result.set('transfer:TBD', tbd)
  }
  return result
}
