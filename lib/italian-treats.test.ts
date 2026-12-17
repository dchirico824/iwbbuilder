import { describe, expect, it } from 'vitest'

import { TREATS, treatAt } from './italian-treats'

describe('treatAt (Peter, Dec 17 2026)', () => {
  it('changes every 7 seconds and cycles through all the treats', () => {
    const start = 1_000_000_000_000
    const seen = [0, 7000, 14000, 21000].map((ms) => treatAt(start, ms))
    expect(new Set(seen).size).toBe(TREATS.length)
    expect(treatAt(start, 6999)).toBe(seen[0])
    expect(treatAt(start, 28000)).toBe(seen[0])
  })
})
