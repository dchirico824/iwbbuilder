/**
 * "Email partner" from the booking drawer (spec section F, Peter Dec 11 2026): a booking request
 * opened in the booker's own mail program (mailto:), not sent by Salesforce (client and partner
 * emails from Salesforce are restricted to +livetest addresses for now). Pure, so it is tested.
 */

import type { Locale } from './i18n'

export interface PartnerEmailFacts {
  supplierEmail: string
  service: string
  clientSurname: string | null
  fromDate: string | null
  toDate: string | null
  fromTime: string | null
  toTime: string | null
  travellers: number | null
  roomType: string | null
  notes: string | null
  reference: string | null
  senderName: string
}

/** "2026-09-13" → "13/09/2026" (both teams read day first). */
function day(iso: string | null): string | null {
  if (!iso) return null
  const [y, m, d] = iso.slice(0, 10).split('-')
  return y && m && d ? `${d}/${m}/${y}` : iso
}

const TEXT = {
  en: {
    subject: 'Booking request',
    hello: 'Hello,',
    ask: 'We would like to request the following booking:',
    service: 'Service',
    dates: 'Date',
    to: 'to',
    time: 'Time',
    guests: 'Guests',
    room: 'Room',
    notes: 'Notes',
    ref: 'Our reference',
    close: 'Could you please confirm availability and send the confirmation? Thank you.',
    regards: 'Kind regards,',
  },
  it: {
    subject: 'Richiesta di prenotazione',
    hello: 'Buongiorno,',
    ask: 'Vorremmo richiedere la seguente prenotazione:',
    service: 'Servizio',
    dates: 'Data',
    to: 'al',
    time: 'Orario',
    guests: 'Ospiti',
    room: 'Camera',
    notes: 'Note',
    ref: 'Nostro riferimento',
    close: 'Potreste confermarci la disponibilità e inviarci la conferma? Grazie.',
    regards: 'Cordiali saluti,',
  },
} as const

export function partnerEmail(facts: PartnerEmailFacts, locale: Locale): { subject: string; body: string; href: string } {
  const t = TEXT[locale]
  const from = day(facts.fromDate)
  const to = day(facts.toDate)
  const subject = [t.subject, facts.clientSurname, facts.service, from].filter(Boolean).join(' – ')
  const time = [facts.fromTime, facts.toTime].filter(Boolean).join('–')
  const lines = [
    t.hello,
    '',
    t.ask,
    `${t.service}: ${facts.service}`,
    from ? `${t.dates}: ${from}${to && to !== from ? ` ${t.to} ${to}` : ''}` : null,
    time ? `${t.time}: ${time}` : null,
    facts.travellers ? `${t.guests}: ${facts.travellers}${facts.clientSurname ? ` (${facts.clientSurname})` : ''}` : null,
    facts.roomType ? `${t.room}: ${facts.roomType}` : null,
    facts.notes ? `${t.notes}: ${facts.notes}` : null,
    facts.reference ? `${t.ref}: ${facts.reference}` : null,
    '',
    t.close,
    '',
    t.regards,
    facts.senderName || null,
    'Italy With Bella',
  ].filter((line): line is string => line !== null)
  const body = lines.join('\n')
  const href = `mailto:${encodeURIComponent(facts.supplierEmail).replace(/%40/g, '@')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
  return { subject, body, href }
}
