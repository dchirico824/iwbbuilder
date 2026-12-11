import { describe, expect, it } from 'vitest'

import type { BookingSummary } from './salesforce/booking-types'
import { componentIcon, pauseTone, showsPayments, isPause, ownerOptions, isTbdSupplier, matchesFilter, pausedFrom, stageNumber, stepper, workStats } from './my-work'

const NOW = new Date('2026-12-09T15:00:00Z')

function booking(extra: Partial<BookingSummary>): BookingSummary {
  return {
    id: 'a1r',
    name: 'Hotel',
    taskTitle: null,
    stage: 'Book',
    dueDate: null,
    componentType: 'Accommodation',
    supplierName: 'Hotel Artemide',
    tripId: '006',
    tripName: 'Trip',
    tripStage: 'Contract Signed',
    serviceDate: null,
    needsResearch: false,
    ...extra,
  }
}

describe('workStats and filters', () => {
  const list = [
    booking({ dueDate: '2026-12-01' }), // overdue
    booking({ dueDate: '2026-12-09' }), // today
    booking({ dueDate: '2026-12-12' }), // this week
    booking({ dueDate: '2027-02-01', stage: 'Waiting on Partner' }),
    booking({ dueDate: null, stage: 'Research' }),
  ]

  it('counts overdue, today, this week (incl. today) and waiting', () => {
    expect(workStats(list, NOW)).toEqual({ overdue: 1, today: 1, week: 2, waiting: 1 })
  })

  it('filters by the same rules', () => {
    expect(list.filter((b) => matchesFilter(b, 'all', NOW))).toHaveLength(5)
    expect(list.filter((b) => matchesFilter(b, 'week', NOW)).map((b) => b.dueDate)).toEqual(['2026-12-09', '2026-12-12'])
    expect(list.filter((b) => matchesFilter(b, 'research', NOW))).toHaveLength(1)
    expect(matchesFilter(booking({ stage: 'Book', needsResearch: true }), 'research', NOW)).toBe(true)
  })
})

describe('stages', () => {
  it('numbers the main path and leaves side states unnumbered', () => {
    expect(['Research', 'Confirm', 'Booking Complete', 'On Hold', null].map(stageNumber)).toEqual([1, 5, 7, null, null])
  })

  it('the stepper marks done, current and to do', () => {
    expect(stepper('Pay Deposit').map((s) => s.state)).toEqual(['done', 'done', 'current', 'todo', 'todo', 'todo', 'todo'])
    expect(stepper('Waiting on Client').every((s) => s.state === 'todo')).toBe(true)
  })
})

describe('componentIcon and TBD', () => {
  it('maps record types to icon families', () => {
    expect(['Accommodation', 'Private Road Transfer', 'Excursion', 'Dinner Reservation', 'Rail', 'Int Flight', 'Notes'].map(componentIcon)).toEqual([
      'stay', 'car', 'tour', 'food', 'train', 'flight', 'other',
    ])
  })

  it('spots the TBD placeholder suppliers', () => {
    expect(isTbdSupplier('Hotel – TBD')).toBe(true)
    expect(isTbdSupplier('Hotel Artemide')).toBe(false)
  })
})

describe('pauses', () => {
  it('finds the main stage a booking paused from, skipping chained pauses', () => {
    expect(pausedFrom([{ oldValue: 'Confirm' }, { oldValue: 'Book' }])).toBe('Confirm')
    expect(pausedFrom([{ oldValue: 'Waiting on Partner' }, { oldValue: 'Pay Deposit' }, { oldValue: 'Book' }])).toBe('Pay Deposit')
    expect(pausedFrom([{ oldValue: null }])).toBeNull()
    expect(pausedFrom([])).toBeNull()
  })
  it('knows the pause stages', () => {
    expect(isPause('Modify')).toBe(true)
    expect(isPause('On Hold')).toBe(true)
    expect(isPause('Book')).toBe(false)
  })
  it('shows the steps before the paused-from stage as done', () => {
    const steps = stepper('Waiting on Partner', 'Confirm')
    expect(steps.filter((s) => s.state === 'done').map((s) => s.stage)).toEqual(['Research', 'Book', 'Pay Deposit', 'Complete Payment'])
    expect(steps.some((s) => s.state === 'current')).toBe(false)
    expect(stepper('Book', 'Confirm').find((s) => s.state === 'current')?.stage).toBe('Book')
  })
})

describe('ownerOptions', () => {
  it('lists each owner once with a count, the signed-in user first, then by name', () => {
    const rows = [
      booking({ id: '1', assigneeId: 'u2', assigneeName: 'Marianne Adams' }),
      booking({ id: '2', assigneeId: 'u3', assigneeName: 'Daniela Cerboncini' }),
      booking({ id: '3', assigneeId: 'u2', assigneeName: 'Marianne Adams' }),
      booking({ id: '4', assigneeId: 'u1', assigneeName: 'Zed Me' }),
      booking({ id: '5', assigneeId: null }),
    ]
    expect(ownerOptions(rows, 'u1')).toEqual([
      { id: 'u1', name: 'Zed Me', count: 1 },
      { id: 'u3', name: 'Daniela Cerboncini', count: 1 },
      { id: 'u2', name: 'Marianne Adams', count: 2 },
    ])
  })
})

describe('supplier payment ticks', () => {
  it('show from Pay Deposit on, and on a line paused from there', () => {
    expect(showsPayments('Book')).toBe(false)
    expect(showsPayments('Pay Deposit')).toBe(true)
    expect(showsPayments('Confirm')).toBe(true)
    expect(showsPayments('Waiting on Partner', 'Complete Payment')).toBe(true)
    expect(showsPayments('Waiting on Partner', 'Book')).toBe(false)
    expect(showsPayments('On Hold', null)).toBe(false)
  })
})

describe('pause labels', () => {
  it('colour Modify apart from the waiting states', () => {
    expect(pauseTone('Modify')).toBe('modify')
    expect(pauseTone('On Hold')).toBe('waiting')
    expect(pauseTone('Waiting on Partner')).toBe('waiting')
    expect(pauseTone('Book')).toBeNull()
  })
})
