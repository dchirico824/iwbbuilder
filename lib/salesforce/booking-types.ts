/**
 * Booking shapes and constants, with no Salesforce client import.
 *
 * Kept separate from bookings.ts so client components can use the types and the stage list
 * without dragging the REST client — and therefore `node:fs` — into the browser bundle.
 */

/** The stages a booker can move a booking to, in workflow order (docs/spec-tasks.md). */
export const BOOKING_STAGES = [
  'Research',
  'Book',
  'Pay Deposit',
  'Complete Payment',
  'Confirm',
  'Final Details',
  'Booking Complete',
  'Waiting on Client',
  'Waiting on Partner',
  'On Hold',
  'Modify',
] as const

export type BookingStage = (typeof BOOKING_STAGES)[number]

export interface BookingSummary {
  id: string
  name: string
  taskTitle: string | null
  stage: string | null
  /** "Done by" date, owned by the IWB - Booking Stage Due Date Flow. Never written by the app. */
  dueDate: string | null
  componentType: string
  supplierName: string | null
  tripId: string | null
  tripName: string | null
  tripStage: string | null
  serviceDate: string | null
  needsResearch: boolean
}

export interface BookingDetail extends BookingSummary {
  note: string | null
  supplierContact: string | null
  finalDetails: string | null
  toDate: string | null
  assigneeId: string | null
  whereToGoName: string | null
}
