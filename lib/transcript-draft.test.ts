import { describe, expect, it } from 'vitest'

import { draftNote, draftSystemPrompt, matchCity, matchDraft, normalizeCityName, dayTripPlaces } from './transcript-draft'

const cities = [
  { id: 'a0R000000000001AAA', name: 'Rome' },
  { id: 'a0R000000000002AAA', name: 'Florence' },
  { id: 'a0R000000000003AAA', name: 'Cinque Terre' },
  { id: 'a0R000000000004AAA', name: 'Amalfi Coast' },
  { id: 'a0R000000000005AAA', name: 'Città di Castello' },
]

describe('matchCity', () => {
  it('ignores case, accents and punctuation', () => {
    expect(matchCity('rome', cities)?.name).toBe('Rome')
    expect(matchCity('Citta di Castello', cities)?.name).toBe('Città di Castello')
    expect(matchCity('amalfi-coast', cities)?.name).toBe('Amalfi Coast')
    expect(matchCity('Cinqueterre', cities)?.name).toBe('Cinque Terre')
  })
  it('does not guess', () => {
    expect(matchCity('Roma', cities)).toBeNull()
    expect(matchCity('', cities)).toBeNull()
    expect(normalizeCityName('  Città!  ')).toBe('citta')
  })
})

describe('matchDraft', () => {
  it('lays the cities onto Salesforce ids and keeps what does not match aside', () => {
    const draft = matchDraft(
      {
        cities: [
          { name: 'Rome', nights: 3 },
          { name: 'Positano', nights: 2 },
          { name: 'Florence', nights: 0 },
          { name: 'florence', nights: 2 },
          { name: 'Amalfi Coast', nights: 99 },
        ],
        departureDate: '2027-05-14',
        datesAsSaid: 'mid May',
        adults: 2,
        children: 1,
        interests: ['cooking class', '', 3],
        otherPlaces: ['Pompeii'],
        summary: '  Honeymoon.  ',
      },
      cities,
    )
    expect(draft.plan).toEqual([
      { segment: null, whereToGoId: 'a0R000000000001AAA', whereToGoName: 'Rome', nights: 3 },
      { segment: null, whereToGoId: 'a0R000000000002AAA', whereToGoName: 'Florence', nights: 3 },
      { segment: null, whereToGoId: 'a0R000000000004AAA', whereToGoName: 'Amalfi Coast', nights: 30 },
    ])
    expect(draft.unmatched).toEqual(['Positano'])
    expect(draft.otherPlaces).toEqual(['Pompeii', 'Positano'])
    expect(draft.interests).toEqual(['cooking class'])
    expect(draft.departureDate).toBe('2027-05-14')
    expect(draft.summary).toBe('Honeymoon.')
  })

  it('drops an impossible date and bad counts, and survives garbage', () => {
    const draft = matchDraft({ cities: 'x', departureDate: '2027-02-30', adults: -1, children: 2.5 }, cities)
    expect(draft).toMatchObject({ plan: [], departureDate: null, adults: null, children: null, summary: '' })
    expect(matchDraft(null, cities).plan).toEqual([])
  })

  it('keeps at most 20 stops', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ name: i % 2 ? 'Rome' : 'Florence', nights: 1 }))
    expect(matchDraft({ cities: many }, cities).plan).toHaveLength(20)
  })
})

describe('prompt and note', () => {
  it('lists every city in the system prompt', () => {
    const prompt = draftSystemPrompt(cities.map((c) => c.name))
    for (const city of cities) expect(prompt).toContain(city.name)
  })
  it('writes a readable note', () => {
    const draft = matchDraft(
      { cities: [{ name: 'Rome', nights: 3 }], datesAsSaid: 'May 2027', adults: 2, children: 0, interests: ['wine'], otherPlaces: [], summary: 'Anniversary.' },
      cities,
    )
    expect(draftNote(draft, { title: 'Smith consult', url: 'https://fathom.video/share/x' })).toBe(
      'Call: Smith consult\nRecording: https://fathom.video/share/x\n\nAnniversary.\n\nCities: Rome (3)\nDates: May 2027\nTravellers: 2 adults\nInterests: wine',
    )
  })
})

describe('dayTripPlaces (Derek, Dec 16 2026)', () => {
  const cities = [
    { id: 'S', name: 'Sorrento' },
    { id: 'R', name: 'Ravello' },
    { id: 'P', name: 'Positano' },
  ]
  it('finds the mentioned places on the city list that are not on the route', () => {
    expect(dayTripPlaces(['Ravello', 'Sorrento', 'Atlantis', 'ravello', 'Positano'], cities, ['S']).map((c) => c.id)).toEqual(['R', 'P'])
  })
})
