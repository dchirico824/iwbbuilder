import { describe, expect, it } from 'vitest'

import { defaultSupplierFor, dinnerTitle } from './build-defaults'
import { callTodos, matchDraft } from './transcript-draft'

describe('company defaults (Derek’s standard)', () => {
  it('maps suppliers by kind and city, and Pompeii by name', () => {
    expect(defaultSupplierFor('car', 'Rome')?.supplier).toBe('Stefano Rome Cabs')
    expect(defaultSupplierFor('tour', 'Rome')?.supplier).toBe('Eva Polino — Once in Rome')
    expect(defaultSupplierFor('car', 'Sorrento')?.supplier).toBe('Umberto DiMartino')
    expect(defaultSupplierFor('tour', 'Sorrento', 'Pompeii guided tour')?.supplier).toBe('Morosofi Unusual Guided Tours')
    expect(defaultSupplierFor('rail', 'Florence')?.supplier).toBe('Trenitalia')
    expect(defaultSupplierFor('tour', 'Florence')).toBeNull()
    expect(defaultSupplierFor('travel', 'Capri')).toBeNull()
    expect(dinnerTitle('Evo Hosteria')).toBe('Dinner Reservations — Evo Hosteria')
  })
})

describe('reading the call (section 1)', () => {
  const cities = [{ id: 'a0R000000000001AAA', name: 'Rome' }]
  it('keeps examples, ideas and rejections apart from decisions', () => {
    const draft = matchDraft(
      {
        cities: [
          { name: 'Rome', nights: 3, hotel: null, experiences: ['Vatican tour'], arriveBy: 'unknown', hotelExamples: ['Hotel Artemide'], optionalExperiences: ['food tour'], firstNightDinner: null },
        ],
        adults: 2,
        flights: [],
        facts: { rooms: null, mobility: 'Mother uses a cane', dietary: null, occasions: ['40th anniversary'], budget: '$15k', flightsIncluded: null, clientArranges: [], rejected: ['cooking class'] },
      },
      cities,
    )
    expect(draft.extras[0]).toMatchObject({ hotel: null, hotelExamples: ['Hotel Artemide'], optionalExperiences: ['food tour'] })
    expect(callTodos(draft, true)).toEqual([
      'Room selection needed: ask how many rooms and who shares each',
      'Ask whether we book the flights',
      'Optional idea from the call, not agreed (Rome): food tour. Ask the client before adding it',
    ])
  })
})
