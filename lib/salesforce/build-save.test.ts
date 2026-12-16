import { describe, expect, it } from 'vitest'

import type { SalesforceClient } from './client'
import {
  PriceWriteAttemptedError,
  addOption,
  assertNoPriceFields,
  createLine,
  createPlannedLines,
  moveLines,
  removeLines,
  setLinePlace,
  setLinesNotes,
  setLinesTransport,
  setLinesWhen,
  setDayTitle,
  setPlaces,
  groupAsOptions,
  setLinesDescription,
  updateLineText,
  reorderDay,
  reorderRows,
  setResearchFlag,
  slotOrders,
  fitNote,
} from './build-save'
import { ensureChoiceGroup, nextOptionNumber, nextOrder } from './stamping'
import type { StartLine } from './templates'

interface Write {
  kind: 'create' | 'update' | 'delete'
  sobject: string
  id?: string
  fields: Record<string, unknown>
}

/** Fake client that records writes and replays canned query results. */
function fakeClient(queryResults: unknown[][] = []) {
  const writes: Write[] = []
  const queries: string[] = []
  let queryIndex = 0

  const client: SalesforceClient = {
    async soql<T>(query: string): Promise<T[]> {
      queries.push(query)
      return (queryResults[queryIndex++] ?? []) as T[]
    },
    async create(sobject, fields) {
      writes.push({ kind: 'create', sobject, fields })
      return `new-${writes.length}`
    },
    async update(sobject, id, fields) {
      writes.push({ kind: 'update', sobject, id, fields })
    },
    async createMany(sobject, records) {
      return records.map((fields) => {
        writes.push({ kind: 'create', sobject, fields })
        return `new-${writes.length}`
      })
    },
    async deleteMany(ids) {
      for (const id of ids) writes.push({ kind: 'delete', sobject: '', id, fields: {} })
    },
    async updateMany(sobject, records) {
      for (const { id, fields } of records) writes.push({ kind: 'update', sobject, id, fields })
    },
  }

  return { client, writes, queries }
}

const LINE = {
  tripId: '006TEST',
  recordTypeId: '012ACCOMMODATION',
  day: 1,
  supplierId: 'a23HOTEL',
  whereToGoId: 'a2QROME',
  fromDate: '2027-06-01',
  toDate: '2027-06-04',
}

describe('assertNoPriceFields', () => {
  it('allows ordinary line fields', () => {
    expect(() =>
      assertNoPriceFields({
        sugati__SB_Opportunity__c: '006',
        sugati__SB_Day__c: 1,
        sugati__SB_Order__c: 7,
        Needs_Research__c: true,
      }),
    ).not.toThrow()
  })

  it.each([
    'sugati__SC_Cost__c',
    'sugati__S_SC_Gross_Cost_Supplier_Currency__c',
    'sugati__S_SB_Total_Gross_Sell_Price_Booking__c',
    'sugati__SB_Cost__c',
    'sugati__SB_Option_Price_Before_Discount__c',
  ])('rejects %s', (field) => {
    expect(() => assertNoPriceFields({ [field]: 1500 })).toThrow(PriceWriteAttemptedError)
  })

  it('names every offending field so the error is actionable', () => {
    expect(() =>
      assertNoPriceFields({ sugati__SC_Cost__c: 1, sugati__SB_Sell__c: 2 }),
    ).toThrow(/sugati__SC_Cost__c, sugati__SB_Sell__c/)
  })
})

describe('createLine', () => {
  it('stamps SB_Order__c, which Sugati leaves null on API inserts', async () => {
    const { client, writes } = fakeClient([[{ expr0: 11 }]])

    await createLine(client, LINE)

    expect(writes).toHaveLength(1)
    expect(writes[0].sobject).toBe('sugati__Supplier_Booking__c')
    expect(writes[0].fields.sugati__SB_Order__c).toBe(12)
  })

  it('writes no pricing fields', async () => {
    const { client, writes } = fakeClient([[{ expr0: null }]])

    await createLine(client, LINE)

    const written = Object.keys(writes[0].fields)
    expect(written.some((field) => field.startsWith('sugati__SC_'))).toBe(false)
    expect(written.some((field) => field.startsWith('sugati__S_SB_Total_'))).toBe(false)
  })

  it('leaves itinerary text and booking stage to the Salesforce Flows', async () => {
    const { client, writes } = fakeClient([[{ expr0: 0 }]])

    await createLine(client, LINE)

    const written = Object.keys(writes[0].fields)
    expect(written).not.toContain('sugati__SB_Itinerary_Title__c')
    expect(written).not.toContain('Booking_Stage__c')
    expect(written).not.toContain('Booking_Action_By__c')
  })

  it('starts at 1 on an empty trip', async () => {
    const { client } = fakeClient([[{ expr0: null }]])
    expect(await nextOrder(client, '006EMPTY')).toBe(1)
  })
})

describe('addOption', () => {
  it('reuses an existing choice group and increments the option number', async () => {
    const { client, writes } = fakeClient([
      [{ sugati__S_SB_Supplier_Booking_Choice__c: 'a1pCHOICE' }], // ensureChoiceGroup lookup
      [{ expr0: 1 }], // nextOptionNumber
      [{ sugati__SB_Order__c: 71 }], // the base line's Order
    ])

    await addOption(client, 'a1rBASE', { ...LINE, supplierId: 'a23OTHERHOTEL' })

    expect(writes).toHaveLength(1)
    expect(writes[0].fields.sugati__S_SB_Supplier_Booking_Choice__c).toBe('a1pCHOICE')
    expect(writes[0].fields.sugati__S_SB_Option_Number__c).toBe(2)
    // One above the slot's Order, so the client itinerary shows the included option in the day.
    expect(writes[0].fields.sugati__SB_Order__c).toBe(72)
  })

  it('creates the choice group when the base line has none, as Sugati never does', async () => {
    const { client, writes } = fakeClient([
      [{ sugati__S_SB_Supplier_Booking_Choice__c: null }],
      [{ expr0: 1 }],
      [{ expr0: 2 }],
    ])

    await addOption(client, 'a1rBASE', { ...LINE })

    const choiceCreate = writes.find((write) => write.sobject === 'sugati__Supplier_Booking_Choice__c')
    expect(choiceCreate).toBeDefined()

    // The base line is back-linked as option 1 so the group has an unambiguous included line.
    const backlink = writes.find((write) => write.kind === 'update' && write.id === 'a1rBASE')
    expect(backlink?.fields.sugati__S_SB_Option_Number__c).toBe(1)
  })

  it('copies no cost from the base line', async () => {
    const { client, writes } = fakeClient([
      [{ sugati__S_SB_Supplier_Booking_Choice__c: 'a1pCHOICE' }],
      [{ expr0: 1 }],
      [{ expr0: 1 }],
    ])

    await addOption(client, 'a1rBASE', { ...LINE })

    for (const write of writes) {
      expect(Object.keys(write.fields).some((f) => f.startsWith('sugati__SC_'))).toBe(false)
    }
  })
})

describe('nextOptionNumber', () => {
  it('returns 1 for an empty group', async () => {
    const { client } = fakeClient([[{ expr0: null }]])
    expect(await nextOptionNumber(client, 'a1pCHOICE')).toBe(1)
  })
})

describe('ensureChoiceGroup', () => {
  it('throws when the base line does not exist', async () => {
    const { client } = fakeClient([[]])
    await expect(ensureChoiceGroup(client, 'a1rMISSING')).rejects.toThrow(/not found/)
  })
})

describe('setResearchFlag', () => {
  it('writes only the research flag', async () => {
    const { client, writes } = fakeClient()

    await setResearchFlag(client, 'a1rLINE', true)

    expect(writes).toEqual([
      {
        kind: 'update',
        sobject: 'sugati__Supplier_Booking__c',
        id: 'a1rLINE',
        fields: { Needs_Research__c: true },
      },
    ])
  })
})

describe('reorderDay', () => {
  it('renumbers from the day of the lowest existing order', async () => {
    const { client, writes } = fakeClient([
      [
        { Id: 'a', sugati__SB_Order__c: 9 },
        { Id: 'b', sugati__SB_Order__c: 7 },
        { Id: 'c', sugati__SB_Order__c: 8 },
      ],
    ])

    await reorderDay(client, '006TEST', ['c', 'a', 'b'])

    expect(writes.map((write) => [write.id, write.fields.sugati__SB_Order__c])).toEqual([
      ['c', 7],
      ['a', 8],
      ['b', 9],
    ])
  })

  it('does nothing when given no lines', async () => {
    const { client, writes } = fakeClient()
    await reorderDay(client, '006TEST', [])
    expect(writes).toHaveLength(0)
  })
})

describe('createPlannedLines (Start step)', () => {
  const start = (id: string, extra: Partial<StartLine> = {}): StartLine => ({
    id,
    day: 2,
    order: 1,
    recordTypeId: '012REC',
    recordTypeName: 'Recommendation',
    whereToGoId: 'ROME',
    whereToGoName: 'Rome',
    supplierId: null,
    activityId: 'ACT',
    activityName: null,
    activityTags: null,
    nights: null,
    fromDate: null,
    toDate: null,
    choiceId: null,
    optionNumber: 1,
    itineraryTitle: null,
    itineraryDescription: null,
    itineraryAtAGlance: null,
    bookingNote: null,
    ...extra,
  })
  const plan = (line: StartLine, day: number) => ({ line, day, fromDate: '2027-10-02', toDate: '2027-10-02' })

  it('stamps Order once, writes included options before alternatives, never a price', async () => {
    const { client, writes } = fakeClient([[{ expr0: 7 }]])
    const hotelA = start('a0X000000000000001', { recordTypeName: 'Accommodation', choiceId: 'CH', optionNumber: 1, supplierId: 'HOTEL_A' })
    const hotelB = start('a0X000000000000002', { recordTypeName: 'Accommodation', choiceId: 'CH', optionNumber: 2, supplierId: 'HOTEL_B' })
    const lunch = start('a0X000000000000003', { itineraryTitle: 'Lunch — Trastevere', bookingNote: 'Book for 1pm' })

    const created = await createPlannedLines(client, '006TRIP', [plan(hotelA, 2), plan(hotelB, 2), plan(lunch, 2)])

    expect(created).toBe(3)
    expect(writes.map((w) => w.sobject)).toEqual([
      'sugati__Supplier_Booking_Choice__c',
      'sugati__Supplier_Booking__c',
      'sugati__Supplier_Booking__c',
      'sugati__Supplier_Booking__c',
    ])
    const [, first, second, alternative] = writes.map((w) => w.fields)
    expect([first.sugati__SB_Supplier__c, first.sugati__S_SB_Option_Number__c, first.sugati__SB_Order__c]).toEqual(['HOTEL_A', 1, 8])
    expect([second.sugati__SB_What_to_do__c, second.sugati__SB_Order__c]).toEqual(['ACT', 9])
    // The template's own wording is copied; empty text fields are not sent at all.
    expect([second.sugati__SB_Itinerary_Title__c, second.Booking_Note__c]).toEqual(['Lunch — Trastevere', 'Book for 1pm'])
    expect('sugati__SB_Itinerary_Description__c' in second).toBe(false)
    expect([alternative.sugati__SB_Supplier__c, alternative.sugati__S_SB_Option_Number__c, alternative.sugati__SB_Order__c]).toEqual(['HOTEL_B', 2, 9])
    expect(alternative.sugati__S_SB_Supplier_Booking_Choice__c).toBe(first.sugati__S_SB_Supplier_Booking_Choice__c)
    for (const write of writes) expect(() => assertNoPriceFields(write.fields)).not.toThrow()
    expect(first.sugati__SB_Opportunity__c).toBe('006TRIP')
  })

  it('does nothing for an empty plan', async () => {
    const { client, writes } = fakeClient()
    expect(await createPlannedLines(client, '006TRIP', [])).toBe(0)
    expect(writes).toHaveLength(0)
  })
})

describe('step 2 edits', () => {
  const owned = (ids: string[], day = 2) =>
    ids.map((Id) => ({ Id, sugati__SB_Day__c: day, sugati__SB_From_Date__c: '2027-10-02', sugati__SB_To_Date__c: '2027-10-05' }))

  it('removeLines refuses lines that are not on the trip', async () => {
    const { client, writes } = fakeClient([owned(['L1'])])
    await expect(removeLines(client, '006TRIP', ['L1', 'L2'])).rejects.toThrow('not on this trip')
    expect(writes).toHaveLength(0)
  })

  it('removeLines deletes the row lines', async () => {
    const { client, writes } = fakeClient([owned(['L1', 'L2'])])
    expect(await removeLines(client, '006TRIP', ['L1', 'L2'])).toBe(2)
    expect(writes.map((w) => [w.kind, w.id])).toEqual([
      ['delete', 'L1'],
      ['delete', 'L2'],
    ])
  })

  it('moveLines shifts day and dates together and keeps one Order for the slot', async () => {
    const { client, writes } = fakeClient([owned(['L1', 'L2']), [{ expr0: 40 }]])
    await moveLines(client, '006TRIP', ['L1', 'L2'], 5)
    expect(writes.map((w) => w.fields)).toEqual([
      { sugati__SB_Day__c: 5, sugati__SB_Order__c: 41, sugati__SB_From_Date__c: '2027-10-05', sugati__SB_To_Date__c: '2027-10-08' },
      { sugati__SB_Day__c: 5, sugati__SB_Order__c: 41, sugati__SB_From_Date__c: '2027-10-05', sugati__SB_To_Date__c: '2027-10-08' },
    ])
  })

  it('setPlaces adds new places, keeps ticked ones, removes unticked ones', async () => {
    const slotRows = [
      { Id: 'OLD_A', sugati__SB_Order__c: 4, sugati__S_SB_Supplier_Booking_Choice__c: null, sugati__S_SB_Option_Number__c: 1 },
      { Id: 'new-2', sugati__SB_Order__c: 11, sugati__S_SB_Supplier_Booking_Choice__c: null, sugati__S_SB_Option_Number__c: 1 },
    ]
    const { client, writes } = fakeClient([owned(['OLD_B']), [{ expr0: 10 }], slotRows])
    const result = await setPlaces(
      client,
      { tripId: '006TRIP', day: 3, recordTypeId: '012LUNCH', whereToGoId: 'ROME', fromDate: '2027-10-03' },
      [
        { lineId: 'OLD_A', activityId: 'A' },
        { lineId: 'OLD_B', activityId: 'B' },
      ],
      [
        { activityId: 'A', name: 'Da Enzo' },
        { activityId: 'C', name: 'Roscioli' },
      ],
    )
    expect(result).toEqual({ added: 1, removed: 1 })
    expect(writes[0]).toMatchObject({ kind: 'delete', id: 'OLD_B' })
    expect(writes[1].fields).toMatchObject({
      RecordTypeId: '012LUNCH',
      sugati__SB_Day__c: 3,
      sugati__SB_What_to_do__c: 'C',
      sugati__SB_Itinerary_Title__c: 'Roscioli',
      sugati__SB_Order__c: 11,
    })
    // …and the slot's places become one slot with options: the oldest line is option 1.
    expect(writes.slice(2).map((w) => [w.kind, w.sobject, w.id, w.fields])).toEqual([
      ['create', 'sugati__Supplier_Booking_Choice__c', undefined, {}],
      ['update', 'sugati__Supplier_Booking__c', 'OLD_A', { sugati__S_SB_Supplier_Booking_Choice__c: 'new-3' }],
      [
        'update',
        'sugati__Supplier_Booking__c',
        'new-2',
        { sugati__S_SB_Supplier_Booking_Choice__c: 'new-3', sugati__S_SB_Option_Number__c: 2, sugati__SB_Order__c: 5 },
      ],
    ])
  })

  it("setPlaces puts each new pick's library text on its line", async () => {
    const slotRows = [{ Id: 'new-1', sugati__SB_Order__c: 11, sugati__S_SB_Supplier_Booking_Choice__c: null, sugati__S_SB_Option_Number__c: 1 }]
    const { client, writes } = fakeClient([[{ expr0: 10 }], slotRows])
    await setPlaces(
      client,
      { tripId: '006TRIP', day: 2, recordTypeId: '012APERITIVO' },
      [],
      [{ activityId: 'BARNUM', name: 'Barnum', description: '<p>Cocktails in a former print shop.</p>' }],
    )
    expect(writes).toHaveLength(1)
    expect(writes[0].fields).toMatchObject({ sugati__SB_Itinerary_Description__c: '<p>Cocktails in a former print shop.</p>' })
  })

  it('setPlaces leaves the slot alone when nothing was ticked or unticked', async () => {
    const { client, writes, queries } = fakeClient()
    expect(
      await setPlaces(client, { tripId: '006TRIP', day: 2, recordTypeId: '012APERITIVO' }, [{ lineId: 'A1', activityId: 'A' }], [
        { activityId: 'A', name: 'Barnum' },
      ]),
    ).toEqual({ added: 0, removed: 0 })
    expect(writes).toEqual([])
    expect(queries).toEqual([])
  })

  it('setLinePlace and updateLineText write only what they are given, never a price', async () => {
    const { client, writes } = fakeClient([owned(['L1']), owned(['L1'])])
    await setLinePlace(client, '006TRIP', 'L1', { supplierId: 'HOTEL', title: 'Hotel Artemide' })
    await updateLineText(client, '006TRIP', 'L1', { bookingNote: 'Departure: Morning · Class: First', needsResearch: true })
    expect(writes.map((w) => w.fields)).toEqual([
      { sugati__SB_Itinerary_Title__c: 'Hotel Artemide', sugati__SB_Supplier__c: 'HOTEL' },
      { Booking_Note__c: 'Departure: Morning · Class: First', Needs_Research__c: true },
    ])
  })
})

describe('train departure time', () => {
  it('writes both Sugati From Time fields, and clears them with an empty time', async () => {
    const owned = [{ Id: 'R1', sugati__SB_Day__c: 5, sugati__SB_From_Date__c: null, sugati__SB_To_Date__c: null }]
    const { client, writes } = fakeClient([owned, owned])
    await updateLineText(client, '006TRIP', 'R1', { fromTime: '09:00', bookingNote: 'Class: First' })
    await updateLineText(client, '006TRIP', 'R1', { fromTime: '' })
    expect(writes.map((w) => w.fields)).toEqual([
      { sugati__S_SB_From_Time__c: '09:00:00.000Z', sugati__SB_From_Time__c: '09:00', Booking_Note__c: 'Class: First' },
      { sugati__S_SB_From_Time__c: null, sugati__SB_From_Time__c: null },
    ])
  })

  it('refuses something that is not a time', async () => {
    const { client } = fakeClient([[{ Id: 'R1', sugati__SB_Day__c: 5, sugati__SB_From_Date__c: null, sugati__SB_To_Date__c: null }]])
    await expect(updateLineText(client, '006TRIP', 'R1', { fromTime: 'morning' })).rejects.toThrow('Not a time')
  })
})
describe('createPlannedLines never half-builds', () => {
  it('deletes what it created when a later batch fails, and says so', async () => {
    const created: string[] = []
    const deleted: string[] = []
    let call = 0
    const client: SalesforceClient = {
      async soql<T>(): Promise<T[]> {
        return [{ expr0: 0 }] as T[]
      },
      async create() {
        throw new Error('not used')
      },
      async update() {},
      async createMany(_sobject, records) {
        call += 1
        if (call === 2) throw new Error('Too many subrequests')
        const ids = records.map((_, i) => `NEW${call}-${i}`)
        created.push(...ids)
        return ids
      },
      async deleteMany(ids) {
        deleted.push(...ids)
      },
      async updateMany() {},
    }
    const line = (i: number): StartLine => ({
      id: `a0X${String(i).padStart(15, '0')}`,
      day: 1,
      order: i,
      recordTypeId: '012',
      recordTypeName: 'Recommendation',
      whereToGoId: 'ROME',
      whereToGoName: 'Rome',
      supplierId: null,
      activityId: 'ACT',
      activityName: null,
      activityTags: null,
      nights: null,
      fromDate: null,
      toDate: null,
      choiceId: null,
      optionNumber: 1,
      itineraryTitle: null,
      itineraryDescription: null,
      itineraryAtAGlance: null,
      bookingNote: null,
    })
    const planned = Array.from({ length: 250 }, (_, i) => ({ line: line(i + 1), day: 1, fromDate: null, toDate: null }))

    await expect(createPlannedLines(client, '006TRIP', planned)).rejects.toThrow('Too many subrequests — nothing was created')
    expect(created).toHaveLength(200) // the first batch of 200
    expect(deleted).toEqual(created) // ...removed again
  })
})
describe('setLinesWhen', () => {
  const owned = (ids: string[]) =>
    ids.map((Id) => ({ Id, sugati__SB_Order__c: 5, sugati__SB_Day__c: 2, sugati__SB_From_Date__c: '2027-10-02', sugati__SB_To_Date__c: '2027-10-02' }))

  it('writes the dates, both time fields and the matching day to every line of the row', async () => {
    const { client, writes } = fakeClient([owned(['L1', 'L2'])])
    const result = await setLinesWhen(
      client,
      '006TRIP',
      ['L1', 'L2'],
      { fromDate: '2027-10-03', fromTime: '09:30', toDate: '2027-10-03', toTime: '11:00' },
      '2027-10-01',
    )
    expect(result).toEqual({ day: 3 })
    expect(writes.map((w) => w.id)).toEqual(['L1', 'L2'])
    expect(writes[0].fields).toEqual({
      sugati__SB_From_Date__c: '2027-10-03',
      sugati__SB_To_Date__c: '2027-10-03',
      sugati__S_SB_From_Time__c: '09:30:00.000Z',
      sugati__S_SB_To_Time__c: '11:00:00.000Z',
      sugati__SB_From_Time__c: '09:30',
      sugati__SB_To_Time__c: '11:00',
      sugati__SB_Day__c: 3,
    })
  })

  it('clears times, leaves the day alone without a departure date, and refuses To before From', async () => {
    const { client, writes } = fakeClient([owned(['L1'])])
    await setLinesWhen(client, '006TRIP', ['L1'], { fromDate: '2027-10-03', fromTime: null, toDate: null, toTime: null }, null)
    expect(writes[0].fields).not.toHaveProperty('sugati__SB_Day__c')
    expect(writes[0].fields.sugati__S_SB_From_Time__c).toBeNull()
    await expect(
      setLinesWhen(client, '006TRIP', ['L1'], { fromDate: '2027-10-03', fromTime: '10:00', toDate: '2027-10-03', toTime: '09:00' }, null),
    ).rejects.toThrow('toBeforeFrom')
  })
})
describe('setLinesNotes', () => {
  it("writes only Sugati's Notes field, line by line, in one bulk update", async () => {
    const { client, writes } = fakeClient([[{ Id: 'L1' }, { Id: 'L2' }]])
    const saved = await setLinesNotes(client, '006TRIP', [
      { lineId: 'L1', notes: 'Driver meets at arrivals' },
      { lineId: 'L2', notes: null },
    ])
    expect(saved).toBe(2)
    expect(writes.map((w) => ({ id: w.id, fields: w.fields }))).toEqual([
      { id: 'L1', fields: { sugati__SB_Notes__c: 'Driver meets at arrivals' } },
      { id: 'L2', fields: { sugati__SB_Notes__c: null } },
    ])
  })

  it('does nothing without changes and refuses lines from another trip', async () => {
    const none = fakeClient([])
    expect(await setLinesNotes(none.client, '006TRIP', [])).toBe(0)
    expect(none.writes).toEqual([])
    const other = fakeClient([[]])
    await expect(setLinesNotes(other.client, '006TRIP', [{ lineId: 'X', notes: 'x' }])).rejects.toThrow('not on this trip')
  })
})
describe('setLinesTransport', () => {
  it('writes the same journey to every line of the row', async () => {
    const { client, writes } = fakeClient([[{ Id: 'L1' }, { Id: 'L2' }]])
    expect(await setLinesTransport(client, '006TRIP', ['L1', 'L2'], { toStationId: 'a05P100000n2U7bIAE', bookingRef: 'PDWA4N' })).toBe(2)
    expect(writes.map((w) => w.id)).toEqual(['L1', 'L2'])
    expect(writes[0].fields).toEqual({
      sugati__SB_Arrival_Airport_l__c: 'a05P100000n2U7bIAE',
      sugati__S_SB_To_Supplier__c: null,
      sugati__SB_Booking_Ref__c: 'PDWA4N',
    })
  })

  it('writes nothing for an empty change and refuses a bad check-in time', async () => {
    const { client, writes } = fakeClient([])
    expect(await setLinesTransport(client, '006TRIP', ['L1'], {})).toBe(0)
    expect(writes).toEqual([])
    await expect(setLinesTransport(client, '006TRIP', ['L1'], { checkIn: '9am' })).rejects.toThrow('badCheckIn')
  })
})

describe('groupAsOptions (grouped recommendation picks)', () => {
  const row = (Id: string, order: number | null, choice: string | null = null, option: number | null = 1) => ({
    Id,
    sugati__SB_Order__c: order,
    sugati__S_SB_Supplier_Booking_Choice__c: choice,
    sugati__S_SB_Option_Number__c: option,
  })

  it('makes the oldest line option 1 and the rest 2..n one above its Order, in one choice group', async () => {
    // Day 2 of the Dec 10 test trip: the template's aperitivo line plus seven separate picks.
    const { client, writes } = fakeClient([[row('a1rB', 266), row('a1rA', 207), row('a1rC', 267)]])
    expect(await groupAsOptions(client, '006TRIP', ['a1rA', 'a1rB', 'a1rC'])).toBe(3)
    expect(writes.map((w) => [w.kind, w.id, w.fields])).toEqual([
      ['create', undefined, {}],
      ['update', 'a1rA', { sugati__S_SB_Supplier_Booking_Choice__c: 'new-1' }],
      ['update', 'a1rB', { sugati__S_SB_Supplier_Booking_Choice__c: 'new-1', sugati__S_SB_Option_Number__c: 2, sugati__SB_Order__c: 208 }],
      ['update', 'a1rC', { sugati__S_SB_Supplier_Booking_Choice__c: 'new-1', sugati__S_SB_Option_Number__c: 3, sugati__SB_Order__c: 208 }],
    ])
  })

  it("reuses option 1's choice group and writes only what changed", async () => {
    const { client, writes } = fakeClient([[row('a1rA', 5, 'CH1', 1), row('a1rB', 6, 'CH1', 3), row('a1rC', 9)]])
    expect(await groupAsOptions(client, '006TRIP', ['a1rA', 'a1rB', 'a1rC'])).toBe(2)
    expect(writes.map((w) => [w.id, w.fields])).toEqual([
      ['a1rB', { sugati__S_SB_Option_Number__c: 2 }],
      ['a1rC', { sugati__S_SB_Supplier_Booking_Choice__c: 'CH1', sugati__S_SB_Option_Number__c: 3, sugati__SB_Order__c: 6 }],
    ])
  })

  it('leaves a single line alone and refuses lines from another trip', async () => {
    const single = fakeClient()
    expect(await groupAsOptions(single.client, '006TRIP', ['a1rA'])).toBe(0)
    expect(single.queries).toEqual([])
    const other = fakeClient([[row('a1rA', 5)]])
    await expect(groupAsOptions(other.client, '006TRIP', ['a1rA', 'a1rZ'])).rejects.toThrow('not on this trip')
    expect(other.writes).toEqual([])
  })
})

describe('setLinesDescription', () => {
  it('writes the description to lines on the trip, in one bulk update, never a price', async () => {
    const owned = [
      { Id: 'L1', sugati__SB_Day__c: 2, sugati__SB_From_Date__c: null, sugati__SB_To_Date__c: null },
      { Id: 'L2', sugati__SB_Day__c: 5, sugati__SB_From_Date__c: null, sugati__SB_To_Date__c: null },
    ]
    const { client, writes } = fakeClient([owned])
    expect(
      await setLinesDescription(client, '006TRIP', [
        { lineId: 'L1', description: '<p>Hotel A</p>' },
        { lineId: 'L2', description: '<p>Hotel B</p>' },
      ]),
    ).toBe(2)
    expect(writes.map((w) => [w.id, w.fields])).toEqual([
      ['L1', { sugati__SB_Itinerary_Description__c: '<p>Hotel A</p>' }],
      ['L2', { sugati__SB_Itinerary_Description__c: '<p>Hotel B</p>' }],
    ])
  })

  it('refuses a line from another trip and writes nothing', async () => {
    const { client, writes } = fakeClient([[]])
    await expect(setLinesDescription(client, '006TRIP', [{ lineId: 'X', description: 'x' }])).rejects.toThrow('not on this trip')
    expect(writes).toEqual([])
  })
})

describe('slotOrders: the client itinerary shows the option with the lowest Order', () => {
  it('puts each choice group’s oldest line on the Order and its alternatives one above', () => {
    const orders = slotOrders(
      [
        { Id: 'a1rB', choiceId: 'CH' },
        { Id: 'a1rA', choiceId: 'CH' },
        { Id: 'a1rC', choiceId: 'CH' },
        { Id: 'a1rD', choiceId: null },
      ],
      40,
    )
    expect(Object.fromEntries(orders)).toEqual({ a1rA: 40, a1rB: 41, a1rC: 41, a1rD: 40 })
  })

  it('reorderRows and moveLines keep alternatives one above their slot', async () => {
    const lines = [
      { Id: 'a1rA', sugati__SB_Order__c: 9, sugati__S_SB_Supplier_Booking_Choice__c: 'CH', sugati__SB_Day__c: 2, sugati__SB_From_Date__c: null, sugati__SB_To_Date__c: null },
      { Id: 'a1rB', sugati__SB_Order__c: 9, sugati__S_SB_Supplier_Booking_Choice__c: 'CH', sugati__SB_Day__c: 2, sugati__SB_From_Date__c: null, sugati__SB_To_Date__c: null },
      { Id: 'a1rN', sugati__SB_Order__c: 5, sugati__S_SB_Supplier_Booking_Choice__c: null, sugati__SB_Day__c: 2, sugati__SB_From_Date__c: null, sugati__SB_To_Date__c: null },
    ]
    const reorder = fakeClient([lines])
    await reorderRows(reorder.client, '006TRIP', [['a1rB', 'a1rA'], ['a1rN']])
    expect(reorder.writes.map((w) => [w.id, w.fields.sugati__SB_Order__c])).toEqual([
      ['a1rB', 6],
      ['a1rA', 5],
      ['a1rN', 6],
    ])
    const move = fakeClient([lines.slice(0, 2), [{ expr0: 70 }]])
    await moveLines(move.client, '006TRIP', ['a1rA', 'a1rB'], 4)
    expect(move.writes.map((w) => [w.id, w.fields.sugati__SB_Order__c])).toEqual([
      ['a1rA', 71],
      ['a1rB', 72],
    ])
  })
})

describe('setDayTitle', () => {
  const RT = '012P1000004iIoXIAU'
  const where = { recordTypeId: RT, fromDate: '2027-06-02', whereToGoId: 'a2QROME' }

  it('creates the title line first in the day, hidden from At a glance', async () => {
    const { client, writes } = fakeClient([[{ Id: 'a1', RecordTypeId: '012OTHER', sugati__SB_Order__c: 40 }, { Id: 'a2', RecordTypeId: '012OTHER', sugati__SB_Order__c: 42 }]])
    await setDayTitle(client, '006TEST', 2, '  Arrive in   Rome ', where)
    expect(writes).toHaveLength(1)
    expect(writes[0]).toMatchObject({
      kind: 'create',
      fields: {
        RecordTypeId: RT,
        sugati__SB_Day__c: 2,
        sugati__SB_Order__c: 39,
        sugati__SB_Itinerary_Title__c: 'Arrive in Rome',
        sugati__SB_From_Date__c: '2027-06-02',
        sugati__SB_Hide_In_Itinerary_At_A_Glance__c: true,
      },
    })
  })

  it('updates the existing one and removes extras', async () => {
    const { client, writes } = fakeClient([[{ Id: 't1', RecordTypeId: RT, sugati__SB_Order__c: 1 }, { Id: 't2', RecordTypeId: RT.slice(0, 15), sugati__SB_Order__c: 2 }]])
    await setDayTitle(client, '006TEST', 2, 'Florence at your pace', where)
    expect(writes).toEqual([
      { kind: 'update', sobject: 'sugati__Supplier_Booking__c', id: 't1', fields: { sugati__SB_Itinerary_Title__c: 'Florence at your pace' } },
      { kind: 'delete', sobject: '', id: 't2', fields: {} },
    ])
  })

  it('a blank title removes it', async () => {
    const { client, writes } = fakeClient([[{ Id: 't1', RecordTypeId: RT, sugati__SB_Order__c: 1 }, { Id: 'a1', RecordTypeId: '012OTHER', sugati__SB_Order__c: 5 }]])
    await setDayTitle(client, '006TEST', 2, '   ', where)
    expect(writes).toEqual([{ kind: 'delete', sobject: '', id: 't1', fields: {} }])
  })
})

describe('fitNote (Peter, Dec 16 2026)', () => {
  it('keeps notes within Booking_Note__c’s 255 characters', () => {
    expect(fitNote('short')).toBe('short')
    const long = fitNote('x'.repeat(400))
    expect(long.length).toBe(255)
    expect(long.endsWith('…')).toBe(true)
  })
})
