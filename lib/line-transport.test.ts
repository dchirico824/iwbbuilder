import { describe, expect, it } from 'vitest'

import { checkTransport, describeTransport, isFlight, isTransport, missingEnds, needsFromTo, transportFields, transportFromRow, type LineTransport } from './line-transport'

const STATION = 'a05P100000n2U7VIAU'
const STATION_2 = 'a05P100000n2U7bIAE'
const CITY = 'a2QQH0000071htJ2AQ'

describe('isTransport / isFlight', () => {
  it('knows the transport record types', () => {
    expect(isTransport('Rail')).toBe(true)
    expect(isTransport('Private Road Transfer')).toBe(true)
    expect(isTransport('Excursion')).toBe(false)
    expect(isFlight('Int Flight')).toBe(true)
    expect(isFlight('Rail')).toBe(false)
  })
})

describe('checkTransport', () => {
  it('accepts an empty change and a valid one', () => {
    expect(checkTransport({})).toBeNull()
    expect(checkTransport({ checkIn: '07:45', flightNo: 'UA18', fromStationId: STATION, toCityId: CITY })).toBeNull()
  })

  it('refuses a bad check-in time, too-long text and a non-station id', () => {
    expect(checkTransport({ checkIn: '7:45' })).toBe('badCheckIn')
    expect(checkTransport({ checkIn: '24:00' })).toBe('badCheckIn')
    expect(checkTransport({ flightNo: 'FR 1234 5678' })).toBe('tooLong')
    expect(checkTransport({ fromStationId: CITY })).toBe('badPlace')
  })
})

describe('transportFields', () => {
  it('sets a station and replaces the hotel on that side', () => {
    expect(transportFields({ fromStationId: STATION, toStationId: STATION_2 })).toEqual({
      sugati__SB_Departure_Airport_l__c: STATION,
      sugati__S_SB_From_Supplier__c: null,
      sugati__SB_Arrival_Airport_l__c: STATION_2,
      sugati__S_SB_To_Supplier__c: null,
    })
  })

  it('a To city clears the To station (it would show first), unless a station is set too', () => {
    expect(transportFields({ toCityId: CITY })).toEqual({
      sugati__S_SB_To_Where_to_go__c: CITY,
      sugati__S_SB_To_Supplier__c: null,
      sugati__SB_Arrival_Airport_l__c: null,
    })
    expect(transportFields({ toCityId: CITY, toStationId: STATION })).toMatchObject({ sugati__SB_Arrival_Airport_l__c: STATION })
  })

  it('clears a station without touching the hotel, and trims text (empty = none)', () => {
    expect(transportFields({ fromStationId: null, carrier: ' ITA Airways ', bookingRef: '  ', checkIn: '06:30' })).toEqual({
      sugati__SB_Departure_Airport_l__c: null,
      sugati__SB_Carrier__c: 'ITA Airways',
      sugati__SB_Booking_Ref__c: null,
      sugati__SB_Check_In_Time__c: '06:30',
    })
  })

  it('throws on an invalid change', () => {
    expect(() => transportFields({ checkIn: 'soon' })).toThrow('badCheckIn')
  })
})

describe('describeTransport', () => {
  const base: LineTransport = {
    from: 'Roma Termini',
    to: 'Firenze Santa Maria Novella',
    fromStation: null,
    toStation: null,
    toCity: null,
    fromHotel: null,
    toHotel: null,
    carrier: null,
    flightNo: null,
    checkIn: null,
    departureTerminal: null,
    arrivalTerminal: null,
    bookingRef: 'PDWA4N',
  }

  it('shows the route, the flight and the booking ref', () => {
    expect(describeTransport(base)).toBe('Roma Termini → Firenze Santa Maria Novella · Ref PDWA4N')
    expect(describeTransport({ ...base, from: 'Newark (EWR)', to: 'Rome Fiumicino (FCO)', carrier: 'United Airlines', flightNo: 'UA18', bookingRef: null })).toBe(
      'Newark (EWR) → Rome Fiumicino (FCO) · United Airlines UA18',
    )
  })

  it('shows nothing without a destination or details', () => {
    expect(describeTransport({ ...base, to: null, bookingRef: null })).toBe('')
    expect(describeTransport(null)).toBe('')
  })
})

describe('transportFromRow', () => {
  it('reads lookups with their names and blanks empty text', () => {
    const t = transportFromRow({
      sugati__S_SB_From_Place_Location__c: 'Venice',
      sugati__S_SB_To_Place_Location__c: 'Hotel Aquarius',
      sugati__SB_Departure_Airport_l__c: STATION,
      sugati__SB_Departure_Airport_l__r: { Name: 'Roma Termini' },
      sugati__S_SB_To_Supplier__r: { Name: 'Hotel Aquarius' },
      sugati__SB_Flight_No__c: '',
    })
    expect(t.fromStation).toEqual({ id: STATION, name: 'Roma Termini' })
    expect(t.toHotel).toBe('Hotel Aquarius')
    expect(t.toStation).toBeNull()
    expect(t.flightNo).toBeNull()
  })
})

describe('missingEnds (From/To warning)', () => {
  const none: LineTransport = {
    from: 'Rome',
    to: null,
    fromStation: null,
    toStation: null,
    toCity: null,
    fromHotel: null,
    toHotel: null,
    carrier: null,
    flightNo: null,
    checkIn: null,
    departureTerminal: null,
    arrivalTerminal: null,
    bookingRef: null,
  }
  const termini = { id: STATION, name: 'Roma Termini' }

  it('the city Sugati falls back to does not count as a From', () => {
    expect(missingEnds(none)).toBe('both')
  })
  it('a station or hotel sets From; a station, hotel or city sets To', () => {
    expect(missingEnds({ ...none, fromStation: termini })).toBe('to')
    expect(missingEnds({ ...none, toCity: { id: CITY, name: 'Florence' } })).toBe('from')
    expect(missingEnds({ ...none, fromHotel: 'Hotel Artemide', toStation: { id: STATION_2, name: 'Firenze SMN' } })).toBeNull()
  })
  it('lines that are not transport have nothing to warn about', () => {
    expect(missingEnds(null)).toBeNull()
  })
})

describe('needsFromTo', () => {
  it('trains, transfers and ferries; not flights or car hire', () => {
    expect(['Rail', 'Private Road Transfer', 'Ferry', 'Int Flight', 'Dom Flights', 'Car Hire'].map(needsFromTo)).toEqual([true, true, true, false, false, false])
  })
})
