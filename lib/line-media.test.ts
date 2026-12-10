import { describe, expect, it } from 'vitest'

import { lineImageUrl, mapPrecision, mapsUrl } from './line-media'

describe('line photo', () => {
  it('proxies Salesforce Files and keeps https external images', () => {
    expect(lineImageUrl({ sugati__S_SBI_Image_URL__c: '/sfc/servlet.shepherd/version/download/068P100000hNPhkIAG' })).toBe(
      '/api/line-image/068P100000hNPhkIAG',
    )
    expect(lineImageUrl({ sugati__SBI_Is_External_Image__c: true, sugati__SBI_External_Image_URL__c: 'https://img.example/a.jpg' })).toBe(
      'https://img.example/a.jpg',
    )
    expect(lineImageUrl({ sugati__SBI_Is_External_Image__c: true, sugati__SBI_External_Image_URL__c: 'javascript:alert(1)' })).toBeNull()
    expect(lineImageUrl(null)).toBeNull()
  })
})

describe('maps link', () => {
  it('prefers the place own Google Maps URL, then coordinates, then a name search', () => {
    expect(mapsUrl({ googleMapUrl: 'https://maps.app.goo.gl/abc' })).toBe('https://maps.app.goo.gl/abc')
    expect(mapsUrl({ googleMapUrl: 'https://evil.example' , latitude: '41.9', longitude: '12.5' })).toBe(
      'https://www.google.com/maps/search/?api=1&query=41.9,12.5',
    )
    expect(mapsUrl({ latitude: 0, longitude: 0, name: 'Hotel Argentina' }, { name: null, city: 'Rome' })).toBe(
      'https://www.google.com/maps/search/?api=1&query=Hotel%20Argentina',
    )
    expect(mapsUrl({ name: 'Da Enzo', city: 'Rome' })).toBe('https://www.google.com/maps/search/?api=1&query=Da%20Enzo%2C%20Rome')
    expect(mapsUrl({ name: 'Hotel X', address: 'Via Roma 1, Rome', city: 'Rome' })).toBe(
      'https://www.google.com/maps/search/?api=1&query=Hotel%20X%2C%20Via%20Roma%201%2C%20Rome',
    )
    expect(mapsUrl({ name: null })).toBeNull()
  })
})
describe('map precision', () => {
  it('calls own Maps URLs and coordinates exact, name searches approximate', () => {
    expect(mapPrecision('https://maps.app.goo.gl/abc')).toBe('exact')
    expect(mapPrecision(mapsUrl({ latitude: '41.9', longitude: '12.5' })!)).toBe('exact')
    expect(mapPrecision(mapsUrl({ name: 'Da Enzo', city: 'Rome' })!)).toBe('approximate')
    expect(mapPrecision('not a url')).toBe('approximate')
  })
})