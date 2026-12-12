import { describe, expect, it } from 'vitest'

import { partnerEmail } from './partner-email'

const facts = {
  supplierEmail: 'info@lillotatini.it',
  service: 'Dinner: Ristorante Lillo Tatini',
  clientSurname: 'Tester',
  fromDate: '2027-02-09',
  toDate: '2027-02-09',
  fromTime: '19:30',
  toTime: null,
  travellers: 2,
  roomType: null,
  notes: 'Coeliac (gluten free)',
  reference: 'RF-001586',
  senderName: 'Daniela Cerboncini',
}

describe('partner email', () => {
  it('builds an English request with the facts that matter', () => {
    const mail = partnerEmail(facts, 'en')
    expect(mail.subject).toBe('Booking request – Tester – Dinner: Ristorante Lillo Tatini – 09/02/2027')
    expect(mail.body).toContain('Date: 09/02/2027\n')
    expect(mail.body).toContain('Time: 19:30')
    expect(mail.body).toContain('Guests: 2 (Tester)')
    expect(mail.body).toContain('Our reference: RF-001586')
    expect(mail.body).not.toContain('Room:')
    expect(mail.href.startsWith('mailto:info@lillotatini.it?subject=Booking%20request')).toBe(true)
  })
  it('writes Italian when the switch says IT, with a date range', () => {
    const mail = partnerEmail({ ...facts, toDate: '2027-02-12', roomType: 'Double' }, 'it')
    expect(mail.subject.startsWith('Richiesta di prenotazione – Tester')).toBe(true)
    expect(mail.body).toContain('Data: 09/02/2027 al 12/02/2027')
    expect(mail.body).toContain('Camera: Double')
    expect(mail.body).toContain('Cordiali saluti,')
  })
  it('leaves out what is unknown', () => {
    const mail = partnerEmail({ ...facts, clientSurname: null, fromDate: null, fromTime: null, travellers: null, notes: null, reference: null }, 'en')
    expect(mail.subject).toBe('Booking request – Dinner: Ristorante Lillo Tatini')
    expect(mail.body).not.toMatch(/Date:|Time:|Guests:|Notes:|reference/)
  })
})
