import { describe, expect, it } from 'vitest'

import type { CombinedWork } from './combined-work'
import type { BookingSummary } from './salesforce/booking-types'
import type { AppTask } from './tasks'
import { fold, lineMatches, searchWork, searchWords } from './task-search'

const line = (extra: Partial<BookingSummary>): BookingSummary => ({
  id: 'a1r1',
  name: 'SB-1',
  taskTitle: 'Hotel Metropole',
  stage: 'Book',
  dueDate: null,
  componentType: 'Accommodation',
  supplierName: 'Hotel Metropole',
  tripId: '006A',
  tripName: 'Smith - Italy',
  tripStage: null,
  serviceDate: null,
  needsResearch: false,
  ...extra,
})
const task = (extra: Partial<AppTask>): AppTask => ({
  id: '00T1',
  subject: 'Call the driver',
  dueDate: null,
  status: 'Not Started',
  closed: false,
  notes: null,
  ownerId: '005A',
  ownerName: 'Daniela',
  relatedId: null,
  relatedName: null,
  relatedKind: 'none',
  tripId: null,
  tripName: null,
  parentId: null,
  parentSubject: null,
  openSubtasks: 0,
  ...extra,
})
const ctx = {
  heads: { '006A': { id: '006A', name: 'Smith - Italy', clientName: 'Città Jones', departureDate: null, returnDate: null } },
  categoryLabels: { lodging: 'Lodging', trains: 'Trains' },
}

describe('task search', () => {
  it('folds case and accents', () => {
    expect(fold('Città')).toBe('citta')
    expect(searchWords('  Rome  Hotel ')).toEqual(['rome', 'hotel'])
  })
  it('matches client, supplier and category label', () => {
    expect(lineMatches(line({}), searchWords('citta'), ctx)).toBe(true)
    expect(lineMatches(line({}), searchWords('metropole'), ctx)).toBe(true)
    expect(lineMatches(line({}), searchWords('lodging'), ctx)).toBe(true)
    expect(lineMatches(line({}), searchWords('trains'), ctx)).toBe(false)
    expect(lineMatches(line({}), searchWords('smith metropole'), ctx)).toBe(true)
  })
  it('keeps a line when one of its tasks matches, and other tasks that match', () => {
    const work: CombinedWork = {
      groups: [{ line: line({}), context: false, tasks: [task({ subject: 'Ask about late check-in' })], dueDate: null }],
      other: [task({}), task({ id: '00T2', subject: 'Send vouchers' })],
    }
    expect(searchWork(work, 'late check', ctx).groups).toHaveLength(1)
    expect(searchWork(work, 'driver', ctx).groups).toHaveLength(0)
    expect(searchWork(work, 'driver', ctx).other.map((t) => t.id)).toEqual(['00T1'])
    expect(searchWork(work, '', ctx)).toBe(work)
  })
})
