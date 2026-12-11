/**
 * Trip-level deadline alerts: work that is late, or about to be.
 *
 * Renamed from "red flags" on Dec 9 2026. That phrase now means traveller flags
 * (lib/traveler-flags.ts) - what the Italian team should know about the people on a trip -
 * which is a different thing entirely. The logic here is unchanged.
 *
 * Every threshold is a placeholder from Peter (Dec 8 2026) stored in IWB_Deadline_Alert__mdt,
 * so IWB can retune or disable a rule without a deploy. The *logic* for each rule key lives
 * here; changing a Rule Key in Salesforce detaches it from its logic, which is why the key is
 * documented as stable.
 *
 * Pure functions over already-fetched data, so the rules are testable with a fixed clock and
 * no org round-trip.
 */

import type { DeadlineAlert } from './salesforce/config'

export interface FlaggableBooking {
  id: string
  stage: string | null
  componentType: string
  assigneeId: string | null
  /** Deposit or final payment due date, when one is known. */
  paymentDueDate?: string | null
  /** The final supplier payment is recorded (IWB_Balance_Paid_On__c has a date). */
  paymentPaid?: boolean
  /** The supplier deposit is recorded (IWB_Deposit_Paid_On__c has a date). */
  depositPaid?: boolean
  finalDetailsDone?: boolean
}

export interface FlaggableTrip {
  id: string
  name: string
  /** Departure date, used for "days out". */
  departureDate: string | null
  /** When the contract was signed, used for the post-signing rules. */
  bookingDate: string | null
  stage: string | null
}

export interface RaisedAlert {
  key: string
  message: string
  bookingIds: string[]
}

const DAY = 86_400_000

function dayNumber(isoDate: string): number {
  const [year, month, day] = isoDate.slice(0, 10).split('-').map(Number)
  return Date.UTC(year, month - 1, day) / DAY
}

function today(now: Date): number {
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) / DAY
}

/** Calendar days until departure. Negative once the trip has started. */
function daysOut(trip: FlaggableTrip, now: Date): number | null {
  return trip.departureDate ? dayNumber(trip.departureDate) - today(now) : null
}

/**
 * Business days since the contract was signed.
 *
 * Only the unassigned-booking rule is specified in business days; the rest are calendar
 * days. Weekends are excluded, holidays are not — Italian public holidays were not settled
 * and guessing them would be worse than the small over-reporting this leaves.
 */
function businessDaysSinceSigned(trip: FlaggableTrip, now: Date): number | null {
  if (!trip.bookingDate) return null
  const start = dayNumber(trip.bookingDate)
  const end = today(now)
  let count = 0
  // Start the day AFTER signing: a contract signed on Friday is not "one business day old"
  // on Saturday, and counting the signing day itself made it so.
  for (let day = start + 1; day <= end; day++) {
    const weekday = new Date(day * DAY).getUTCDay()
    if (weekday !== 0 && weekday !== 6) count++
  }
  return count
}

function calendarDaysSinceSigned(trip: FlaggableTrip, now: Date): number | null {
  return trip.bookingDate ? today(now) - dayNumber(trip.bookingDate) : null
}

const FLIGHT_TYPES = new Set(['Int Flight', 'Dom Flights'])
const HOTEL_TYPES = new Set(['Accommodation'])
const OPEN_STAGES = new Set(['Research', 'Book'])

type Evaluator = (
  trip: FlaggableTrip,
  bookings: readonly FlaggableBooking[],
  rule: DeadlineAlert,
  now: Date,
) => string[]

/** One evaluator per Rule Key. Keys must match IWB_Deadline_Alert__mdt.Alert_Key__c. */
const EVALUATORS: Record<string, Evaluator> = {
  Unassigned_Booking(trip, bookings, rule, now) {
    const since = businessDaysSinceSigned(trip, now)
    if (since === null || since < rule.thresholdDays) return []
    // Research (a TBD supplier, flagged on the Bookings tab) and Final Details (client-booked,
    // Own Arrangement) have no booker by design since IWBBookingWork (Dec 10 2026).
    return bookings
      .filter((b) => b.stage && !b.assigneeId && b.stage !== 'Research' && b.stage !== 'Final Details')
      .map((b) => b.id)
  },

  Flight_Not_Booked(trip, bookings, rule, now) {
    const since = calendarDaysSinceSigned(trip, now)
    if (since === null || since < rule.thresholdDays) return []
    return bookings
      .filter((b) => FLIGHT_TYPES.has(b.componentType) && b.stage === 'Book')
      .map((b) => b.id)
  },

  Hotel_Not_Booked(trip, bookings, rule, now) {
    const since = calendarDaysSinceSigned(trip, now)
    if (since === null || since < rule.thresholdDays) return []
    return bookings
      .filter((b) => HOTEL_TYPES.has(b.componentType) && b.stage === 'Book')
      .map((b) => b.id)
  },

  Unconfirmed_Near_Travel(trip, bookings, rule, now) {
    const out = daysOut(trip, now)
    if (out === null || out > rule.thresholdDays) return []
    // "Not confirmed" means it has not reached Confirm or beyond.
    const confirmed = new Set(['Confirm', 'Final Details', 'Booking Complete'])
    return bookings.filter((b) => b.stage && !confirmed.has(b.stage)).map((b) => b.id)
  },

  Open_Bookings_Near_Travel(trip, bookings, rule, now) {
    const out = daysOut(trip, now)
    if (out === null || out > rule.thresholdDays) return []
    return bookings.filter((b) => b.stage && OPEN_STAGES.has(b.stage)).map((b) => b.id)
  },

  Payment_Due(_trip, bookings, rule, now) {
    return bookings
      .filter((b) => {
        if (!b.paymentDueDate || b.paymentPaid) return false
        return dayNumber(b.paymentDueDate) - today(now) <= rule.thresholdDays
      })
      .map((b) => b.id)
  },

  Final_Details_Missing(trip, bookings, rule, now) {
    const out = daysOut(trip, now)
    if (out === null || out > rule.thresholdDays) return []
    return bookings.filter((b) => b.stage && b.finalDetailsDone === false).map((b) => b.id)
  },
}

export function evaluateDeadlineAlerts(
  trip: FlaggableTrip,
  bookings: readonly FlaggableBooking[],
  rules: readonly DeadlineAlert[],
  now: Date = new Date(),
): RaisedAlert[] {
  const raised: RaisedAlert[] = []
  for (const rule of rules) {
    if (!rule.enabled) continue
    const evaluate = EVALUATORS[rule.key]
    // A rule key with no evaluator is config pointing at logic that does not exist yet.
    // Skipping is right: a half-understood flag is worse than no flag.
    if (!evaluate) continue
    const bookingIds = evaluate(trip, bookings, rule, now)
    if (bookingIds.length > 0) {
      raised.push({ key: rule.key, message: rule.message, bookingIds })
    }
  }
  return raised
}

/** Rule keys this module knows how to evaluate, for config validation. */
export const IMPLEMENTED_ALERT_KEYS = Object.keys(EVALUATORS)
