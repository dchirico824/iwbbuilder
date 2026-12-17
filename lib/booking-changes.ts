/**
 * Keeping the trip, pricing and the booking task in line (Derek, Dec 17 2026: "so many mistakes
 * are made with this"). They are one Supplier Booking in Salesforce, so the fields can't disagree;
 * what can is the client's text, written at build time, and a change the booker makes later.
 * Pure, so it is unit-tested.
 */

export interface BookingFacts {
  serviceDate: string | null
  /** "HH:mm" */
  time: string | null
  meetingPoint: string | null
  dropOffPoint?: string | null
}

const clean = (value: string | null | undefined) => (value ?? '').replace(/\s+/g, ' ').trim()

/** What the booker changed that the client may already have been told, as one chat line; null when nothing. */
export function changeNotice(before: BookingFacts, after: BookingFacts): string | null {
  const parts: string[] = []
  const add = (label: string, from: string | null | undefined, to: string | null | undefined) => {
    if (clean(from) === clean(to) || !clean(to)) return
    parts.push(clean(from) ? `${label} ${clean(from)} → ${clean(to)}` : `${label} set to ${clean(to)}`)
  }
  add('date', before.serviceDate, after.serviceDate)
  add('time', before.time, after.time)
  add('meeting point', before.meetingPoint, after.meetingPoint)
  add('drop-off', before.dropOffPoint, after.dropOffPoint)
  if (parts.length === 0) return null
  return `Booking changed: ${parts.join('; ')}. Please check the client itinerary text and At a glance match.`
}

/** "10:00", "9.30", "9am", "2:30 pm" → "HH:mm", every time written in a text. */
export function timesIn(text: string | null | undefined): string[] {
  const plain = (text ?? '').replace(/<[^>]*>/g, ' ')
  const found = new Set<string>()
  for (const match of plain.matchAll(/\b([01]?\d|2[0-3])(?:[:.]([0-5]\d))?\s*(am|pm|a\.m\.|p\.m\.)?(?![\d%€$])/gi)) {
    const [, h, m, ampm] = match
    if (!m && !ampm) continue // a bare number is not a time
    let hour = Number(h)
    const suffix = (ampm ?? '').toLowerCase().replace(/\./g, '')
    if (suffix === 'pm' && hour < 12) hour += 12
    if (suffix === 'am' && hour === 12) hour = 0
    if (hour > 23) continue
    found.add(`${String(hour).padStart(2, '0')}:${m ?? '00'}`)
  }
  return [...found]
}

/**
 * Where the client's text and the line disagree: a time in the text that is not the line's time.
 * Only when the line has a time and the text names one (a text with no time is fine).
 */
export function textMismatch(description: string | null | undefined, time: string | null | undefined): { textTimes: string[]; time: string } | null {
  const lineTime = clean(time).slice(0, 5)
  if (!/^\d{2}:\d{2}$/.test(lineTime)) return null
  const textTimes = timesIn(description)
  if (textTimes.length === 0 || textTimes.includes(lineTime)) return null
  return { textTimes, time: lineTime }
}
