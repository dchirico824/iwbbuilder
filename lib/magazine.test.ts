import { describe, expect, it } from 'vitest'

import { buildMagazine, clockRange } from './magazine'
import type { PreviewLine } from './preview'

let seq = 0
function line(type: string, extra: Partial<PreviewLine> = {}): PreviewLine {
  seq += 1
  return {
    id: `a0X${String(seq).padStart(15, '0')}`,
    day: 2,
    order: seq,
    recordTypeId: '012',
    recordTypeName: type,
    whereToGoId: 'VCE',
    whereToGoName: 'Venice',
    nights: null,
    fromDate: '2027-06-17',
    toDate: '2027-06-17',
    choiceId: null,
    optionNumber: 1,
    supplierId: null,
    supplierName: null,
    activityId: null,
    activityName: null,
    activityTags: null,
    activityNeighborhood: null,
    title: null,
    description: null,
    atAGlance: null,
    hideDayByDay: false,
    bookingNote: null,
    fromTime: null,
    toTime: null,
    notes: null,
    transport: null,
    needsResearch: false,
    stage: null,
    ...extra,
  }
}

const trip = { name: 'Pierce - Italy', departureDate: '2027-06-16', returnDate: '2027-06-27', nights: 10, pax: 4 }

describe('clockRange', () => {
  it('reads times the way the client does', () => {
    expect(clockRange('09:15')).toBe('9:15 am')
    expect(clockRange('15:00–16:30')).toBe('3:00–4:30 pm')
    expect(clockRange('11:30–12:15')).toBe('11:30 am–12:15 pm')
    expect(clockRange(null)).toBeNull()
  })
})

describe('buildMagazine', () => {
  it('makes one chapter per city run, with its stay, nights and a tour photo as the opener', () => {
    seq = 0
    const lines = [
      line('Int Flight', { day: 1, fromDate: '2027-06-16', whereToGoName: null, title: 'International Flight' }),
      line('Accommodation', { day: 2, title: 'Hotel Aquarius', description: '<p>Santa Croce.</p>', nights: 2, imageUrl: '/api/line-image/068A' }),
      line('Excursion', { day: 3, fromDate: '2027-06-18', title: 'Private walking and canal tour', fromTime: '09:30', imageUrl: '/api/line-image/068B' }),
      line('Accommodation', { day: 4, fromDate: '2027-06-19', whereToGoName: 'Rome', title: "Hotel De' Ricci", nights: 4 }),
      line('Rail', { day: 4, fromDate: '2027-06-19', whereToGoName: 'Rome', title: 'Train from Venice to Rome', fromTime: '10:25' }),
    ]
    const mag = buildMagazine({ trip, names: ['Meghan'], lines, summaryHtml: '<p>First sketch.</p><p>Real Italy.</p>', consultant: 'Derek' })
    expect(mag.prelude.map((d) => d.day)).toEqual([1])
    expect(mag.chapters.map((c) => [c.city, c.nights, c.days.map((d) => d.day)])).toEqual([
      ['Venice', 2, [2, 3]],
      ['Rome', 4, [4]],
    ])
    expect(mag.chapters[0].stays[0]).toMatchObject({ name: 'Hotel Aquarius', text: 'Santa Croce.', nights: 2 })
    expect(mag.chapters[0].image).toBe('/api/line-image/068B')
    expect(mag.cover).toBe('/api/line-image/068B')
    expect(mag.intro).toEqual(['First sketch.', 'Real Italy.'])
    const tour = mag.chapters[0].days[1].items[0]
    expect(tour).toMatchObject({ time: '9:30 am', lead: true, tag: 'Private' })
    const train = mag.chapters[1].days[0].items.find((i) => i.title.startsWith('Train'))
    expect(train).toMatchObject({ time: '10:25 am', quiet: true })
  })

  it('never carries prices or internal notes', () => {
    seq = 0
    const mag = buildMagazine({ trip, names: [], lines: [line('Accommodation', { title: 'Hotel', notes: 'net €200' })], summaryHtml: null, consultant: null })
    expect(JSON.stringify(mag)).not.toMatch(/€|net /)
  })
})
