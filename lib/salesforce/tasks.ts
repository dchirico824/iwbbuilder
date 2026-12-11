/**
 * Salesforce Tasks for the app (lib/tasks.ts), read and written as the signed-in user.
 * Every read is one query for all the rows it needs, to stay inside Cloudflare's subrequest
 * budget (My tasks once failed at 83 calls).
 */

import { soqlString, type SalesforceClient } from './client'
import { newTaskFields, relatedKindOf, taskFields, type AppTask, type TaskInput } from '../tasks'

const TASK_FIELDS = `Id, Subject, ActivityDate, Status, IsClosed, Description, OwnerId, Owner.Name, WhatId, What.Name, IWB_Parent_Task_Id__c`

/** Show at most this many open tasks in a list. */
const LIMIT = 200

type Row = {
  Id: string
  Subject: string | null
  ActivityDate: string | null
  Status: string
  IsClosed: boolean
  Description: string | null
  OwnerId: string
  Owner: { Name?: string } | null
  WhatId: string | null
  What: { Name?: string } | null
  IWB_Parent_Task_Id__c: string | null
}

/** 15- or 18-character Id → its 15-character key, for matching. */
const key = (id: string | null) => (id ?? '').slice(0, 15)

/**
 * Rows → tasks. At most two more queries for all rows together: the trips of line tasks, and
 * the subtask family (parents' titles, and open subtask counts).
 */
async function toTasks(client: SalesforceClient, rows: Row[]): Promise<AppTask[]> {
  if (rows.length === 0) return []
  const parentIds = [...new Set(rows.map((r) => r.IWB_Parent_Task_Id__c).filter((id): id is string => Boolean(id)))]
  const ownIds = rows.filter((r) => !r.IWB_Parent_Task_Id__c).map((r) => r.Id)
  const family = client.soql<{ Id: string; Subject: string | null; IsClosed: boolean; IWB_Parent_Task_Id__c: string | null }>(
    `SELECT Id, Subject, IsClosed, IWB_Parent_Task_Id__c FROM Task
     WHERE ${[
       parentIds.length ? `Id IN (${parentIds.map(soqlString).join(',')})` : null,
       ownIds.length ? `IWB_Parent_Task_Id__c IN (${ownIds.map(soqlString).join(',')})` : null,
     ]
       .filter(Boolean)
       .join(' OR ')}`,
  )
  const [familyRows, tasks] = await Promise.all([family, toTasksWithTrips(client, rows)])
  const subjects = new Map(familyRows.map((t) => [key(t.Id), t.Subject ?? '']))
  const open = new Map<string, number>()
  for (const t of familyRows) if (t.IWB_Parent_Task_Id__c && !t.IsClosed) open.set(key(t.IWB_Parent_Task_Id__c), (open.get(key(t.IWB_Parent_Task_Id__c)) ?? 0) + 1)
  return tasks.map((task) => ({
    ...task,
    parentSubject: task.parentId ? (subjects.get(key(task.parentId)) ?? null) : null,
    openSubtasks: open.get(key(task.id)) ?? 0,
  }))
}

async function toTasksWithTrips(client: SalesforceClient, rows: Row[]): Promise<AppTask[]> {
  const lineIds = [...new Set(rows.map((r) => r.WhatId).filter((id): id is string => relatedKindOf(id) === 'line'))]
  const trips = new Map<string, { id: string; name: string | null }>()
  if (lineIds.length) {
    const lines = await client.soql<{ Id: string; sugati__SB_Opportunity__c: string | null; sugati__SB_Opportunity__r: { Name?: string } | null }>(
      `SELECT Id, sugati__SB_Opportunity__c, sugati__SB_Opportunity__r.Name FROM sugati__Supplier_Booking__c
       WHERE Id IN (${lineIds.map(soqlString).join(',')})`,
    )
    for (const line of lines) {
      if (line.sugati__SB_Opportunity__c) trips.set(line.Id, { id: line.sugati__SB_Opportunity__c, name: line.sugati__SB_Opportunity__r?.Name ?? null })
    }
  }
  return rows.map((row) => {
    const kind = relatedKindOf(row.WhatId)
    const trip = kind === 'trip' ? { id: row.WhatId as string, name: row.What?.Name ?? null } : kind === 'line' ? trips.get(row.WhatId as string) : undefined
    return {
      id: row.Id,
      subject: row.Subject ?? '',
      dueDate: row.ActivityDate,
      status: row.Status,
      closed: row.IsClosed,
      notes: row.Description,
      ownerId: row.OwnerId,
      ownerName: row.Owner?.Name ?? null,
      relatedId: row.WhatId,
      relatedName: row.What?.Name ?? null,
      relatedKind: kind,
      tripId: trip?.id ?? null,
      tripName: trip?.name ?? null,
      parentId: row.IWB_Parent_Task_Id__c,
      parentSubject: null,
      openSubtasks: 0,
    }
  })
}

/** Open tasks, soonest first: one person's, or everyone's when `ownerId` is null. */
export async function listOpenTasks(client: SalesforceClient, ownerId: string | null): Promise<AppTask[]> {
  const rows = await client.soql<Row>(
    `SELECT ${TASK_FIELDS} FROM Task
     WHERE IsClosed = false ${ownerId ? `AND OwnerId = ${soqlString(ownerId)}` : ''}
     ORDER BY ActivityDate NULLS LAST, CreatedDate
     LIMIT ${LIMIT}`,
  )
  return toTasks(client, rows)
}

/**
 * Open tasks related to any of these records (a trip and its lines, or one line), in one query.
 * For a trip, pass the trip Id and its line Ids.
 */
export async function listTasksFor(client: SalesforceClient, relatedIds: readonly string[]): Promise<AppTask[]> {
  const ids = [...new Set(relatedIds)].filter(Boolean)
  if (ids.length === 0) return []
  const rows = await client.soql<Row>(
    `SELECT ${TASK_FIELDS} FROM Task
     WHERE IsClosed = false AND WhatId IN (${ids.map(soqlString).join(',')})
     ORDER BY ActivityDate NULLS LAST, CreatedDate
     LIMIT ${LIMIT}`,
  )
  return toTasks(client, rows)
}

export async function getTask(client: SalesforceClient, taskId: string): Promise<AppTask | null> {
  const rows = await client.soql<Row>(`SELECT ${TASK_FIELDS} FROM Task WHERE Id = ${soqlString(taskId)}`)
  return (await toTasks(client, rows))[0] ?? null
}

export async function createTask(client: SalesforceClient, input: TaskInput): Promise<string> {
  return client.create('Task', newTaskFields(input))
}

/** A task's subtasks, open and done, oldest first. */
export async function listSubtasks(client: SalesforceClient, parentId: string): Promise<AppTask[]> {
  const rows = await client.soql<Row>(
    `SELECT ${TASK_FIELDS} FROM Task WHERE IWB_Parent_Task_Id__c IN (${[soqlString(parentId), soqlString(parentId.slice(0, 15))].join(',')})
     ORDER BY CreatedDate LIMIT ${LIMIT}`,
  )
  return toTasksWithTrips(client, rows).then((tasks) => tasks.map((t) => ({ ...t })))
}

export async function updateTask(client: SalesforceClient, taskId: string, input: TaskInput): Promise<void> {
  await client.update('Task', taskId, taskFields(input))
}

/** Complete (Status Completed) or reopen (Not Started). */
export async function setTaskDone(client: SalesforceClient, taskId: string, done: boolean): Promise<void> {
  await client.update('Task', taskId, { Status: done ? 'Completed' : 'Not Started' })
}

/** People a task can be for: active IWB staff, by name. */
export async function loadTaskAssignees(client: SalesforceClient): Promise<Array<{ id: string; name: string }>> {
  const rows = await client.soql<{ Id: string; Name: string }>(
    `SELECT Id, Name FROM User WHERE IsActive = true AND UserType = 'Standard' AND Username LIKE '%@italywithbella.com' ORDER BY Name`,
  )
  return rows.map((row) => ({ id: row.Id, name: row.Name }))
}

/**
 * "Emailed partner": a completed Email task on the line, so the booking's history shows when the
 * request went out (the email itself is sent from the booker's own mail).
 */
export async function logPartnerEmail(client: SalesforceClient, bookingId: string, ownerId: string, subject: string): Promise<string> {
  return client.create('Task', {
    Subject: `Emailed partner: ${subject}`.slice(0, 255),
    TaskSubtype: 'Email',
    Status: 'Completed',
    WhatId: bookingId,
    OwnerId: ownerId,
    ActivityDate: new Date().toISOString().slice(0, 10),
  })
}
