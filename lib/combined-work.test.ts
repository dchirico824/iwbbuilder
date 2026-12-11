import { describe, expect, it } from 'vitest'

import { combineWork, combinedStats, groupMatches, missingLineIds, taskMatches } from './combined-work'
import type { BookingSummary } from './salesforce/booking-types'
import type { AppTask } from './tasks'

const now = new Date('2026-12-11T12:00:00Z')
const line = (id: string, dueDate: string | null, stage = 'Book'): BookingSummary => ({
  id, name: id, taskTitle: id, stage, dueDate, componentType: 'Tour', supplierName: null, tripId: 'T1', tripName: 'Trip', tripStage: null, serviceDate: null, needsResearch: false,
})
const task = (id: string, dueDate: string | null, relatedId: string | null, extra: Partial<AppTask> = {}): AppTask => ({
  id, subject: id, dueDate, status: 'Not Started', closed: false, notes: null, ownerId: 'me', ownerName: 'Me', relatedId,
  relatedName: null, relatedKind: relatedId ? (relatedId.startsWith('006') ? 'trip' : 'line') : 'none', tripId: null, tripName: null,
  parentId: null, parentSubject: null, openSubtasks: 0, ...extra,
})

describe('one list', () => {
  it('nests line tasks under their line and puts the rest in Other tasks', () => {
    const work = combineWork(
      [line('a1rLINE00000001', '2027-01-20'), line('a1rLINE00000002', '2026-12-20')],
      [task('00T1', '2026-12-15', 'a1rLINE00000001'), task('00T2', null, '006TRIP0000001'), task('00T3', '2026-12-12', null)],
    )
    expect(work.groups.map((g) => g.line.id)).toEqual(['a1rLINE00000001', 'a1rLINE00000002'])
    expect(work.groups[0].tasks.map((t) => t.id)).toEqual(['00T1'])
    expect(work.other.map((t) => t.id)).toEqual(['00T3', '00T2'])
  })

  it('buckets a line by its earliest due, so an overdue task surfaces a later line', () => {
    const work = combineWork([line('a1rLATER0000001', '2027-03-01')], [task('00T1', '2026-12-01', 'a1rLATER0000001')])
    expect(work.groups[0].dueDate).toBe('2026-12-01')
    expect(groupMatches(work.groups[0], 'overdue', now)).toBe(true)
  })

  it('shows a line that is not mine as a context row when my task is on it', () => {
    const tasks = [task('00T1', '2026-12-14', 'a1rOTHERS000001')]
    expect(missingLineIds([], tasks)).toEqual(['a1rOTHERS000001'])
    const work = combineWork([], tasks, [line('a1rOTHERS000001', '2026-11-01')])
    expect(work.groups).toHaveLength(1)
    expect(work.groups[0].context).toBe(true)
    expect(work.groups[0].dueDate).toBe('2026-12-14')
    expect(work.other).toEqual([])
  })

  it('keeps a subtask under its parent when both are in the list', () => {
    const work = combineWork([], [task('00TPARENT', null, null, { openSubtasks: 1 }), task('00TCHILD', null, null, { parentId: '00TPARENT' })])
    expect(work.other.map((t) => t.id)).toEqual(['00TPARENT'])
  })

  it('a task on a line no one can find goes to Other tasks', () => {
    expect(combineWork([], [task('00T1', null, 'a1rGONE00000001')]).other).toHaveLength(1)
  })

  it('chips and stats count lines and tasks', () => {
    const work = combineWork(
      [line('a1rL1', '2026-12-11'), line('a1rL2', '2026-12-30', 'Waiting on Partner')],
      [task('00T1', '2026-12-10', 'a1rL2'), task('00T2', '2026-12-11', null)],
    )
    expect(combinedStats(work, now)).toEqual({ overdue: 1, today: 2, week: 2, waiting: 1 })
    expect(taskMatches(work.other[0], 'today', now)).toBe(true)
    expect(taskMatches(work.other[0], 'waiting', now)).toBe(false)
    expect(groupMatches(work.groups.find((g) => g.line.id === 'a1rL2')!, 'waiting', now)).toBe(true)
  })
})
