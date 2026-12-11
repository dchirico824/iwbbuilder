import { describe, expect, it } from 'vitest'

import { checkNewTrip, citiesValue, closeDateFor, defaultTripName, type NewTripInput } from './new-trip'

const base: NewTripInput = {
  contactId: '003P100000p9GmYIAU',
  newClient: null,
  name: 'TEST- Sarah Jones - Italy',
  departureDate: '2027-09-10',
  returnDate: '2027-09-20',
  adults: 2,
  children: 0,
  cities: 'Rome, Florence',
  ownerId: '005QH00000ANN23YAH',
}

describe('new trip', () => {
  it('accepts a complete form; departure and return are required', () => {
    expect(checkNewTrip(base)).toBeNull()
    expect(checkNewTrip({ ...base, departureDate: '', returnDate: '' })).toBe('dates')
    expect(checkNewTrip({ ...base, returnDate: '' })).toBe('dates')
    expect(checkNewTrip({ ...base, departureDate: '2027-9-10' })).toBe('dates')
  })

  it('needs a client: an existing one, or a new one with a last name and a valid email', () => {
    expect(checkNewTrip({ ...base, contactId: null })).toBe('client')
    const fresh = { firstName: 'Sarah', lastName: '', email: '', phone: '' }
    expect(checkNewTrip({ ...base, contactId: null, newClient: fresh })).toBe('clientName')
    expect(checkNewTrip({ ...base, contactId: null, newClient: { ...fresh, lastName: 'Jones', email: 'nope' } })).toBe('email')
    expect(checkNewTrip({ ...base, contactId: null, newClient: { ...fresh, lastName: 'Jones' } })).toBeNull()
  })

  it('rejects a return before departure and an empty party', () => {
    expect(checkNewTrip({ ...base, returnDate: '2027-09-01' })).toBe('returnBeforeDeparture')
    expect(checkNewTrip({ ...base, adults: 0 })).toBe('adults')
  })

  it('formats cities, the name and the close date like the web form', () => {
    expect(citiesValue('Rome, Florence ;Venice\nRome')).toBe('Rome; Florence; Venice')
    expect(citiesValue('  ')).toBeNull()
    expect(defaultTripName('Sarah Jones')).toBe('Sarah Jones - Italy')
    expect(closeDateFor(new Date('2026-12-10T12:00:00Z'))).toBe('2027-03-10')
  })
})