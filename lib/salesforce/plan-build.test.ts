import { describe, expect, it } from 'vitest'

import { resolveIds } from './plan-build'

const known = {
  activities: new Set(['a02000000000TOURAA']),
  suppliers: new Set(['a23QH000005rVl2YAE', 'a23000000000HOTELA']),
}

describe('resolveIds (Derek, Dec 18 2026: build refused a supplier id as What to do)', () => {
  it('moves a supplier given as a city line’s library item to its supplier, never its What to do', () => {
    expect(resolveIds({ kind: 'city_info', libraryId: 'a23QH000005rVl2YAE', supplierId: null }, known)).toEqual({ libraryId: null, supplierId: 'a23QH000005rVl2YAE' })
    expect(resolveIds({ kind: 'tour', libraryId: 'a23QH000005rVl2YAE', supplierId: null }, known)).toEqual({ libraryId: null, supplierId: 'a23QH000005rVl2YAE' })
  })

  it('keeps a tour’s activity and its supplier', () => {
    expect(resolveIds({ kind: 'tour', libraryId: 'a02000000000TOURAA', supplierId: 'a23000000000HOTELA' }, known)).toEqual({ libraryId: 'a02000000000TOURAA', supplierId: 'a23000000000HOTELA' })
  })

  it('keeps a hotel’s supplier as its library item, and drops an activity there', () => {
    expect(resolveIds({ kind: 'hotel', libraryId: 'a23000000000HOTELA', supplierId: 'a23000000000HOTELA' }, known)).toEqual({ libraryId: 'a23000000000HOTELA', supplierId: 'a23000000000HOTELA' })
    expect(resolveIds({ kind: 'hotel', libraryId: 'a02000000000TOURAA', supplierId: null }, known)).toEqual({ libraryId: null, supplierId: null })
  })

  it('drops ids Salesforce does not know, and an activity given as a supplier', () => {
    expect(resolveIds({ kind: 'tour', libraryId: 'a02000000000GONEAA', supplierId: 'a02000000000TOURAA' }, known)).toEqual({ libraryId: null, supplierId: null })
  })
})
