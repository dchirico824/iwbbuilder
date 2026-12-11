import { describe, expect, it } from 'vitest'

import { rankByIwbPicks, type LibraryPlace } from './salesforce/day-lines'

const place = (id: string, name: string): LibraryPlace => ({
  id,
  name,
  detail: null,
  rating: null,
  tags: [],
  field: 'activity',
  supplierId: null,
})

describe('IWB picks first', () => {
  it('puts IWB picks first in IWB order, then the rest A-Z, matching 15- and 18-character ids', () => {
    const ranked = rankByIwbPicks(
      [place('a02000000000003AAA', 'Zeta'), place('a02000000000001AAA', 'Alfa'), place('a02000000000002AAA', 'Beta'), place('a02000000000004AAA', 'Gamma')],
      new Map([
        ['a02000000000002', 1],
        ['a02000000000003', 2],
        ['name:gamma', 3],
      ]),
    )
    expect(ranked.map((p) => [p.name, p.iwbPick])).toEqual([
      ['Beta', 1],
      ['Zeta', 2],
      ['Gamma', 3],
      ['Alfa', null],
    ])
  })
})