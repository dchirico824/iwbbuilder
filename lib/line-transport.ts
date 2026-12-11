/**
 * A transport line's details, as Sugati's Trip Planning tabs for Transfer, Rail, Ferry, Car Hire and
 * flights hold them. Pure, so it is unit-tested and shared by the server and the browser.
 *
 * Where a line goes from and to is shown by two Sugati formulas (read-only):
 *   From Place Location = From Supplier (a hotel) › Departure Airport › Where to go
 *   To Place Location   = To Supplier (a hotel)   › Arrival Airport   › To Where to go
 * "Airport" (sugati__Airport__c) also holds train stations (Roma Termini, Firenze S.M. Novella).
 * So the Build tab sets the lookups behind them: a station/airport on either side, or a city on the
 * To side. Choosing one on a side replaces a hotel there, which would otherwise still show.
 */

/** Record types with a Transport section. */
export const TRANSPORT_TYPES = [
  'Private Road Transfer',
  'Transfer',
  'Private Speed Boat Transfer',
  'Private Transfer with Excursion',
  'Car Hire',
  'Rail',
  'Ferry',
  'Dom Flights',
  'Int Flight',
] as const

export const FLIGHT_TYPES = ['Dom Flights', 'Int Flight'] as const

export const isTransport = (recordTypeName: string) => (TRANSPORT_TYPES as readonly string[]).includes(recordTypeName)
export const isFlight = (recordTypeName: string) => (FLIGHT_TYPES as readonly string[]).includes(recordTypeName)

export interface PlaceRef {
  id: string
  name: string
}

/** A From/To picker result. */
export interface TransportPlace extends PlaceRef {
  kind: 'station' | 'city'
  detail: string | null
}

export interface LineTransport {
  /** What Sugati shows (the formulas above). */
  from: string | null
  to: string | null
  fromStation: PlaceRef | null
  toStation: PlaceRef | null
  toCity: PlaceRef | null
  fromHotel: string | null
  toHotel: string | null
  carrier: string | null
  flightNo: string | null
  /** "HH:mm" text, as Sugati keeps it (sugati__SB_Check_In_Time__c, 5 characters). */
  checkIn: string | null
  departureTerminal: string | null
  arrivalTerminal: string | null
  bookingRef: string | null
}

/** What the panel changed; a key left out is left as it is. */
export interface TransportChange {
  fromStationId?: string | null
  toStationId?: string | null
  toCityId?: string | null
  carrier?: string | null
  flightNo?: string | null
  checkIn?: string | null
  departureTerminal?: string | null
  arrivalTerminal?: string | null
  bookingRef?: string | null
}

/** Sugati's field lengths. */
const MAX = { carrier: 255, flightNo: 10, departureTerminal: 255, arrivalTerminal: 255, bookingRef: 100 } as const

/** sugati__Airport__c and sugati__Where_to_go__c Ids. */
const AIRPORT_ID = /^a05[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/
const SF_ID = /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/

export type TransportProblem = 'badCheckIn' | 'tooLong' | 'badPlace'

const text = (value: string | null | undefined) => {
  const trimmed = (value ?? '').trim()
  return trimmed === '' ? null : trimmed
}

export function checkTransport(change: TransportChange): TransportProblem | null {
  const checkIn = text(change.checkIn)
  if (checkIn && !/^([01]\d|2[0-3]):[0-5]\d$/.test(checkIn)) return 'badCheckIn'
  for (const key of Object.keys(MAX) as Array<keyof typeof MAX>) {
    if ((text(change[key])?.length ?? 0) > MAX[key]) return 'tooLong'
  }
  for (const id of [change.fromStationId, change.toStationId]) if (id && !AIRPORT_ID.test(id)) return 'badPlace'
  if (change.toCityId && !SF_ID.test(change.toCityId)) return 'badPlace'
  return null
}

/** The Supplier Booking fields for a change (never prices). */
export function transportFields(change: TransportChange): Record<string, unknown> {
  const problem = checkTransport(change)
  if (problem) throw new Error(`Invalid transport details: ${problem}`)
  const fields: Record<string, unknown> = {}
  if (change.fromStationId !== undefined) {
    fields.sugati__SB_Departure_Airport_l__c = change.fromStationId
    if (change.fromStationId) fields.sugati__S_SB_From_Supplier__c = null
  }
  if (change.toStationId !== undefined) {
    fields.sugati__SB_Arrival_Airport_l__c = change.toStationId
    if (change.toStationId) fields.sugati__S_SB_To_Supplier__c = null
  }
  if (change.toCityId !== undefined) {
    fields.sugati__S_SB_To_Where_to_go__c = change.toCityId
    if (change.toCityId) {
      fields.sugati__S_SB_To_Supplier__c = null
      // The city shows only without a To station (the formula's order), unless one is set now.
      if (!change.toStationId) fields.sugati__SB_Arrival_Airport_l__c = null
    }
  }
  const textFields: Array<[keyof TransportChange, string]> = [
    ['carrier', 'sugati__SB_Carrier__c'],
    ['flightNo', 'sugati__SB_Flight_No__c'],
    ['checkIn', 'sugati__SB_Check_In_Time__c'],
    ['departureTerminal', 'sugati__SB_Departure_Terminal__c'],
    ['arrivalTerminal', 'sugati__SB_Arrival_Terminal__c'],
    ['bookingRef', 'sugati__SB_Booking_Ref__c'],
  ]
  for (const [key, field] of textFields) if (change[key] !== undefined) fields[field] = text(change[key] as string | null)
  return fields
}

/** The row's one-line summary, e.g. "Roma Termini → Firenze Santa Maria Novella · Ref PDWA4N". */
export function describeTransport(transport: LineTransport | null, refLabel = 'Ref'): string {
  if (!transport) return ''
  const flight = [transport.carrier, transport.flightNo].filter(Boolean).join(' ')
  const parts = [
    transport.to ? `${transport.from ?? '…'} → ${transport.to}` : null,
    flight || null,
    transport.bookingRef ? `${refLabel} ${transport.bookingRef}` : null,
  ].filter(Boolean)
  return parts.join(' · ')
}

export type MissingEnd = 'from' | 'to' | 'both'

/**
 * Trains, transfers and ferries: the lines the From/To warning is for (Peter, Dec 11 2026).
 * Flights are often booked by the client and car hire is a pickup, so they are left out.
 */
export const FROM_TO_TYPES = [
  'Rail',
  'Ferry',
  'Private Road Transfer',
  'Transfer',
  'Private Speed Boat Transfer',
  'Private Transfer with Excursion',
] as const

export const needsFromTo = (recordTypeName: string) => (FROM_TO_TYPES as readonly string[]).includes(recordTypeName)

/**
 * Which end of a journey is not set (meeting notes, Dec 11 2026: transfers and trains reached the
 * itinerary with no From or To). From counts as set with a hotel or a station / airport: the city
 * Sugati falls back to on its own says nothing about where the car or train leaves from. To counts
 * as set with a hotel, a station / airport or a city. Null when both are set.
 */
export function missingEnds(transport: LineTransport | null): MissingEnd | null {
  if (!transport) return null
  const from = Boolean(transport.fromHotel || transport.fromStation)
  const to = Boolean(transport.toHotel || transport.toStation || transport.toCity)
  return from && to ? null : !from && !to ? 'both' : !from ? 'from' : 'to'
}

/** The fields to read with a line (the query in lib/salesforce/day-lines.ts). */
export const TRANSPORT_SOQL = `sugati__S_SB_From_Place_Location__c, sugati__S_SB_To_Place_Location__c,
       sugati__SB_Departure_Airport_l__c, sugati__SB_Departure_Airport_l__r.Name,
       sugati__SB_Arrival_Airport_l__c, sugati__SB_Arrival_Airport_l__r.Name,
       sugati__S_SB_To_Where_to_go__c, sugati__S_SB_To_Where_to_go__r.Name,
       sugati__S_SB_From_Supplier__r.Name, sugati__S_SB_To_Supplier__r.Name,
       sugati__SB_Carrier__c, sugati__SB_Flight_No__c, sugati__SB_Check_In_Time__c,
       sugati__SB_Departure_Terminal__c, sugati__SB_Arrival_Terminal__c, sugati__SB_Booking_Ref__c`

/** A queried Supplier Booking row → its transport details. */
export function transportFromRow(row: Record<string, unknown>): LineTransport {
  const str = (key: string) => text(row[key] as string | null)
  const ref = (idKey: string, relKey: string): PlaceRef | null => {
    const id = str(idKey)
    return id ? { id, name: (row[relKey] as { Name?: string } | null)?.Name ?? id } : null
  }
  const name = (relKey: string) => (row[relKey] as { Name?: string } | null)?.Name ?? null
  return {
    from: str('sugati__S_SB_From_Place_Location__c'),
    to: str('sugati__S_SB_To_Place_Location__c'),
    fromStation: ref('sugati__SB_Departure_Airport_l__c', 'sugati__SB_Departure_Airport_l__r'),
    toStation: ref('sugati__SB_Arrival_Airport_l__c', 'sugati__SB_Arrival_Airport_l__r'),
    toCity: ref('sugati__S_SB_To_Where_to_go__c', 'sugati__S_SB_To_Where_to_go__r'),
    fromHotel: name('sugati__S_SB_From_Supplier__r'),
    toHotel: name('sugati__S_SB_To_Supplier__r'),
    carrier: str('sugati__SB_Carrier__c'),
    flightNo: str('sugati__SB_Flight_No__c'),
    checkIn: str('sugati__SB_Check_In_Time__c'),
    departureTerminal: str('sugati__SB_Departure_Terminal__c'),
    arrivalTerminal: str('sugati__SB_Arrival_Terminal__c'),
    bookingRef: str('sugati__SB_Booking_Ref__c'),
  }
}
