/**
 * Grouping for the My Work queue.
 *
 * Bucketed in the app rather than in SOQL so the boundaries are testable with a fixed clock
 * and so one query serves the whole page. `Booking_Action_By__c` is a "done by" date, so
 * overdue is the only genuinely urgent bucket — everything else is ordering.
 */

export type BucketKey = 'overdue' | 'today' | 'thisWeek' | 'later' | 'noDate'

export const BUCKET_ORDER: readonly BucketKey[] = ['overdue', 'today', 'thisWeek', 'later', 'noDate']

export interface HasDueDate {
  dueDate: string | null
}

/** Treat dates as plain calendar days — Salesforce Date fields have no time or zone. */
function toDayNumber(isoDate: string): number {
  const [year, month, day] = isoDate.slice(0, 10).split('-').map(Number)
  return Date.UTC(year, month - 1, day) / 86_400_000
}

function todayDayNumber(now: Date): number {
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) / 86_400_000
}

export function bucketFor(dueDate: string | null, now: Date): BucketKey {
  if (!dueDate) return 'noDate'
  const due = toDayNumber(dueDate)
  const today = todayDayNumber(now)
  if (due < today) return 'overdue'
  if (due === today) return 'today'
  // "This week" is the next 7 days inclusive, not the calendar week: a booker cares how
  // soon something is due, not which side of a Sunday it falls on.
  if (due <= today + 7) return 'thisWeek'
  return 'later'
}

export function groupByBucket<T extends HasDueDate>(
  items: readonly T[],
  now: Date = new Date(),
): Array<{ bucket: BucketKey; items: T[] }> {
  const byBucket = new Map<BucketKey, T[]>()
  for (const item of items) {
    const key = bucketFor(item.dueDate, now)
    const existing = byBucket.get(key)
    if (existing) existing.push(item)
    else byBucket.set(key, [item])
  }
  return BUCKET_ORDER.filter((bucket) => byBucket.has(bucket)).map((bucket) => ({
    bucket,
    items: byBucket.get(bucket)!,
  }))
}
