/**
 * Booking drawer confirmations (docs/spec-tasks.md sections C and E, Dec 11 2026).
 *
 * Display and formatting only. The completion checks themselves are Salesforce's
 * (validation rules Reservation_Ref_Before_Confirm and Allergies_Checked_Before_Leaving_Book,
 * Apex IWBBookingChecks); the drawer shows their message when a move is refused.
 */

import type { Locale } from './i18n'

/** Record types (by name) that carry a PNR and ticket number. */
export const TICKET_TYPES: readonly string[] = ['Rail', 'Int Flight', 'Dom Flights', 'Ferry']

/** Restaurant record types: the drawer offers the "Allergies checked" tick on these. */
export const RESTAURANT_TYPES: readonly string[] = ['Dinner Reservation', 'Lunch Reservation']

/** The line written into Booking_Note__c; Allergies_Checked_Before_Leaving_Book looks for it. */
export const ALLERGIES_MARKER = 'Allergies checked:'

/** Booking_Note__c is a 255-character text field. */
export const NOTE_MAX = 255

export function showsTickets(recordType: string | null): boolean {
  return TICKET_TYPES.includes(recordType ?? '')
}

export function isRestaurant(recordType: string | null): boolean {
  return RESTAURANT_TYPES.includes(recordType ?? '')
}

/**
 * Tours where the client eats or drinks (Derek, Dec 17 2026: "a lot with food"): they need the
 * same allergies check as a restaurant.
 */
export function isFoodTour(recordType: string | null, names: ReadonlyArray<string | null | undefined>): boolean {
  if (!['Tour', 'Excursion'].includes(recordType ?? '')) return false
  return /food|cook|wine|tasting|pasta|pizza|gelato|market|lunch|dinner|truffle|cheese|olive oil|limoncello|aperitivo|winery|culinary|chef|street food|balsamic/i.test(names.filter(Boolean).join(' '))
}

export function allergiesChecked(note: string | null): boolean {
  return (note ?? '').includes(ALLERGIES_MARKER)
}

/**
 * The note with "Allergies checked: <date> <who>" added on its own line, or null when it would
 * not fit in the field (the booker shortens the note first).
 */
export function withAllergiesLine(note: string | null, date: string, who: string): string | null {
  return withLine(note, `${ALLERGIES_MARKER} ${date} ${who}`)
}

/** The line IWBBookingModify quotes in the trip owner's Task. */
export const MODIFY_MARKER = 'Modify:'

/** The note with "Modify: <date> <what changed>" added, or null when it would not fit. */
export function withModifyLine(note: string | null, date: string, whatChanged: string): string | null {
  const text = whatChanged.replace(/\s+/g, ' ').trim()
  return text ? withLine(note, `${MODIFY_MARKER} ${date} ${text}`) : null
}

/** The line IWBBookingCancel quotes as the reason. */
export const CANCEL_MARKER = 'Cancelled:'

/** The note with "Cancelled: <date> <reason>" added, or null when it would not fit. */
export function withCancelLine(note: string | null, date: string, reason: string): string | null {
  return withLine(note, `${CANCEL_MARKER} ${date} ${reason.replace(/\s+/g, ' ').trim()}`)
}

/**
 * The same, but always fits: for a whole-trip cancellation (no one to ask), the oldest part of a
 * full note is dropped so the cancellation line is kept.
 */
export function withCancelLineForced(note: string | null, date: string, reason: string): string {
  const line = `${CANCEL_MARKER} ${date} ${reason.replace(/\s+/g, ' ').trim()}`.trim().slice(0, NOTE_MAX)
  const fits = withLine(note, line)
  if (fits !== null) return fits
  const room = NOTE_MAX - line.length - 2
  const kept = room > 0 ? (note ?? '').trim().slice(-room) : ''
  return kept ? `…${kept}\n${line}`.slice(-NOTE_MAX) : line
}

/** A cancellation amount typed by a booker ("120", "120,50", "€ 1.050,00") → a number, or null. */
export function parseAmount(text: string): number | null | 'bad' {
  const clean = text.replace(/[€$£\s]/g, '')
  if (!clean) return null
  // A comma as the decimal mark (Italian), with or without dots for thousands.
  const normal = /,\d{1,2}$/.test(clean) ? clean.replace(/\./g, '').replace(',', '.') : clean.replace(/,/g, '')
  const value = Number(normal)
  return Number.isFinite(value) && value >= 0 ? Math.round(value * 100) / 100 : 'bad'
}

/** A line added under the note (Salesforce keeps the 255-character text field on one line). */
function withLine(note: string | null, line: string): string | null {
  const next = note?.trim() ? `${note.trim()}\n${line.trim()}` : line.trim()
  return next.length <= NOTE_MAX ? next : null
}

/**
 * The Supplier Voucher field is a Sugati HYPERLINK formula (HTML, and only once the trip is
 * Booked). Its link, if it is an https link, for a plain "Open voucher" link in the drawer.
 */
export function voucherUrl(html: string | null): string | null {
  const href = /href="([^"]+)"/i.exec(html ?? '')?.[1]?.replace(/&amp;/g, '&') ?? null
  return href && href.startsWith('https://') ? href : null
}

/**
 * The website in Salesforce's "Supplier Contact Details" text ("Phone = …, Email = …, Website =
 * https://…"), if it is an http(s) link.
 */
export function websiteFrom(contact: string | null): string | null {
  const match = /Website\s*=\s*(\S+)/i.exec(contact ?? '')?.[1]?.replace(/[,;]+$/, '') ?? null
  if (!match) return null
  const url = /^https?:\/\//i.test(match) ? match : `https://${match}`
  try {
    return new URL(url).protocol.startsWith('http') ? url : null
  } catch {
    return null
  }
}

/**
 * A Salesforce validation message in the reader's language. IWB's rules are written
 * "English. / Italiano." so one message serves both teams; anything else is shown as is.
 */
export function ruleMessage(message: string, locale: Locale): string {
  const parts = message.split(' / ')
  if (parts.length !== 2) return message.trim()
  return (locale === 'it' ? parts[1] : parts[0]).trim()
}

/**
 * The message a Salesforce rule gave when it refused a save, from the client's error text
 * ("PATCH /services/... failed: <message>"), or null if the failure was not a rule.
 */
export function refusedBecause(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null
  const code = (error as { errorCode?: string }).errorCode
  const text = (error as { message?: string }).message ?? ''
  if (code !== 'FIELD_CUSTOM_VALIDATION_EXCEPTION') return null
  const at = text.indexOf('failed: ')
  return (at >= 0 ? text.slice(at + 'failed: '.length) : text).trim() || null
}
