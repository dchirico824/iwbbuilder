'use server'

import { revalidatePath } from 'next/cache'

import { getSession } from '@/lib/auth/session'
import { getStrings } from '@/lib/i18n/server'
import { taskProblem, type AppTask, type TaskInput } from '@/lib/tasks'
import { createTask, getTask, listSubtasks, listTasksFor, loadTaskAssignees, setTaskDone, updateTask } from '@/lib/salesforce/tasks'

/**
 * Tasks from the app (lib/tasks.ts): standard Salesforce Tasks, written as the signed-in user,
 * so Salesforce sharing decides what they can see and change. Errors come back as values:
 * server action errors lose their message in production.
 */

const SF_ID = /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/

export type TaskResult = { ok: true; task: AppTask | null } | { ok: false; error: string }

/** Who a task can be for, and who "me" is (the form's default). Loaded when a form opens. */
export async function loadTaskAssigneesAction(): Promise<{ people: Array<{ id: string; name: string }>; me: string }> {
  const session = await getSession()
  return { people: await loadTaskAssignees(session.sf), me: session.salesforceUserId }
}

/** Create (taskId null) or update a task. */
export async function saveTaskAction(taskId: string | null, input: TaskInput): Promise<TaskResult> {
  const t = (await getStrings()).tasks
  if (taskId && !SF_ID.test(taskId)) return { ok: false, error: t.problems.notFound }
  const problem = taskProblem(input)
  if (problem) return { ok: false, error: t.problems[problem] }
  const session = await getSession()
  try {
    const id = taskId ?? (await createTask(session.sf, input))
    if (taskId) await updateTask(session.sf, taskId, input)
    revalidatePath('/my-work')
    return { ok: true, task: await getTask(session.sf, id) }
  } catch (error) {
    console.error('[tasks] save failed', error instanceof Error ? error.message : error)
    return { ok: false, error: t.problems.saveFailed }
  }
}

/** Complete or reopen. A Salesforce rule's refusal (e.g. open subtasks) comes back as `error`. */
export async function setTaskDoneAction(taskId: string, done: boolean): Promise<TaskResult> {
  const t = await getStrings()
  if (!SF_ID.test(taskId)) return { ok: false, error: t.tasks.problems.notFound }
  const session = await getSession()
  try {
    await setTaskDone(session.sf, taskId, done)
  } catch (error) {
    const { refusedBecause, ruleMessage } = await import('@/lib/booking-confirm')
    const { getLocale } = await import('@/lib/i18n/server')
    const rule = refusedBecause(error)
    if (rule) return { ok: false, error: ruleMessage(rule, await getLocale()) }
    console.error('[tasks] done failed', error instanceof Error ? error.message : error)
    return { ok: false, error: t.tasks.problems.saveFailed }
  }
  revalidatePath('/my-work')
  return { ok: true, task: await getTask(session.sf, taskId) }
}

/** A task's subtasks (open and done), for its panel. */
export async function loadSubtasksAction(parentId: string): Promise<AppTask[] | null> {
  if (!SF_ID.test(parentId)) return null
  const session = await getSession()
  try {
    return await listSubtasks(session.sf, parentId)
  } catch (error) {
    console.error('[tasks] subtasks failed', error instanceof Error ? error.message : error)
    return null
  }
}

/** Open tasks related to these records (a line; or a trip and its lines). One query. */
export async function loadTasksForAction(relatedIds: string[]): Promise<AppTask[] | null> {
  const ids = relatedIds.filter((id) => SF_ID.test(id)).slice(0, 200)
  const session = await getSession()
  try {
    return await listTasksFor(session.sf, ids)
  } catch (error) {
    console.error('[tasks] load failed', error instanceof Error ? error.message : error)
    return null
  }
}
