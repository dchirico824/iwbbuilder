import { describe, expect, it } from 'vitest'

import {
  editedAfterCreation,
  hasRichFormatting,
  inTripRefresh,
  libraryKey,
  libraryRowToUpdate,
  libraryTextFor,
  pickTexts,
  planRefresh,
  withLibraryTexts,
  type LibraryTextRow,
  type RefreshLine,
} from './itinerary-text'

const row = (over: Partial<LibraryTextRow>): LibraryTextRow => ({
  supplierId: null,
  activityId: null,
  transferOptionId: null,
  status: 'Approved',
  language: null,
  variant: false,
  message: 'text',
  lastModified: '2026-12-01T00:00:00.000+0000',
  ...over,
})

// Donna Camilla Savelli Hotel (a23QH000005vUGDYA2) and its Itinerary Text a10QH000037Y4urYAC.
const HOTEL = 'a23QH000005vUGDYA2'
const HOTEL_TEXT = '<p>Set within a former Baroque convent…</p><p><a href="https://www.vretreats.com/">Explore the property</a></p>'

describe('libraryKey', () => {
  it('a stay uses its supplier, even with an activity on the line', () => {
    expect(libraryKey({ recordTypeName: 'Accommodation', supplierId: HOTEL, activityId: 'a02X' })).toEqual({ field: 'supplier', id: HOTEL })
    expect(libraryKey({ recordTypeName: 'Accommodation', supplierId: null, activityId: 'a02X' })).toBeNull()
  })

  it('other lines: transfer option, then activity, then supplier', () => {
    expect(libraryKey({ recordTypeName: 'Private Road Transfer', supplierId: 'S', activityId: 'A', transferOptionId: 'T' })).toEqual({ field: 'transfer', id: 'T' })
    expect(libraryKey({ recordTypeName: 'Excursion', supplierId: 'S', activityId: 'A' })).toEqual({ field: 'activity', id: 'A' })
    expect(libraryKey({ recordTypeName: 'Rail', supplierId: 'S', activityId: null })).toEqual({ field: 'supplier', id: 'S' })
    expect(libraryKey({ recordTypeName: 'Notes', supplierId: null, activityId: null })).toBeNull()
  })
})

describe('pickTexts', () => {
  it('keeps Approved, English-or-blank, non-variant texts with a message', () => {
    const texts = pickTexts([
      row({ supplierId: HOTEL, message: HOTEL_TEXT }),
      row({ activityId: 'A1', status: 'Submitted' }),
      row({ activityId: 'A2', language: 'French' }),
      row({ activityId: 'A3', variant: true }),
      row({ activityId: 'A4', message: '   ' }),
      row({ transferOptionId: 'T1', message: 'Car' }),
    ])
    expect([...texts.keys()]).toEqual([`supplier:${HOTEL.slice(0, 15)}`, 'transfer:T1'])
  })

  it('prefers the text with no language, then the newest', () => {
    const texts = pickTexts([
      row({ activityId: 'A', language: 'English', message: 'english', lastModified: '2026-12-09' }),
      row({ activityId: 'A', message: 'old', lastModified: '2026-01-01' }),
      row({ activityId: 'A', message: 'new', lastModified: '2026-06-01' }),
    ])
    expect(libraryTextFor({ recordTypeName: 'Excursion', supplierId: null, activityId: 'A' }, texts)).toBe('new')
  })

  it('matches 15- and 18-character ids', () => {
    const texts = pickTexts([row({ supplierId: HOTEL, message: HOTEL_TEXT })])
    expect(libraryTextFor({ recordTypeName: 'Accommodation', supplierId: HOTEL.slice(0, 15), activityId: null }, texts)).toBe(HOTEL_TEXT)
  })

  it('falls back to the supplier when the activity has no text', () => {
    const texts = pickTexts([row({ supplierId: 'GUIDE', message: 'guide text' })])
    expect(libraryTextFor({ recordTypeName: 'Excursion', supplierId: 'GUIDE', activityId: 'TOUR' }, texts)).toBe('guide text')
  })
})

describe('inTripRefresh', () => {
  it('is stays, tours and city lines: trains, transfers and meal slots keep their trip-specific text', () => {
    expect(['Accommodation', 'Excursion', 'Tour', 'City Info', 'Free Time', 'Notes'].map((name) => inTripRefresh({ recordTypeName: name, supplierId: null, activityId: null }))).toEqual([true, true, true, true, true, true])
    expect(['Rail', 'Private Road Transfer', 'Lunch Options', 'Aperitivo Time'].some((name) => inTripRefresh({ recordTypeName: name, supplierId: null, activityId: null }))).toBe(false)
  })
})

describe('editedAfterCreation', () => {
  const created = '2026-12-10T21:49:05.000+0000'
  it('ignores a change in the same save as the insert (Sugati fills the text then)', () => {
    expect(editedAfterCreation(created, ['2026-12-10T21:49:05.000+0000', '2026-12-10T21:49:50.000+0000'])).toBe(false)
  })
  it('counts a later change as an edit', () => {
    expect(editedAfterCreation(created, ['2026-12-10T22:52:49.000+0000'])).toBe(true)
    expect(editedAfterCreation(created, [])).toBe(false)
  })
})

describe('planRefresh', () => {
  const texts = pickTexts([row({ supplierId: 'H1', message: HOTEL_TEXT }), row({ supplierId: 'H2', message: 'Hotel two' })])
  const line = (id: string, supplierId: string | null, description: string | null): RefreshLine => ({
    id,
    recordTypeName: 'Accommodation',
    supplierId,
    activityId: null,
    description,
  })

  it('changes unedited lines, keeps edited ones, counts the rest', () => {
    const plan = planRefresh(
      [line('L1', 'H1', 'old template text'), line('L2', 'H2', 'edited by Derek'), line('L3', 'H2', ' Hotel   two '), line('L4', 'NONE', 'x'), line('L5', 'H1', null)],
      texts,
      new Set(['L2']),
    )
    expect(plan).toEqual({
      changes: [
        { lineId: 'L1', description: HOTEL_TEXT },
        { lineId: 'L5', description: HOTEL_TEXT },
      ],
      kept: ['L2'],
      noText: 1,
      unchanged: 1,
    })
  })

  it('keeps every line with text when the history could not be read, unless told to overwrite', () => {
    const lines = [line('L1', 'H1', 'old'), line('L2', 'H1', '')]
    expect(planRefresh(lines, texts, null)).toMatchObject({ changes: [{ lineId: 'L2' }], kept: ['L1'] })
    expect(planRefresh(lines, texts, null, { overwriteEdited: true }).changes.map((c) => c.lineId)).toEqual(['L1', 'L2'])
  })
})

describe('withLibraryTexts (Start step)', () => {
  it("replaces hotel and city line template text with the library text and leaves trains alone", () => {
    const texts = pickTexts([
      row({ supplierId: HOTEL, message: HOTEL_TEXT }),
      row({ supplierId: 'TRENITALIA', message: 'generic rail' }),
      row({ activityId: 'TRASTEVERE', message: 'Colourful, bohemian Trastevere…' }),
    ])
    const lines = withLibraryTexts(
      [
        { recordTypeName: 'City Info', supplierId: null, activityId: 'TRASTEVERE', itineraryDescription: 'Trastevere… For an aperitivo…' },
        { recordTypeName: 'Accommodation', supplierId: HOTEL, activityId: null, itineraryDescription: 'Set in a beautifully restored…' },
        { recordTypeName: 'Accommodation', supplierId: 'NO_TEXT', activityId: null, itineraryDescription: 'keep me' },
        { recordTypeName: 'Rail', supplierId: 'TRENITALIA', activityId: null, itineraryDescription: 'Frecciarossa: Roma Termini → Firenze' },
      ],
      texts,
    )
    expect(lines.map((l) => l.itineraryDescription)).toEqual(['Colourful, bohemian Trastevere…', HOTEL_TEXT, 'keep me', 'Frecciarossa: Roma Termini → Firenze'])
  })
})

describe('libraryRowToUpdate ("update the library too")', () => {
  it('updates the row Build reads: no-language first, then newest', () => {
    const rows = [
      row({ id: 'IT-en', activityId: 'A', language: 'English', lastModified: '2026-12-09' }),
      row({ id: 'IT-old', activityId: 'A', lastModified: '2026-01-01' }),
      row({ id: 'IT-new', activityId: 'A', lastModified: '2026-06-01' }),
      row({ id: 'IT-variant', activityId: 'A', variant: true, lastModified: '2026-12-10' }),
    ]
    expect(libraryRowToUpdate({ field: 'activity', id: 'A' }, rows)?.id).toBe('IT-new')
  })

  it('never picks a fallback place: a tour with no text of its own gets a new row', () => {
    const rows = [row({ id: 'IT-operator', supplierId: 'OPERATOR' })]
    const key = libraryKey({ recordTypeName: 'Excursion', supplierId: 'OPERATOR', activityId: 'TOUR' })!
    expect(key).toEqual({ field: 'activity', id: 'TOUR' })
    expect(libraryRowToUpdate(key, rows)).toBeNull()
  })

  it('matches 15- and 18-character ids', () => {
    const rows = [row({ id: 'IT-1', supplierId: HOTEL })]
    expect(libraryRowToUpdate({ field: 'supplier', id: HOTEL.slice(0, 15) }, rows)?.id).toBe('IT-1')
  })
})

describe('hasRichFormatting', () => {
  it('spots links and bold that the plain-text box drops', () => {
    expect(hasRichFormatting(HOTEL_TEXT)).toBe(true)
    expect(hasRichFormatting('<p><strong>Highlights</strong></p>')).toBe(true)
    expect(hasRichFormatting('<p>Plain</p><p>Two<br>lines</p>')).toBe(false)
    expect(hasRichFormatting(null)).toBe(false)
  })
})
