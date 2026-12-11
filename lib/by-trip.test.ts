import { describe, expect, it } from 'vitest'

import { byTrip, categoryOf } from './by-trip'
import { combineWork } from './combined-work'
import type { BookingSummary } from './salesforce/booking-types'
import type { AppTask } from './tasks'

const line = (id: string, tripId: string | null, componentType: string, extra: Partial<BookingSummary> = {}): BookingSummary => ({
  id, name: id, taskTitle: id, stage: 'Book', dueDate: '2026-12-20', componentType, supplierName: null, tripId, tripName: tripId ? `Trip ${tripId}` : null,
  tripStage: null, serviceDate: null, needsResearch: false, assigneeName: 'Daniela', ...extra,
})
const task = (id: string, relatedId: string | null, tripId: string | null): AppTask => ({
  id, subject: id, dueDate: null, status: 'Not Started', closed: false, notes: null, ownerId: 'me', ownerName: 'Me', relatedId,
  relatedName: null, relatedKind: relatedId ? (relatedId.startsWith('006') ? 'trip' : 'line') : 'none', tripId, tripName: tripId ? `Trip ${tripId}` : null,
  parentId: null, parentSubject: null, openSubtasks: 0,
})

describe('categories', () => {
  it('sorts the booking types the way the team groups them', () => {
    expect(categoryOf('Accommodation')).toBe('lodging')
    expect(categoryOf('Private Road Transfer')).toBe('cars')
    expect(categoryOf('Private Speed Boat Transfer')).toBe('cars')
    expect(categoryOf('Rental Car')).toBe('cars')
    expect(categoryOf('Rail')).toBe('trains')
    expect(categoryOf('Dinner Reservation')).toBe('restaurants')
    expect(categoryOf('Aperitivo Time')).toBe('restaurants')
    expect(categoryOf('Tour')).toBe('tours')
    expect(categoryOf('Excursion')).toBe('tours')
    expect(categoryOf('Int Flight')).toBe('flights')
    expect(categoryOf('Ferry')).toBe('flights')
    expect(categoryOf('City Info')).toBe('other')
    expect(categoryOf(null)).toBe('other')
  })
})

describe('by trip', () => {
  it('groups lines by trip and category, trip tasks first, trips soonest first', () => {
    const work = combineWork(
      [line('a1rH', '006A', 'Accommodation'), line('a1rT', '006A', 'Tour'), line('a1rR', '006A', 'Rail'), line('a1rX', '006B', 'Dinner Reservation', { assigneeName: 'Giulia' })],
      [task('00T1', '006A', '006A'), task('00T2', 'a1rT', '006A'), task('00T3', null, null)],
    )
    const result = byTrip(work, {
      '006A': { id: '006A', name: 'Trip A', clientName: 'Rossi', departureDate: '2027-03-01', returnDate: '2027-03-10' },
      '006B': { id: '006B', name: 'Trip B', clientName: 'Bianchi', departureDate: '2027-01-15', returnDate: null },
    })
    expect(result.trips.map((t) => t.head.clientName)).toEqual(['Bianchi', 'Rossi'])
    const a = result.trips[1]
    expect(a.tripTasks.map((t) => t.id)).toEqual(['00T1'])
    expect(a.categories.map((c) => c.category)).toEqual(['lodging', 'trains', 'tours'])
    expect(a.categories[2].groups[0].tasks.map((t) => t.id)).toEqual(['00T2'])
    expect(a.open).toBe(5)
    expect(a.bookers).toEqual(['Daniela'])
    expect(result.noTrip.map((t) => t.id)).toEqual(['00T3'])
  })
  it('falls back to the trip name when the trip facts are missing', () => {
    const result = byTrip(combineWork([line('a1rH', '006C', 'Accommodation')], []), {})
    expect(result.trips[0].head).toMatchObject({ id: '006C', name: 'Trip 006C', clientName: null })
  })
})
