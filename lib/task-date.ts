/**
 * Dates on the task side read "Jan 5, 2027": short month, day, year (Peter, Dec 15 2026), in
 * place of the raw "2027-01-05" Salesforce sends. The same form in both languages, as Peter asked.
 * A date-only value is read as that calendar day (no time-zone shift).
 */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function taskDate(value: string | null | undefined): string {
  if (!value) return ''
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim())
  if (day) {
    const month = MONTHS[Number(day[2]) - 1]
    return month ? `${month} ${Number(day[3])}, ${day[1]}` : value
  }
  const at = new Date(value)
  if (Number.isNaN(at.getTime())) return value
  return `${MONTHS[at.getMonth()]} ${at.getDate()}, ${at.getFullYear()}`
}

/** A date and time, "Jan 5, 2027, 10:30 AM", for timestamps such as a reservation confirmed. */
export function taskDateTime(value: string | null | undefined): string {
  if (!value) return ''
  const at = new Date(value)
  if (Number.isNaN(at.getTime())) return value
  const time = at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  return `${taskDate(value)}, ${time}`
}

/** "2027-01-05" day facts in the drawer (check-in, check-out, date) shown as task dates. */
export const DATE_DETAIL_KEYS: ReadonlySet<string> = new Set(['date', 'checkIn', 'checkOut'])
