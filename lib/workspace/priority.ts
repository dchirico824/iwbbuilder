/**
 * My Workspace: what to do next on each trip, and why. Display only and pure — nothing here
 * writes to Salesforce, and no business rule lives here (decision #4): it reads the stage,
 * the dates and the deadline alerts the app already computes, and says so plainly. A reason
 * only states what the data shows (it never claims "no reply" — the org does not record one).
 */

import { JOURNEY_STAGES, journeyStage, type JourneyStage } from './stages'

export type WorkGroup = 'attention' | 'soon' | 'ready'

export interface WorkspaceTripInput {
  id: string
  name: string
  stageName: string | null
  /** When the Opportunity's stage last changed (ISO datetime), if known. */
  stageChangedAt: string | null
  departureDate: string | null
  /** Deadline alert messages already raised for the trip (lib/deadline-alerts.ts). */
  alerts: string[]
}

export type NextAction =
  | { key: 'alert'; message: string; count: number }
  | { key: 'followUpItinerary' | 'followUpPricing'; days: number; since: string }
  | { key: 'departureReadiness'; days: number; date: string }
  | { key: 'presentation' }
  | { key: 'stageDefault'; stage: JourneyStage; departure: string | null; days: number | null }

export interface Prioritised {
  group: WorkGroup
  /** Lower first: attention 0–99, soon 100–199, ready 200+. */
  rank: number
  action: NextAction
}

const DAY = 86_400_000
const dayNumber = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return Date.UTC(y, m - 1, d) / DAY
}
const today = (now: Date) => Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) / DAY

/** Days since the stage changed after which a sent itinerary or price deserves a follow-up. */
export const FOLLOW_UP_AFTER_DAYS = 3
/** A departure this close (and still ahead) is "coming up". */
export const SOON_DAYS = 60

export function prioritise(trip: WorkspaceTripInput, now: Date = new Date()): Prioritised {
  const t = today(now)
  const daysOut = trip.departureDate ? dayNumber(trip.departureDate) - t : null
  const inStage = trip.stageChangedAt ? t - dayNumber(trip.stageChangedAt) : null
  const stage = journeyStage(trip.stageName) ?? 0

  if (trip.alerts.length > 0) {
    return { group: 'attention', rank: 0 + Math.max(0, 50 - trip.alerts.length), action: { key: 'alert', message: trip.alerts[0], count: trip.alerts.length } }
  }
  if ((trip.stageName === 'Itinerary Sent' || trip.stageName === 'Pricing Sent') && inStage !== null && inStage >= FOLLOW_UP_AFTER_DAYS) {
    return {
      group: 'attention',
      rank: 50 + Math.max(0, 40 - inStage),
      action: {
        key: trip.stageName === 'Itinerary Sent' ? 'followUpItinerary' : 'followUpPricing',
        days: inStage,
        since: trip.stageChangedAt!.slice(0, 10),
      },
    }
  }
  if (daysOut !== null && daysOut >= 0 && daysOut <= SOON_DAYS) {
    return { group: 'soon', rank: 100 + daysOut, action: { key: 'departureReadiness', days: daysOut, date: trip.departureDate!.slice(0, 10) } }
  }
  if (trip.stageName === 'Presentation Scheduled') {
    return { group: 'soon', rank: 170, action: { key: 'presentation' } }
  }
  return {
    group: 'ready',
    rank: 200 + (daysOut !== null && daysOut >= 0 ? Math.min(daysOut, 799) : 800),
    action: { key: 'stageDefault', stage, departure: trip.departureDate, days: daysOut },
  }
}

export { JOURNEY_STAGES }
