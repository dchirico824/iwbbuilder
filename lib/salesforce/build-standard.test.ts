import { describe, expect, it } from 'vitest'

import { draftSystemPrompt } from '../transcript-draft'
import { outlineTrip, referenceTripId } from './build-standard'

describe('build standard', () => {
  it('finds the reference trip from an Id or a link', () => {
    expect(referenceTripId('Reference trip: 006P100000gT9pJIAS\nrest')).toBe('006P100000gT9pJIAS')
    expect(referenceTripId('Title\nreference trip: https://italy-with-bella.my.site.com/digitalitinerary/?id=006P100000gT9pJIAS')).toBe('006P100000gT9pJIAS')
    expect(referenceTripId('No reference here 006P100000gT9pJIAS')).toBeNull()
  })

  it('outlines a trip by day, without TBD suppliers', () => {
    expect(
      outlineTrip('DEMO', 9, [
        { day: 1, kind: 'Accommodation', title: 'Hotel X', supplier: 'Hotel X', place: null, city: 'Rome' },
        { day: 1, kind: 'Dinner Reservation', title: 'Dinner Reservation — Evo', supplier: null, place: 'Evo', city: 'Rome' },
        { day: 2, kind: 'Excursion', title: 'Pasta Class', supplier: 'Activity – TBD', place: null, city: null },
        { day: 2, kind: 'Excursion', title: 'Vatican Tour', supplier: 'Eva Polino', place: 'Vatican Tour', city: 'Rome' },
      ]),
    ).toBe(
      'DEMO (9 nights)\nDay 1\n- Accommodation: Hotel X, Rome\n- Dinner Reservation: Dinner Reservation — Evo, Rome\nDay 2\n- Excursion: Pasta Class\n- Excursion: Vatican Tour (supplier: Eva Polino), Rome',
    )
  })

  it('puts the standard and the reference trip in the AI instructions, before the city list', () => {
    const prompt = draftSystemPrompt(['Rome'], { text: 'Reference trip: 006…\nBE THOUGHTFUL', referenceTrip: 'DEMO (9 nights)' })
    expect(prompt).toContain('BE THOUGHTFUL')
    expect(prompt).toContain('REFERENCE TRIP')
    expect(prompt.indexOf('BE THOUGHTFUL')).toBeLessThan(prompt.indexOf('City list:'))
    expect(draftSystemPrompt(['Rome'], null)).not.toContain('BUILD STANDARD')
  })
})
