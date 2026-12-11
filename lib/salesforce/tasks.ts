/**
 * Salesforce Tasks for the app (lib/tasks.ts), read and written as the signed-in user.
 * Every read is one query for all the rows it needs, to stay inside Cloudflare's subrequest
 * budget (My tasks once failed at 83 calls).
 */

import { soqlString, type SalesforceClient } from './client'
import { relatedKindOf, taskFields, type AppTask, type TaskInput } from '../tasks'

const TASK_FIELDS = `Id, Subject, ActivityDate, Status, IsClosed, Description, OwnerId, Owner.Name, WhatId, What.Name`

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
}

/** Rows → tasks, with each line task's trip filled in by one extra query for all of them. */
async function toTasks(client: SalesforceClient, rows: Row[]): Promise<AppTask[]> {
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
  return client.create('Task', { ...taskFields(input), Status: 'Not Started' })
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
