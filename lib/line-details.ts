/**
 * The booking details the drawer shows for each kind of line (team notes, Dec 12 2026: "a lot
 * more details needed to book items": train times, hotel from/to dates and room, where a car
 * meets, a dinner's time). Every value is an existing Sugati field that Build or pricing fills;
 * the drawer only showed the start date before. Pure, so it is unit-tested.
 */

import { categoryOf, type Category } from './by-trip'

/** The raw values, as the booking detail carries them. */
export interface LineFacts {
  componentType: string | null
  serviceDate: string | null
  toDate: string | null
  fromTime: string | null
  toTime: string | null
  nights: number | null
  roomType: string | null
  roomDetails: string | null
  rooms: number | null
  fromPlace: string | null
  toPlace: string | null
  travelClass: string | null
  trainNumber: string | null
  flightNumber: string | null
  vehicle: string | null
  pickupPoint: string | null
  dropOffPoint: string | null
  driverName: string | null
  tripPax: number | null
}

export type DetailKey =
  | 'date'
  | 'checkIn'
  | 'checkOut'
  | 'nights'
  | 'roomType'
  | 'roomDetails'
  | 'rooms'
  | 'time'
  | 'departs'
  | 'arrives'
  | 'pickupTime'
  | 'startTime'
  | 'endTime'
  | 'from'
  | 'to'
  | 'travelClass'
  | 'trainNumber'
  | 'flightNumber'
  | 'vehicle'
  | 'partySize'

/** "HH:mm" from a Sugati Time ("09:30:00.000Z") or a 5-character text time; null if neither. */
export function hhmm(value: string | null | undefined): string | null {
  if (!value) return null
  const match = /^([01]\d|2[0-3]):([0-5]\d)/.exec(value.trim())
  return match ? `${match[1]}:${match[2]}` : null
}

/**
 * Build writes the Time fields (sugati__S_SB_From_Time__c / To_Time__c); older lines and Sugati's
 * planner may only have the 5-character text ones (sugati__SB_From_Time__c). Prefer the Time field.
 */
export function pickTime(timeField: unknown, textField: unknown): string | null {
  return hhmm(typeof timeField === 'string' ? timeField : null) ?? hhmm(typeof textField === 'string' ? textField : null)
}

const text = (value: string | null | undefined) => (value && value.trim() ? value.trim() : null)
const num = (value: number | null | undefined) => (typeof value === 'number' && value > 0 ? String(value) : null)

/** The details to show for a line, in reading order; blanks left out. */
export function lineDetails(facts: LineFacts): Array<[DetailKey, string]> {
  const category: Category = categoryOf(facts.componentType)
  const rows: Array<[DetailKey, string | null]> = (() => {
    switch (category) {
      case 'lodging':
        return [
          ['checkIn', facts.serviceDate],
          ['checkOut', facts.toDate],
          ['nights', num(facts.nights)],
          ['roomType', text(facts.roomType)],
          ['roomDetails', text(facts.roomDetails)],
          ['rooms', num(facts.rooms)],
        ]
      case 'trains':
        return [
          ['date', facts.serviceDate],
          ['departs', facts.fromTime],
          ['arrives', facts.toTime],
          ['from', text(facts.fromPlace)],
          ['to', text(facts.toPlace)],
          ['travelClass', text(facts.travelClass)],
          ['trainNumber', text(facts.trainNumber)],
        ]
      case 'flights':
        return [
          ['date', facts.serviceDate],
          ['departs', facts.fromTime],
          ['arrives', facts.toTime],
          ['from', text(facts.fromPlace)],
          ['to', text(facts.toPlace)],
          ['flightNumber', text(facts.flightNumber)],
          ['travelClass', text(facts.travelClass)],
        ]
      case 'cars':
        return [
          ['date', facts.serviceDate],
          ['pickupTime', facts.fromTime],
          ['from', text(facts.fromPlace)],
          ['to', text(facts.toPlace)],
          ['vehicle', text(facts.vehicle)],
        ]
      case 'restaurants':
        return [
          ['date', facts.serviceDate],
          ['time', facts.fromTime],
          ['partySize', num(facts.tripPax)],
        ]
      default:
        return [
          ['date', facts.serviceDate],
          ['startTime', facts.fromTime],
          ['endTime', facts.toTime],
        ]
    }
  })()
  return rows.filter((row): row is [DetailKey, string] => Boolean(row[1]))
}

/** Restaurant bookings don't need a separate supplier: the restaurant is the place (team notes). */
export function showsSupplier(componentType: string | null): boolean {
  return categoryOf(componentType) !== 'restaurants'
}

/** Car services get the pickup / drop-off box (tours keep their meeting-point box). */
export function isCarService(componentType: string | null): boolean {
  return categoryOf(componentType) === 'cars'
}
