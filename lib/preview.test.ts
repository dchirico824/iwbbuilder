import { describe, expect, it } from 'vitest'

import { buildPreview, buildRecommendations, safeHtml, type PreviewLine } from './preview'

let seq = 0
function line(type: string, extra: Partial<PreviewLine> = {}): PreviewLine {
  seq += 1
  return {
    id: `a0X${String(seq).padStart(15, '0')}`,
    day: 2,
    order: seq,
    recordTypeId: '012',
    recordTypeName: type,
    whereToGoId: 'ROME',
    whereToGoName: 'Rome',
    nights: null,
    fromDate: '2027-10-02',
    toDate: '2027-10-02',
    choiceId: null,
    optionNumber: 1,
    supplierId: null,
    supplierName: null,
    activityId: null,
    activityName: null,
    activityTags: null,
    activityNeighborhood: null,
    title: null,
    description: null,
    atAGlance: null,
    hideDayByDay: false,
    bookingNote: null,
    fromTime: null,
    toTime: null,
    notes: null,
    transport: null,
    needsResearch: false,
    stage: null,
    ...extra,
  }
}

describe('buildPreview', () => {
  it('shows the included option with alternatives by name, never a price', () => {
    seq = 0
    const a = line('Accommodation', { id: 'a0X000000000000001', choiceId: 'C', title: 'Donna Camilla Savelli', description: '<p>Trastevere</p>' })
    const b = line('Accommodation', { id: 'a0X000000000000002', choiceId: 'C', optionNumber: 2, title: 'Hotel de la Ville' })
    const [day] = buildPreview([b, a])
    expect(day.items).toMatchObject([
      { type: 'main', kind: 'stay', title: 'Donna Camilla Savelli', html: '<p>Trastevere</p>', alternatives: ['Hotel de la Ville'] },
    ])
    expect(JSON.stringify(day)).not.toMatch(/€|price|cost/i)
  })

  it('lists places as ideas by city with their neighbourhood, and keeps generic text as a note', () => {
    seq = 0
    const generic = line('Lunch Options', { activityId: 'GEN', activityTags: null, title: 'Lunch Options — Rome', description: '<p>Lunch is your choice.</p>' })
    const p1 = line('Lunch Options', { activityId: 'A1', activityName: 'Roscioli', activityTags: 'Lunch', activityNeighborhood: 'Campo de’ Fiori' })
    const p2 = line('Lunch Options', { activityId: 'A2', activityName: 'Da Enzo', activityTags: 'Lunch', activityNeighborhood: 'Trastevere' })
    const items = buildPreview([generic, p1, p2])[0].items
    expect(items).toMatchObject([
      { type: 'note', kind: 'lunch', title: 'Lunch Options — Rome', html: '<p>Lunch is your choice.</p>' },
      {
        type: 'ideas',
        kind: 'lunch',
        city: 'Rome',
        places: [
          { name: 'Roscioli', neighborhood: 'Campo de’ Fiori' },
          { name: 'Da Enzo', neighborhood: 'Trastevere' },
        ],
      },
    ])
  })

  it('shows a train with its route and time, and orders days', () => {
    seq = 0
    const train = line('Rail', { day: 5, title: 'High-speed train — Rome to Naples', fromTime: '09:00' })
    const note = line('Free Time', { day: 3, title: 'Free time', description: '<p>Explore Monti.</p>' })
    const days = buildPreview([train, note])
    expect(days.map((d) => d.day)).toEqual([3, 5])
    expect(days[1].items[0]).toMatchObject({ type: 'travel', kind: 'rail', title: 'High-speed train — Rome to Naples', time: '09:00', html: null })
  })
})

describe('safeHtml', () => {
  it('keeps formatting and drops scripts, handlers and javascript: links', () => {
    const dirty = '<p onclick="x()">Hi <b>there</b></p><script>alert(1)</script><a href="javascript:alert(1)">l</a><img src=x onerror=alert(1)>'
    expect(safeHtml(dirty)).toBe('<p>Hi <b>there</b></p><a href="#">l</a><img src=x>')
    expect(safeHtml(null)).toBe('')
  })
})

describe('recommendations (shown, but not day by day)', () => {
  it('keeps them out of the days and groups them by city and first tag', () => {
    seq = 0
    const pool = [
      line('Recommendation', { day: 1, hideDayByDay: true, activityId: 'A1', activityName: 'Roscioli', activityTags: 'Lunch, Dinner', activityNeighborhood: 'Campo' }),
      line('Recommendation', { day: 1, hideDayByDay: true, activityId: 'A2', activityName: 'Pantheon', activityTags: 'Attraction' }),
      line('Recommendation', { day: 1, hideDayByDay: true, activityId: 'A3', activityName: 'Da Enzo', activityTags: 'Lunch' }),
      line('Recommendation', { day: 1, hideDayByDay: true, activityId: 'A4', activityName: 'Franco’s Bar', activityTags: 'Aperitivo', whereToGoName: 'Positano' }),
    ]
    const flight = line('Int Flight', { day: 1, title: 'International flight' })
    const days = buildPreview([...pool, flight])
    expect(days).toHaveLength(1)
    expect(days[0].items.map((i) => ('title' in i ? i.title : i.type))).toEqual(['International flight'])
    expect(buildRecommendations([...pool, flight])).toEqual([
      { city: 'Rome', topic: 'Lunch', places: [{ name: 'Roscioli', neighborhood: 'Campo' }, { name: 'Da Enzo', neighborhood: null }] },
      { city: 'Rome', topic: 'Attraction', places: [{ name: 'Pantheon', neighborhood: null }] },
      { city: 'Positano', topic: 'Aperitivo', places: [{ name: 'Franco’s Bar', neighborhood: null }] },
    ])
  })

  it('a trip with only the recommendation pool has no days but has recommendations', () => {
    seq = 0
    const pool = [line('Recommendation', { day: 1, hideDayByDay: true, activityId: 'A1', activityName: 'Roscioli', activityTags: 'Lunch' })]
    expect(buildPreview(pool)).toEqual([])
    expect(buildRecommendations(pool)).toHaveLength(1)
  })
})
describe('times in the preview', () => {
  it('shows a free-time item from 3 to 4 pm, not only trains and transfers', () => {
    const [day] = buildPreview([line('Free Time', { day: 11, title: 'Free afternoon', fromTime: '15:00', toTime: '16:00' })])
    expect(day.items[0]).toMatchObject({ type: 'note', title: 'Free afternoon', time: '15:00–16:00' })
  })

  it('leaves the time off when there is none', () => {
    const [day] = buildPreview([line('Free Time', { day: 2, title: 'Free day' })])
    expect('time' in day.items[0]).toBe(false)
  })
})

describe('glanceRows', () => {
  it('lists each shown line by day, the included stay only, and flags empty or bare text', async () => {
    const { glanceRows } = await import('./preview')
    const rows = glanceRows([
      line('Accommodation', { day: 1, title: 'Hotel Artemide', supplierId: 'S1', choiceId: 'C1', optionNumber: 1, atAGlance: '<p>Hotel Artemide</p><p>Stay: 1 Oct – 4 Oct · 3 nights</p>' }),
      line('Accommodation', { day: 1, title: 'Hotel Two', supplierId: 'S2', choiceId: 'C1', optionNumber: 2, atAGlance: '<p>Hotel Two</p>' }),
      line('Tour', { day: 2, title: 'Vatican tour', activityId: 'A1', atAGlance: '<p>Vatican tour.</p>' }),
      line('Transfer', { day: 2, title: 'Car to the station', atAGlance: null }),
      line('Tour', { day: 3, title: 'Hidden', activityId: 'A2', hideAtAGlance: true }),
    ])
    expect(rows.map((r) => [r.day, r.label, r.problem])).toEqual([
      [1, 'Hotel Artemide', null],
      [2, 'Vatican tour', 'bare'],
      [2, 'Car to the station', 'empty'],
    ])
  })
})
