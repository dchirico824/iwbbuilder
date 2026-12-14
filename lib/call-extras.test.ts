import { describe, expect, it } from 'vitest'

import { blankStays, type PlanCity } from './build-layout'
import { extrasForPlan, matchLibraryName, planExtraLines } from './call-extras'

const library = [
  { id: '1', name: 'Vatican Museums & Sistine Chapel Tour', iwbPick: null },
  { id: '2', name: 'Vatican Museums Early Entry', iwbPick: 2 },
  { id: '3', name: 'Colosseum Underground Tour', iwbPick: null },
  { id: '4', name: 'Pasta Making Class', iwbPick: null },
]

describe('matchLibraryName', () => {
  it('needs every meaningful word, and prefers IWB picks, then the closest name', () => {
    expect(matchLibraryName('Vatican tour', library)?.id).toBe('2')
    expect(matchLibraryName('Vatican Museums & Sistine Chapel', library)?.id).toBe('1')
    expect(matchLibraryName('the colosseum underground', library)?.id).toBe('3')
    expect(matchLibraryName('pasta classes', library)?.id).toBe('4')
  })
  it('does not guess', () => {
    expect(matchLibraryName('cooking class', library)).toBeNull()
    expect(matchLibraryName('private tour', library)).toBeNull()
    expect(matchLibraryName('Hotel de Russie', [{ id: 'h', name: 'Hotel Artemide' }])).toBeNull()
    expect(matchLibraryName('Hotel de Russie', [{ id: 'h', name: 'Hotel de Russie' }])?.id).toBe('h')
  })
})

describe('planExtraLines', () => {
  const plan: PlanCity[] = [
    { segment: null, whereToGoId: 'R', whereToGoName: 'Rome', nights: 3 },
    { segment: null, whereToGoId: 'S', whereToGoName: 'Siena', nights: 1 },
    { segment: null, whereToGoId: 'F', whereToGoName: 'Florence', nights: 2 },
  ]
  const stays = blankStays(plan, '2027-05-10')

  it('puts tours on full days, one-night tours on arrival, and travel on arrival days', () => {
    const lines = planExtraLines(plan, stays, [
      { whereToGoId: 'R', hotel: null, experiences: ['A', 'B', 'C'], arriveBy: 'flight' },
      { whereToGoId: 'S', hotel: null, experiences: ['D'], arriveBy: 'car' },
      { whereToGoId: 'F', hotel: null, experiences: [], arriveBy: 'flight' },
    ])
    expect(lines.map((l) => [l.kind, l.day, l.title])).toEqual([
      ['tour', 2, 'A'],
      ['tour', 3, 'B'],
      ['tour', 2, 'C'],
      ['car', 4, 'Private transfer from Rome to Siena'],
      ['tour', 4, 'D'],
    ])
    expect(lines[0].date).toBe('2027-05-11')
  })

  it('follows each city when the builder reorders the plan', () => {
    const extras = [
      { whereToGoId: 'R', hotel: 'X', experiences: [], arriveBy: 'unknown' as const },
      { whereToGoId: 'F', hotel: 'Y', experiences: [], arriveBy: 'train' as const },
    ]
    expect(extrasForPlan([plan[2], plan[0]], extras).map((e) => e?.hotel)).toEqual(['Y', 'X'])
    expect(extrasForPlan([plan[1]], extras)).toEqual([null])
  })
})

describe('transfer legs remember the city they leave', () => {
  it('sets fromWhereToGoId', () => {
    const plan: PlanCity[] = [
      { segment: null, whereToGoId: 'R', whereToGoName: 'Rome', nights: 2 },
      { segment: null, whereToGoId: 'F', whereToGoName: 'Florence', nights: 2 },
    ]
    const [leg] = planExtraLines(plan, blankStays(plan, '2027-05-10'), [
      { whereToGoId: 'F', hotel: null, experiences: [], arriveBy: 'car' },
    ])
    expect(leg).toMatchObject({ kind: 'car', whereToGoId: 'F', fromWhereToGoId: 'R', title: 'Private transfer from Rome to Florence' })
  })
})
