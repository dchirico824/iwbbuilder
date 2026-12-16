import { describe, expect, it } from 'vitest'

import { taskDate } from './task-date'

describe('taskDate', () => {
  it('shows short month, day, year', () => {
    expect(taskDate('2027-01-05')).toBe('Jan 5, 2027')
    expect(taskDate('2026-12-31')).toBe('Dec 31, 2026')
  })
  it('leaves empty and unreadable values alone', () => {
    expect(taskDate(null)).toBe('')
    expect(taskDate('soon')).toBe('soon')
  })
})
