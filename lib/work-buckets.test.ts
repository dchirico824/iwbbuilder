import { describe, expect, it } from 'vitest'

import { bucketFor, groupByBucket } from './work-buckets'

// Fixed clock: a Wednesday, so "next 7 days" crossing a weekend is covered.
const NOW = new Date('2026-12-09T13:45:00.000Z')

describe('bucketFor', () => {
  it('puts yesterday in overdue', () => {
    expect(bucketFor('2026-12-08', NOW)).toBe('overdue')
  })

  it('puts today in today, regardless of the time of day', () => {
    expect(bucketFor('2026-12-09', NOW)).toBe('today')
    expect(bucketFor('2026-12-09', new Date('2026-12-09T23:59:59.000Z'))).toBe('today')
  })

  it('counts the next 7 days as this week, inclusive of the boundary', () => {
    expect(bucketFor('2026-12-10', NOW)).toBe('thisWeek')
    expect(bucketFor('2026-12-16', NOW)).toBe('thisWeek')
  })

  it('puts day 8 onward in later', () => {
    expect(bucketFor('2026-12-17', NOW)).toBe('later')
  })

  it('handles a missing due date', () => {
    expect(bucketFor(null, NOW)).toBe('noDate')
  })

  it('ignores any time component Salesforce might send', () => {
    expect(bucketFor('2026-12-08T00:00:00.000+0000', NOW)).toBe('overdue')
  })

  it('does not drift across a month boundary', () => {
    const newYearEve = new Date('2026-12-31T12:00:00.000Z')
    expect(bucketFor('2027-01-01', newYearEve)).toBe('thisWeek')
    expect(bucketFor('2026-12-30', newYearEve)).toBe('overdue')
  })
})

describe('groupByBucket', () => {
  const bookings = [
    { id: 'late', dueDate: '2026-12-01' },
    { id: 'today', dueDate: '2026-12-09' },
    { id: 'soon', dueDate: '2026-12-12' },
    { id: 'far', dueDate: '2027-02-01' },
    { id: 'none', dueDate: null },
  ]

  it('returns buckets in urgency order', () => {
    expect(groupByBucket(bookings, NOW).map((g) => g.bucket)).toEqual([
      'overdue',
      'today',
      'thisWeek',
      'later',
      'noDate',
    ])
  })

  it('omits empty buckets rather than rendering empty headings', () => {
    const onlyLate = groupByBucket([bookings[0]], NOW)
    expect(onlyLate).toHaveLength(1)
    expect(onlyLate[0].bucket).toBe('overdue')
  })

  it('keeps every item exactly once', () => {
    const grouped = groupByBucket(bookings, NOW).flatMap((g) => g.items)
    expect(grouped).toHaveLength(bookings.length)
    expect(new Set(grouped.map((b) => b.id)).size).toBe(bookings.length)
  })

  it('handles an empty queue', () => {
    expect(groupByBucket([], NOW)).toEqual([])
  })
})
