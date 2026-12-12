import { describe, expect, it } from 'vitest'

import { SUPPLIER_DIRECTORY_URL, missingFor, recordUrl } from './find-more'
import type { BookingDetail } from './salesforce/booking-types'

const detail = (extra: Partial<BookingDetail>): BookingDetail =>
  ({ recordType: 'Accommodation', stage: 'Book', supplierEmail: 'a@b.it', supplierPhone: null, reservationRef: null, tourMeetingPoint: null, libraryMeetingPoint: null, ...extra }) as BookingDetail
const person = (dob: string | null) => ({ id: '1', name: 'A', dob, dietary: null, mobility: null })

describe('where to find more', () => {
  it('links to Salesforce records', () => {
    expect(recordUrl('sugati__Supplier__c', 'a23X')).toBe('https://italy-with-bella.lightning.force.com/lightning/r/sugati__Supplier__c/a23X/view')
  })
  it('opens the All Suppliers list view', () => {
    expect(SUPPLIER_DIRECTORY_URL).toBe('https://italy-with-bella.lightning.force.com/lightning/o/sugati__Supplier__c/list?filterName=00BP100000Li37lMAB')
  })
  it('lists the blanks that matter', () => {
    expect(missingFor(detail({}), [person('1980-01-01')])).toEqual([])
    expect(missingFor(detail({ supplierEmail: null }), [person('1980-01-01')])).toEqual(['supplierContact'])
    expect(missingFor(detail({ stage: 'Confirm' }), [person('1980-01-01')])).toEqual(['reservationRef'])
    expect(missingFor(detail({ stage: 'Confirm', reservationRef: 'X' }), [person(null)])).toEqual(['birthDates'])
    expect(missingFor(detail({}), [])).toEqual(['birthDates'])
    expect(missingFor(detail({ recordType: 'Tour' }), [person('1980-01-01')])).toEqual(['meetingPoint'])
    expect(missingFor(detail({ recordType: 'Tour', libraryMeetingPoint: 'Piazza' }), [person('1980-01-01')])).toEqual([])
  })
})
