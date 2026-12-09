import { describe, expect, it } from 'vitest'

import { expandGenericPlaces, isGeneric, placesNamedIn, type CityPlace, type ExpandableLine } from './place-expansion'

const ROME = 'ROME'
const places: CityPlace[] = [
  { id: 'a02B', name: 'Latteria Trastevere', tags: 'Aperitivo' },
  { id: 'a02C', name: 'Essenza Wine Bar', tags: 'Bar, Aperitivo' },
  { id: 'a02E', name: 'Adelaide Ristorante & Salotto', tags: 'Dinner, Lunch' },
  { id: 'a02D', name: 'Adelaide Ristorante & Salotto', tags: 'Dinner, Lunch' }, // duplicate record
  { id: 'a02F', name: 'Roscioli', tags: 'Lunch' },
  { id: 'a02G', name: 'Pantheon', tags: 'Attraction' },
  { id: 'a02H', name: 'Bar', tags: 'Bar' }, // too short to match safely
  { id: 'a02I', name: 'Evo Hosteria', tags: 'Dinner' },
]
const byCity = new Map([[ROME, places]])

function line(type: string, description: string, extra: Partial<ExpandableLine> = {}): ExpandableLine {
  return {
    id: `L-${type}-${extra.day ?? 2}`,
    day: 2,
    recordTypeName: type,
    whereToGoId: ROME,
    activityId: 'GENERIC',
    activityName: 'Aperitivo Time',
    activityTags: null,
    itineraryTitle: 'Aperitivo — Trastevere',
    itineraryDescription: description,
    ...extra,
  }
}

describe('placesNamedIn', () => {
  it('finds whole-word names in text order, ignoring case, accents and HTML', () => {
    const text = '<p>Back in Trastevere: <b>essenza wine bar</b> and Latteria Trastevere are nearby.</p>'
    expect(placesNamedIn(text, places).map((p) => p.name)).toEqual(['Essenza Wine Bar', 'Latteria Trastevere'])
  })

  it('picks one record when Salesforce has duplicates (the oldest)', () => {
    expect(placesNamedIn('Lunch at Adelaide Ristorante & Salotto', places).map((p) => p.id)).toEqual(['a02D'])
  })

  it('ignores names shorter than 4 characters', () => {
    expect(placesNamedIn('A bar near the river', places)).toEqual([])
  })
})

describe('expandGenericPlaces', () => {
  it('replaces a generic aperitivo line with its named places', () => {
    const generic = line('Aperitivo Time', 'Latteria Trastevere and Essenza Wine Bar are among the nearby options.')
    const out = expandGenericPlaces([generic], byCity)
    expect(out.map((l) => [l.id, l.activityId, l.itineraryTitle])).toEqual([
      ['L-Aperitivo Time-2#1', 'a02B', 'Latteria Trastevere'],
      ['L-Aperitivo Time-2#2', 'a02C', 'Essenza Wine Bar'],
    ])
    expect(out[0].itineraryDescription).toBeNull()
  })

  it('keeps the generic line when no place is named', () => {
    const generic = line('Lunch Options', 'Lunch is your choice today. Our favourite spots are under Recommendations.')
    expect(expandGenericPlaces([generic], byCity)).toEqual([generic])
  })

  it('only matches places tagged for that meal', () => {
    const generic = line('Lunch Options', 'Have lunch at Roscioli, a short walk from the Pantheon.')
    expect(expandGenericPlaces([generic], byCity).map((l) => l.activityId)).toEqual(['a02F'])
  })

  it('does not add a place the day already has', () => {
    const dinner = line('Dinner Reservation', 'Table booked.', {
      id: 'REAL',
      activityId: 'a02I',
      activityName: 'Evo Hosteria',
      activityTags: 'Dinner',
    })
    const generic = line('Walk In Dinner Options', 'Evo Hosteria or Adelaide Ristorante & Salotto.')
    const out = expandGenericPlaces([dinner, generic], byCity)
    expect(out.map((l) => l.activityId)).toEqual(['a02I', 'a02D'])
  })

  it('drops the generic line when every named place is already on the day', () => {
    const real = line('Aperitivo Time', '', { id: 'REAL', activityId: 'a02B', activityName: 'Latteria Trastevere', activityTags: 'Aperitivo' })
    const generic = line('Aperitivo Time', 'Try Latteria Trastevere again.')
    expect(expandGenericPlaces([real, generic], byCity).map((l) => l.id)).toEqual(['REAL'])
  })

  it('the same place on two different days is fine', () => {
    const day2 = line('Aperitivo Time', 'Latteria Trastevere.', { day: 2 })
    const day3 = line('Aperitivo Time', 'Latteria Trastevere.', { day: 3, id: 'L-3' })
    expect(expandGenericPlaces([day2, day3], byCity).map((l) => [l.day, l.activityId])).toEqual([
      [2, 'a02B'],
      [3, 'a02B'],
    ])
  })

  it('leaves real places and other record types alone', () => {
    const real = line('Dinner Reservation', 'Mentions Roscioli.', { activityId: 'a02I', activityTags: 'Dinner' })
    const info = line('City Info', 'Latteria Trastevere.', { recordTypeName: 'City Info' })
    expect(isGeneric(real)).toBe(false)
    expect(expandGenericPlaces([real, info], byCity)).toEqual([real, info])
  })
})
