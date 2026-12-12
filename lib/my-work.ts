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
 * The drawer's stepper. In a side state (waiting, on hold, modify) no step is current; the steps
 * before the stage it paused from (field history, see pausedFrom) show as done.
 */
export function stepper(stage: string | null, pausedAt: string | null = null): Array<{ stage: string; state: StepState }> {
  const at = MAIN_STAGES.indexOf((stage ?? '') as (typeof MAIN_STAGES)[number])
  const paused = at < 0 ? MAIN_STAGES.indexOf((pausedAt ?? '') as (typeof MAIN_STAGES)[number]) : -1
  return MAIN_STAGES.map((name, index) => ({
    stage: name,
    state: at < 0 ? (index < paused ? 'done' : 'todo') : index < at ? 'done' : index === at ? 'current' : 'todo',
  }))
}

/** From Pay Deposit on (or paused from there): the drawer shows the supplier payment ticks. */
export function showsPayments(stage: string | null, pausedAt: string | null = null): boolean {
  const at = MAIN_STAGES.indexOf(((isPause(stage) ? pausedAt : stage) ?? '') as (typeof MAIN_STAGES)[number])
  return at >= MAIN_STAGES.indexOf('Pay Deposit')
}

/** How a paused line is coloured: Modify purple, the waiting states and On Hold amber. */
export function pauseTone(stage: string | null): 'modify' | 'waiting' | null {
  if (stage === 'Modify') return 'modify'
  return isPause(stage) ? 'waiting' : null
}

/** Waiting on Client / Partner, On Hold, Modify. */
export function isPause(stage: string | null): boolean {
  return (SIDE_STAGES as readonly string[]).includes(stage ?? '')
}

/** Where Resume goes when the history has no main stage (spec: back to Book). */
export const RESUME_FALLBACK = 'Book'

/**
 * The main stage a paused booking paused from: the newest Booking_Stage__c history change whose
 * old value is a main stage (a chain of pauses, e.g. Waiting on Partner → On Hold, is skipped
 * over). `history` is newest first. Null when there is none.
 */
export function pausedFrom(history: ReadonlyArray<{ oldValue: string | null }>): string | null {
  for (const change of history) {
    if ((MAIN_STAGES as readonly string[]).includes(change.oldValue ?? '')) return change.oldValue
  }
  return null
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

/**
 * The owner filter on All tasks: everyone with a line in the list, with their line count, the
 * signed-in user first and the rest by name.
 */
export function ownerOptions(
  bookings: ReadonlyArray<{ assigneeId?: string | null; assigneeName?: string | null }>,
  userId?: string,
): Array<{ id: string; name: string; count: number }> {
  const byId = new Map<string, { id: string; name: string; count: number }>()
  for (const b of bookings) {
    if (!b.assigneeId) continue
    const row = byId.get(b.assigneeId) ?? { id: b.assigneeId, name: b.assigneeName ?? b.assigneeId, count: 0 }
    row.count += 1
    byId.set(b.assigneeId, row)
  }
  return [...byId.values()].sort((a, b) => (a.id === userId ? -1 : b.id === userId ? 1 : a.name.localeCompare(b.name)))
}
