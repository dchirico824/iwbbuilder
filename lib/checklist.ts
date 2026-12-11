/**
 * The Checklist tab's groups: what is overdue, due in the next 30 days, later, and done. Pure, so it
 * is unit-tested. Items come from Sugati's Checklist Items, created at Contract Signed (and the
 * quote review at Itinerary Approved) by IWBChecklistGenerator; see docs/checklist.md.
 */

export interface ChecklistRow {
  id: string
  dueDate: string | null
  complete: boolean
}

export type ChecklistGroup = 'overdue' | 'soon' | 'later' | 'done'
export const CHECKLIST_GROUPS: readonly ChecklistGroup[] = ['overdue', 'soon', 'later', 'done']

const addDays = (iso: string, days: number) => {
  const date = new Date(`${iso}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

export function checklistGroup(item: ChecklistRow, today: string): ChecklistGroup {
  if (item.complete) return 'done'
  if (!item.dueDate) return 'later'
  if (item.dueDate < today) return 'overdue'
  return item.dueDate <= addDays(today, 30) ? 'soon' : 'later'
}

/** Items in each group, each group by due date (no date last). */
export function groupChecklist<T extends ChecklistRow>(items: readonly T[], today: string): Record<ChecklistGroup, T[]> {
  const groups: Record<ChecklistGroup, T[]> = { overdue: [], soon: [], later: [], done: [] }
  const byDue = (a: T, b: T) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999')
  for (const item of [...items].sort(byDue)) groups[checklistGroup(item, today)].push(item)
  return groups
}

/** The fields Salesforce gets when an item is ticked or unticked. */
export function completionFields(complete: boolean, userId: string, today: string): Record<string, unknown> {
  return complete
    ? {
        sugati__CLI_Complete__c: true,
        sugati__CLI_Completed_By__c: userId,
        sugati__CLI_Completed_Date__c: today,
        sugati__CLI_Task_Status__c: 'Complete',
      }
    : {
        sugati__CLI_Complete__c: false,
        sugati__CLI_Completed_By__c: null,
        sugati__CLI_Completed_Date__c: null,
        sugati__CLI_Task_Status__c: 'Assigned',
      }
}
