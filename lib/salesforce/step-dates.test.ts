import { describe, expect, it } from 'vitest'

import { dueChangedByHand, parseStepDates } from './step-dates'

describe('step dates', () => {
  it('reads the Apex JSON', () => {
    const dates = parseStepDates(
      JSON.stringify({ stage: 'Book', due: '2026-12-20', ruleDue: '2026-12-11', steps: [
        { stage: 'Research', kind: 'reached', dateValue: '2026-12-01' },
        { stage: 'Book', kind: 'due', dateValue: '2026-12-20' },
        { stage: 'Confirm', kind: 'expected', dateValue: null },
      ] }),
    )
    expect(dates.steps).toEqual([
      { stage: 'Research', kind: 'reached', date: '2026-12-01' },
      { stage: 'Book', kind: 'due', date: '2026-12-20' },
      { stage: 'Confirm', kind: 'expected', date: null },
    ])
    expect(dueChangedByHand(dates)).toBe(true)
    expect(dueChangedByHand({ due: '2026-12-11', ruleDue: '2026-12-11' })).toBe(false)
    expect(dueChangedByHand({ due: '2026-12-11', ruleDue: null })).toBe(false)
  })
})
