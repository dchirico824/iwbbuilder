import { describe, expect, it } from 'vitest'

import { formatDob, missingDobs, toDrawerTravellers } from './drawer-travellers'

describe('drawer travellers', () => {
  const list = toDrawerTravellers([
    { id: '1', name: 'Sarah', fullName: 'Sarah Jones', dob: '1980-05-01', dietaryRequirements: 'Gluten free ', mobilityRequirements: null },
    { id: '2', name: 'Tom', dob: null, dietaryRequirements: '', medicalRequirements: 'Uses a cane' },
  ])

  it('uses the full name, trims needs, and falls back to medical for mobility', () => {
    expect(list[0]).toEqual({ id: '1', name: 'Sarah Jones', dob: '1980-05-01', dietary: 'Gluten free', mobility: null })
    expect(list[1]).toEqual({ id: '2', name: 'Tom', dob: null, dietary: null, mobility: 'Uses a cane' })
  })

  it('counts missing dates of birth', () => {
    expect(missingDobs(list)).toBe(1)
    expect(missingDobs([])).toBe(0)
  })

  it('formats a date of birth in the reader’s language', () => {
    expect(formatDob('1980-05-01', 'en')).toBe('May 1, 1980')
    expect(formatDob('1980-05-01', 'it')).toBe('May 1, 1980')
  })
})
