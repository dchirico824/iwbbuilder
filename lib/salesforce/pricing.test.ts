import { describe, expect, it } from 'vitest'

import type { SalesforceClient } from './client'
import { savePrices } from './pricing'

type Write = { kind: string; sobject: string; id?: string; fields: Record<string, unknown> }

/** Replays query results by the start of the query; records writes. */
function fakeClient(answers: Array<[RegExp, unknown[]]>) {
  const writes: Write[] = []
  let created = 0
  const client: SalesforceClient = {
    async soql<T>(query: string): Promise<T[]> {
      const hit = answers.find(([pattern]) => pattern.test(query))
      return (hit?.[1] ?? []) as T[]
    },
    async create(sobject, fields) {
      writes.push({ kind: 'create', sobject, fields })
      return `CG${++created}`
    },
    async update(sobject, id, fields) {
      writes.push({ kind: 'update', sobject, id, fields })
    },
    async createMany(sobject, records) {
      return records.map((fields) => {
        writes.push({ kind: 'create', sobject, fields })
        return `SC${++created}`
      })
    },
    async updateMany(sobject, records) {
      for (const record of records) writes.push({ kind: 'update', sobject, id: record.id, fields: record.fields })
    },
    async deleteMany() {},
  }
  return { client, writes }
}

const TRIP = [/FROM Opportunity WHERE Id/, [{ Name: 'TEST- Trip', StageName: 'Enquiry', CurrencyIsoCode: 'USD', AccountId: 'ACC', sugati__O_Lead_CG__c: null }]] as [RegExp, unknown[]]
const LINES = [/sugati__SB_No_of_Rooms__c/, [{ Id: 'L1', sugati__SB_Costing_Type__c: 'Markup' }, { Id: 'L2', sugati__SB_Costing_Type__c: 'Margin' }]] as [RegExp, unknown[]]

describe('savePrices', () => {
  it('creates one cost per line under a new lead client group, then writes the figures with Sugati’s rate', async () => {
    const { client, writes } = fakeClient([
      TRIP,
      LINES,
      [/FROM sugati__Supplier_Cost__c WHERE sugati__SC_Supplier_Booking__r/, []],
      [/FROM sugati__Client_Group__c/, []],
      [/sugati__S_SC_Effective_ROE__c FROM/, [{ Id: 'SC2', sugati__S_SC_Effective_ROE__c: 0.92 }, { Id: 'SC3', sugati__S_SC_Effective_ROE__c: 1 }]],
    ])
    const result = await savePrices(
      client,
      '006TRIP',
      [
        { lineId: 'L1', costId: null, unitCost: 92, quantity: 2, markup: 25, currency: 'EUR' },
        { lineId: 'L2', costId: null, unitCost: 80, quantity: 1, markup: 20, currency: 'USD' },
      ],
      false,
    )
    expect(result).toEqual({ saved: 2 })
    const cg = writes.find((w) => w.sobject === 'sugati__Client_Group__c')!
    expect(cg.fields).toMatchObject({ sugati__CG_Opportunity__c: '006TRIP', sugati__CG_Account__c: 'ACC' })
    expect(writes.find((w) => w.sobject === 'Opportunity')?.fields).toEqual({ sugati__O_Lead_CG__c: 'CG1' })
    const costs = writes.filter((w) => w.kind === 'create' && w.sobject === 'sugati__Supplier_Cost__c')
    expect(costs).toHaveLength(2)
    expect(costs[0].fields).toMatchObject({ sugati__SC_Supplier_Booking__c: 'L1', sugati__SC_Client_Group__c: 'CG1', CurrencyIsoCode: 'USD' })
    const figures = writes.filter((w) => w.kind === 'update' && w.sobject === 'sugati__Supplier_Cost__c')
    // L1: 92 EUR × 2 = 184 net, +25 % = 230 sell; ÷ 0.92 → 200 / 250 USD.
    expect(figures[0]).toMatchObject({ id: 'SC2', fields: { sugati__S_SC_Net_Cost_Booking_Currency__c: 200, sugati__S_SC_Gross_Sell_Price_Booking_Currency__c: 250 } })
    // L2 is a Margin line: 80 at 20 % margin sells at 100.
    expect(figures[1].fields.sugati__S_SC_Gross_Sell_Price_Booking_Currency__c).toBe(100)
  })

  it('updates the line’s only cost instead of adding one, and refuses a duplicate', async () => {
    const existing = [/FROM sugati__Supplier_Cost__c WHERE sugati__SC_Supplier_Booking__r/, [{ Id: 'SC9', sugati__SC_Supplier_Booking__c: 'L1' }]] as [RegExp, unknown[]]
    const { client, writes } = fakeClient([TRIP, LINES, existing, [/sugati__S_SC_Effective_ROE__c FROM/, [{ Id: 'SC9', sugati__S_SC_Effective_ROE__c: 1 }]]])
    await savePrices(client, '006TRIP', [{ lineId: 'L1', costId: 'SC9', unitCost: 50, quantity: 1, markup: 0, currency: 'USD' }], false)
    expect(writes.filter((w) => w.kind === 'create')).toEqual([])
    expect(writes.every((w) => w.id === 'SC9')).toBe(true)

    const again = fakeClient([TRIP, LINES, existing])
    await expect(savePrices(again.client, '006TRIP', [{ lineId: 'L1', costId: null, unitCost: 50, quantity: 1, markup: 0, currency: 'USD' }], false)).rejects.toThrow(
      'already has a cost',
    )
  })

  it('asks for a confirm on a signed trip, and refuses lines from another trip', async () => {
    const signed = [/FROM Opportunity WHERE Id/, [{ Name: 'TEST- Trip', StageName: 'Contract Signed', CurrencyIsoCode: 'USD' }]] as [RegExp, unknown[]]
    const a = fakeClient([signed, LINES])
    expect(await savePrices(a.client, '006TRIP', [{ lineId: 'L1', costId: null, unitCost: 1, quantity: 1, markup: 0, currency: 'USD' }], false)).toEqual({ confirm: true })
    expect(a.writes).toEqual([])

    const b = fakeClient([TRIP, LINES])
    await expect(savePrices(b.client, '006TRIP', [{ lineId: 'X', costId: null, unitCost: 1, quantity: 1, markup: 0, currency: 'USD' }], false)).rejects.toThrow('not on this trip')
  })
})
