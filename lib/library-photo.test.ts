import { describe, expect, it } from 'vitest'

import { distributionName, photoParent, photoProblem, photoTitle } from './library-photo'

const line = (over: Partial<Parameters<typeof photoParent>[0]>) => ({
  recordTypeName: 'Excursion',
  supplierId: null,
  supplierName: null,
  activityId: null,
  activityName: null,
  ...over,
})

describe('photoParent', () => {
  it("is a stay's hotel, never its activity", () => {
    expect(photoParent(line({ recordTypeName: 'Accommodation', supplierId: 'H', supplierName: 'Hotel Lungarno', activityId: 'A' }))).toEqual({ id: 'H', name: 'Hotel Lungarno' })
  })
  it('is the place or tour for other lines, else the supplier', () => {
    expect(photoParent(line({ activityId: 'A', activityName: "Campo de' Fiori", supplierId: 'S', supplierName: 'Op' }))?.id).toBe('A')
    expect(photoParent(line({ recordTypeName: 'Private Road Transfer', supplierId: 'S', supplierName: 'NCC Roma' }))?.id).toBe('S')
  })
  it('is none for a TBD placeholder or a line with no place', () => {
    expect(photoParent(line({ recordTypeName: 'Accommodation', supplierId: 'T', supplierName: 'Hotel – TBD' }))).toBeNull()
    expect(photoParent(line({}))).toBeNull()
  })
})

describe('photoProblem', () => {
  it('takes JPG, PNG and WEBP up to 10 MB', () => {
    expect(photoProblem({ name: 'a.JPG', size: 10 })).toBeNull()
    expect(photoProblem({ name: 'a.heic', size: 10 })).toBe('type')
    expect(photoProblem({ name: 'a.pdf', size: 10 })).toBe('type')
    expect(photoProblem({ name: 'a.png', size: 11 * 1024 * 1024 })).toBe('tooBig')
    expect(photoProblem({ name: 'a.png', size: 0 })).toBe('empty')
  })
})

describe('naming', () => {
  it('follows the library: "<place> - <file>" and "Itinerary Image <document>"', () => {
    expect(photoTitle('Donna Camilla Savelli Hotel', 'lobby.jpg')).toBe('Donna Camilla Savelli Hotel - lobby')
    expect(distributionName('069X')).toBe('Itinerary Image 069X')
  })
})
