/**
 * The booking drawer's traveller list (docs/spec-tasks.md section C: tickets and trains need
 * dates of birth). Built from the travellers the My tasks page already loads for traveller
 * flags, so the drawer adds no Salesforce call per row.
 */

import type { DrawerTraveller } from './salesforce/booking-types'
import type { FlaggableTraveler } from './traveler-flags'
import { intlLocale, type Locale } from './i18n'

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

/** "1980-05-01" → "1 May 1980" / "1 mag 1980". */
export function formatDob(iso: string, locale: Locale): string {
  return new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString(intlLocale(locale), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}
