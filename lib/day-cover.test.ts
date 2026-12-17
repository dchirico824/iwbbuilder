import { describe, expect, it } from 'vitest'

import { handPickedCovers, mergeDayCovers, parseDayCovers, pickDayCovers, sameCovers, type CoverLine } from './day-cover'

const line = (day: number, order: number, recordTypeName: string, photoUrl: string | string[] | null, over: Partial<CoverLine> = {}): CoverLine => ({ day, order, recordTypeName, hidden: false, alternative: false, photoUrls: photoUrl === null ? [] : Array.isArray(photoUrl) ? photoUrl : [photoUrl], ...over })

describe('day cover photos (Peter, Dec 17 2026)', () => {
  it('prefers a tour, then an activity, then the hotel, then meals, and transport last', () => {
    const covers = pickDayCovers([
      line(2, 1, 'Day Summary', null),
      line(2, 2, 'Private Speed Boat Transfer', 'https://x/taxi'),
      line(2, 3, 'Accommodation', 'https://x/hotel'),
      line(2, 4, 'City Info', 'https://x/venice-guide'),
      line(3, 1, 'Aperitivo Time', 'https://x/spritz'),
      line(3, 2, 'Excursion', 'https://x/canal-tour'),
      line(3, 3, 'Excursion', 'https://x/second-tour'),
      line(4, 1, 'Check Out', 'https://x/checkout'),
      line(4, 2, 'Rail', 'https://x/train'),
      line(1, 1, 'Int Flight', 'https://x/plane'),
    ])
    expect(covers).toEqual({ day_1: 'https://x/plane', day_2: 'https://x/venice-guide', day_3: 'https://x/canal-tour', day_4: 'https://x/checkout' })
  })

  it('ignores hidden lines, alternatives and photos with no public link', () => {
    expect(
      pickDayCovers([
        line(5, 1, 'Excursion', 'https://x/hidden', { hidden: true }),
        line(5, 2, 'Excursion', 'https://x/option-2', { alternative: true }),
        line(5, 3, 'Excursion', null),
        line(5, 4, 'Accommodation', 'https://x/hotel'),
      ]),
    ).toEqual({ day_5: 'https://x/hotel' })
  })

  it('reads Journey’s JSON, blank or "{}", with or without spaces', () => {
    expect(parseDayCovers('{}')).toEqual({})
    expect(parseDayCovers(null)).toEqual({})
    expect(parseDayCovers('{"day_1": "https://a", "day_3":"https://b", "x": 1}')).toEqual({ day_1: 'https://a', day_3: 'https://b' })
    expect(parseDayCovers('not json')).toEqual({})
  })

  it('keeps hand-picked days and follows the rule for line photos', () => {
    const stored = { day_1: 'https://x/hand-picked-colosseum', day_2: 'https://x/taxi?a=1&amp;b=2' }
    const picks = { day_1: 'https://x/plane', day_2: 'https://x/venice-guide', day_3: 'https://x/canal-tour' }
    const merged = mergeDayCovers(stored, picks, ['https://x/taxi?a=1&b=2', 'https://x/venice-guide', 'https://x/canal-tour', 'https://x/plane'])
    expect(merged).toEqual({ day_1: 'https://x/hand-picked-colosseum', day_2: 'https://x/venice-guide', day_3: 'https://x/canal-tour' })
    expect(sameCovers(merged, { ...merged })).toBe(true)
    expect(sameCovers({ day_2: 'https://x/a?b=1&amp;c=2' }, { day_2: 'https://x/a?b=1&c=2' })).toBe(true)
  })

  it('never repeats a photo: the line’s next photo, then the next item, and hand-picked ones count as used', () => {
    const covers = pickDayCovers(
      [
        line(2, 1, 'Accommodation', 'https://x/hotel'),
        line(3, 1, 'Lunch Options', ['https://x/table', 'https://x/pasta']),
        line(4, 1, 'Lunch Options', ['https://x/table', 'https://x/pasta']),
        line(4, 2, 'Aperitivo Time', 'https://x/spritz'),
        line(5, 1, 'Accommodation', 'https://x/hotel'),
        line(6, 1, 'Excursion', 'https://x/colosseum'),
      ],
      handPickedCovers({ day_6: 'https://x/hand' }, ['https://x/hotel']),
    )
    expect(covers).toEqual({ day_2: 'https://x/hotel', day_3: 'https://x/table', day_4: 'https://x/pasta', day_5: 'https://x/hotel' })
  })
})
