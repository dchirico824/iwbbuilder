/**
 * The search box on Tasks (team notes, Dec 12 2026: "a search area in tasks to type names or
 * categories"). Matches a client, trip, task title, supplier, booking type or category, assignee
 * and task notes, ignoring case and accents. Pure, so it is unit-tested.
 */

import { categoryOf, type TripHead } from './by-trip'
import type { CombinedWork, LineGroup } from './combined-work'
import type { BookingSummary } from './salesforce/booking-types'
import type { AppTask } from './tasks'

/** Lower case, accents dropped ("Città" matches "citta"). */
export function fold(value: string): string {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

/** Every word typed must appear somewhere in the text. */
function hit(words: readonly string[], parts: ReadonlyArray<string | null | undefined>): boolean {
  const text = fold(parts.filter(Boolean).join(' '))
  return words.every((word) => text.includes(word))
}

export function searchWords(query: string): string[] {
  return fold(query).split(/\s+/).filter(Boolean)
}

export interface SearchContext {
  heads: Readonly<Record<string, TripHead>>
  /** Category names as shown (e.g. "Lodging", "Alloggi"), so typing the label finds the lines. */
  categoryLabels: Readonly<Record<string, string>>
}

export function lineMatches(line: BookingSummary, words: readonly string[], ctx: SearchContext): boolean {
  if (words.length === 0) return true
  const category = categoryOf(line.componentType)
  const head = line.tripId ? ctx.heads[line.tripId] : undefined
  return hit(words, [
    line.taskTitle,
    line.name,
    line.tripName,
    head?.clientName,
    line.supplierName,
    line.componentType,
    category,
    ctx.categoryLabels[category],
    line.stage,
    line.assigneeName,
  ])
}

export function taskMatches(task: AppTask, words: readonly string[], ctx: SearchContext): boolean {
  if (words.length === 0) return true
  const head = task.tripId ? ctx.heads[task.tripId] : undefined
  return hit(words, [task.subject, task.tripName, head?.clientName, task.relatedName, task.ownerName, task.notes, task.parentSubject])
}

/** A line stays (with all its tasks) when it or one of its tasks matches; other tasks when they match. */
export function searchWork(work: CombinedWork, query: string, ctx: SearchContext): CombinedWork {
  const words = searchWords(query)
  if (words.length === 0) return work
  const groups: LineGroup[] = work.groups.filter((g) => lineMatches(g.line, words, ctx) || g.tasks.some((task) => taskMatches(task, words, ctx)))
  return { groups, other: work.other.filter((task) => taskMatches(task, words, ctx)) }
}
