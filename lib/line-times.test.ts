import { describe, expect, it } from 'vitest'

import { checkWhen, dayForDate, describeWhen, fromSalesforceTime, toSalesforceTime } from './line-times'

describe('Salesforce Time conversion', () => {
  it('reads and writes wall-clock times without any time zone shift', () => {
    expect(fromSalesforceTime('09:30:00.000Z')).toBe('09:30')
    expect(fromSalesforceTime('23:59:00.000Z')).toBe('23:59')
    expect(fromSalesforceTime(null)).toBeNull()
    expect(fromSalesforceTime('later')).toBeNull()
    expect(toSalesforceTime('09:30')).toBe('09:30:00.000Z')
    expect(toSalesforceTime(null)).toBeNull()
    expect(() => toSalesforceTime('9:30am')).toThrow('Not a time')
  })
})

describe('checkWhen', () => {
  const ok = { fromDate: '2027-10-02', fromTime: '09:30', toDate: '2027-10-02', toTime: '11:00' }
  it('accepts a sensible when, and an empty one', () => {
    expect(checkWhen(ok)).toBeNull()
    expect(checkWhen({ fromDate: null, fromTime: null, toDate: null, toTime: null })).toBeNull()
    expect(checkWhen({ ...ok, toDate: '2027-10-05', toTime: '08:00' })).toBeNull() // overnight stay
  })
  it('refuses To before From, a time without its date, and malformed values', () => {
    expect(checkWhen({ ...ok, toTime: '09:00' })).toBe('toBeforeFrom')
    expect(checkWhen({ ...ok, toDate: '2027-10-01' })).toBe('toBeforeFrom')
    expect(checkWhen({ ...ok, fromDate: null })).toBe('timeWithoutDate')
    expect(checkWhen({ ...ok, fromTime: '9:30' })).toBe('badTime')
    expect(checkWhen({ ...ok, toDate: '02/10/2027' })).toBe('badDate')
  })
})

describe('dayForDate', () => {
  it('counts from the departure, day 1 = departure day', () => {
    expect(dayForDate('2027-10-01', '2027-10-01')).toBe(1)
    expect(dayForDate('2027-10-01', '2027-10-05')).toBe(5)
    expect(dayForDate('2027-03-27', '2027-03-29')).toBe(3) // across the DST change
    expect(dayForDate(null, '2027-10-05')).toBeNull()
  })
})

describe('describeWhen', () => {
  const fmt = (iso: string) => `${Number(iso.slice(8))} ${iso.slice(5, 7) === '10' ? 'Oct' : 'May'}`
  const day = '2027-10-02'
  it('shows only the times on the line’s own day', () => {
    expect(describeWhen({ fromDate: day, fromTime: '09:30', toDate: day, toTime: '11:00' }, day, fmt)).toBe('09:30 → 11:00')
    expect(describeWhen({ fromDate: day, fromTime: '09:30', toDate: day, toTime: null }, day, fmt)).toBe('09:30')
  })
  it('adds the date where it differs from the day', () => {
    expect(describeWhen({ fromDate: day, fromTime: '15:00', toDate: '2027-10-05', toTime: '10:00' }, day, fmt)).toBe('15:00 → 5 Oct 10:00')
    expect(describeWhen({ fromDate: day, fromTime: null, toDate: '2027-10-05', toTime: null }, day, fmt)).toBe('→ 5 Oct')
  })
  it('says nothing when there is nothing beyond the day', () => {
    expect(describeWhen({ fromDate: day, fromTime: null, toDate: day, toTime: null }, day, fmt)).toBe('')
  })
})
