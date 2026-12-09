/**
 * Due-date status colour.
 *
 * Red past due, amber within the configured window, otherwise neutral. The window is a
 * placeholder (3 days) stored in IWB_Setting__mdt.Status_Amber_Days, so IWB can retune it
 * without a deploy — it was not settled in the Dec 1 or Dec 8 meetings.
 */

export type StatusColour = 'red' | 'amber' | 'neutral'

function toDayNumber(isoDate: string): number {
  const [year, month, day] = isoDate.slice(0, 10).split('-').map(Number)
  return Date.UTC(year, month - 1, day) / 86_400_000
}

function todayDayNumber(now: Date): number {
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) / 86_400_000
}

export function statusColour(
  dueDate: string | null,
  amberDays: number,
  now: Date = new Date(),
): StatusColour {
  if (!dueDate) return 'neutral'
  const due = toDayNumber(dueDate)
  const today = todayDayNumber(now)
  if (due < today) return 'red'
  if (due - today <= amberDays) return 'amber'
  return 'neutral'
}

/** Tailwind classes per colour, kept next to the rule so the two cannot drift. */
export const STATUS_CLASS: Record<StatusColour, string> = {
  red: 'text-red-700 font-medium',
  amber: 'text-amber-700',
  neutral: 'text-iwb-charcoal/70',
}
