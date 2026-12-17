/**
 * What the booker records once something is booked (Asana audit, Dec 15 2026: the Italian team's
 * Asana tasks carry these on every booking; Peter asked for "what would be necessary for the
 * booker to add"). Train number, class, arrival time and a restaurant's booked time are existing
 * Sugati fields; actual cost, coach and seats, and card used are new IWB fields.
 *
 * Pure, so it is unit-tested. `toAfterBookingFields` is the only place these are shaped for
 * Salesforce.
 */

import { categoryOf } from './by-trip'
import { toSalesforceTime } from './line-times'

export const ACTUAL_COST_CURRENCIES = ['EUR', 'USD', 'GBP'] as const
export type ActualCostCurrency = (typeof ACTUAL_COST_CURRENCIES)[number]

export type AfterBookingKey = 'serviceDate' | 'trainNumber' | 'travelClass' | 'arrivalTime' | 'seats' | 'bookedTime' | 'cardUsed' | 'actualCost'

/**
 * The boxes for a line, by its component type, in reading order. Actual cost shows on every line.
 * Derek (Dec 17 2026): the date and time of every booking can change with availability, so every
 * line but a hotel stay (whose dates are its nights) has its date and its time.
 */
export function afterBookingKeys(componentType: string | null): AfterBookingKey[] {
  switch (categoryOf(componentType)) {
    case 'trains':
      return ['serviceDate', 'bookedTime', 'trainNumber', 'travelClass', 'arrivalTime', 'seats', 'actualCost']
    case 'flights':
      return ['serviceDate', 'travelClass', 'actualCost']
    case 'lodging':
      return ['cardUsed', 'actualCost']
    default:
      // Car services (pick-up time), tours (start), restaurants (table), other.
      return ['serviceDate', 'bookedTime', 'actualCost']
  }
}

/** What the time box is called for this line ("Pick-up time" for a car). */
export function bookedTimeKind(componentType: string | null): 'pickup' | 'departure' | 'start' | 'table' {
  const category = categoryOf(componentType)
  if (category === 'cars') return 'pickup'
  if (category === 'trains') return 'departure'
  if (category === 'restaurants') return 'table'
  return 'start'
}

/** The form's values, as typed. Only the keys the line shows are saved. */
export interface AfterBookingEdit {
  /** "YYYY-MM-DD" or blank. */
  serviceDate: string
  trainNumber: string
  travelClass: string
  /** "HH:mm" or blank. */
  arrivalTime: string
  seats: string
  /** "HH:mm" or blank. */
  bookedTime: string
  cardUsed: string
  /** As typed: "100", "100.50", "1.234,50" or "1,234.50". */
  actualCost: string
  actualCostCurrency: string
}

export class AfterBookingError extends Error {
  constructor(public readonly reason: 'tooLong' | 'time' | 'amount' | 'currency' | 'cardNumber' | 'date') {
    super(reason)
    this.name = 'AfterBookingError'
  }
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

/**
 * "€ 1.234,50", "1,234.50", "100" → 1234.5 / 1234.5 / 100. The last "," or "." followed by one or
 * two digits is the decimal mark; other separators are thousands. Null when blank; NaN when not
 * a number.
 */
export function parseCost(text: string): number | null {
  const raw = text.replace(/[€$£\s]|EUR|USD|GBP/gi, '')
  if (!raw) return null
  if (!/^[\d.,]+$/.test(raw)) return Number.NaN
  const decimal = /[.,](\d{1,2})$/.exec(raw)
  const whole = (decimal ? raw.slice(0, decimal.index) : raw).replace(/[.,]/g, '')
  const value = Number(decimal ? `${whole}.${decimal[1]}` : whole)
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : Number.NaN
}

/**
 * Card used: a label and the last 4 digits only ("VISA 4980"). A run of more than 4 digits could
 * be a full card number, which must never be stored, so it is refused.
 */
export function cleanCardUsed(text: string): string | null {
  const value = text.trim()
  if (!value) return null
  if (/\d{5,}/.test(value.replace(/[\s-]/g, ''))) throw new AfterBookingError('cardNumber')
  if (value.length > 20) throw new AfterBookingError('tooLong')
  return value
}

function cleanText(text: string, max: number): string | null {
  const value = text.trim()
  if (value.length > max) throw new AfterBookingError('tooLong')
  return value || null
}

function cleanTime(text: string): string | null {
  const value = text.trim()
  if (!value) return null
  if (!TIME.test(value)) throw new AfterBookingError('time')
  return value
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** Days from the trip's departure to a date, as Sugati's Day number (Day 1 = departure). */
export function dayNumber(departureDate: string | null, date: string): number | null {
  if (!departureDate || !DATE.test(departureDate)) return null
  const days = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${departureDate}T00:00:00Z`)) / 86_400_000)
  return days >= 0 && days < 60 ? days + 1 : null
}

/**
 * The Salesforce fields to write for this line's boxes. Throws AfterBookingError on bad input.
 * `line` is the line as saved: a new date moves its To date by the same number of days and its
 * Day number with it.
 */
export function toAfterBookingFields(
  componentType: string | null,
  edit: AfterBookingEdit,
  line: { serviceDate: string | null; toDate: string | null; departureDate: string | null } = { serviceDate: null, toDate: null, departureDate: null },
): Record<string, unknown> {
  const fields: Record<string, unknown> = {}
  for (const key of afterBookingKeys(componentType)) {
    switch (key) {
      case 'serviceDate': {
        const date = (edit.serviceDate ?? '').trim()
        // Blank or unchanged: leave the dates alone.
        if (!date || date === line.serviceDate) break
        if (!DATE.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) throw new AfterBookingError('date')
        fields.sugati__SB_From_Date__c = date
        if (line.serviceDate && line.toDate && DATE.test(line.toDate)) {
          const shift = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${line.serviceDate}T00:00:00Z`)) / 86_400_000)
          fields.sugati__SB_To_Date__c = new Date(Date.parse(`${line.toDate}T00:00:00Z`) + shift * 86_400_000).toISOString().slice(0, 10)
        } else fields.sugati__SB_To_Date__c = date
        const day = dayNumber(line.departureDate, date)
        if (day !== null) fields.sugati__SB_Day__c = day
        break
      }
      case 'trainNumber':
        fields.sugati__SB_Train__c = cleanText(edit.trainNumber, 50)
        break
      case 'travelClass':
        fields.sugati__SB_Class__c = cleanText(edit.travelClass, 100)
        break
      case 'arrivalTime': {
        const time = cleanTime(edit.arrivalTime)
        // Sugati keeps the time twice (Time and "HH:mm" text), as Build writes it.
        fields.sugati__S_SB_To_Time__c = toSalesforceTime(time)
        fields.sugati__SB_To_Time__c = time
        break
      }
      case 'bookedTime': {
        const time = cleanTime(edit.bookedTime)
        // A blank box leaves the planned time alone rather than clearing it.
        if (time) {
          fields.sugati__S_SB_From_Time__c = toSalesforceTime(time)
          fields.sugati__SB_From_Time__c = time
        }
        break
      }
      case 'seats':
        fields.IWB_Seats__c = cleanText(edit.seats, 255)
        break
      case 'cardUsed':
        fields.IWB_Card_Used__c = cleanCardUsed(edit.cardUsed)
        break
      case 'actualCost': {
        const amount = parseCost(edit.actualCost)
        if (amount !== null && (Number.isNaN(amount) || amount < 0 || amount >= 1e9)) throw new AfterBookingError('amount')
        const currency = edit.actualCostCurrency.trim().toUpperCase()
        if (amount !== null && !(ACTUAL_COST_CURRENCIES as readonly string[]).includes(currency)) throw new AfterBookingError('currency')
        fields.IWB_Actual_Cost__c = amount
        fields.IWB_Actual_Cost_Currency__c = amount === null ? null : currency
        break
      }
    }
  }
  return fields
}
