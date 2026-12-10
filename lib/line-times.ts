/**
 * A line's "when": From/To date and time, as Sugati's Trip Planning screen shows them.
 *
 * Salesforce fields: `sugati__SB_From_Date__c` / `sugati__SB_To_Date__c` (Date) and
 * `sugati__S_SB_From_Time__c` / `sugati__S_SB_To_Time__c` (Time, "HH:mm:ss.SSSZ"). A Sugati Time
 * is a wall-clock time — "10:00 in Rome" — and the trailing Z means nothing, so times are
 * handled as plain strings here and never pass through a Date (which would shift them by the
 * browser's time zone).
 *
 * Day and From Date stay in step (decision #12 orders a day by From date/time): a line's
 * day is its From Date counted from the trip's departure (day 1 = departure date).
 */

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

/** "HH:mm" from a Salesforce Time ("09:30:00.000Z"), or null. */
export function fromSalesforceTime(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const hhmm = value.slice(0, 5)
  return TIME.test(hhmm) ? hhmm : null
}

/** Salesforce Time ("09:30:00.000Z") from "HH:mm"; null clears it. */
export function toSalesforceTime(hhmm: string | null): string | null {
  if (!hhmm) return null
  if (!TIME.test(hhmm)) throw new Error(`Not a time: ${hhmm}`)
  return `${hhmm}:00.000Z`
}

export interface LineWhen {
  fromDate: string | null
  fromTime: string | null
  toDate: string | null
  toTime: string | null
}

export type WhenProblem = 'badDate' | 'badTime' | 'toBeforeFrom' | 'timeWithoutDate'

/** What is wrong with a when, or null. To may not be before From; a time needs its date. */
export function checkWhen(when: LineWhen): WhenProblem | null {
  for (const date of [when.fromDate, when.toDate]) if (date && !DATE.test(date)) return 'badDate'
  for (const time of [when.fromTime, when.toTime]) if (time && !TIME.test(time)) return 'badTime'
  if ((when.fromTime && !when.fromDate) || (when.toTime && !when.toDate)) return 'timeWithoutDate'
  if (when.fromDate && when.toDate) {
    if (when.toDate < when.fromDate) return 'toBeforeFrom'
    if (when.toDate === when.fromDate && when.fromTime && when.toTime && when.toTime < when.fromTime) return 'toBeforeFrom'
  }
  return null
}

/** The trip day a date falls on (day 1 = departure), or null without a departure. */
export function dayForDate(departureDate: string | null, date: string | null): number | null {
  if (!departureDate || !date || !DATE.test(date)) return null
  const diff = (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${departureDate.slice(0, 10)}T00:00:00Z`)) / 86_400_000
  return Math.round(diff) + 1
}

/**
 * The compact "when" under a line's title: "09:30 → 11:00" on its own day; a date only where
 * it differs from the line's day ("09:30 → 8 May 10:00", "→ 9 May" for a 3-night stay);
 * nothing when no time is set and the dates are just the day.
 */
export function describeWhen(when: LineWhen, dayDate: string | null, formatDate: (iso: string) => string): string {
  const part = (date: string | null, time: string | null) =>
    [date && date !== dayDate ? formatDate(date) : null, time].filter(Boolean).join(' ')
  const from = part(when.fromDate, when.fromTime)
  const toDiffers = when.toDate && when.toDate !== (when.fromDate ?? dayDate)
  const to = part(toDiffers ? when.toDate : null, when.toTime)
  if (!from && !to) return ''
  return to ? `${from}${from ? ' ' : ''}→ ${to}` : from
}
