import { describe, expect, it } from 'vitest'

import { adaptRecordTypes } from './templates'

describe('adaptRecordTypes', () => {
  const recordTypes = [
    { Id: 'RT_FREE', Name: 'Free Time', IsActive: true },
    { Id: 'RT_LEISURE', Name: 'Days at Leisure', IsActive: false },
    { Id: 'RT_IMAGE', Name: 'Image', IsActive: false },
    { Id: 'RT_HOTEL', Name: 'Accommodation', IsActive: true },
  ]

  it('moves Days at Leisure lines to Free Time, drops inactive types with no replacement, keeps the rest', () => {
    const lines = [
      { id: '1', recordTypeId: 'RT_HOTEL', recordTypeName: 'Accommodation', title: 'Hotel' },
      { id: '2', recordTypeId: 'RT_LEISURE', recordTypeName: 'Days at Leisure', title: 'Il Faro lighthouse hike' },
      { id: '3', recordTypeId: 'RT_IMAGE', recordTypeName: 'Image', title: 'Mount Fuji' },
    ]
    expect(adaptRecordTypes(lines, recordTypes)).toEqual([
      { id: '1', recordTypeId: 'RT_HOTEL', recordTypeName: 'Accommodation', title: 'Hotel' },
      { id: '2', recordTypeId: 'RT_FREE', recordTypeName: 'Free Time', title: 'Il Faro lighthouse hike' },
    ])
  })
})
