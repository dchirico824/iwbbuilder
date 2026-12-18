import { describe, expect, it } from 'vitest'

import {
  activityFields,
  checkNewItem,
  nameSimilarity,
  normaliseWebsite,
  objectFor,
  rankSimilar,
  searchWords,
  supplierFields,
} from './new-library-item'

const ROME = 'a0yQH000001RomeAAA'
const FLORENCE = 'a0yQH000001FlorAAA'

describe('objectFor', () => {
  it('stays and transfers are suppliers; tours and places are activities; others have no library', () => {
    expect(['stay', 'car', 'tour', 'lunch', 'drinks', 'gelato', 'dinner', 'rail', 'note'].map((k) => objectFor(k as never))).toEqual([
      'supplier', 'supplier', 'activity', 'activity', 'activity', 'activity', 'activity', null, null,
    ])
  })
})

describe('checkNewItem', () => {
  const ok = { name: 'Hotel Artemide', whereToGoId: ROME }
  it('needs a name and a city', () => {
    expect(checkNewItem('stay', ok)).toBeNull()
    expect(checkNewItem('stay', { ...ok, name: ' x ' })).toBe('name')
    expect(checkNewItem('stay', { ...ok, whereToGoId: '' })).toBe('city')
  })
  it('checks email, website and stars', () => {
    expect(checkNewItem('stay', { ...ok, email: 'info@artemide' })).toBe('email')
    expect(checkNewItem('stay', { ...ok, website: 'not a site' })).toBe('website')
    expect(checkNewItem('stay', { ...ok, website: 'www.hotelartemide.it' })).toBeNull()
    expect(checkNewItem('stay', { ...ok, rating: '6' })).toBe('rating')
  })
  it('a tour needs a supplier, existing or new', () => {
    expect(checkNewItem('tour', ok)).toBe('supplier')
    expect(checkNewItem('tour', { ...ok, supplierId: 'a23000000000001' })).toBeNull()
    expect(checkNewItem('tour', { ...ok, newSupplier: { name: 'Walks Co' } })).toBeNull()
    expect(checkNewItem('tour', { ...ok, newSupplier: { name: 'Walks Co', email: 'bad' } })).toBe('supplierEmail')
  })
})

describe('duplicate search', () => {
  it('searches on the two longest words that say something', () => {
    expect(searchWords('Hotel Artemide Roma')).toEqual(['artemide', 'roma'])
    expect(searchWords('Ristorante Da Enzo al 29')).toEqual(['enzo'])
  })
  it('ignores generic words and accents when comparing names', () => {
    expect(nameSimilarity('Hotel Artemide', 'Artemide')).toBe(1)
    expect(nameSimilarity('Caffè Sant’Eustachio', 'Caffe Sant Eustachio')).toBe(1)
    expect(nameSimilarity('Hotel Artemide', 'Hotel Raphael')).toBe(0)
  })
  it('puts an exact same-city match first and flags it', () => {
    const ranked = rankSimilar('Hotel Artemide', ROME, [
      { id: '1', name: 'Artemide Suites', cityId: FLORENCE, cityName: 'Florence', type: 'Lodging' },
      { id: '2', name: 'hotel artemide', cityId: ROME, cityName: 'Rome', type: 'Lodging' },
      { id: '3', name: 'Hotel Raphael', cityId: ROME, cityName: 'Rome', type: 'Lodging' },
    ])
    expect(ranked.map((item) => [item.id, item.exact, item.sameCity])).toEqual([
      ['2', true, true],
      ['1', false, false],
    ])
  })
})

describe('fields', () => {
  it('a new hotel: Lodging supplier in euros with its contacts', () => {
    expect(
      supplierFields({ name: ' Hotel Artemide ', recordTypeId: 'RT', whereToGoId: ROME, phone: '+39 06 489911', website: 'hotelartemide.it', rating: '4' }),
    ).toEqual({
      Name: 'Hotel Artemide',
      RecordTypeId: 'RT',
      sugati__S_Supplier_Currency__c: 'EUR',
      sugati__S_Where_to_go__c: ROME,
      sugati__S_Phone__c: '+39 06 489911',
      sugati__S_Website__c: 'https://hotelartemide.it',
      sugati__S_Rating__c: '4',
    })
  })
  it('a new aperitivo place: tagged so the slot lists it, no supplier', () => {
    const fields = activityFields('drinks', { name: 'Freni e Frizioni', whereToGoId: ROME, neighborhood: 'Trastevere', extraCategories: ['Wine Bar', 'Nope'] }, null)
    expect(fields).toEqual({
      Name: 'Freni e Frizioni',
      sugati__WH_Where_to_go__c: ROME,
      Neighborhood__c: 'Trastevere',
      sugati__S_WH_Excursion_Categories__c: 'Aperitivo;Wine Bar',
      Labels_Tags__c: 'Aperitivo, Wine Bar',
    })
  })
  it('a new tour: with its supplier and meeting point', () => {
    expect(activityFields('tour', { name: 'Vatican at dawn', whereToGoId: ROME, meetingPoint: 'Piazza Risorgimento' }, 'SUP')).toEqual({
      Name: 'Vatican at dawn',
      sugati__WH_Where_to_go__c: ROME,
      sugati__WH_Supplier__c: 'SUP',
      Meeting_Point__c: 'Piazza Risorgimento',
    })
  })
  it('websites get https:// when typed without it', () => {
    expect(normaliseWebsite('http://x.it')).toBe('http://x.it')
    expect(normaliseWebsite(' www.x.it ')).toBe('https://www.x.it')
    expect(normaliseWebsite('')).toBe('')
  })
})

describe('Derek, Dec 18 2026: city lines and map links', () => {
  it('saves a new city line as City Info with no supplier, never as an attraction', () => {
    const fields = activityFields('sight', { name: 'Welcome to Florence', whereToGoId: 'a0Z000000000FLRAAA' }, null)
    expect(fields.sugati__S_WH_Excursion_Categories__c).toBe('City Info')
    expect(fields.Labels_Tags__c).toBe('City Info')
    expect(fields.sugati__WH_Supplier__c).toBeUndefined()
  })

  it('keeps a pasted Google Maps link on a place, and refuses another site', () => {
    const fields = activityFields('sight', { name: 'Welcome to Florence', whereToGoId: 'a0Z000000000FLRAAA', mapUrl: 'https://maps.app.goo.gl/abc' }, null)
    expect(fields.sugati_journey__WH_Google_Map_URL__c).toBe('https://maps.app.goo.gl/abc')
    expect(checkNewItem('sight', { name: 'Welcome to Florence', whereToGoId: 'a0Z000000000FLRAAA', mapUrl: 'https://example.com/x' })).toBe('mapUrl')
  })

  it('pins a new hotel from a full Google Maps link', () => {
    const fields = supplierFields({ name: 'Hotel Nuovo', recordTypeId: '012000000000000AAA', whereToGoId: null, mapUrl: 'https://www.google.com/maps/place/x/@41.9,12.49,17z' })
    expect([fields.sugati__S_Latitude__c, fields.sugati__S_Longitude__c]).toEqual(['41.9', '12.49'])
  })
})
