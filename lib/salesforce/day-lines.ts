/**
 * Reads for the Build tab's day view: the trip's lines with what the rows show, the record
 * types and TBD suppliers that "+ Add line" uses, and the city library per component.
 */

import { soqlString, type SalesforceClient } from './client'
import { listExperiences, listRecommendations, listStays, listTransfers } from './library'
import type { DayLine, RowKind } from '../day-view'
import type { PreviewLine } from '../preview'
import { fromSalesforceTime } from '../line-times'
import { isTransport, TRANSPORT_SOQL, transportFromRow, type TransportPlace } from '../line-transport'
import { normalise } from '../place-expansion'
import { LINE_MEDIA_SOQL, lineImageUrl, mapQuery, mapsUrl, type LineImageRecord } from '../line-media'

export async function loadDayLines(client: SalesforceClient, tripId: string): Promise<DayLine[]> {
  return queryLines(client, tripId, '')
}

/**
 * What the client sees: Show in Itinerary on. Lines with Hide In Itinerary Day By Day on are
 * still the client's (Journey lists them under Recommendations), so they come too, flagged.
 */
export async function loadPreviewLines(client: SalesforceClient, tripId: string): Promise<PreviewLine[]> {
  const lines = await queryLines(client, tripId, 'AND sugati__SB_Show_in_Itinerary__c = true')
  // Internal notes are for staff: they never reach what the client sees.
  return lines.map((line) => ({ ...line, notes: null }))
}

async function queryLines(client: SalesforceClient, tripId: string, extraWhere: string): Promise<PreviewLine[]> {
  const rows = await client.soql<Record<string, unknown>>(
    `SELECT Id, sugati__SB_Day__c, sugati__SB_Order__c, RecordTypeId, RecordType.Name,
       sugati__SB_Where_to_go__c, sugati__SB_Where_to_go__r.Name, sugati__SB_Supplier__c, sugati__SB_Supplier__r.Name,
       sugati__SB_What_to_do__c, sugati__SB_What_to_do__r.Name, sugati__SB_What_to_do__r.Labels_Tags__c,
       sugati__SB_What_to_do__r.Neighborhood__c, sugati__SB_Itinerary_At_A_Glance__c, sugati__SB_Hide_In_Itinerary_Day_By_Day__c, sugati__SB_Hide_In_Itinerary_At_A_Glance__c,
       sugati__SB_Night__c, sugati__SB_From_Date__c, sugati__SB_To_Date__c,
       sugati__S_SB_Supplier_Booking_Choice__c, sugati__S_SB_Option_Number__c,
       sugati__SB_Itinerary_Title__c, sugati__SB_Itinerary_Description__c, Booking_Note__c, sugati__S_SB_From_Time__c, sugati__S_SB_To_Time__c,
       Needs_Research__c, Booking_Stage__c, sugati__SB_Notes__c, sugati__SB_Room_Type__c, sugati__SB_Selected_Room_Type__c,
       sugati__SB_Pickup_Point__c, sugati__SB_Phone_No__c, IWB_Guide_Name__c, sugati__SB_What_to_do__r.Meeting_Point__c,
       sugati__SB_What_to_do__r.Guide_Partner_Contact__c, sugati__SB_What_to_do__r.Phone__c,
       (SELECT Id FROM sugati__Supplier_Costs__r LIMIT 1),
       ${TRANSPORT_SOQL},
       ${LINE_MEDIA_SOQL}
     FROM sugati__Supplier_Booking__c
     WHERE sugati__SB_Opportunity__c = ${soqlString(tripId)} ${extraWhere}
     ORDER BY sugati__SB_Day__c NULLS FIRST, sugati__SB_Order__c NULLS FIRST, Id`,
  )
  const name = (row: Record<string, unknown>, rel: string) => (row[rel] as { Name?: string } | null)?.Name ?? null
  return rows.map((row) => ({
    id: row.Id as string,
    day: (row.sugati__SB_Day__c as number) ?? null,
    order: (row.sugati__SB_Order__c as number) ?? null,
    recordTypeId: row.RecordTypeId as string,
    recordTypeName: name(row, 'RecordType') ?? '',
    whereToGoId: (row.sugati__SB_Where_to_go__c as string) ?? null,
    whereToGoName: name(row, 'sugati__SB_Where_to_go__r'),
    supplierId: (row.sugati__SB_Supplier__c as string) ?? null,
    supplierName: name(row, 'sugati__SB_Supplier__r'),
    activityId: (row.sugati__SB_What_to_do__c as string) ?? null,
    activityName: name(row, 'sugati__SB_What_to_do__r'),
    activityNeighborhood: ((row.sugati__SB_What_to_do__r as { Neighborhood__c?: string } | null)?.Neighborhood__c as string) ?? null,
    atAGlance: (row.sugati__SB_Itinerary_At_A_Glance__c as string) ?? null,
    hideDayByDay: Boolean(row.sugati__SB_Hide_In_Itinerary_Day_By_Day__c),
    hideAtAGlance: Boolean(row.sugati__SB_Hide_In_Itinerary_At_A_Glance__c),
    activityTags: ((row.sugati__SB_What_to_do__r as { Labels_Tags__c?: string } | null)?.Labels_Tags__c as string) ?? null,
    nights: (row.sugati__SB_Night__c as number) ?? null,
    fromDate: (row.sugati__SB_From_Date__c as string) ?? null,
    toDate: (row.sugati__SB_To_Date__c as string) ?? null,
    choiceId: (row.sugati__S_SB_Supplier_Booking_Choice__c as string) ?? null,
    optionNumber: (row.sugati__S_SB_Option_Number__c as number) ?? null,
    title: (row.sugati__SB_Itinerary_Title__c as string) ?? null,
    description: (row.sugati__SB_Itinerary_Description__c as string) ?? null,
    bookingNote: (row.Booking_Note__c as string) ?? null,
    fromTime: fromSalesforceTime(row.sugati__S_SB_From_Time__c),
    toTime: fromSalesforceTime(row.sugati__S_SB_To_Time__c),
    notes: (row.sugati__SB_Notes__c as string) ?? null,
    transport: isTransport(name(row, 'RecordType') ?? '') ? transportFromRow(row) : null,
    needsResearch: Boolean(row.Needs_Research__c),
    stage: (row.Booking_Stage__c as string) ?? null,
    roomType: (row.sugati__SB_Room_Type__c as string) ?? null,
    roomTypeId: (row.sugati__SB_Selected_Room_Type__c as string) ?? null,
    pickupPoint: (row.sugati__SB_Pickup_Point__c as string) ?? null,
    hasCost: ((row.sugati__Supplier_Costs__r as { totalSize?: number } | null)?.totalSize ?? 0) > 0,
    contactPhone: (row.sugati__SB_Phone_No__c as string) ?? null,
    guideName: (row.IWB_Guide_Name__c as string) ?? null,
    placeMeetingPoint: ((row.sugati__SB_What_to_do__r as Record<string, unknown> | null)?.Meeting_Point__c as string) ?? null,
    placeGuideContact: ((row.sugati__SB_What_to_do__r as Record<string, unknown> | null)?.Guide_Partner_Contact__c as string) ?? null,
    placePhone: ((row.sugati__SB_What_to_do__r as Record<string, unknown> | null)?.Phone__c as string) ?? null,
    ...media(row),
  }))
}

function media(row: Record<string, unknown>): Pick<DayLine, 'imageUrl' | 'mapUrl' | 'mapQuery' | 'placeAddress' | 'supplierPhone' | 'supplierEmail' | 'supplierWebsite'> {
  const activity = (row.sugati__SB_What_to_do__r as Record<string, unknown> | null) ?? null
  const supplier = (row.sugati__SB_Supplier__r as Record<string, unknown> | null) ?? null
  const images = (row.sugati__SupplierBookingImages__r as { records?: LineImageRecord[] } | null)?.records ?? []
  const city = ((row.sugati__SB_Where_to_go__r as { Name?: string } | null)?.Name as string) ?? null
  const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null)
  const sources = [
    activity && {
      googleMapUrl: activity.sugati_journey__WH_Google_Map_URL__c as string,
      latitude: activity.sugati__WH_Location__Latitude__s as number,
      longitude: activity.sugati__WH_Location__Longitude__s as number,
      address: activity.Address__c as string,
      name: activity.Name as string,
      city,
    },
    supplier && {
      latitude: supplier.sugati__S_Latitude__c as string,
      longitude: supplier.sugati__S_Longitude__c as string,
      address: [supplier.sugati__S_Street__c, supplier.sugati__S_City__c].filter(Boolean).join(', '),
      name: supplier.Name as string,
      city,
    },
  ]
  const supplierAddress = [supplier?.sugati__S_Street__c, supplier?.sugati__S_City__c].map(text).filter(Boolean).join(', ')
  return {
    placeAddress: text(activity?.Address__c) ?? (supplierAddress || null),
    supplierPhone: text(supplier?.sugati__S_Phone__c),
    supplierEmail: text(supplier?.sugati__S_Email__c),
    supplierWebsite: text(supplier?.sugati__S_Website__c),
    imageUrl: lineImageUrl(images[0]),
    mapUrl: mapsUrl(...sources),
    mapQuery: mapQuery(...sources),
  }
}

/** A SOQL LIKE literal containing the user's text: quotes and backslashes escaped, % and _ literal. */
const likeContains = (value: string) =>
  `'%${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/[%_]/g, (c) => `\\${c}`)}%'`

/**
 * The transport From/To picker: stations and airports (sugati__Airport__c holds both), and for the To
 * side cities (Where to go). Name or IATA code; at most 15 + 8.
 */
export async function searchTransportPlaces(
  client: SalesforceClient,
  query: string,
  withCities: boolean,
): Promise<TransportPlace[]> {
  const q = query.trim()
  if (q.length < 2) return []
  const like = likeContains(q)
  const stations = await client.soql<{ Id: string; Name: string; sugati__AIR_IATA_Code__c: string | null; sugati__S_AIR_City__c: string | null }>(
    `SELECT Id, Name, sugati__AIR_IATA_Code__c, sugati__S_AIR_City__c FROM sugati__Airport__c
     WHERE Name LIKE ${like} OR sugati__AIR_IATA_Code__c = ${soqlString(q.toUpperCase())}
     ORDER BY Name LIMIT 15`,
  )
  const cities = withCities
    ? await client.soql<{ Id: string; Name: string }>(
        `SELECT Id, Name FROM sugati__Where_to_go__c WHERE Name LIKE ${like} AND (NOT Name LIKE '%RETIRED%') ORDER BY Name LIMIT 8`,
      )
    : []
  return [
    ...stations.map((s) => ({ id: s.Id, name: s.Name, kind: 'station' as const, detail: [s.sugati__AIR_IATA_Code__c, s.sugati__S_AIR_City__c].filter(Boolean).join(' · ') || null })),
    ...cities.map((c) => ({ id: c.Id, name: c.Name, kind: 'city' as const, detail: null })),
  ]
}

/** Carriers already used on lines, as suggestions (Sugati's Carrier picklist is not restricted). */
export async function carrierSuggestions(client: SalesforceClient): Promise<string[]> {
  const rows = await client.soql<{ sugati__SB_Carrier__c: string }>(
    `SELECT sugati__SB_Carrier__c FROM sugati__Supplier_Booking__c WHERE sugati__SB_Carrier__c != null
     GROUP BY sugati__SB_Carrier__c ORDER BY sugati__SB_Carrier__c LIMIT 200`,
  )
  return rows.map((row) => row.sugati__SB_Carrier__c)
}

export async function countLines(client: SalesforceClient, tripId: string): Promise<number> {
  const [row] = await client.soql<{ expr0: number }>(
    `SELECT COUNT(Id) FROM sugati__Supplier_Booking__c WHERE sugati__SB_Opportunity__c = ${soqlString(tripId)}`,
  )
  return row?.expr0 ?? 0
}

export async function recordTypeId(client: SalesforceClient, name: string): Promise<string> {
  const [row] = await client.soql<{ Id: string }>(
    `SELECT Id FROM RecordType WHERE SobjectType = 'sugati__Supplier_Booking__c' AND IsActive = true AND Name = ${soqlString(name)}`,
  )
  if (!row) throw new Error(`No Supplier Booking record type ${name}`)
  return row.Id
}

/** The "– TBD" placeholder suppliers (Hotel / Transfer / Activity), by name. */
const TBD_SUPPLIER: Partial<Record<RowKind, string>> = {
  stay: 'Hotel – TBD',
  car: 'Transfer – TBD',
  tour: 'Activity – TBD',
}

export async function tbdSupplierId(client: SalesforceClient, kind: RowKind): Promise<string | null> {
  const name = TBD_SUPPLIER[kind]
  if (!name) return null
  const [row] = await client.soql<{ Id: string }>(
    `SELECT Id FROM sugati__Supplier__c WHERE Name = ${soqlString(name)} LIMIT 1`,
  )
  return row?.Id ?? null
}

export interface LibraryPlace {
  id: string
  name: string
  /** Stars for stays, neighbourhood for places. */
  detail: string | null
  rating: string | null
  tags: string[]
  /** Writes into Supplier (stays, cars) or What to do (experiences, places). */
  field: 'supplier' | 'activity'
  /** For experiences: the activity's supplier, written alongside. */
  supplierId: string | null
  /** Google Maps link for places and experiences. */
  mapUrl?: string | null
  /** What the inline map shows: "lat,lng" or a name search (lib/line-media.ts). */
  mapQuery?: string | null
  /** Position in IWB's curated city list (IWB_City_Bundle_Item__mdt), 1 = first; null = not on it. */
  iwbPick?: number | null
}

/** Library filter per place kind (Labels_Tags__c), per docs/spec-trip-builder.md. */
const PLACE_TAG: Partial<Record<RowKind, string>> = {
  lunch: 'Lunch',
  drinks: 'Aperitivo',
  gelato: 'Gelato',
  dinner: 'Dinner',
}

/** City guides and attractions (Excursion Categories) for City Info lines. */
const SIGHT_CATEGORIES = ['City Info', 'Attraction', 'Shopping']

const splitTags = (value: string | null) =>
  (value ?? '')
    .split(/[,;]/)
    .map((tag) => tag.trim())
    .filter(Boolean)

/**
 * Salesforce has duplicate place records (two "Adelaide Ristorante & Salotto"): list each name
 * once, the oldest record, the same one the Start step picks (lib/place-expansion.ts).
 */
export function dedupeByName(places: LibraryPlace[]): LibraryPlace[] {
  const byName = new Map<string, LibraryPlace>()
  for (const place of places) {
    const key = normalise(place.name)
    const kept = byName.get(key)
    if (!kept || place.id < kept.id) byName.set(key, place)
  }
  const keep = new Set([...byName.values()].map((place) => place.id))
  return places.filter((place) => keep.has(place.id))
}

/** A hotel's Sugati room types (sugati__Room_Type__c), for the room type picker. Internal ones are left out. */
export async function loadRoomTypes(client: SalesforceClient, supplierId: string): Promise<Array<{ id: string; name: string }>> {
  const rows = await client.soql<{ Id: string; Name: string; sugati__RT_Name__c: string | null }>(
    `SELECT Id, Name, sugati__RT_Name__c FROM sugati__Room_Type__c
     WHERE sugati__RT_Supplier__c = ${soqlString(supplierId)} AND sugati__S_RT_Internal__c = false
     ORDER BY sugati__RT_Name__c`,
  )
  return rows.map((row) => ({ id: row.Id, name: row.sugati__RT_Name__c || row.Name }))
}

export async function loadLibrary(client: SalesforceClient, whereToGoId: string, kind: RowKind): Promise<LibraryPlace[]> {
  const places = dedupeByName(await loadLibraryRaw(client, whereToGoId, kind))
  if (kind === 'stay' || kind === 'car') return places
  return rankByIwbPicks(places, await loadIwbPicks(client, whereToGoId))
}

/**
 * IWB's curated recommendations for a city, in their list order: the same list
 * "+ Add all {city} recommendations" adds (IWB_City_Bundle_Item__mdt). Sugati has no priority
 * field on places, so this list is the IWB priority.
 */
async function loadIwbPicks(client: SalesforceClient, whereToGoId: string): Promise<Map<string, number>> {
  const rows = await client.soql<{ Activity_Id__c: string | null; Item_Name__c: string | null }>(
    `SELECT Activity_Id__c, Item_Name__c FROM IWB_City_Bundle_Item__mdt
     WHERE City_Id__c IN (${soqlString(whereToGoId)}, ${soqlString(whereToGoId.slice(0, 15))})
     ORDER BY DeveloperName`,
  )
  // Keyed by record Id (15 characters) and by place name: the library shows one record per
  // name (dedupeByName keeps the oldest), which is not always the one IWB's list points at.
  const picks = new Map<string, number>()
  let rank = 0
  for (const row of rows) {
    const id = (row.Activity_Id__c ?? '').slice(0, 15)
    const name = row.Item_Name__c ? `name:${normalise(row.Item_Name__c)}` : ''
    if ((id && picks.has(id)) || (name && picks.has(name))) continue
    rank++
    if (id) picks.set(id, rank)
    if (name) picks.set(name, rank)
  }
  return picks
}

/** IWB picks first, in IWB's order, then everything else A–Z. */
export function rankByIwbPicks(places: readonly LibraryPlace[], picks: ReadonlyMap<string, number>): LibraryPlace[] {
  return places
    .map((place) => ({ ...place, iwbPick: picks.get(place.id.slice(0, 15)) ?? picks.get(`name:${normalise(place.name)}`) ?? null }))
    .sort((a, b) => (a.iwbPick ?? Infinity) - (b.iwbPick ?? Infinity) || a.name.localeCompare(b.name))
}

async function loadLibraryRaw(client: SalesforceClient, whereToGoId: string, kind: RowKind): Promise<LibraryPlace[]> {
  const notTbd = (name: string) => !/\bTBD\b/i.test(name)
  if (kind === 'stay') {
    return (await listStays(client, whereToGoId)).filter((s) => notTbd(s.name)).map((s) => ({
      id: s.id,
      name: s.name,
      detail: s.region,
      rating: s.rating,
      tags: s.recommendedLabel ? [s.recommendedLabel] : [],
      field: 'supplier',
      supplierId: null,
    }))
  }
  if (kind === 'car') {
    return (await listTransfers(client, whereToGoId)).filter((t) => notTbd(t.name)).map((t) => ({
      id: t.id,
      name: t.name,
      detail: null,
      rating: null,
      tags: [],
      field: 'supplier',
      supplierId: null,
    }))
  }
  const places =
    kind === 'tour'
      ? await listExperiences(client, whereToGoId)
      : kind === 'sight'
        ? await listRecommendations(client, whereToGoId, { categories: SIGHT_CATEGORIES })
        : await listRecommendations(client, whereToGoId, { tag: PLACE_TAG[kind] })
  return places
    .filter((p) => notTbd(p.name))
    .slice(0, kind === 'sight' ? 800 : 300)
    .map((p) => ({
      id: p.id,
      name: p.name,
      detail: p.neighborhood,
      rating: null,
      tags: [...new Set([...splitTags(p.tags), ...p.categories])],
      field: 'activity',
      supplierId: p.supplierId,
      mapUrl: p.mapUrl,
      mapQuery: p.mapQuery,
    }))
}
