/**
 * Every step's date for one booking (Peter, Dec 11 2026: "the due dates should be seen and
 * editable"). Worked out in Salesforce by Apex IWBDueDates from the real due-date flow (decision
 * #4), one call when a drawer opens. The app only writes the current due date, through
 * setBookingDueDate (lib/salesforce/bookings.ts).
 */

import type { SalesforceClient } from './client'

export type StepDateKind = 'reached' | 'due' | 'expected'

export interface StepDate {
  stage: string
  kind: StepDateKind
  date: string | null
}

export interface StepDates {
  stage: string | null
  due: string | null
  /** The rule's date for the current step; differs from `due` when someone changed it by hand. */
  ruleDue: string | null
  steps: StepDate[]
}

/** Apex JSON → app shape (Apex serialises dates as YYYY-MM-DD). */
export function parseStepDates(json: string): StepDates {
  const raw = JSON.parse(json) as { stage?: string; due?: string; ruleDue?: string; steps?: Array<{ stage: string; kind: string; dateValue?: string | null }> }
  return {
    stage: raw.stage ?? null,
    due: raw.due ?? null,
    ruleDue: raw.ruleDue ?? null,
    steps: (raw.steps ?? [])
      .filter((s) => s.kind === 'reached' || s.kind === 'due' || s.kind === 'expected')
      .map((s) => ({ stage: s.stage, kind: s.kind as StepDateKind, date: s.dateValue ?? null })),
  }
}

/** True when the current due date is not the rule's (someone changed it by hand). */
export function dueChangedByHand(dates: Pick<StepDates, 'due' | 'ruleDue'>): boolean {
  return Boolean(dates.due && dates.ruleDue && dates.due !== dates.ruleDue)
}

export async function loadStepDates(client: SalesforceClient, bookingId: string): Promise<StepDates | null> {
  if (!client.apex) return null
  const out = await client.apex('IWBDueDates', { bookingId })
  return typeof out.json === 'string' ? parseStepDates(out.json) : null
}
