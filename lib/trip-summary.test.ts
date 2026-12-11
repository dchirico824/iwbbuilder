import { describe, expect, it } from 'vitest'

import {
  hotelNeighbourhood,
  markSummary,
  sameShape,
  sameSummary,
  SUMMARY_INTRO,
  summaryHtml,
  summaryState,
  templateFormatHtml,
  tripOverview,
  tripShape,
  unmarked,
  type SummaryLine,
} from './trip-summary'

let seq = 0
const line = (day: number, recordTypeName: string, over: Partial<SummaryLine> = {}): SummaryLine => ({
  id: `a1r${String(++seq).padStart(3, '0')}`,
  day,
  recordTypeName,
  whereToGoId: null,
  whereToGoName: null,
  nights: null,
  choiceId: null,
  title: null,
  activityName: null,
  supplierName: null,
  ...over,
})

// The shape of the Dec 10 test trip (006P100000gIMpvIAG), trimmed.
function testTrip(): SummaryLine[] {
  seq = 0
  return [
    line(1, 'Notes', { title: 'Check in for your flights' }),
    line(1, 'Int Flight'),
    line(1, 'Lunch Options', { title: 'Lunch in Rome', hideDayByDay: true }),
    line(2, 'Private Road Transfer', { title: 'Private Car Service: Fiumicino Airport → Donna Camilla Savelli Hotel' }),
    line(2, 'Accommodation', { whereToGoName: 'Rome', nights: 3, title: 'Donna Camilla Savelli Hotel (3 nights)', supplierName: 'Donna Camilla Savelli Hotel' }),
    line(2, 'Aperitivo Time', { title: 'Barnum' }),
    line(3, 'Excursion', { title: 'Private Rome Guided Driving Tour' }),
    line(3, 'Excursion', { title: 'Social Dinner in Trastevere with Michela (shared)' }),
    line(4, 'Excursion', { title: 'Private Vatican Tour' }),
    line(5, 'Rail', { title: 'Frecciarossa: Roma Termini → Firenze S.M. Novella' }),
    line(5, 'Accommodation', { whereToGoName: 'Florence', nights: 3, title: 'Glimpse Hotel (3 nights)' }),
    line(5, 'Excursion', { title: 'Private Florence Walking Tour + The David' }),
    line(7, 'Excursion', { title: "Mugello 'Live As An Italian' Cooking Class" }),
    line(8, 'Accommodation', { whereToGoName: 'Venice', nights: 3, title: 'Hotel Aquarius (3 nights)' }),
    // Day 9: a tour slot with two options — only the included (oldest) one is in the summary.
    line(9, 'Excursion', { title: "Doge&#39;s Palace Tour", choiceId: 'CH1' }),
    line(9, 'Excursion', { title: 'Private Venice Walking + Boat Tour', choiceId: 'CH1' }),
    line(11, 'Check Out', { title: 'Check Out Day' }),
    line(11, 'Private Speed Boat Transfer', { title: 'Private water taxi: hotel → Marco Polo Airport' }),
  ]
}

describe('tripOverview', () => {
  it('reads the stays, each stay’s included tours, and the first and last day', () => {
    const overview = tripOverview(testTrip(), '2027-04-20')!
    expect(overview.totalDays).toBe(11)
    expect(overview.firstDay).toEqual({ day: 1, date: '2027-04-20', what: 'Check in for your flights' })
    expect(overview.lastDay).toEqual({ day: 11, date: '2027-04-30', what: 'Private water taxi: hotel → Marco Polo Airport' })
    expect(overview.stays).toEqual([
      {
        city: 'Rome',
        nights: 3,
        startDay: 2,
        hotel: 'Donna Camilla Savelli Hotel',
        tours: ['Private Rome Guided Driving Tour', 'Social Dinner in Trastevere with Michela (shared)', 'Private Vatican Tour'],
      },
      { city: 'Florence', nights: 3, startDay: 5, hotel: 'Glimpse Hotel', tours: ['Private Florence Walking Tour + The David', "Mugello 'Live As An Italian' Cooking Class"] },
      { city: 'Venice', nights: 3, startDay: 8, hotel: 'Hotel Aquarius', tours: ["Doge's Palace Tour"] },
    ])
  })

  it('takes blank nights from the next stay, and has no dates without a departure date', () => {
    seq = 0
    const overview = tripOverview(
      [
        line(1, 'Accommodation', { whereToGoName: 'Rome', title: 'Hotel A' }),
        line(4, 'Accommodation', { whereToGoName: 'Florence', title: 'Hotel B' }),
        line(6, 'Check Out', { title: 'Check Out Day' }),
      ],
      null,
    )!
    expect(overview.stays.map((s) => [s.city, s.nights])).toEqual([
      ['Rome', 3],
      ['Florence', null],
    ])
    expect(overview.firstDay.date).toBeNull()
  })

  it('is null with nothing on a day', () => {
    expect(tripOverview([line(1, 'Lunch Options', { hideDayByDay: true })], '2027-04-20')).toBeNull()
    expect(tripOverview([], null)).toBeNull()
  })
})

describe('summaryHtml', () => {
  it('writes the overview Derek asked for, escaped', () => {
    const html = summaryHtml(tripOverview(testTrip(), '2027-04-20')!)
    expect(html).toBe(
      '<p>Your 11-day journey through Italy: 3 nights in Rome, 3 in Florence and 3 in Venice.</p>' +
        '<p><b>Day 1 · Tue, 20 April 2027</b>: Check in for your flights</p>' +
        '<p><b>3 nights in Rome</b>: Donna Camilla Savelli Hotel. Private Rome Guided Driving Tour, Social Dinner in Trastevere with Michela (shared) and Private Vatican Tour.</p>' +
        "<p><b>3 nights in Florence</b>: Glimpse Hotel. Private Florence Walking Tour + The David and Mugello 'Live As An Italian' Cooking Class.</p>" +
        "<p><b>3 nights in Venice</b>: Hotel Aquarius. Doge's Palace Tour.</p>" +
        '<p><b>Day 11 · Fri, 30 April 2027</b>: Private water taxi: hotel → Marco Polo Airport</p>',
    )
  })

  it('escapes HTML in names', () => {
    seq = 0
    const html = summaryHtml(tripOverview([line(1, 'Accommodation', { whereToGoName: 'Rome', nights: 2, title: 'A <b>bold</b> & "quoted" hotel' })], null)!)
    expect(html).toContain('A &lt;b&gt;bold&lt;/b&gt; &amp; &quot;quoted&quot; hotel')
    expect(html).not.toContain('<b>bold')
  })
})

describe('hand-edit detection', () => {
  const generic = '<p>Italy With Bella specializes exclusively in Italy…</p>'
  const ours = '<p>Your 9-day journey through Italy: 3 nights in Rome.</p>'

  it('tells empty, IWB’s default, the app’s own and a hand-edited summary apart', () => {
    expect(summaryState(null, generic)).toBe('empty')
    expect(summaryState('  ', generic)).toBe('empty')
    expect(summaryState(` ${generic}\n`, generic)).toBe('default')
    expect(summaryState(markSummary(ours), generic)).toBe('ours')
    expect(summaryState(markSummary(ours).replace('9-day', '10-day'), generic)).toBe('edited')
    expect(summaryState('<p>Derek wrote this.</p>', generic)).toBe('edited')
    expect(summaryState(ours, null)).toBe('edited')
  })

  it('compares and shows the summary without the marker', () => {
    expect(unmarked(markSummary(ours))).toBe(ours)
    expect(sameSummary(markSummary(ours), ours)).toBe(true)
    expect(sameSummary(generic, ours)).toBe(false)
  })
})

describe('template format (Peter, Dec 11 2026)', () => {
  const areas = { Rome: ['Trastevere', 'Centro Storico', 'Monti'], Florence: ['Duomo', 'Santa Croce', 'Santa Maria Novella'], Venice: ['Santa Croce', 'Dorsoduro'] }

  it('writes the intro, "Best of …", one block per stay with up to three highlights, and Throughout', () => {
    const lines = testTrip()
    const overview = tripOverview(lines, '2027-04-20')!
    const where: Record<string, string> = { Rome: 'Trastevere', Florence: 'Duomo', Venice: 'Santa Croce' }
    const html = templateFormatHtml(overview, lines, { neighbourhood: (stay) => where[stay.city] ?? null })
    expect(html.startsWith(SUMMARY_INTRO)).toBe(true)
    expect(html.slice(SUMMARY_INTRO.length)).toBe(
      '<p><br></p><p><b>Best of Rome, Florence and Venice</b></p><p>Rome &middot; Florence &middot; Venice &middot; 11 days</p>' +
        '<p><br></p><p><b>Rome &middot; 3 nights in Trastevere</b></p><ul><li>Private Rome Guided Driving Tour</li><li>Social Dinner in Trastevere with Michela</li><li>Private Vatican Tour</li></ul>' +
        "<p><br></p><p><b>Florence &middot; 3 nights by the Duomo</b></p><ul><li>Private Florence Walking Tour + The David</li><li>Mugello 'Live As An Italian' Cooking Class</li><li>A free day to explore Florence at your own pace</li></ul>" +
        "<p><br></p><p><b>Venice &middot; 3 nights in Santa Croce</b></p><ul><li>Doge's Palace Tour</li><li>A free day to explore Venice at your own pace</li><li>Private water taxi: hotel → Marco Polo Airport</li></ul>" +
        '<p><br></p><p><b>Throughout</b></p><ul><li>Hand-picked hotels, private transfers and first-night dinner reservations in every city</li><li>Our favourite lunch, aperitivo and walk-in dinner spots, day by day</li><li>Your Italy With Bella consultant on call in the app for the whole trip</li></ul>',
    )
  })

  it('says "at <hotel>" when the neighbourhood is unknown, and lists dinner reservations after tours', () => {
    seq = 0
    const lines = [
      line(1, 'Accommodation', { whereToGoName: 'Rome', nights: 2, title: 'Hotel Artemide (2 nights)' }),
      line(1, 'Dinner Reservation', { title: 'Dinner Reservation — Evo Hosteria' }),
      line(2, 'Excursion', { title: 'Colosseum Underground' }),
      line(2, 'Lunch Options', { title: 'Lunch in Monti' }),
    ]
    const html = templateFormatHtml(tripOverview(lines, null)!, lines, { neighbourhood: () => null })
    expect(html).toContain('<p><b>Rome &middot; 2 nights at Hotel Artemide</b></p><ul><li>Colosseum Underground</li><li>Dinner at Evo Hosteria</li></ul>')
    expect(html).not.toContain('Lunch in Monti')
  })

  it('finds the neighbourhood in the address first, then the hotel text', () => {
    expect(hotelNeighbourhood({ address: "Campo San Giacomo dell'Orio, Santa Croce 1624", description: null }, areas.Venice)).toBe('Santa Croce')
    expect(hotelNeighbourhood({ address: 'Via Garibaldi, 27', description: '<p>Set within a former Baroque convent in Trastevere…</p>' }, areas.Rome)).toBe('Trastevere')
    expect(hotelNeighbourhood({ address: 'Via dei Servi, 38/A', description: 'Just a few meters from the Duomo on Via dei Servi' }, areas.Florence)).toBe('Duomo')
    expect(hotelNeighbourhood({ address: 'Via Roma 1', description: 'A lovely hotel.' }, areas.Rome)).toBeNull()
  })

  it('recognises a trip that is its template unchanged (same stays, nights and tours)', () => {
    const shape = tripShape([
      line(2, 'Accommodation', { whereToGoName: 'Rome', nights: 3 }),
      line(3, 'Excursion', { activityId: 'a02TOUR00000001AAA' }),
      line(3, 'Lunch Options', { activityId: 'a02LUNCH0000001AAA' }),
    ])
    const same = tripShape([
      line(1, 'Accommodation', { whereToGoName: 'Rome', nights: 3 }),
      line(4, 'Tour', { activityId: 'a02TOUR00000001' }),
    ])
    expect(sameShape(shape, same)).toBe(true)
    expect(sameShape(shape, tripShape([line(1, 'Accommodation', { whereToGoName: 'Rome', nights: 4 }), line(4, 'Tour', { activityId: 'a02TOUR00000001' })]))).toBe(false)
    expect(sameShape(shape, tripShape([line(1, 'Accommodation', { whereToGoName: 'Rome', nights: 3 })]))).toBe(false)
  })
})
