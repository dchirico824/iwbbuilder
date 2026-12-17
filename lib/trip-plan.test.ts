import { describe, expect, it } from 'vitest'

import { applyAnswers, defaultAnswers, libraryText, isDecidedAgainst, normalisePlan, parsePlan, planChanges, planWarnings, type LibraryRef, type PlanItem } from './trip-plan'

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
      'Day 2: “Private transfer FCO to hotel” has no departure time or journey length.',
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

describe('normalisePlan (Derek, Dec 17 2026)', () => {
  const base = { libraryId: null, libraryName: null, supplierId: null, nights: null, from: null, to: null, startTime: null, endTime: null, note: null, arranged: true, clientText: null }
  const it_ = (over: Partial<PlanItem>): PlanItem => ({ ...base, kind: 'tour', title: 'x', city: 'Rome', ...over }) as PlanItem

  it('moves a trip that lands on Day 1 one day later, with the flight out on Day 1', () => {
    const plan = normalisePlan({
      days: [
        { day: 1, city: 'Milan', title: null, items: [it_({ kind: 'flight', title: 'Flight to Milan', city: null }), it_({ kind: 'hotel', city: 'Milan', nights: 2 })] },
        { day: 2, city: 'Milan', title: null, items: [it_({ kind: 'tour', title: 'Duomo tour', city: 'Milan' })] },
      ],
      questions: [{ id: 'q1', text: 'Hotel?', day: 1, itemIndex: 0, options: [] }],
      deferred: [],
    })
    expect(plan.days.map((d) => d.day)).toEqual([1, 2, 3])
    expect(plan.days[0].items.map((i) => i.kind)).toEqual(['flight'])
    expect(plan.days[1].items.some((i) => i.kind === 'hotel')).toBe(true)
    expect(plan.questions[0].day).toBe(2)
  })

  it('leaves a plan that already starts with the flight out', () => {
    const plan = normalisePlan({
      days: [
        { day: 1, city: null, title: 'Departure', items: [it_({ kind: 'flight', city: null })] },
        { day: 2, city: 'Rome', title: null, items: [it_({ kind: 'hotel', nights: 1 })] },
      ],
      questions: [],
      deferred: [],
    })
    expect(plan.days.map((d) => d.day)).toEqual([1, 2])
  })

  it('puts one general aperitivo on the first day in each city, before dinner, with no bar names', () => {
    const plan = normalisePlan({
      days: [
        { day: 2, city: 'Rome', title: null, items: [it_({ kind: 'hotel', nights: 2 }), it_({ kind: 'walk_in_dinner' })] },
        { day: 3, city: 'Rome', title: null, items: [it_({ kind: 'aperitivo', title: 'Aperitivo at Freni e Frizioni' }), it_({ kind: 'aperitivo' })] },
        { day: 4, city: 'Florence', title: null, items: [it_({ kind: 'hotel', city: 'Florence', nights: 1 })] },
      ],
      questions: [],
      deferred: [],
    })
    expect(plan.days[0].items.map((i) => i.kind)).toEqual(['hotel', 'aperitivo', 'walk_in_dinner'])
    expect(plan.days[0].items[1].title).toBe('Aperitivo Time')
    expect(plan.days[0].items[1].clientText).toContain('Recommendations → Rome → Aperitivo')
    expect(plan.days[1].items).toHaveLength(0)
    expect(plan.days[2].items.filter((i) => i.kind === 'aperitivo')).toHaveLength(1)
  })

  it('gives every item client text and every day a title, and a walk or taxi no supplier', () => {
    const plan = normalisePlan({
      days: [
        { day: 2, city: 'Rome', title: null, items: [it_({ kind: 'hotel', nights: 1, clientText: 'Your hotel.' }), it_({ kind: 'tour', title: 'Vatican Tour', clientText: 'See the Vatican.' })] },
        { day: 3, city: 'Rome', title: null, items: [it_({ kind: 'checkout' }), it_({ kind: 'local_transfer', title: 'Walk or Taxi to the Station', supplierId: 'a23000000000T01AAA', arranged: true })] },
      ],
      questions: [],
      deferred: [],
    })
    expect(plan.days[0].title).toBe('Rome · Vatican Tour')
    expect(plan.days[1].title).toBe('Rome · Free Day')
    const walk = plan.days[1].items[1]
    expect(walk).toMatchObject({ supplierId: null, arranged: false })
    expect(plan.days[1].items.every((i) => i.clientText)).toBe(true)
  })

  it('reads the day title and client text from the AI', () => {
    const plan = parsePlan({ days: [{ day: 1, city: 'Rome', title: 'Rome · Arrival', items: [item({ kind: 'city_info', clientText: 'Welcome to Rome!' })] }], questions: [], deferred: [] }, refs, ['Rome'])
    expect(plan.days[0].title).toBe('Rome · Arrival')
    expect(plan.days[0].items[0].clientText).toBe('Welcome to Rome!')
  })

  it('warns when Day 1 is not the flight out and a transfer has no time', () => {
    const warnings = planWarnings(
      {
        days: [
          { day: 1, city: 'Rome', title: null, items: [it_({ kind: 'hotel', nights: 1 }), it_({ kind: 'transfer', title: 'Car to hotel' })] },
          { day: 2, city: 'Rome', title: null, items: [it_({ kind: 'checkout' }), it_({ kind: 'flight' })] },
        ],
        questions: [],
        deferred: [],
      },
      [{ name: 'Rome', nights: 1 }],
    )
    expect(warnings).toContain('Day 1 should be the flight out, with arrival in Italy on Day 2.')
    expect(warnings).toContain('Day 1: “Car to hotel” has no departure time or journey length.')
  })
})

describe('heard on the call (Peter, Dec 17 2026)', () => {
  const lib: LibraryRef[] = [
    { ref: 'E1', id: 'a02000000000LIMAAA', name: 'Sorrento Food Experience', kind: 'experience', cityId: 'S', city: 'Sorrento', supplierId: 'a23000000000SVBAAA', detail: 'by Sorrento Vibes', about: '“A morning in the lemon groves…” mentions: limoncello' },
    { ref: 'G1', id: 'a02000000000ROOAAA', name: 'Aperitivo Rooftop', kind: 'general', cityId: 'R', city: 'Rome', supplierId: null },
  ]

  it('shows the planner each item’s text and the general ideas', () => {
    const text = libraryText(lib)
    expect(text).toContain('E1 Sorrento Food Experience (by Sorrento Vibes) — “A morning in the lemon groves…” mentions: limoncello')
    expect(text).toContain('General ideas with no company (What to do):\nG1 Aperitivo Rooftop')
  })

  it('lets a tour or an aperitivo take a general idea, never a hotel take one', () => {
    const plan = parsePlan(
      {
        days: [
          { day: 2, city: 'Rome', items: [item({ kind: 'aperitivo', ref: 'G1', title: 'Rooftop bar' }), item({ kind: 'tour', ref: 'G1' }), item({ kind: 'hotel', ref: 'G1' })] },
        ],
        questions: [],
        deferred: [],
      },
      lib,
      ['Rome'],
    )
    expect(plan.days[0].items.map((i) => i.libraryId)).toEqual(['a02000000000ROOAAA', 'a02000000000ROOAAA', null])
    expect(plan.days[0].items[0].title).toBe('Aperitivo Rooftop')
  })

  it('keeps a matched aperitivo on its day as that city’s aperitivo', () => {
    const base = { libraryId: null, libraryName: null, supplierId: null, nights: null, from: null, to: null, startTime: null, endTime: null, note: null, arranged: true, clientText: null }
    const plan = normalisePlan({
      days: [
        { day: 2, city: 'Rome', title: null, items: [{ ...base, kind: 'hotel', title: 'h', city: 'Rome', nights: 3 }] },
        { day: 3, city: 'Rome', title: null, items: [{ ...base, kind: 'aperitivo', title: 'Aperitivo Rooftop', city: 'Rome', libraryId: 'a02000000000ROOAAA', libraryName: 'Aperitivo Rooftop' }, { ...base, kind: 'walk_in_dinner', title: 'w', city: 'Rome' }] },
      ],
      questions: [],
      deferred: [],
    })
    const aperitivos = plan.days.flatMap((d) => d.items.filter((i) => i.kind === 'aperitivo').map((i) => [d.day, i.title, i.libraryId]))
    expect(aperitivos).toEqual([[3, 'Aperitivo Rooftop', 'a02000000000ROOAAA']])
    expect(plan.days[1].items.map((i) => i.kind)).toEqual(['aperitivo', 'walk_in_dinner'])
  })
})

describe('planChanges (Peter, Dec 17 2026)', () => {
  const base = { libraryId: null, libraryName: null, supplierId: null, nights: null, from: null, to: null, startTime: null, endTime: null, note: null, arranged: true, clientText: null }
  const tour = (title: string, startTime: string | null = null): PlanItem => ({ ...base, kind: 'tour', title, city: 'Rome', startTime })
  it('marks new and changed items and lists removed ones; unchanged items are not marked', () => {
    const before = { days: [{ day: 2, city: 'Rome', title: 'Rome', items: [tour('Vatican'), tour('Colosseum')] }, { day: 3, city: 'Rome', title: 'Rome', items: [tour('Murano')] }], questions: [], deferred: [] }
    const after = { days: [{ day: 2, city: 'Rome', title: 'Rome · Vatican', items: [tour('Vatican'), tour('Colosseum', '10:00')] }, { day: 3, city: 'Rome', title: 'Rome', items: [] }], questions: [], deferred: [] }
    const c = planChanges(before, after)
    expect([...c.changed]).toEqual(['2:1'])
    expect([...c.retitled]).toEqual([2])
    expect(c.removed).toEqual([
      { day: 2, title: 'Colosseum' },
      { day: 3, title: 'Murano' },
    ])
  })
})

describe('heard on the call: noise and optional tours (Peter, Dec 17 2026)', () => {
  it('drops what was decided against, keeps real gaps', () => {
    const noise = [
      'Florence: dropped by the client to keep the pace relaxed.',
      'Rome driving/golf cart overview tour: client said it was too surface-level.',
      'Herculaneum: client prefers Pompeii.',
      'Murano glassblowing experience (E9/E10): optional idea; skipped to avoid tours on consecutive Venice days, Murano mentioned as free-time option.',
      'Praiano evening cooking class: about 1.5 hours away, Sorrento class chosen instead.',
    ]
    const keep = [
      'Ravello lunch + Amalfi Coast Ape/tuk-tuk tour: no saved Ape Calessino item in this library (Chic And Fabulous); flag missing library item.',
      'Path of the Gods hike: optional idea, no library item.',
      'Positano afternoon with sunset dinner: optional idea; no Positano restaurant in the library.',
    ]
    expect(noise.filter(isDecidedAgainst)).toEqual(noise)
    expect(keep.filter(isDecidedAgainst)).toEqual([])
  })

  it('reads optional tours and drops noise from deferred', () => {
    const plan = parsePlan(
      {
        days: [{ day: 3, city: 'Rome', items: [item({ kind: 'tour', ref: 'E1', optional: true }), item({ kind: 'tour', ref: 'E1', optional: false })] }],
        questions: [],
        deferred: ['Herculaneum: client prefers Pompeii.', 'Path of the Gods hike: no library item.'],
      },
      refs,
      ['Rome'],
    )
    expect(plan.days[0].items.map((i) => i.optional ?? false)).toEqual([true, false])
    expect(plan.deferred).toEqual(['Path of the Gods hike: no library item.'])
  })
})
