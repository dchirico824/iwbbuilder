/**
 * The booking drawer's traveller list (docs/spec-tasks.md section C: tickets and trains need
 * dates of birth). Built from the travellers the My tasks page already loads for traveller
 * flags, so the drawer adds no Salesforce call per row.
 */

import type { DrawerTraveller } from './salesforce/booking-types'
import type { FlaggableTraveler } from './traveler-flags'
import type { Locale } from './i18n'
import { taskDate } from './task-date'

export function toDrawerTravellers(travelers: readonly FlaggableTraveler[]): DrawerTraveller[] {
  return travelers.map((t) => ({
    id: t.id,
    name: t.fullName || t.name,
    dob: t.dob ?? null,
    dietary: t.dietaryRequirements?.trim() || null,
    mobility: t.mobilityRequirements?.trim() || t.medicalRequirements?.trim() || null,
  }))
}

/** Record types never blocked for missing DOBs; the drawer shows a reminder instead. */
export const TOUR_TYPES: readonly string[] = ['Tour', 'Excursion']

/** How many travellers have no date of birth. */
export function missingDobs(travellers: readonly DrawerTraveller[]): number {
  return travellers.filter((t) => !t.dob).length
}

/** A date of birth in the task-side form, "May 1, 1980" (Peter, Dec 15 2026: one date form on the task side). */
export function formatDob(iso: string, _locale?: Locale): string {
  return taskDate(iso.slice(0, 10))
}
