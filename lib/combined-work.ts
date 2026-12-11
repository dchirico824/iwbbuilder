/**
 * My tasks as one list (Peter, Dec 11 2026): each booking line with the open Tasks linked to it
 * (WhatId = the line) nested beneath, and the Tasks that are not about one line ("Other tasks")
 * in their own group. Pure, so the grouping, buckets, filters and counts are tested.
 */

import type { BookingSummary } from './salesforce/booking-types'
import type { AppTask } from './tasks'
import { bucketFor } from './work-buckets'
import { isWaiting, type WorkFilter, type WorkStats } from './my-work'

export interface LineGroup {
  line: BookingSummary
  /** The line is not in this queue (not mine): shown dimmed, for the task under it. */
  context: boolean
  /** Open Tasks on this line, soonest first. Subtasks of these are not repeated here. */
  tasks: AppTask[]
  /** The earliest due date of the line and its tasks: what the group is bucketed by. */
  dueDate: string | null
}

export interface CombinedWork {
  groups: LineGroup[]
  /** Tasks on a trip, on nothing, or on anything but a known booking line; soonest first. */
  other: AppTask[]
}

const byDue = (a: { dueDate: string | null }, b: { dueDate: string | null }) =>
  (a.dueDate ?? '9999-12-31').localeCompare(b.dueDate ?? '9999-12-31')

const key = (id: string | null) => (id ?? '').slice(0, 15)

function earliest(dates: ReadonlyArray<string | null>): string | null {
  const real = dates.filter((d): d is string => Boolean(d)).sort()
  return real[0] ?? null
}

/**
 * Lines (the queue), tasks (open, the person's or everyone's) and context lines (lines a task
 * points at that are not in the queue) → one list. A subtask whose parent is also in the list is
 * left out: it shows under its parent when expanded.
 */
export function combineWork(
  lines: readonly BookingSummary[],
  tasks: readonly AppTask[],
  contextLines: readonly BookingSummary[] = [],
): CombinedWork {
  const present = new Set(tasks.map((t) => key(t.id)))
  const topLevel = tasks.filter((t) => !(t.parentId && present.has(key(t.parentId))))
  const queue = new Map(lines.map((l) => [key(l.id), l]))
  const context = new Map(contextLines.map((l) => [key(l.id), l]))
  const onLine = new Map<string, AppTask[]>()
  const other: AppTask[] = []
  for (const task of topLevel) {
    const k = key(task.relatedId)
    if (task.relatedKind === 'line' && (queue.has(k) || context.has(k))) onLine.set(k, [...(onLine.get(k) ?? []), task])
    else other.push(task)
  }
  const groups: LineGroup[] = []
  for (const line of lines) {
    const own = (onLine.get(key(line.id)) ?? []).sort(byDue)
    groups.push({ line, context: false, tasks: own, dueDate: earliest([line.dueDate, ...own.map((t) => t.dueDate)]) })
  }
  for (const line of contextLines) {
    if (queue.has(key(line.id))) continue
    const own = (onLine.get(key(line.id)) ?? []).sort(byDue)
    if (own.length === 0) continue
    groups.push({ line, context: true, tasks: own, dueDate: earliest(own.map((t) => t.dueDate)) })
  }
  return { groups: groups.sort(byDue), other: other.sort(byDue) }
}

/** Line Ids that open tasks point at but the queue lacks: fetch these as context rows. */
export function missingLineIds(lines: readonly BookingSummary[], tasks: readonly AppTask[]): string[] {
  const queue = new Set(lines.map((l) => key(l.id)))
  return [...new Set(tasks.filter((t) => t.relatedKind === 'line' && t.relatedId && !queue.has(key(t.relatedId))).map((t) => t.relatedId as string))]
}

function dateMatches(dueDate: string | null, filter: WorkFilter, now: Date): boolean {
  const bucket = bucketFor(dueDate, now)
  if (filter === 'overdue') return bucket === 'overdue'
  if (filter === 'today') return bucket === 'today'
  if (filter === 'week') return bucket === 'today' || bucket === 'thisWeek'
  return true
}

/** A line group under a chip: dates by the group's earliest due; waiting and research by the line. */
export function groupMatches(group: LineGroup, filter: WorkFilter, now: Date = new Date()): boolean {
  if (filter === 'all') return true
  if (filter === 'waiting') return !group.context && isWaiting(group.line.stage)
  if (filter === 'research') return !group.context && (group.line.stage === 'Research' || group.line.needsResearch)
  return dateMatches(group.dueDate, filter, now)
}

/** An "other" task under a chip: by its due date; it is never waiting or research. */
export function taskMatches(task: AppTask, filter: WorkFilter, now: Date = new Date()): boolean {
  if (filter === 'waiting' || filter === 'research') return false
  return dateMatches(task.dueDate, filter, now)
}

/** The stat cards, counting lines (not context ones) and tasks, each by its own due date. */
export function combinedStats(work: CombinedWork, now: Date = new Date()): WorkStats {
  const lines = work.groups.filter((g) => !g.context).map((g) => g.line)
  const tasks = [...work.groups.flatMap((g) => g.tasks), ...work.other]
  const count = (filter: WorkFilter) =>
    lines.filter((l) => dateMatches(l.dueDate, filter, now)).length + tasks.filter((t) => dateMatches(t.dueDate, filter, now)).length
  return { overdue: count('overdue'), today: count('today'), week: count('week'), waiting: lines.filter((l) => isWaiting(l.stage)).length }
}
