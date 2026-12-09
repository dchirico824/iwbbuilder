import { describe, expect, it } from 'vitest'

import { dedupeByName, type LibraryPlace } from './day-lines'

const place = (id: string, name: string): LibraryPlace => ({
  id,
  name,
  detail: null,
  rating: null,
  tags: [],
  field: 'activity',
  supplierId: null,
})

describe('dedupeByName', () => {
  it('keeps one record per name (the oldest), in list order', () => {
    const places = [place('a02E', 'Adelaide Ristorante & Salotto'), place('a02B', 'Alfredo e Ada'), place('a02D', 'adelaide ristorante & salotto')]
    expect(dedupeByName(places).map((p) => p.id)).toEqual(['a02B', 'a02D'])
  })
})
