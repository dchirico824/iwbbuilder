import { describe, expect, it } from 'vitest'

import { parseProposal } from './trip-feedback'
import { withLessons } from './salesforce/ai-lessons'

const A = 'a1r000000000001AAA'
const B = 'a1r000000000002AAA'

describe('trip feedback (Derek, Dec 17 2026)', () => {
  it('keeps only changes to this trip’s lines, with clean values', () => {
    const proposal = parseProposal(
      {
        reply: 'Day 2 had three dinner options; I removed the extras.',
        changes: [
          { action: 'remove', lineId: A, why: 'extra option' },
          { action: 'update', lineId: B, title: 'Dinner Reservation', clientText: 'Dinner at [restaurant]', time: '20:00', why: 'x' },
          { action: 'update', lineId: B, title: null, clientText: null, time: '25:00', why: 'bad time' },
          { action: 'move', lineId: B, day: 99, why: 'out of range' },
          { action: 'remove', lineId: 'a1r000000000999AAA', why: 'not on trip' },
          { action: 'delete_trip', lineId: A, why: 'not allowed' },
        ],
        lessons: ['Put the general aperitivo line on the first day in each city.', ''],
      },
      new Set([A, B]),
      10,
    )
    expect(proposal.changes).toEqual([{ action: 'remove', lineId: A, why: 'extra option' }])
    expect(proposal.lessons).toEqual(['Put the general aperitivo line on the first day in each city.'])
  })

  it('adds lessons once, newest last, capped', () => {
    const once = withLessons('', ['Use the Milan driver from Malpensa.'], '2026-12-17 (Peter)')
    expect(once).toBe('- 2026-12-17 (Peter): Use the Milan driver from Malpensa.\n')
    expect(withLessons(once, ['use the milan driver from malpensa.'], '2026-12-18 (Derek)')).toBe(once)
    const many = withLessons('', Array.from({ length: 90 }, (_, i) => `Lesson ${i}`), 'x')
    expect(many.trim().split('\n')).toHaveLength(80)
    expect(many).toContain('Lesson 89')
    expect(many).not.toContain('Lesson 9\n')
  })
})
