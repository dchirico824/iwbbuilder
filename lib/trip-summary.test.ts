import { describe, expect, it } from 'vitest'

import { journeyOutline, markSummary, outlineHtml, sameSummary, summaryHtml, summaryState, tripOverview, unmarked, type SummaryLine } from './trip-summary'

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

describe('journeyOutline (day-by-day summary, Dec 11 2026)', () => {
  it('writes one short entry per day: heading with date and title, then what is booked', () => {
    const html = outlineHtml(journeyOutline(testTrip(), '2027-04-20')!)
    expect(html.split('</p>')).toEqual([
      '<p>Your 11-day journey through Italy: 3 nights in Rome, 3 in Florence and 3 in Venice.',
      '<p><strong>Day 1 · Tue 20 Apr — Depart for Italy</strong><br>International flight to Rome.',
      '<p><strong>Day 2 · Wed 21 Apr — Arrive in Rome</strong><br>Private Car Service: Fiumicino Airport → Donna Camilla Savelli Hotel; check in to Donna Camilla Savelli Hotel.',
      '<p><strong>Day 3 · Thu 22 Apr — Rome</strong><br>Private Rome Guided Driving Tour; Social Dinner in Trastevere with Michela (shared).',
      '<p><strong>Day 4 · Fri 23 Apr — Rome</strong><br>Private Vatican Tour.',
      '<p><strong>Day 5 · Sat 24 Apr — Rome to Florence</strong><br>Frecciarossa: Roma Termini → Firenze S.M. Novella; check in to Glimpse Hotel; Private Florence Walking Tour + The David.',
      '<p><strong>Day 6 · Sun 25 Apr — Free day in Florence</strong><br>Time to explore Florence at your own pace.',
      "<p><strong>Day 7 · Mon 26 Apr — Florence</strong><br>Mugello 'Live As An Italian' Cooking Class.",
      '<p><strong>Day 8 · Tue 27 Apr — Florence to Venice</strong><br>Check in to Hotel Aquarius.',
      // Day 9's tour slot has two options: only the included one (the oldest line).
      "<p><strong>Day 9 · Wed 28 Apr — Venice</strong><br>Doge's Palace Tour.",
      '<p><strong>Day 10 · Thu 29 Apr — Free day in Venice</strong><br>Time to explore Venice at your own pace.',
      '<p><strong>Day 11 · Fri 30 Apr — Depart from Venice</strong><br>Private water taxi: hotel → Marco Polo Airport.',
      '',
    ])
  })

  it("uses the builder's day title, dinner reservations, and stays short", () => {
    seq = 0
    const lines = [
      line(1, 'Accommodation', { whereToGoName: 'Rome', nights: 2, title: 'Hotel Artemide (2 nights)' }),
      line(1, 'Day Summary', { title: 'Benvenuti a Roma' }),
      line(1, 'Dinner Reservation', { title: 'Dinner Reservation — Evo Hosteria' }),
      line(2, 'Excursion', { title: 'A very long private tour name that goes on and on through the whole of the ancient city' }),
      line(2, 'Excursion', { title: 'Another long tour that would push the day well past twenty five words in total' }),
      line(2, 'Lunch Options', { title: 'Lunch in Trastevere' }),
      line(3, 'Check Out', { title: 'Check Out Day' }),
    ]
    const { days } = journeyOutline(lines, null)!
    expect(days[0]).toEqual({ day: 1, date: null, title: 'Benvenuti a Roma', body: 'Check in to Hotel Artemide; dinner at Evo Hosteria.' })
    expect(days[1].title).toBe('Rome')
    expect(days[1].body).toBe('A very long private tour name that goes on and on through the whole of the ancient city; and more.')
    expect(days[2]).toMatchObject({ title: 'Depart from Rome', body: '' })
    expect(outlineHtml({ overview: journeyOutline(lines, null)!.overview, days: [days[2]] })).toContain('<p><strong>Day 3 — Depart from Rome</strong></p>')
  })
})
