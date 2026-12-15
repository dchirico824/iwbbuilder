import { describe, expect, it } from 'vitest'

import { AfterBookingError, afterBookingKeys, cleanCardUsed, parseCost, toAfterBookingFields, type AfterBookingEdit } from './after-booking'

const blank: AfterBookingEdit = {
  trainNumber: '',
  travelClass: '',
  arrivalTime: '',
  seats: '',
  bookedTime: '',
  cardUsed: '',
  actualCost: '',
  actualCostCurrency: 'EUR',
}

describe('afterBookingKeys', () => {
  it('shows train boxes on rail lines and actual cost everywhere', () => {
    expect(afterBookingKeys('Rail')).toEqual(['trainNumber', 'travelClass', 'arrivalTime', 'seats', 'actualCost'])
    expect(afterBookingKeys('Accommodation')).toEqual(['cardUsed', 'actualCost'])
    expect(afterBookingKeys('Dinner Reservation')).toEqual(['bookedTime', 'actualCost'])
    expect(afterBookingKeys('Int Flight')).toEqual(['travelClass', 'actualCost'])
    expect(afterBookingKeys('Tour')).toEqual(['actualCost'])
    expect(afterBookingKeys('Private Road Transfer')).toEqual(['actualCost'])
  })
})

describe('parseCost', () => {
  it('reads European and US formats', () => {
    expect(parseCost('€100.00')).toBe(100)
    expect(parseCost('1.234,50')).toBe(1234.5)
    expect(parseCost('1,234.50')).toBe(1234.5)
    expect(parseCost('1.234')).toBe(1234)
    expect(parseCost('77')).toBe(77)
    expect(parseCost(' ')).toBeNull()
    expect(parseCost('about 50')).toBeNaN()
  })
})

describe('cleanCardUsed', () => {
  it('keeps a label and last 4 digits', () => {
    expect(cleanCardUsed('VISA 4980')).toBe('VISA 4980')
    expect(cleanCardUsed('')).toBeNull()
  })
  it('refuses anything that could be a full card number', () => {
    expect(() => cleanCardUsed('4111 1111 1111 1111')).toThrow(AfterBookingError)
    expect(() => cleanCardUsed('VISA 49801')).toThrow(AfterBookingError)
  })
})

describe('toAfterBookingFields', () => {
  it('writes a train line', () => {
    expect(
      toAfterBookingFields('Rail', { ...blank, trainNumber: ' FR 9414 ', travelClass: 'Standard', arrivalTime: '11:11', seats: 'Coach 5, 3A/3B', actualCost: '100', actualCostCurrency: 'eur' }),
    ).toEqual({
      sugati__SB_Train__c: 'FR 9414',
      sugati__SB_Class__c: 'Standard',
      sugati__S_SB_To_Time__c: '11:11:00.000Z',
      sugati__SB_To_Time__c: '11:11',
      IWB_Seats__c: 'Coach 5, 3A/3B',
      IWB_Actual_Cost__c: 100,
      IWB_Actual_Cost_Currency__c: 'EUR',
    })
  })
  it('only writes the booked time on a restaurant when one is given', () => {
    expect(toAfterBookingFields('Dinner Reservation', blank)).toEqual({ IWB_Actual_Cost__c: null, IWB_Actual_Cost_Currency__c: null })
    expect(toAfterBookingFields('Dinner Reservation', { ...blank, bookedTime: '20:30' })).toMatchObject({ sugati__S_SB_From_Time__c: '20:30:00.000Z', sugati__SB_From_Time__c: '20:30' })
  })
  it('never writes fields for boxes the line does not show', () => {
    expect(Object.keys(toAfterBookingFields('Tour', { ...blank, trainNumber: 'X', cardUsed: 'VISA 1234' }))).toEqual(['IWB_Actual_Cost__c', 'IWB_Actual_Cost_Currency__c'])
  })
  it('refuses bad times, amounts and currencies', () => {
    expect(() => toAfterBookingFields('Rail', { ...blank, arrivalTime: '25:00' })).toThrow(AfterBookingError)
    expect(() => toAfterBookingFields('Tour', { ...blank, actualCost: 'lots' })).toThrow(AfterBookingError)
    expect(() => toAfterBookingFields('Tour', { ...blank, actualCost: '10', actualCostCurrency: 'CHF' })).toThrow(AfterBookingError)
  })
})
