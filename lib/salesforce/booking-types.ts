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
  /** For a paused line: the main stage it paused from (field history), if known. */
  pausedFrom?: string | null
  /** Who the line is assigned to (Booking_Assignee__c), for All tasks. */
  assigneeId?: string | null
  assigneeName?: string | null
}

export interface BookingDetail extends BookingSummary {
  note: string | null
  supplierContact: string | null
  finalDetails: string | null
  toDate: string | null
  assigneeId: string | null
  whereToGoName: string | null
  /** The Book by rule's label (IWB_Book_By_Rule__mdt), e.g. "Hotels: at signing". */
  bookByRule: string | null
  /** Record type name, e.g. "Rail" (decides which confirmation fields show). */
  recordType: string | null
  /** Confirmations (existing Sugati fields; spec section C). */
  reservationRef: string | null
  /** When the reservation was confirmed (ISO datetime), or null. */
  reservationConfirmed: string | null
  ticketNo: string | null
  pnr: string | null
  /** Sugati formula: read only. */
  supplierVoucher: string | null
  /** The client-facing service description (customisation text), HTML from Sugati. */
  serviceDescription: string | null
  /** The trip builder's internal notes on the line (`sugati__SB_Notes__c`), staff only. */
  internalNotes: string | null
  supplierEmail: string | null
  supplierPhone: string | null
  /** Tours: this trip's meeting point and guide contact, the fields Build's "This tour" box writes. */
  tourMeetingPoint: string | null
  tourContactPhone: string | null
  tourGuideName: string | null
  /** Tours: the library's usual meeting point and guide contact (read only here). */
  libraryMeetingPoint: string | null
  libraryGuideContact: string | null
  /** For the partner email: room type, times, the trip's party size and IWB reference. */
  roomType: string | null
  fromTime: string | null
  toTime: string | null
  /** Booking details shown by type (lib/line-details.ts): existing Sugati fields. */
  nights: number | null
  roomDetails: string | null
  rooms: number | null
  travelClass: string | null
  trainNumber: string | null
  flightNumber: string | null
  vehicle: string | null
  /** Car services: drop-off point and driver (the pickup point is tourMeetingPoint's field). */
  dropOffPoint: string | null
  driverName: string | null
  /** Sugati formulas: where a line goes from and to (hotel, station or city). */
  fromPlace: string | null
  toPlace: string | null
  tripPax: number | null
  tripReference: string | null
  /** sugati__SB_Booking_Status__c: Booked / On Hold / Cancelled / Reconfirmed. */
  bookingStatus: string | null
  /** Supplier cancellation amount (sugati__SB_Cancellation_Amt__c). */
  cancellationAmount: number | null
  /** Supplier payments recorded by the booker (YYYY-MM-DD), or null. */
  depositPaidOn: string | null
  balancePaidOn: string | null
  /** For "Where to find more": the supplier and library records, and the supplier's website. */
  supplierId: string | null
  supplierWebsite: string | null
  libraryId: string | null
  libraryName: string | null
  /** After booking (lib/after-booking.ts): what the booker paid, coach and seats, card used (last 4). */
  actualCost: number | null
  actualCostCurrency: string | null
  seats: string | null
  cardUsed: string | null
  /** From the Pricing tab (Derek, Dec 17 2026): the priced cost in the supplier's currency and the client price. */
  priced?: { net: number | null; netCurrency: string | null; sell: number | null; sellCurrency: string | null } | null
}

/** A traveller as the booking drawer lists them. */
export interface DrawerTraveller {
  id: string
  name: string
  dob: string | null
  dietary: string | null
  mobility: string | null
}

/** The confirmation fields a booker can edit in the drawer. */
export interface ConfirmationEdit {
  reservationRef: string
  ticketNo: string
  pnr: string
}

/** Trip stages after signing (IWBBookingWork's SIGNED_STAGES). */
export const SIGNED_TRIP_STAGES = ['Contract Signed', 'Booked'] as const

/**
 * A line the automation leaves in Research at signing: no supplier, or a "... TBD" placeholder
 * supplier (the same test as IWBBookingWork.isTbd and the Supplier_Required_To_Book rule). Display
 * only: Salesforce decides; the app shows why a line didn't move.
 */
export function cantBookYet(line: { stage: string | null; supplierId: string | null; supplierName: string | null }, tripStage: string | null): boolean {
  if (!tripStage || !(SIGNED_TRIP_STAGES as readonly string[]).includes(tripStage)) return false
  if (line.stage !== 'Research') return false
  return !line.supplierId || (line.supplierName ?? '').toUpperCase().includes('TBD')
}