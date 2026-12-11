import { describe, expect, it } from 'vitest'

import { NOTE_MAX, parseAmount, withCancelLine, withCancelLineForced, websiteFrom, withModifyLine, voucherUrl, allergiesChecked, isRestaurant, refusedBecause, ruleMessage, showsTickets, withAllergiesLine } from './booking-confirm'
import { SalesforceError } from './salesforce/client'

describe('which fields a line shows', () => {
  it('PNR and ticket number on trains, flights and ferries only', () => {
    expect(showsTickets('Rail')).toBe(true)
    expect(showsTickets('Int Flight')).toBe(true)
    expect(showsTickets('Ferry')).toBe(true)
    expect(showsTickets('Accommodation')).toBe(false)
    expect(showsTickets(null)).toBe(false)
  })
  it('the allergies tick on restaurant lines', () => {
    expect(isRestaurant('Dinner Reservation')).toBe(true)
    expect(isRestaurant('Lunch Reservation')).toBe(true)
    expect(isRestaurant('Tour')).toBe(false)
  })
})

describe('allergies line in the note', () => {
  it('adds the line under an existing note', () => {
    expect(withAllergiesLine('Window table', '2026-12-11', 'Gino Rossi')).toBe('Window table\nAllergies checked: 2026-12-11 Gino Rossi')
  })
  it('is the whole note when there was none', () => {
    expect(withAllergiesLine(null, '2026-12-11', 'Gino')).toBe('Allergies checked: 2026-12-11 Gino')
    expect(withAllergiesLine('  ', '2026-12-11', 'Gino')).toBe('Allergies checked: 2026-12-11 Gino')
  })
  it('refuses when the field would overflow', () => {
    expect(withAllergiesLine('x'.repeat(NOTE_MAX - 10), '2026-12-11', 'Gino')).toBeNull()
  })
  it('is recognised once written', () => {
    expect(allergiesChecked(withAllergiesLine('Table for 4', '2026-12-11', 'Gino'))).toBe(true)
    expect(allergiesChecked('Allergies: none mentioned')).toBe(false)
    expect(allergiesChecked(null)).toBe(false)
  })
})

describe('modify line in the note', () => {
  it('adds what changed, dated, on its own line', () => {
    expect(withModifyLine('Window table', '2026-12-11', '  4 people,\n not 2 ')).toBe('Window table\nModify: 2026-12-11 4 people, not 2')
  })
  it('needs some text, and must fit', () => {
    expect(withModifyLine(null, '2026-12-11', '   ')).toBeNull()
    expect(withModifyLine('x'.repeat(NOTE_MAX - 5), '2026-12-11', 'more')).toBeNull()
  })
})

describe('cancellation', () => {
  it('reads amounts the way both teams type them', () => {
    expect(parseAmount('120')).toBe(120)
    expect(parseAmount('120,50')).toBe(120.5)
    expect(parseAmount('€ 1.050,00')).toBe(1050)
    expect(parseAmount('1,050.25')).toBe(1050.25)
    expect(parseAmount('')).toBeNull()
    expect(parseAmount('abc')).toBe('bad')
    expect(parseAmount('-5')).toBe('bad')
  })
  it('adds the reason line, or refuses when the note is full', () => {
    expect(withCancelLine('Window table', '2026-12-11', ' client  ill ')).toBe('Window table\nCancelled: 2026-12-11 client ill')
    expect(withCancelLine('x'.repeat(NOTE_MAX - 5), '2026-12-11', 'ill')).toBeNull()
  })
  it('a whole-trip cancellation always keeps the reason, trimming the oldest note text', () => {
    const forced = withCancelLineForced('x'.repeat(NOTE_MAX), '2026-12-11', 'trip cancelled by client')
    expect(forced.length).toBeLessThanOrEqual(NOTE_MAX)
    expect(forced.endsWith('Cancelled: 2026-12-11 trip cancelled by client')).toBe(true)
    expect(withCancelLineForced(null, '2026-12-11', 'x')).toBe('Cancelled: 2026-12-11 x')
  })
})

describe('supplier website', () => {
  it('takes the website out of the contact details text', () => {
    expect(websiteFrom('Phone = +39 06 588861, Email = a@b.com, Website = https://www.vretreats.com/en/donna-camilla-savelli/')).toBe('https://www.vretreats.com/en/donna-camilla-savelli/')
    expect(websiteFrom('Website = www.example.it,')).toBe('https://www.example.it')
    expect(websiteFrom('Phone = 1')).toBeNull()
    expect(websiteFrom(null)).toBeNull()
  })
})

describe('supplier voucher link', () => {
  it('takes the https link out of the formula HTML', () => {
    expect(voucherUrl('<a href="https://x.my.salesforce.com/apex/sugati__SupplierVouchers?id=006&amp;sbid=a1r" target="_blank">TEST- Trip</a>'))
      .toBe('https://x.my.salesforce.com/apex/sugati__SupplierVouchers?id=006&sbid=a1r')
    expect(voucherUrl('')).toBeNull()
    expect(voucherUrl('<a href="javascript:alert(1)">x</a>')).toBeNull()
  })
})

describe('Salesforce rule messages', () => {
  const both = 'Enter the reservation reference. / Inserisci il codice di prenotazione.'
  it('shows the half in the reader’s language', () => {
    expect(ruleMessage(both, 'en')).toBe('Enter the reservation reference.')
    expect(ruleMessage(both, 'it')).toBe('Inserisci il codice di prenotazione.')
    expect(ruleMessage('Only one language.', 'it')).toBe('Only one language.')
  })
  it('pulls the message out of a refused save', () => {
    const error = new SalesforceError(`PATCH /services/data/v68.0/sobjects/x/a1r failed: ${both}`, 400, 'FIELD_CUSTOM_VALIDATION_EXCEPTION')
    expect(refusedBecause(error)).toBe(both)
    expect(refusedBecause(new SalesforceError('GET failed: boom', 500, 'UNKNOWN_EXCEPTION'))).toBeNull()
    expect(refusedBecause(new Error('x'))).toBeNull()
  })
})
