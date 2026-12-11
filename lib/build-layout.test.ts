import { describe, expect, it } from 'vitest'

import {
  blankStays,
  cityStartDays,
  defaultPlan,
  deriveSegments,
  groupOptions,
  layoutTrip,
  mapStayDay,
  placeLine,
  totalDays,
  type LayoutLine,
  type PlanCity,
} from './build-layout'

let seq = 0
function line(day: number | null, city: string | null, type = 'Recommendation', extra: Partial<LayoutLine> = {}): LayoutLine {
  seq += 1
  return {
    id: `a0X${String(seq).padStart(15, '0')}`,
    day,
    order: seq,
    recordTypeName: type,
    whereToGoId: city,
    whereToGoName: city,
    nights: null,
    fromDate: null,
    toDate: null,
    choiceId: null,
    optionNumber: 1,
    ...extra,
  }
}

/** The shape of "Rome Amalfi Template": day 1 trip-level, Rome 3 nights from day 2, Sorrento 4 from day 5. */
function romeAmalfi(): LayoutLine[] {
  seq = 0
  return [
    line(1, null, 'Int Flight', { fromDate: '2043-09-30', toDate: '2043-10-01' }),
    line(1, 'Rome'),
    line(1, 'Sorrento'),
    line(1, 'Capri'),
    line(2, 'Rome', 'Private Road Transfer'),
    line(2, 'Rome', 'Accommodation', { nights: 3, fromDate: '2043-10-01', toDate: '2043-10-04' }),
    line(2, 'Rome', 'Lunch Options'),
    line(3, 'Rome', 'Excursion'),
    line(4, 'Rome', 'Excursion'),
    line(5, 'Rome', 'Check Out'),
    line(5, 'Rome', 'Rail'),
    line(5, 'Sorrento', 'Private Road Transfer'),
    line(5, 'Sorrento', 'Accommodation', { nights: 4, fromDate: '2043-10-04', toDate: '2043-10-08' }),
    line(6, 'Capri', 'City Info'), // day trip from Sorrento
    line(7, 'Positano', 'City Info'),
    line(8, 'Sorrento', 'Excursion'),
    line(9, 'Sorrento', 'Check Out'),
    line(9, 'Naples', 'Int Flight'),
  ]
}

const days = (planned: ReturnType<typeof layoutTrip>) => planned.map((p) => [p.line.recordTypeName, p.line.whereToGoId, p.day])

describe('deriveSegments', () => {
  it('finds the stays from Accommodation lines, in day order', () => {
    expect(deriveSegments(romeAmalfi())).toEqual([
      { whereToGoId: 'Rome', whereToGoName: 'Rome', startDay: 2, nights: 3 },
      { whereToGoId: 'Sorrento', whereToGoName: 'Sorrento', startDay: 5, nights: 4 },
    ])
  })

  it('counts alternative hotels for the same stay once', () => {
    const lines = romeAmalfi()
    lines.push(line(2, 'Rome', 'Accommodation', { nights: 3, choiceId: 'c1', optionNumber: 2 }))
    expect(deriveSegments(lines)).toHaveLength(2)
  })
})

describe('placeLine', () => {
  const lines = romeAmalfi()
  const segments = deriveSegments(lines)
  const find = (type: string, city: string | null, day: number) =>
    lines.find((l) => l.recordTypeName === type && l.whereToGoId === city && l.day === day)!

  it('keeps days before the first stay as trip-level', () => {
    expect(placeLine(find('Int Flight', null, 1), segments)).toEqual({ kind: 'pre', day: 1 })
  })

  it('puts the check-out and train on the city being left', () => {
    expect(placeLine(find('Check Out', 'Rome', 5), segments)).toEqual({ kind: 'segment', segment: 0, rel: 3 })
    expect(placeLine(find('Rail', 'Rome', 5), segments)).toEqual({ kind: 'segment', segment: 0, rel: 3 })
  })

  it('puts the arrival lines and day trips on the new stay', () => {
    expect(placeLine(find('Private Road Transfer', 'Sorrento', 5), segments)).toEqual({ kind: 'segment', segment: 1, rel: 0 })
    expect(placeLine(find('City Info', 'Capri', 6), segments)).toEqual({ kind: 'segment', segment: 1, rel: 1 })
  })
})

describe('mapStayDay', () => {
  it('keeps arrival and departure, trims middle days from the end', () => {
    // 4-night stay cut to 2: arrival 0, day 1 kept, days 2-3 dropped, departure 4 -> 2
    expect([0, 1, 2, 3, 4].map((rel) => mapStayDay(rel, 4, 2))).toEqual([0, 1, null, null, 2])
  })

  it('adds empty days before departure when nights grow', () => {
    expect([0, 1, 2, 3].map((rel) => mapStayDay(rel, 3, 5))).toEqual([0, 1, 2, 5])
  })

  it('a one-night stay keeps only arrival and departure', () => {
    expect([0, 1, 2, 3].map((rel) => mapStayDay(rel, 3, 1))).toEqual([0, null, null, 1])
  })
})

describe('layoutTrip', () => {
  it('reproduces the template when the plan is unchanged', () => {
    const lines = romeAmalfi()
    const planned = layoutTrip(lines, defaultPlan(deriveSegments(lines)), null)
    expect(planned).toHaveLength(lines.length)
    for (const item of planned) expect(item.day).toBe(item.line.day)
  })

  it('reorders cities, carrying each city’s check-out to the next arrival day', () => {
    const lines = romeAmalfi()
    const [rome, sorrento] = defaultPlan(deriveSegments(lines))
    const planned = layoutTrip(lines, [sorrento, rome], null)
    // Sorrento now days 2-6 (4 nights), Rome arrives day 6
    expect(cityStartDays(deriveSegments(lines), [sorrento, rome])).toEqual([2, 6])
    const sorrentoCheckOut = planned.find((p) => p.line.recordTypeName === 'Check Out' && p.line.whereToGoId === 'Sorrento')!
    const romeArrival = planned.find((p) => p.line.recordTypeName === 'Accommodation' && p.line.whereToGoId === 'Rome')!
    expect(sorrentoCheckOut.day).toBe(6)
    expect(romeArrival.day).toBe(6)
    expect(planned.find((p) => p.line.recordTypeName === 'Check Out' && p.line.whereToGoId === 'Rome')!.day).toBe(9)
  })

  it('removing a city drops its days and its trip-level recommendations', () => {
    const lines = romeAmalfi()
    const [, sorrento] = defaultPlan(deriveSegments(lines))
    const planned = layoutTrip(lines, [sorrento], null)
    expect(planned.some((p) => p.line.whereToGoId === 'Rome')).toBe(false)
    expect(planned.find((p) => p.line.recordTypeName === 'Accommodation')!.day).toBe(2)
    // Capri recommendations on day 1 are not a stay of their own, so they stay
    expect(planned.some((p) => p.line.whereToGoId === 'Capri' && p.day === 1)).toBe(true)
  })

  it('a swapped-in city gets empty days', () => {
    const lines = romeAmalfi()
    const [rome, sorrento] = defaultPlan(deriveSegments(lines))
    const florence: PlanCity = { segment: null, whereToGoId: 'Florence', whereToGoName: 'Florence', nights: 2 }
    const planned = layoutTrip(lines, [rome, florence, sorrento], null)
    expect(planned.some((p) => p.line.whereToGoId === 'Florence')).toBe(false)
    expect(planned.find((p) => p.line.recordTypeName === 'Check Out' && p.line.whereToGoId === 'Rome')!.day).toBe(5)
    expect(planned.find((p) => p.line.recordTypeName === 'Accommodation' && p.line.whereToGoId === 'Sorrento')!.day).toBe(7)
    expect(totalDays(deriveSegments(lines), [rome, florence, sorrento])).toBe(11)
  })

  it('sets dates from the departure date, and the stay length from the chosen nights', () => {
    const lines = romeAmalfi()
    const [rome, sorrento] = defaultPlan(deriveSegments(lines))
    const planned = layoutTrip(lines, [{ ...rome, nights: 2 }, sorrento], '2027-10-01')
    const flight = planned.find((p) => p.line.recordTypeName === 'Int Flight' && p.day === 1)!
    expect([flight.fromDate, flight.toDate]).toEqual(['2027-10-01', '2027-10-02']) // overnight kept
    const hotel = planned.find((p) => p.line.recordTypeName === 'Accommodation' && p.line.whereToGoId === 'Rome')!
    expect([hotel.day, hotel.fromDate, hotel.toDate]).toEqual([2, '2027-10-02', '2027-10-04'])
    // Rome cut to 2 nights: day 4's excursion is trimmed, check-out moves to day 4
    expect(planned.filter((p) => p.line.recordTypeName === 'Excursion' && p.line.whereToGoId === 'Rome')).toHaveLength(1)
    expect(planned.find((p) => p.line.recordTypeName === 'Check Out' && p.line.whereToGoId === 'Rome')!.day).toBe(4)
  })

  it('orders by new day, then the template order', () => {
    const lines = romeAmalfi()
    const planned = layoutTrip(lines, defaultPlan(deriveSegments(lines)), null)
    expect(days(planned).slice(0, 5)).toEqual([
      ['Int Flight', null, 1],
      ['Recommendation', 'Rome', 1],
      ['Recommendation', 'Sorrento', 1],
      ['Recommendation', 'Capri', 1],
      ['Private Road Transfer', 'Rome', 2],
    ])
  })
})

describe('groupOptions', () => {
  it('creates the oldest line of a choice group first, alternatives by option number', () => {
    seq = 0
    const a = line(2, 'Rome', 'Accommodation', { id: 'a0X000000000000003', choiceId: 'c1', optionNumber: 2 })
    const b = line(2, 'Rome', 'Accommodation', { id: 'a0X000000000000001', choiceId: 'c1', optionNumber: 3 })
    const c = line(2, 'Rome', 'Accommodation', { id: 'a0X000000000000002', choiceId: 'c1', optionNumber: 1 })
    const single = line(2, 'Rome', 'Lunch Options')
    const planned = [a, b, c, single].map((l) => ({ line: l, day: 2, fromDate: null, toDate: null }))
    const { singles, groups } = groupOptions(planned)
    expect(singles.map((s) => s.line.id)).toEqual([single.id])
    expect(groups[0].included.line.id).toBe('a0X000000000000001')
    expect(groups[0].alternatives.map((s) => s.line.id)).toEqual(['a0X000000000000002', 'a0X000000000000003'])
  })
})

describe('blankStays (start without a template)', () => {
  it('lays the cities back to back from day 1, with dates from the departure', () => {
    const plan = [
      { segment: null, whereToGoId: 'ROME', whereToGoName: 'Rome', nights: 3 },
      { segment: null, whereToGoId: 'FLOR', whereToGoName: 'Florence', nights: 2 },
    ]
    expect(blankStays(plan, '2027-06-01')).toEqual([
      { whereToGoId: 'ROME', day: 1, nights: 3, fromDate: '2027-06-01', toDate: '2027-06-04' },
      { whereToGoId: 'FLOR', day: 4, nights: 2, fromDate: '2027-06-04', toDate: '2027-06-06' },
    ])
    expect(blankStays(plan, null)[1]).toMatchObject({ day: 4, fromDate: null, toDate: null })
  })
})
