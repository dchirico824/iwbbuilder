import { describe, expect, it } from 'vitest'

import { checklistGroup, completionFields, groupChecklist } from './checklist'

const today = '2026-12-10'

describe('checklistGroup', () => {
  it('sorts items into overdue, next 30 days, later and done', () => {
    expect(checklistGroup({ id: 'a', dueDate: '2026-12-09', complete: false }, today)).toBe('overdue')
    expect(checklistGroup({ id: 'b', dueDate: '2026-12-10', complete: false }, today)).toBe('soon')
    expect(checklistGroup({ id: 'c', dueDate: '2027-01-09', complete: false }, today)).toBe('soon')
    expect(checklistGroup({ id: 'd', dueDate: '2027-01-10', complete: false }, today)).toBe('later')
    expect(checklistGroup({ id: 'e', dueDate: null, complete: false }, today)).toBe('later')
    expect(checklistGroup({ id: 'f', dueDate: '2026-01-01', complete: true }, today)).toBe('done')
  })

  it('orders each group by due date, undated last', () => {
    const groups = groupChecklist(
      [
        { id: 'late', dueDate: '2027-08-01', complete: false },
        { id: 'none', dueDate: null, complete: false },
        { id: 'early', dueDate: '2027-03-01', complete: false },
      ],
      today,
    )
    expect(groups.later.map((item) => item.id)).toEqual(['early', 'late', 'none'])
    expect(groups.overdue).toEqual([])
  })
})

describe('completionFields', () => {
  it('ticking records who and when; unticking clears them', () => {
    expect(completionFields(true, '005U', today)).toEqual({
      sugati__CLI_Complete__c: true,
      sugati__CLI_Completed_By__c: '005U',
      sugati__CLI_Completed_Date__c: today,
      sugati__CLI_Task_Status__c: 'Complete',
    })
    expect(completionFields(false, '005U', today)).toMatchObject({ sugati__CLI_Complete__c: false, sugati__CLI_Completed_By__c: null })
  })
})
