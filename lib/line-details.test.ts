import { describe, expect, it } from 'vitest'

import { hhmm, isCarService, lineDetails, pickTime, showsSupplier, type LineFacts } from './line-details'

const blank: LineFacts = {
  componentType: null,
  serviceDate: null,
  toDate: null,
  fromTime: null,
  toTime: null,
  nights: null,
  roomType: null,
  roomDetails: null,
  rooms: null,
  fromPlace: null,
  toPlace: null,
  travelClass: null,
  trainNumber: null,
  flightNumber: null,
  vehicle: null,
  pickupPoint: null,
  dropOffPoint: null,
  driverName: null,
  tripPax: null,
}

describe('hhmm / pickTime', () => {
  it('reads a Sugati Time and a text time', () => {
    expect(hhmm('09:30:00.000Z')).toBe('09:30')
    expect(hhmm('18:05')).toBe('18:05')
    expect(hhmm('soon')).toBeNull()
    expect(hhmm(null)).toBeNull()
  })
  it('prefers the Time field Build writes, then the text field', () => {
    expect(pickTime('20:00:00.000Z', '19:00')).toBe('20:00')
    expect(pickTime(null, '19:00')).toBe('19:00')
    expect(pickTime(null, null)).toBeNull()
  })
})

describe('lineDetails', () => {
  it('hotel: check-in, check-out, nights and room', () => {
    expect(
      lineDetails({ ...blank, componentType: 'Accommodation', serviceDate: '2027-05-01', toDate: '2027-05-04', nights: 3, roomType: 'Superior Room', rooms: 1 }),
    ).toEqual([
      ['checkIn', '2027-05-01'],
      ['checkOut', '2027-05-04'],
      ['nights', '3'],
      ['roomType', 'Superior Room'],
      ['rooms', '1'],
    ])
  })
  it('train: times, stations, class and number', () => {
    expect(
      lineDetails({ ...blank, componentType: 'Rail', serviceDate: '2027-05-04', fromTime: '10:15', toTime: '11:50', fromPlace: 'Roma Termini', toPlace: 'Firenze S.M. Novella', travelClass: 'Business', trainNumber: 'FR 9521' }),
    ).toEqual([
      ['date', '2027-05-04'],
      ['departs', '10:15'],
      ['arrives', '11:50'],
      ['from', 'Roma Termini'],
      ['to', 'Firenze S.M. Novella'],
      ['travelClass', 'Business'],
      ['trainNumber', 'FR 9521'],
    ])
  })
  it('car service: pickup time and route', () => {
    expect(lineDetails({ ...blank, componentType: 'Private Road Transfer', serviceDate: '2027-05-04', fromTime: '09:00', fromPlace: 'Hotel Metropole', toPlace: 'Florence', vehicle: 'Mercedes V-Class' }).map(([k]) => k)).toEqual([
      'date',
      'pickupTime',
      'from',
      'to',
      'vehicle',
    ])
  })
  it('dinner: date, time and party size, no supplier', () => {
    expect(lineDetails({ ...blank, componentType: 'Dinner Reservation', serviceDate: '2027-05-02', fromTime: '20:00', tripPax: 4 })).toEqual([
      ['date', '2027-05-02'],
      ['time', '20:00'],
      ['partySize', '4'],
    ])
    expect(showsSupplier('Dinner Reservation')).toBe(false)
    expect(showsSupplier('Accommodation')).toBe(true)
  })
  it('leaves blanks out', () => {
    expect(lineDetails({ ...blank, componentType: 'Tour' })).toEqual([])
  })
  it('car services get the pickup box', () => {
    expect(isCarService('Private Road Transfer')).toBe(true)
    expect(isCarService('Tour')).toBe(false)
  })
})
