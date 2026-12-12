import { describe, expect, it } from 'vitest'

import { IMPLEMENTED_ALERT_KEYS, evaluateDeadlineAlerts, type FlaggableBooking, type FlaggableTrip } from './deadline-alerts'
import type { DeadlineAlert } from './salesforce/config'

const NOW = new Date('2026-12-09T12:00:00.000Z') // a Wednesday

function rule(key: string, thresholdDays: number, enabled = true): DeadlineAlert {
  return { key, thresholdDays, enabled, message: `${key} fired` }
}

const trip = (over: Partial<FlaggableTrip> = {}): FlaggableTrip => ({
  id: '006',
  name: 'TEST- trip',
  departureDate: '2027-06-01',
  bookingDate: '2026-12-01',
  stage: 'Contract Signed',
  ...over,
})

const booking = (over: Partial<FlaggableBooking> = {}): FlaggableBooking => ({
  id: 'a1r1',
  stage: 'Book',
  componentType: 'Accommodation',
  assigneeId: '005',
  ...over,
})

describe('config wiring', () => {
  it('implements every rule key the meeting settled', () => {
    expect(IMPLEMENTED_ALERT_KEYS.sort()).toEqual(
      [
        'Final_Details_Missing',
        'Flight_Not_Booked',
        'Hotel_Not_Booked',
        'Open_Bookings_Near_Travel',
        'Payment_Due',
        'Unassigned_Booking',
        'Unconfirmed_Near_Travel',
      ].sort(),
    )
  })

  it('skips a disabled rule', () => {
    const flags = evaluateDeadlineAlerts(
      trip(),
      [booking({ assigneeId: null })],
      [rule('Unassigned_Booking', 1, false)],
      NOW,
    )
    expect(flags).toEqual([])
  })

  it('ignores a rule key with no evaluator rather than guessing', () => {
    expect(evaluateDeadlineAlerts(trip(), [booking()], [rule('Not_A_Real_Rule', 1)], NOW)).toEqual([])
  })
})

describe('Unassigned_Booking', () => {
  it('fires once a business day has passed since signing', () => {
    // Signed Dec 1 (Tue), now Dec 9 — comfortably past one business day.
    const flags = evaluateDeadlineAlerts(
      trip(),
      [booking({ assigneeId: null })],
      [rule('Unassigned_Booking', 1)],
      NOW,
    )
    expect(flags).toHaveLength(1)
    expect(flags[0].bookingIds).toEqual(['a1r1'])
  })

  it('does not fire on the day of signing', () => {
    const flags = evaluateDeadlineAlerts(
      trip({ bookingDate: '2026-12-09' }),
      [booking({ assigneeId: null })],
      [rule('Unassigned_Booking', 1)],
      NOW,
    )
    expect(flags).toEqual([])
  })

  it('excludes weekends, so a Friday signing is not flagged on Saturday', () => {
    const friday = '2026-12-04'
    const saturday = new Date('2026-12-05T12:00:00.000Z')
    const flags = evaluateDeadlineAlerts(
      trip({ bookingDate: friday }),
      [booking({ assigneeId: null })],
      [rule('Unassigned_Booking', 1)],
      saturday,
    )
    expect(flags).toEqual([])
  })

  it('leaves assigned bookings alone', () => {
    expect(
      evaluateDeadlineAlerts(trip(), [booking({ assigneeId: '005' })], [rule('Unassigned_Booking', 1)], NOW),
    ).toEqual([])
  })
})

describe('Flight and hotel not booked', () => {
  it('flags a flight still in Book after 1 day', () => {
    const flags = evaluateDeadlineAlerts(
      trip(),
      [booking({ componentType: 'Int Flight' })],
      [rule('Flight_Not_Booked', 1)],
      NOW,
    )
    expect(flags[0].bookingIds).toEqual(['a1r1'])
  })

  it('does not flag a flight that has moved past Book', () => {
    expect(
      evaluateDeadlineAlerts(
        trip(),
        [booking({ componentType: 'Int Flight', stage: 'Confirm' })],
        [rule('Flight_Not_Booked', 1)],
        NOW,
      ),
    ).toEqual([])
  })

  it('uses the hotel threshold for hotels, not the flight one', () => {
    const signedYesterday = trip({ bookingDate: '2026-12-08' })
    // 1 day since signing: the flight rule would fire, the 3-day hotel rule must not.
    expect(
      evaluateDeadlineAlerts(signedYesterday, [booking()], [rule('Hotel_Not_Booked', 3)], NOW),
    ).toEqual([])
  })
})

describe('near-travel rules', () => {
  it('flags anything unconfirmed inside 14 days', () => {
    const flags = evaluateDeadlineAlerts(
      trip({ departureDate: '2026-12-15' }),
      [booking({ stage: 'Book' })],
      [rule('Unconfirmed_Near_Travel', 14)],
      NOW,
    )
    expect(flags).toHaveLength(1)
  })

  it('treats Confirm and beyond as confirmed', () => {
    for (const stage of ['Confirm', 'Final Details', 'Booking Complete']) {
      expect(
        evaluateDeadlineAlerts(
          trip({ departureDate: '2026-12-15' }),
          [booking({ stage })],
          [rule('Unconfirmed_Near_Travel', 14)],
          NOW,
        ),
      ).toEqual([])
    }
  })

  it('stays quiet when the trip is further out than the threshold', () => {
    expect(
      evaluateDeadlineAlerts(
        trip({ departureDate: '2027-06-01' }),
        [booking({ stage: 'Book' })],
        [rule('Unconfirmed_Near_Travel', 14)],
        NOW,
      ),
    ).toEqual([])
  })

  it('flags open bookings inside 30 days', () => {
    const flags = evaluateDeadlineAlerts(
      trip({ departureDate: '2027-01-01' }),
      [booking({ stage: 'Research' })],
      [rule('Open_Bookings_Near_Travel', 30)],
      NOW,
    )
    expect(flags[0].bookingIds).toEqual(['a1r1'])
  })

  it('flags missing final details inside 7 days', () => {
    const flags = evaluateDeadlineAlerts(
      trip({ departureDate: '2026-12-12' }),
      [booking({ finalDetailsDone: false })],
      [rule('Final_Details_Missing', 7)],
      NOW,
    )
    expect(flags).toHaveLength(1)
  })
})

describe('Payment_Due', () => {
  it('flags an unpaid payment inside the window', () => {
    const flags = evaluateDeadlineAlerts(
      trip(),
      [booking({ paymentDueDate: '2026-12-11', paymentPaid: false })],
      [rule('Payment_Due', 3)],
      NOW,
    )
    expect(flags).toHaveLength(1)
  })

  it('ignores one already paid', () => {
    expect(
      evaluateDeadlineAlerts(
        trip(),
        [booking({ paymentDueDate: '2026-12-11', paymentPaid: true })],
        [rule('Payment_Due', 3)],
        NOW,
      ),
    ).toEqual([])
  })

  it('flags an overdue payment, not just an upcoming one', () => {
    const flags = evaluateDeadlineAlerts(
      trip(),
      [booking({ paymentDueDate: '2026-12-01', paymentPaid: false })],
      [rule('Payment_Due', 3)],
      NOW,
    )
    expect(flags).toHaveLength(1)
  })
})

describe('trips with missing dates', () => {
  it('raises nothing when the trip has no departure or signing date', () => {
    const bare = trip({ departureDate: null, bookingDate: null })
    const rules = [
      rule('Unassigned_Booking', 1),
      rule('Flight_Not_Booked', 1),
      rule('Unconfirmed_Near_Travel', 14),
      rule('Final_Details_Missing', 7),
    ]
    expect(evaluateDeadlineAlerts(bare, [booking({ assigneeId: null })], rules, NOW)).toEqual([])
  })
})

describe('paid comes from the payment dates', () => {
  it('a line counts as paid once Balance Paid On has a date', async () => {
    const { toFlaggableBooking } = await import('./salesforce/trip')
    const base = { Id: 'a1r1', Booking_Stage__c: 'Confirm', sugati__SB_Component_Name__c: 'Accommodation', sugati__SB_Supplier_Payment_Due_Date__c: '2026-12-20' }
    expect(toFlaggableBooking(base).paymentPaid).toBe(false)
    expect(toFlaggableBooking({ ...base, IWB_Deposit_Paid_On__c: '2026-12-01' })).toMatchObject({ paymentPaid: false, depositPaid: true })
    expect(toFlaggableBooking({ ...base, IWB_Balance_Paid_On__c: '2026-12-10' }).paymentPaid).toBe(true)
  })
})
