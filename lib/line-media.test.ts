import { describe, expect, it } from 'vitest'

import { coordsFromMapsUrl, distanceKm, formatDistance, isGoogleMapsUrl, lineImageUrl, mapEmbedUrl, mapPrecision, mapQuery, mapsUrl, queryPoint } from './line-media'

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
describe('inline map', () => {
  it('uses coordinates first, else a name search, skipping a city the address already names', () => {
    expect(mapQuery({ name: 'Roscioli', latitude: 41.894, longitude: 12.474 })).toBe('41.894,12.474')
    expect(mapQuery({ name: 'Roscioli', latitude: 0, longitude: 0 }, { latitude: '41.9', longitude: '12.5' })).toBe('41.9,12.5')
    expect(mapQuery({ name: 'Roscioli', address: 'Via dei Giubbonari 21, Rome', city: 'Rome' })).toBe('Roscioli, Via dei Giubbonari 21, Rome')
    expect(mapQuery({ address: 'Somewhere' })).toBeNull()
    expect(queryPoint('41.9,12.5')).toEqual({ lat: 41.9, lng: 12.5 })
    expect(queryPoint('Roscioli, Rome')).toBeNull()
  })

  it('embeds the place, or the walking route from the previous stop', () => {
    expect(mapEmbedUrl('41.9,12.5')).toBe('https://maps.google.com/maps?q=41.9%2C12.5&z=15&output=embed')
    expect(mapEmbedUrl('B', 'A')).toBe('https://maps.google.com/maps?saddr=A&daddr=B&dirflg=w&output=embed')
  })

  it('measures distance between two coordinate queries', () => {
    // Vatican Museums to Pantheon: about 2.1 km as the crow flies.
    const km = distanceKm('41.9065,12.4536', '41.8986,12.4769')
    expect(km).toBeGreaterThan(1.9)
    expect(km).toBeLessThan(2.3)
    expect(distanceKm('41.9,12.5', 'Roscioli')).toBeNull()
    expect(formatDistance(0.347)).toBe('350 m')
    expect(formatDistance(2.14)).toBe('2.1 km')
  })
})

describe('pasted Google Maps links (Derek, Dec 18 2026)', () => {
  it('knows a Google Maps link', () => {
    expect(isGoogleMapsUrl('https://maps.app.goo.gl/abc123')).toBe(true)
    expect(isGoogleMapsUrl('https://www.google.com/maps/place/Hotel+Artemide/@41.9,12.49,17z')).toBe(true)
    expect(isGoogleMapsUrl('https://example.com/maps')).toBe(false)
  })

  it('reads the coordinates from a full link, none from a short one', () => {
    expect(coordsFromMapsUrl('https://www.google.com/maps/place/Hotel+Artemide/@41.9001,12.4935,17z/data=!3d41.9003!4d12.4937')).toEqual({ lat: 41.9003, lng: 12.4937 })
    expect(coordsFromMapsUrl('https://www.google.com/maps/@43.7696,11.2558,15z')).toEqual({ lat: 43.7696, lng: 11.2558 })
    expect(coordsFromMapsUrl('https://www.google.com/maps/search/?api=1&query=45.43,12.33')).toEqual({ lat: 45.43, lng: 12.33 })
    expect(coordsFromMapsUrl('https://maps.app.goo.gl/abc123')).toBeNull()
  })
})
