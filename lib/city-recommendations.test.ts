import { describe, expect, it } from 'vitest'

import { splitParked, swappedInCities } from './city-recommendations'

describe('swappedInCities', () => {
  it('is the plan cities the template does not cover, once each', () => {
    expect(
      swappedInCities([
        { segment: 0, whereToGoId: 'ROME', whereToGoName: 'Rome', nights: 3 },
        { segment: null, whereToGoId: 'BOLOGNA', whereToGoName: 'Bologna', nights: 2 },
        { segment: 2, whereToGoId: 'VENICE', whereToGoName: 'Venice', nights: 3 },
        { segment: null, whereToGoId: 'BOLOGNA', whereToGoName: 'Bologna', nights: 1 },
      ]),
    ).toEqual(['BOLOGNA'])
    expect(swappedInCities([])).toEqual([])
  })
})

describe('splitParked', () => {
  it('keeps Recommendations-section rows out of the day view', () => {
    const lines = [{ id: 'A' }, { id: 'B', hideDayByDay: true }, { id: 'C', hideDayByDay: false }]
    expect(splitParked(lines)).toEqual({ dayLines: [{ id: 'A' }, { id: 'C', hideDayByDay: false }], parked: [{ id: 'B', hideDayByDay: true }] })
  })
})
