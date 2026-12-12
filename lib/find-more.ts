/**
 * "Where to find more" in the booking drawer (Peter, Dec 11 2026: "Italians want a lot of details
 * ... and where to go if they are looking for further information so they don't come to us with
 * every tag in Slack"): links to the records behind a line, and the blanks that matter. Pure.
 */

import type { BookingDetail, DrawerTraveller } from './salesforce/booking-types'
import { missingDobs } from './drawer-travellers'

/** The org's Lightning address (its My Domain is italy-with-bella.my.salesforce.com). */
export const LIGHTNING = 'https://italy-with-bella.lightning.force.com'

/** The full supplier list in Salesforce (list view "All Suppliers"), the team's supplier directory. */
export const SUPPLIER_DIRECTORY_URL = `${LIGHTNING}/lightning/o/sugati__Supplier__c/list?filterName=00BP100000Li37lMAB`

export function recordUrl(object: string, id: string): string {
  return `${LIGHTNING}/lightning/r/${object}/${id}/view`
}

export type Missing = 'supplierContact' | 'reservationRef' | 'birthDates' | 'meetingPoint'

const AFTER_CONFIRM = new Set(['Confirm', 'Final Details', 'Booking Complete'])

/** The blanks a booker would otherwise ask about in Slack. */
export function missingFor(detail: BookingDetail, travellers: readonly DrawerTraveller[]): Missing[] {
  const out: Missing[] = []
  if (!detail.supplierEmail && !detail.supplierPhone) out.push('supplierContact')
  if (detail.recordType === 'Accommodation' && !detail.reservationRef && AFTER_CONFIRM.has(detail.stage ?? '')) out.push('reservationRef')
  if (travellers.length === 0 || missingDobs(travellers) > 0) out.push('birthDates')
  if (['Tour', 'Excursion'].includes(detail.recordType ?? '') && !detail.tourMeetingPoint && !detail.libraryMeetingPoint) out.push('meetingPoint')
  return out
}
