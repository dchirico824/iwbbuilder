/**
 * Start a trip from scratch (Dec 10 2026, Peter). The form's input, checked before anything is
 * written. Salesforce decides the rest (deposit default, traveller count): see
 * docs/spec-trip-builder.md "New trip".
 */

export interface NewClient {
  firstName: string
  lastName: string
  email: string
  phone: string
}

export interface NewTripInput {
  /** An existing client (Contact Id), or a new one. */
  contactId: string | null
  newClient: NewClient | null
  /** Defaults to "{client} - Italy", as the web form names trips. */
  name: string
  departureDate: string
  returnDate: string
  adults: number
  children: number
  /** "Rome, Florence" or "Rome; Florence"; stored as the web form does: "Rome; Florence". */
  cities: string
  ownerId: string
}

export type NewTripProblem =
  | 'client'
  | 'clientName'
  | 'email'
  | 'name'
  | 'dates'
  | 'returnBeforeDeparture'
  | 'adults'
  | 'owner'

const DATE = /^\d{4}-\d{2}-\d{2}$/
const SF_ID = /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/

/**
 * The first thing wrong with the form, or null. Departure and return are required (Peter, Dec 11
 * 2026): Build lays the days out from the departure date, and a trip without dates gets days but
 * no dates or nights.
 */
export function checkNewTrip(input: NewTripInput): NewTripProblem | null {
  if (!input.contactId && !input.newClient) return 'client'
  if (input.contactId && !SF_ID.test(input.contactId)) return 'client'
  if (!input.contactId && input.newClient) {
    if (!input.newClient.lastName.trim()) return 'clientName'
    if (input.newClient.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.newClient.email.trim())) return 'email'
  }
  if (!input.name.trim() || input.name.trim().length > 120) return 'name'
  if (!DATE.test(input.departureDate ?? '') || !DATE.test(input.returnDate ?? '')) return 'dates'
  if (input.returnDate < input.departureDate) return 'returnBeforeDeparture'
  if (!Number.isInteger(input.adults) || input.adults < 1 || input.adults > 50) return 'adults'
  if (!Number.isInteger(input.children) || input.children < 0 || input.children > 50) return 'adults'
  if (!SF_ID.test(input.ownerId)) return 'owner'
  return null
}

/** "Rome, Florence ; Venice" → "Rome; Florence; Venice". */
export function citiesValue(text: string): string | null {
  const cities = text
    .split(/[;,\n]/)
    .map((c) => c.trim())
    .filter(Boolean)
  return cities.length > 0 ? [...new Set(cities)].join('; ') : null
}

/** The web form's trip name: "Edward and Nancy Johnson - Italy". */
export function defaultTripName(clientName: string): string {
  const name = clientName.trim()
  return name ? `${name} - Italy` : ''
}

/** Salesforce's required Close Date: 90 days out, as the web form's trips have. */
export function closeDateFor(today: Date): string {
  const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + 90))
  return d.toISOString().slice(0, 10)
}