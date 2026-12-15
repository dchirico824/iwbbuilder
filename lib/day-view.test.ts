import { describe, expect, it } from 'vitest'

import { buildOutline, buildRows, daysWithPlace, hasGlutenFree, kindOf, reorderKeys, timeBetween, type DayLine } from './day-view'

let seq = 0
function line(type: string, extra: Partial<DayLine> = {}): DayLine {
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
    supplierId: 'SUP',
    supplierName: 'Somewhere',
    activityId: null,
    activityName: null,
    activityTags: null,
    title: null,
    description: null,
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

describe('kindOf', () => {
  it('maps Sugati record types to row kinds', () => {
    expect(['Accommodation', 'Private Road Transfer', 'Excursion', 'Lunch Options', 'Aperitivo Time', 'Recommendation', 'Walk In Dinner Options', 'Rail', 'Ferry', 'Check Out', 'City Info'].map(kindOf)).toEqual([
      'stay', 'car', 'tour', 'lunch', 'drinks', 'gelato', 'dinner', 'rail', 'travel', 'note', 'sight',
    ])
  })
})

describe('buildRows', () => {
  it('one row per option group: oldest line included, the rest alternatives by option number', () => {
    seq = 0
    const a = line('Accommodation', { id: 'a0X000000000000001', choiceId: 'C', supplierName: 'Hotel A' })
    const c = line('Accommodation', { id: 'a0X000000000000003', choiceId: 'C', optionNumber: 2, supplierName: 'Hotel C' })
    const b = line('Accommodation', { id: 'a0X000000000000002', choiceId: 'C', optionNumber: 3, supplierName: 'Hotel B' })
    const [row] = buildRows([c, b, a], { glutenFree: false })
    expect(row.included?.supplierName).toBe('Hotel A')
    expect(row.alternatives.map((l) => l.supplierName)).toEqual(['Hotel C', 'Hotel B'])
    expect(row.status).toEqual({ kind: 'included', alternatives: 2 })
    expect(row.lineIds).toHaveLength(3)
  })

  it('a TBD supplier is to be resolved', () => {
    const [row] = buildRows([line('Private Road Transfer', { supplierName: 'Transfer – TBD' })], { glutenFree: false })
    expect(row.status).toEqual({ kind: 'tbd' })
  })

  it('places of one recommendation type on one day share a row', () => {
    const lunch1 = line('Lunch Options', { supplierId: null, activityId: 'A1', activityName: 'Da Enzo' })
    const lunch2 = line('Lunch Options', { supplierId: null, activityId: 'A2', activityName: 'Roscioli' })
    const drinks = line('Aperitivo Time', { supplierId: null, activityId: 'A3', activityName: 'Freni e Frizioni' })
    const rows = buildRows([lunch1, drinks, lunch2], { glutenFree: false })
    expect(rows.map((r) => [r.kind, r.lineIds.length])).toEqual([
      ['lunch', 2],
      ['drinks', 1],
    ])
    expect(rows[0].status).toEqual({ kind: 'places', count: 2 })
  })

  it('flags a recommendation with no gluten-free place when a traveller is gluten-free', () => {
    const plain = line('Lunch Options', { supplierId: null, activityId: 'A1', activityName: 'Da Enzo', activityTags: 'Lunch' })
    expect(buildRows([plain], { glutenFree: true })[0].status).toEqual({ kind: 'needsGlutenFree', count: 1 })
    const gf = line('Lunch Options', { supplierId: null, activityId: 'A2', activityName: 'Mama Eat', activityTags: 'Lunch, Gluten Free' })
    expect(buildRows([plain, gf], { glutenFree: true })[0].status).toEqual({ kind: 'places', count: 2 })
  })

  it('a recommendation line with no place is to be resolved', () => {
    const textOnly = line('Lunch Options', { supplierId: null, activityId: null, title: 'Lunch Options — Rome' })
    expect(buildRows([textOnly], { glutenFree: false })[0].status).toEqual({ kind: 'tbd' })
  })

  it('orders rows by From Date, then Order', () => {
    seq = 0
    const later = line('Check Out', { fromDate: '2027-10-02', order: 9 })
    const first = line('Accommodation', { fromDate: '2027-10-02', order: 1 })
    expect(buildRows([later, first], { glutenFree: false }).map((r) => r.kind)).toEqual(['stay', 'note'])
  })
})

describe('buildOutline', () => {
  it('groups days by stay, titles them from City Info, and marks days needing attention', () => {
    seq = 0
    const lines = [
      line('Int Flight', { day: 1, whereToGoId: null, whereToGoName: null }),
      line('Accommodation', { day: 2, nights: 2, supplierName: 'Hotel A' }),
      line('City Info', { day: 2, title: 'Welcome to Rome' }),
      line('Private Road Transfer', { day: 3, supplierName: 'Transfer – TBD' }),
      line('Accommodation', { day: 4, nights: 1, whereToGoId: 'FLO', whereToGoName: 'Florence', supplierName: 'Hotel F' }),
    ]
    const outline = buildOutline(lines, '2027-10-01', { glutenFree: false })
    expect(outline.map((g) => [g.cityName, g.days.map((d) => d.day)])).toEqual([
      [null, [1]],
      ['Rome', [2, 3]],
      ['Florence', [4, 5]],
    ])
    expect(outline[1].days[0].title).toBe('Welcome to Rome')
    expect(outline[1].days[1].needsAttention).toBe(true)
    expect(outline[2].days[1]).toMatchObject({ day: 5, date: '2027-10-05', lineCount: 0 })
  })
})

describe('hasGlutenFree', () => {
  it('reads the Dietary flag details', () => {
    expect(hasGlutenFree([{ key: 'Dietary', details: ['Gluten-free: Sarah'] }])).toBe(true)
    expect(hasGlutenFree([{ key: 'Dietary', details: ['Vegetarian: Tom'] }])).toBe(false)
  })
})

describe('daysWithPlace', () => {
  it('lists each day a place is on, once, in order', () => {
    seq = 0
    const lines = [
      line('Lunch Options', { day: 4, activityId: 'A1', supplierId: null }),
      line('Lunch Options', { day: 2, activityId: 'A1', supplierId: null }),
      line('Aperitivo Time', { day: 2, activityId: 'A1', supplierId: null }),
      line('Accommodation', { day: 2, supplierId: 'HOTEL' }),
    ]
    expect(daysWithPlace(lines, 'A1')).toEqual([2, 4])
    expect(daysWithPlace(lines, 'HOTEL')).toEqual([2])
    expect(daysWithPlace(lines, 'NOPE')).toEqual([])
  })
})
describe('drag and drop helpers', () => {
  it('reorderKeys puts the dragged row just before the target', () => {
    expect(reorderKeys(['a', 'b', 'c', 'd'], 'd', 'b')).toEqual(['a', 'd', 'b', 'c'])
    expect(reorderKeys(['a', 'b', 'c'], 'a', 'c')).toEqual(['b', 'a', 'c'])
    expect(reorderKeys(['a', 'b'], 'a', 'a')).toEqual(['a', 'b'])
  })

  it('timeBetween fits a time to the new neighbours', () => {
    expect(timeBetween('09:00', '12:00')).toBe('10:30')
    expect(timeBetween('09:00', null)).toBe('09:30')
    expect(timeBetween(null, '00:10')).toBe('00:00')
    expect(timeBetween('23:50', null)).toBe('23:59')
    expect(timeBetween(null, null)).toBeNull()
  })

  it('rows with a From time sort by it within the day', () => {
    seq = 0
    const late = line('Rail', { fromTime: '15:00', order: 1 })
    const early = line('Private Road Transfer', { fromTime: '09:00', order: 2 })
    expect(buildRows([late, early], { glutenFree: false }).map((r) => r.kind)).toEqual(['car', 'rail'])
  })
})
describe('drop position', () => {
  it('lands above or below the target, as the drop line shows', async () => {
    const { placeKey } = await import('./day-view')
    expect(placeKey(['a', 'b', 'c', 'd'], 'a', 'c', 'after')).toEqual(['b', 'c', 'a', 'd'])
    expect(placeKey(['a', 'b', 'c', 'd'], 'a', 'c', 'before')).toEqual(['b', 'a', 'c', 'd'])
    expect(placeKey(['a', 'b', 'c', 'd'], 'd', 'a', 'before')).toEqual(['d', 'a', 'b', 'c'])
    expect(placeKey(['a', 'b'], 'a', 'a', 'after')).toEqual(['a', 'b'])
  })

  it('shows rows in a pending order, unknown rows last', async () => {
    const { inOrder } = await import('./day-view')
    const rows = [{ key: 'a' }, { key: 'b' }, { key: 'c' }]
    expect(inOrder(rows, ['c', 'a']).map((r) => r.key)).toEqual(['c', 'a', 'b'])
    expect(inOrder(rows, null).map((r) => r.key)).toEqual(['a', 'b', 'c'])
  })
})
describe('saved order wins over a missing date', () => {
  it('puts a dated hotel where its Order says, not always last', () => {
    const rows = buildRows(
      [
        line('Accommodation', { id: 'a1', order: 3, fromDate: '2027-09-01' }),
        line('Dinner Reservation', { id: 'd1', order: 4, fromDate: null }),
        line('Excursion', { id: 'e1', order: 2, fromDate: null }),
      ],
      { glutenFree: false },
    )
    expect(rows.map((r) => r.kind)).toEqual(['tour', 'stay', 'dinner'])
  })
})
describe('day titles (Day Summary line)', () => {
  it('a Day Summary line titles the day and is not a row', () => {
    const lines = [
      line('Accommodation', { day: 1, whereToGoName: 'Rome' }),
      line('Day Summary', { day: 1, title: 'Arrive in Rome' }),
    ]
    expect(buildRows(lines.filter((l) => l.day === 1), { glutenFree: false }).map((row) => row.recordTypeName)).toEqual(['Accommodation'])
    const day = buildOutline(lines, null, { glutenFree: false }).flatMap((group) => group.days)[0]
    expect(day).toMatchObject({ title: 'Arrive in Rome', customTitle: 'Arrive in Rome', lineCount: 1 })
  })

  it('without one, the day keeps its automatic title', () => {
    const day = buildOutline([line('Excursion', { day: 1 })], null, { glutenFree: false }).flatMap((group) => group.days)[0]
    expect(day.customTitle).toBeNull()
    expect(day.titleLineId).toBeNull()
  })
})

describe('weekdayDate', () => {
  it('adds the weekday, short for the outline and long for the header', async () => {
    const { weekdayDate } = await import('./day-view')
    expect(weekdayDate('2027-03-11', 'en')).toBe('Thu 11 Mar')
    expect(weekdayDate('2027-03-11', 'en', 'long')).toBe('Thursday 11 March')
    expect(weekdayDate('2027-03-11', 'it')).toMatch(/^gio/)
  })
})

describe('clientTextLine', () => {
  it('is the pick the itinerary shows: lowest Order, then oldest', async () => {
    const { clientTextLine } = await import('./day-view')
    expect(clientTextLine([{ id: 'a2', order: 81 }, { id: 'a1', order: 80 }])?.id).toBe('a1')
    expect(clientTextLine([{ id: 'b', order: null }, { id: 'a', order: null }])?.id).toBe('a')
    expect(clientTextLine([])).toBeNull()
  })
})

describe('newLineTitle', () => {
  it('names a new stay or tour by its city, and leaves transfers and trains untitled', async () => {
    const { newLineTitle } = await import('./day-view')
    expect(newLineTitle('stay', 'Rome')).toBe('Hotel in Rome')
    expect(newLineTitle('tour', 'Venice')).toBe('Private tour in Venice')
    expect(newLineTitle('stay', null)).toBe('Hotel')
    expect(newLineTitle('car', 'Rome')).toBeNull()
    expect(newLineTitle('rail', 'Rome')).toBeNull()
  })
})
