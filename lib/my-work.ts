/**
 * My Work, as data (step 6, after the task app prototype): the stat cards, the filter chips,
 * the stage number badge, the drawer's stage stepper and the component icon. Pure and tested;
 * dates are compared as UTC calendar days, like lib/work-buckets.ts.
 */

import type { BookingSummary } from './salesforce/booking-types'
import { bucketFor } from './work-buckets'

/** The main path a booking walks (docs/spec-tasks.md); the rest are side states. */
export const MAIN_STAGES = ['Research', 'Book', 'Pay Deposit', 'Complete Payment', 'Confirm', 'Final Details', 'Booking Complete'] as const
export const SIDE_STAGES = ['Waiting on Client', 'Waiting on Partner', 'On Hold', 'Modify'] as const
const WAITING = new Set<string>(['Waiting on Client', 'Waiting on Partner', 'On Hold'])

export type WorkFilter = 'all' | 'overdue' | 'today' | 'week' | 'waiting' | 'research'
export const WORK_FILTERS: readonly WorkFilter[] = ['all', 'overdue', 'today', 'week', 'waiting', 'research']

export function isWaiting(stage: string | null): boolean {
  return stage !== null && WAITING.has(stage)
}

export function matchesFilter(booking: BookingSummary, filter: WorkFilter, now: Date = new Date()): boolean {
  const bucket = bucketFor(booking.dueDate, now)
  switch (filter) {
    case 'all':
      return true
    case 'overdue':
      return bucket === 'overdue'
    case 'today':
      return bucket === 'today'
    case 'week':
      return bucket === 'today' || bucket === 'thisWeek'
    case 'waiting':
      return isWaiting(booking.stage)
    case 'research':
      return booking.stage === 'Research' || booking.needsResearch
  }
}

export interface WorkStats {
  overdue: number
  today: number
  week: number
  waiting: number
}

export function workStats(bookings: readonly BookingSummary[], now: Date = new Date()): WorkStats {
  return {
    overdue: bookings.filter((b) => matchesFilter(b, 'overdue', now)).length,
    today: bookings.filter((b) => matchesFilter(b, 'today', now)).length,
    week: bookings.filter((b) => matchesFilter(b, 'week', now)).length,
    waiting: bookings.filter((b) => matchesFilter(b, 'waiting', now)).length,
  }
}

/** 1–7 along the main path; null for a side state (shown as a pause badge instead). */
export function stageNumber(stage: string | null): number | null {
  const index = MAIN_STAGES.indexOf((stage ?? '') as (typeof MAIN_STAGES)[number])
  return index < 0 ? null : index + 1
}

export type StepState = 'done' | 'current' | 'todo'

/**
 * The drawer's stepper. In a side state (waiting, on hold, modify) the main path shows no
 * current step: the record does not say which main stage it paused at.
 */
export function stepper(stage: string | null): Array<{ stage: string; state: StepState }> {
  const at = MAIN_STAGES.indexOf((stage ?? '') as (typeof MAIN_STAGES)[number])
  return MAIN_STAGES.map((name, index) => ({
    stage: name,
    state: at < 0 ? 'todo' : index < at ? 'done' : index === at ? 'current' : 'todo',
  }))
}

export type ComponentIcon = 'stay' | 'car' | 'tour' | 'food' | 'train' | 'flight' | 'other'

/** Supplier Booking record type (componentType) → the prototype's icon families. */
export function componentIcon(componentType: string): ComponentIcon {
  const type = componentType.toLowerCase()
  if (/accommodation|hotel|apartment|villa/.test(type)) return 'stay'
  if (/transfer|car|boat|driver|taxi/.test(type)) return 'car'
  if (/excursion|tour|experience|activity/.test(type)) return 'tour'
  if (/lunch|dinner|aperitivo|restaurant|breakfast|food|wine/.test(type)) return 'food'
  if (/rail|train|ferry/.test(type)) return 'train'
  if (/flight/.test(type)) return 'flight'
  return 'other'
}

export function isTbdSupplier(supplierName: string | null): boolean {
  return /\bTBD\b/i.test(supplierName ?? '')
}
