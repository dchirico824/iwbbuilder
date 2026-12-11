/**
 * Tasks people add in the app (Peter, Dec 11 2026): standard Salesforce Tasks, no new fields.
 * A task can be related to a trip (WhatId = Opportunity), one booking line (WhatId = Supplier
 * Booking), or nothing. Pure shapes and checks; Salesforce access is in lib/salesforce/tasks.ts.
 */

export type RelatedKind = 'trip' | 'line' | 'none'

export interface AppTask {
  id: string
  subject: string
  /** ActivityDate (YYYY-MM-DD); the same "due" the booking queue buckets by. */
  dueDate: string | null
  status: string
  closed: boolean
  notes: string | null
  ownerId: string
  ownerName: string | null
  relatedId: string | null
  relatedName: string | null
  relatedKind: RelatedKind
  /** For a line: its trip, so the row can say which trip. */
  tripId: string | null
  tripName: string | null
  /** Subtasks (IWB_Parent_Task_Id__c, one level deep): the parent's Id and title, if a subtask. */
  parentId: string | null
  parentSubject: string | null
  /** Open subtasks under this task. */
  openSubtasks: number
}

export interface TaskInput {
  subject: string
  ownerId: string
  dueDate: string | null
  notes: string
  relatedId: string | null
  /** Only when creating a subtask: the parent Task's Id. */
  parentId?: string | null
}

/** Task.Subject is 255 characters; Description is 32,000. */
export const SUBJECT_MAX = 255
export const NOTES_MAX = 32000

export type TaskProblem = 'subject' | 'subjectLong' | 'notesLong' | 'date' | 'owner' | 'related'

const SF_ID = /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/

export function taskProblem(input: TaskInput): TaskProblem | null {
  const subject = input.subject.trim()
  if (!subject) return 'subject'
  if (subject.length > SUBJECT_MAX) return 'subjectLong'
  if (input.notes.length > NOTES_MAX) return 'notesLong'
  if (input.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) return 'date'
  if (!SF_ID.test(input.ownerId) || !input.ownerId.startsWith('005')) return 'owner'
  if (input.parentId && (!SF_ID.test(input.parentId) || !input.parentId.startsWith('00T'))) return 'related'
  if (input.relatedId && (!SF_ID.test(input.relatedId) || !(input.relatedId.startsWith('006') || input.relatedId.startsWith('a')))) return 'related'
  return null
}

/** A related Id → what it is: trips are Opportunities (006…); Supplier Bookings are custom (a…). */
export function relatedKindOf(id: string | null): RelatedKind {
  if (!id) return 'none'
  return id.startsWith('006') ? 'trip' : 'line'
}

/** The Task fields to write for an input (Status and the parent are set only when creating). */
export function taskFields(input: TaskInput): Record<string, unknown> {
  return {
    Subject: input.subject.trim(),
    OwnerId: input.ownerId,
    ActivityDate: input.dueDate || null,
    Description: input.notes.trim() || null,
    WhatId: input.relatedId || null,
  }
}

/** Fields for a new task: the above, Not Started, and the parent for a subtask. */
export function newTaskFields(input: TaskInput): Record<string, unknown> {
  return { ...taskFields(input), Status: 'Not Started', ...(input.parentId ? { IWB_Parent_Task_Id__c: input.parentId } : {}) }
}
