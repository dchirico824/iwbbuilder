import { describe, expect, it } from 'vitest'

import { changeNotice, textMismatch, timesIn } from './booking-changes'

describe('booking changes (Derek, Dec 17 2026)', () => {
  it('says what the booker changed', () => {
    expect(changeNotice({ serviceDate: '2027-05-02', time: '10:00', meetingPoint: 'Hotel lobby' }, { serviceDate: '2027-05-02', time: '11:30', meetingPoint: 'Hotel lobby' })).toBe(
      'Booking changed: time 10:00 → 11:30. Please check the client itinerary text and At a glance match.',
    )
    expect(changeNotice({ serviceDate: null, time: null, meetingPoint: null }, { serviceDate: null, time: null, meetingPoint: 'Piazza del Popolo' })).toContain('meeting point set to Piazza del Popolo')
    expect(changeNotice({ serviceDate: '2027-05-02', time: '10:00', meetingPoint: 'A' }, { serviceDate: '2027-05-02', time: '10:00', meetingPoint: ' A ' })).toBeNull()
  })

  it('reads times written in client text', () => {
    expect(timesIn('<p>Your driver meets you at 10:00 for the 2-hour drive.</p>')).toEqual(['10:00'])
    expect(timesIn('Meet at 2:30 pm, back by 6pm. Tip €10, 3 people.')).toEqual(['14:30', '18:00'])
    expect(timesIn('Day 3 of 10.')).toEqual([])
  })

  it('flags a text whose time is not the line’s', () => {
    expect(textMismatch('<p>Pick-up at 10:00.</p>', '11:30')).toEqual({ textTimes: ['10:00'], time: '11:30' })
    expect(textMismatch('<p>Pick-up at 11:30.</p>', '11:30:00.000Z')).toBeNull()
    expect(textMismatch('<p>Your driver will meet you.</p>', '11:30')).toBeNull()
    expect(textMismatch('<p>Pick-up at 10:00.</p>', null)).toBeNull()
  })
})
