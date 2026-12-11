import { describe, expect, it } from 'vitest'

import { newTaskFields, relatedKindOf, taskFields, taskProblem, type TaskInput } from './tasks'
import type { SalesforceClient } from './salesforce/client'
import { listOpenTasks, listTasksFor } from './salesforce/tasks'

const ok: TaskInput = { subject: 'Call the hotel', ownerId: '005QH00000ANN23YAH', dueDate: '2026-12-20', notes: '', relatedId: null }

describe('task input', () => {
  it('accepts a good task and refuses bad ones', () => {
    expect(taskProblem(ok)).toBeNull()
    expect(taskProblem({ ...ok, subject: '  ' })).toBe('subject')
    expect(taskProblem({ ...ok, subject: 'x'.repeat(256) })).toBe('subjectLong')
    expect(taskProblem({ ...ok, dueDate: '20/12/2026' })).toBe('date')
    expect(taskProblem({ ...ok, ownerId: '00G000000000001' })).toBe('owner')
    expect(taskProblem({ ...ok, relatedId: '001QH00002DZqL5YAL' })).toBe('related')
    expect(taskProblem({ ...ok, relatedId: '006P100000gIdkHIAS' })).toBeNull()
    expect(taskProblem({ ...ok, relatedId: 'a1rP1000014VsVxIAK' })).toBeNull()
  })
  it('knows what a task is related to', () => {
    expect(relatedKindOf('006P100000gIdkHIAS')).toBe('trip')
    expect(relatedKindOf('a1rP1000014VsVxIAK')).toBe('line')
    expect(relatedKindOf(null)).toBe('none')
  })
  it('writes standard Task fields only, blanks as null', () => {
    expect(taskFields({ ...ok, subject: ' Call ', dueDate: '', notes: ' ' })).toEqual({
      Subject: 'Call',
      OwnerId: ok.ownerId,
      ActivityDate: null,
      Description: null,
      WhatId: null,
    })
  })
})

describe('subtasks', () => {
  it('a new subtask carries its parent; edits never change it', () => {
    expect(newTaskFields({ ...ok, parentId: '00T000000000001AAA' })).toMatchObject({ Status: 'Not Started', IWB_Parent_Task_Id__c: '00T000000000001AAA' })
    expect(taskFields({ ...ok, parentId: '00T000000000001AAA' })).not.toHaveProperty('IWB_Parent_Task_Id__c')
    expect(taskProblem({ ...ok, parentId: '006P100000gIdkHIAS' })).toBe('related')
  })
})

describe('task reads stay inside the subrequest budget', () => {
  function counting(rows: unknown[]) {
    const queries: string[] = []
    const client = {
      async soql<T>(query: string): Promise<T[]> {
        queries.push(query)
        if (query.includes('FROM sugati__Supplier_Booking__c')) return [] as T[]
        return rows as T[]
      },
    } as unknown as SalesforceClient
    return { client, queries }
  }
  const rows = Array.from({ length: 200 }, (_, i) => ({
    Id: `00T00000000${String(i).padStart(4, '0')}`,
    Subject: `Task ${i}`,
    ActivityDate: null,
    Status: 'Not Started',
    IsClosed: false,
    Description: null,
    OwnerId: '005QH00000ANN23YAH',
    Owner: { Name: 'Derek' },
    WhatId: i % 2 ? `a1rP10000${String(i).padStart(9, '0')}` : '006P100000gIdkHIAS',
    What: { Name: `Line ${i}` },
  }))

  it('lists 200 open tasks in three calls (tasks; then line trips and the subtask family)', async () => {
    const { client, queries } = counting(rows)
    const tasks = await listOpenTasks(client, '005QH00000ANN23YAH')
    expect(tasks).toHaveLength(200)
    expect(queries).toHaveLength(3)
    expect(tasks[0].relatedKind).toBe('trip')
    expect(tasks[0].tripId).toBe('006P100000gIdkHIAS')
  })

  it('lists a trip and all its lines’ tasks in at most three calls', async () => {
    const { client, queries } = counting(rows)
    await listTasksFor(client, ['006P100000gIdkHIAS', ...rows.map((r) => r.WhatId)])
    expect(queries.length).toBeLessThanOrEqual(3)
  })

  it('fills in parent titles and open subtask counts from the one family query', async () => {
    const parent = { ...rows[0], Id: '00T000000000001AAA', IWB_Parent_Task_Id__c: null, WhatId: null, What: null }
    const child = { ...rows[0], Id: '00T000000000002AAA', Subject: 'Child', IWB_Parent_Task_Id__c: '00T000000000001AAA', WhatId: null, What: null }
    const queries: string[] = []
    const client = {
      async soql<T>(query: string): Promise<T[]> {
        queries.push(query)
        if (query.includes('IWB_Parent_Task_Id__c IN') || query.includes('Id IN')) return [parent, child].map((t) => ({ ...t, IsClosed: false })) as T[]
        return [parent, child] as T[]
      },
    } as unknown as SalesforceClient
    const [p, c] = await listOpenTasks(client, null)
    expect(p.openSubtasks).toBe(1)
    expect(c.parentSubject).toBe('Task 0')
    expect(queries).toHaveLength(2)
  })
})
