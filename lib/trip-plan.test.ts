import { describe, expect, it } from 'vitest'

import { applyAnswers, defaultAnswers, libraryText, parsePlan, planWarnings, type LibraryRef } from './trip-plan'

const refs: LibraryRef[] = [
  { ref: 'H1', id: 'a23000000000H14AAA', name: 'Horti 14 Borgo', kind: 'hotel', cityId: 'R', city: 'Rome', supplierId: 'a23000000000H14AAA' },
  { ref: 'H2', id: 'a23000000000DCSAAA', name: 'Donna Camilla Savelli Hotel', kind: 'hotel', cityId: 'R', city: 'Rome', supplierId: 'a23000000000DCSAAA' },
  { ref: 'E1', id: 'a02000000000MICAAA', name: 'Rome Social Dinner in Trastevere', kind: 'experience', cityId: 'R', city: 'Rome', supplierId: 'a23000000000MCHAAA' },
  { ref: 'R1', id: 'a02000000000EVOAAA', name: 'Evo Hosteria', kind: 'restaurant', cityId: 'R', city: 'Rome', supplierId: null },
]

const item = (over: Record<string, unknown>) => ({ ref: null, title: 'x', city: 'Rome', nights: null, from: null, to: null, startTime: null, endTime: null, note: null, arranged: true, questionId: null, ...over })

const raw = {
  days: [
    { day: 1, city: null, items: [item({ kind: 'flight', title: 'Flight to Rome', to: 'FCO', city: null })] },
    {
      day: 2,
      city: 'Rome',
      items: [
        item({ kind: 'transfer', title: 'Private transfer FCO to hotel', from: 'FCO' }),
        item({ kind: 'hotel', ref: 'H1', nights: 2, questionId: 'hotel-rome' }),
        item({ kind: 'dinner_reservation', ref: 'R1' }),
      ],
    },
    { day: 3, city: 'Rome', items: [item({ kind: 'tour', ref: 'E1', startTime: '19:00' }), item({ kind: 'tour', ref: 'H2' }), item({ kind: 'tour', ref: 'ZZ9', title: 'Vatican tour' })] },
    { day: 4, city: 'Rome', items: [item({ kind: 'checkout', title: 'Check Out' }), item({ kind: 'flight', title: 'Flight home', from: 'FCO' })] },
  ],
  questions: [{ id: 'hotel-rome', text: 'Rome hotel?', options: [{ label: 'Horti', ref: 'H1' }, { label: 'Donna Camilla', ref: 'H2' }] }],
  deferred: ['Opera night: availability unknown'],
}

describe('trip plan', () => {
  it('lists the library by city and kind with codes', () => {
    expect(libraryText(refs)).toBe(
      '## Rome\nHotels:\nH1 Horti 14 Borgo\nH2 Donna Camilla Savelli Hotel\nExperiences and tours:\nE1 Rome Social Dinner in Trastevere\nRestaurants (dinner):\nR1 Evo Hosteria',
    )
  })

  it('resolves codes, keeps each item’s own supplier and drops wrong or unknown codes', () => {
    const plan = parsePlan(raw, refs, ['Rome'])
    const day3 = plan.days[2].items
    expect(day3[0]).toMatchObject({ libraryId: 'a02000000000MICAAA', supplierId: 'a23000000000MCHAAA', title: 'Rome Social Dinner in Trastevere', startTime: '19:00' })
    expect(day3[1]).toMatchObject({ libraryId: null, title: 'x' }) // a hotel code on a tour is refused
    expect(day3[2]).toMatchObject({ libraryId: null, title: 'Vatican tour' })
    expect(plan.days[1].items[1]).toMatchObject({ libraryId: 'a23000000000H14AAA', nights: 2 })
    expect(plan.questions[0]).toMatchObject({ id: 'q1', day: 2, itemIndex: 1 })
    expect(plan.deferred).toEqual(['Opera night: availability unknown'])
  })

  it('applies answers to the item the question decides', () => {
    const plan = parsePlan(raw, refs, ['Rome'])
    expect(applyAnswers(plan, { q1: 1 }).days[1].items[1]).toMatchObject({ libraryId: 'a23000000000DCSAAA', title: 'Donna Camilla Savelli Hotel' })
    expect(applyAnswers(plan, { q1: 'later' }).days[1].items[1].libraryId).toBe('a23000000000H14AAA')
  })

  it('checks the plan: nights against the route, unmatched tours, empty days', () => {
    const plan = parsePlan(raw, refs, ['Rome'])
    expect(planWarnings(plan, [{ name: 'Rome', nights: 3 }])).toEqual([
      'The plan has 2 hotel nights; the confirmed route has 3.',
      'Day 3 has 3 outings: check the pacing.',
      'Day 3: “x” is not in the library. It goes in flagged for research as Activity – TBD; pick a supplier below if you know it.',
      'Day 3: “Vatican tour” is not in the library. It goes in flagged for research as Activity – TBD; pick a supplier below if you know it.',
    ])
    const gappy = parsePlan({ ...raw, days: raw.days.filter((d) => d.day !== 3) }, refs, ['Rome'])
    expect(planWarnings(gappy, [{ name: 'Rome', nights: 2 }])).toContain('Day 3 has nothing on it.')
  })

  it('starts with the planner’s pick chosen, and the check follows the answers (Derek, Dec 16 2026)', () => {
    const plan = parsePlan(raw, refs, ['Rome'])
    expect(defaultAnswers(plan)).toEqual({ q1: 0 })
    const noHotel = { ...plan, days: plan.days.map((d) => ({ ...d, items: d.items.map((i) => (i.kind === 'hotel' ? { ...i, libraryId: null, supplierId: null } : i)) })) }
    const route = [{ name: 'Rome', nights: 2 }]
    expect(planWarnings(noHotel, route)).toContain('Day 2: no hotel chosen in Rome.')
    expect(planWarnings(applyAnswers(noHotel, defaultAnswers(plan)), route)).not.toContain('Day 2: no hotel chosen in Rome.')
  })

  it('marks day-trip places in the library', () => {
    const tour: LibraryRef = { ref: 'E2', id: 'a02000000000RAVAAA', name: 'Ravello Ape Tour', kind: 'experience', cityId: 'V', city: 'Ravello', supplierId: null, dayTrip: true }
    expect(libraryText([tour])).toBe('## Ravello (day trips from the route)\nExperiences and tours:\nE2 Ravello Ape Tour')
  })

  it('puts a supplier picked by name on the item (Derek, Dec 16 2026)', () => {
    const plan = parsePlan(raw, refs, ['Rome'])
    const picked = applyAnswers(plan, { q1: { supplierId: 'a23000000000NEWAAA', name: 'Hotel Artemide' } }, { '3:2': { supplierId: 'a23000000000EVAAAA', name: 'Eva Polino' } })
    const hotel = picked.days[1].items[1]
    expect([hotel.libraryId, hotel.title]).toEqual(['a23000000000NEWAAA', 'Hotel Artemide'])
    const tour = picked.days[2].items[2]
    expect([tour.title, tour.libraryId, tour.supplierId]).toEqual(['Vatican tour', null, 'a23000000000EVAAAA'])
    expect(planWarnings(picked, [{ name: 'Rome', nights: 2 }]).some((w) => w.includes('Vatican tour'))).toBe(false)
  })
})
