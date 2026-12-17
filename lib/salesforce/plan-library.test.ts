import { describe, expect, it } from 'vitest'

import { aboutText, airportCity, assembleLibrary, heardWords, type LibraryRows } from './plan-library'

const VENICE = 'a0V000000000VENAAA'
const MURANO = 'a0V000000000MURAAA'

const rows: LibraryRows = {
  suppliers: [
    { Id: 'a23000000000AAAAAA', Name: 'Hotel Aquarius', Rating: '4', Label: null, CityId: VENICE, Kind: 'hotel' },
    { Id: 'a23000000000BBBAAA', Name: 'Hotel Danieli', Rating: '5', Label: null, CityId: VENICE, Kind: 'hotel' },
    { Id: 'a23000000000TBDAAA', Name: 'Hotel – TBD', Rating: null, Label: null, CityId: VENICE, Kind: 'hotel' },
    { Id: 'a23000000000CARAAA', Name: 'Venice Car Co', Rating: null, Label: null, CityId: VENICE, Kind: 'transfer' },
  ],
  activities: [
    { Id: 'a02000000000E01AAA', Name: 'Gondola Ride', Tags: null, SupplierId: 'a23000000000GONAAA', CityId: VENICE },
    { Id: 'a02000000000E02AAA', Name: 'Private Venice Artisan Walking Tour', Tags: null, SupplierId: 'a23000000000ARTAAA', CityId: VENICE },
    { Id: 'a02000000000R01AAA', Name: 'Antiche Carampane', Tags: 'Dinner', SupplierId: null, CityId: VENICE },
    { Id: 'a02000000000M01AAA', Name: 'Murano Glass Tour', Tags: null, SupplierId: 'a23000000000GLAAAA', CityId: MURANO },
  ],
  picks: [],
  usage: [
    { SupplierId: 'a23000000000BBBAAA', ActivityId: null, CityId: VENICE, RecordType: 'Accommodation', Count: 7 },
    { SupplierId: 'a23000000000WTXAAA', ActivityId: null, CityId: VENICE, RecordType: 'Lodging to Airport', Count: 7 },
    { SupplierId: 'a23000000000WTXAAA', ActivityId: null, CityId: VENICE, RecordType: 'Airport To Lodging', Count: 5 },
    { SupplierId: 'a23000000000ARTAAA', ActivityId: 'a02000000000E02AAA', CityId: VENICE, RecordType: 'Excursion', Count: 3 },
  ],
  usedSuppliers: [{ Id: 'a23000000000WTXAAA', Name: 'Venice Water Taxi' }],
}

describe('plan library (Derek, Dec 16 2026)', () => {
  const refs = assembleLibrary(rows, [{ id: VENICE, name: 'Venice' }], [{ id: MURANO, name: 'Murano' }])

  it('ranks what the team books most first and says how often', () => {
    const hotels = refs.filter((r) => r.kind === 'hotel')
    expect(hotels.map((h) => [h.ref, h.name, h.detail])).toEqual([
      ['H1', 'Hotel Danieli', 'booked 7×, 5'],
      ['H2', 'Hotel Aquarius', '4'],
    ])
    expect(refs.filter((r) => r.kind === 'experience' && !r.dayTrip).map((e) => e.name)).toEqual(['Private Venice Artisan Walking Tour', 'Gondola Ride'])
  })

  it('offers the transfer company used most, even of another record type', () => {
    expect(refs.filter((r) => r.kind === 'transfer').map((t) => [t.ref, t.name, t.detail])).toEqual([
      ['T1', 'Venice Water Taxi', 'booked 12×'],
      ['T2', 'Venice Car Co', null],
    ])
  })

  it('adds dinner restaurants for the route and tours for day-trip places', () => {
    expect(refs.filter((r) => r.kind === 'restaurant').map((r) => r.name)).toEqual(['Antiche Carampane'])
    expect(refs.filter((r) => r.dayTrip).map((r) => [r.ref, r.name, r.city])).toEqual([['E3', 'Murano Glass Tour', 'Murano']])
  })
})

describe('airportCity (Derek, Dec 17 2026)', () => {
  it('knows airports by code and by name, and ignores stations and towns', () => {
    expect(airportCity('MXP')).toBe('Milan')
    expect(airportCity('Milan Malpensa Airport')).toBe('Milan')
    expect(airportCity('Rome Fiumicino')).toBe('Rome')
    expect(airportCity('Roma Termini')).toBeNull()
    expect(airportCity('La Morra')).toBeNull()
    expect(airportCity(null)).toBeNull()
  })
})

describe('library text for the planner (Peter, Dec 17 2026)', () => {
  it('shows the opening and the words also said on the call', () => {
    const about = aboutText('<p>Spend a morning with a local family in their lemon grove above Sorrento.</p><p>Finish with a limoncello tasting and fresh pasta.</p>', heardWords('they want a lemoncello or limoncello tasting near Sorrento'))
    expect(about).toBe('“Spend a morning with a local family in their lemon grove above Sorrento. Finish with a limoncello tasting and fresh pasta.”')
    const long = aboutText(`${'A walk through the old town and its markets. '.repeat(4)}Ends with a limoncello tasting.`, heardWords('limoncello tasting please'))
    expect(long).toMatch(/…” mentions: limoncello, tasting$/)
    expect(aboutText(null, new Set())).toBeNull()
  })

  it('lists general items with no company, and names the company of an experience', () => {
    const ROME = 'a0V000000000ROMAAA'
    const refs = assembleLibrary(
      {
        suppliers: [],
        activities: [
          { Id: 'a02000000000ROOAAA', Name: 'Aperitivo Rooftop', Tags: 'Aperitivo', SupplierId: null, CityId: ROME },
          { Id: 'a02000000000EVOAAA', Name: 'Evo Hosteria', Tags: 'Dinner', SupplierId: null, CityId: ROME },
          { Id: 'a02000000000PASAAA', Name: 'Pasta Class', Tags: null, SupplierId: 'a23000000000SVBAAA', SupplierName: 'Sorrento Vibes', CityId: ROME },
        ],
        picks: [],
        usage: [],
        usedSuppliers: [],
        texts: new Map([['supplier:a23000000000SVB', '<p>Family-run, with a limoncello tasting.</p>']]),
      },
      [{ id: ROME, name: 'Rome' }],
      [],
      'a limoncello tasting',
    )
    expect(refs.map((r) => [r.ref, r.name, r.kind])).toEqual([
      ['E1', 'Pasta Class', 'experience'],
      ['R1', 'Evo Hosteria', 'restaurant'],
      ['G1', 'Aperitivo Rooftop', 'general'],
    ])
    expect(refs[0].detail).toBe('by Sorrento Vibes')
    expect(refs[0].about).toBe('“Family-run, with a limoncello tasting.”')
  })
})
