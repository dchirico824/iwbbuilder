import { describe, expect, it } from 'vitest'

import type { DayLine } from './day-view'
import {
  checkEntry,
  costFields,
  costFigures,
  defaultQuantity,
  estimateTotals,
  figureFields,
  priceChangeNeedsConfirm,
  pricingDays,
  type PriceEntry,
} from './pricing'

function line(id: string, recordTypeName: string, day: number, extra: Partial<DayLine> = {}): DayLine {
  return {
    id,
    day,
    order: 1,
    recordTypeId: 'rt',
    recordTypeName,
    whereToGoId: null,
    whereToGoName: null,
    supplierId: 'sup',
    supplierName: 'Supplier',
    activityId: null,
    activityName: null,
    activityNeighborhood: null,
    atAGlance: null,
    hideDayByDay: false,
    activityTags: null,
    nights: null,
    fromDate: null,
    toDate: null,
    choiceId: null,
    optionNumber: null,
    title: id,
    description: null,
    bookingNote: null,
    fromTime: null,
    toTime: null,
    notes: null,
    transport: null,
    needsResearch: false,
    stage: null,
    ...extra,
  } as DayLine
}

describe('pricingDays', () => {
  it('prices the included option of a slot, trains and flights, not places or notes', () => {
    const days = pricingDays([
      line('stay1', 'Accommodation', 2, { choiceId: 'G' }),
      line('stay2', 'Accommodation', 2, { choiceId: 'G', optionNumber: 2 }),
      line('lunch', 'Lunch Options', 2),
      line('note', 'Free Time', 2),
      line('train', 'Rail', 3),
      line('flight', 'Int Flight', 1),
    ])
    expect(days.map((d) => d.day)).toEqual([1, 2, 3])
    expect(days[1].rows.map((r) => r.line.id)).toEqual(['stay1'])
    expect(days[1].rows[0].alternatives.map((l) => l.id)).toEqual(['stay2'])
    expect(days[2].rows[0].line.id).toBe('train')
  })

  it('leaves out days with nothing to price', () => {
    expect(pricingDays([line('note', 'Free Time', 1)])).toEqual([])
  })
})

describe('costFigures', () => {
  it('marks up the net cost and converts with Sugati’s rate (supplier units per trip unit)', () => {
    const f = costFigures({ unitCost: 100, quantity: 2, markup: 20, costingType: 'Markup', roe: 1 })
    expect(f).toEqual({ netSupplier: 200, sellSupplier: 240, profitSupplier: 40, netBooking: 200, sellBooking: 240, profitBooking: 40 })
    const eur = costFigures({ unitCost: 92, quantity: 1, markup: 0, costingType: 'Markup', roe: 0.92 })
    expect(eur.netBooking).toBe(100)
  })

  it('a margin line keeps m of the sell price', () => {
    const f = costFigures({ unitCost: 80, quantity: 1, markup: 20, costingType: 'Margin', roe: 1 })
    expect(f.sellSupplier).toBe(100)
    expect(f.profitSupplier).toBe(20)
  })

  it('a zero rate of exchange counts as 1', () => {
    expect(costFigures({ unitCost: 10, quantity: 1, markup: 0, costingType: 'Markup', roe: 0 }).netBooking).toBe(10)
  })
})

describe('figureFields / costFields', () => {
  it('writes net, sell and profit as Sugati’s planner does', () => {
    const fields = figureFields(costFigures({ unitCost: 100, quantity: 2, markup: 20, costingType: 'Markup', roe: 1 }))
    expect(fields.sugati__S_SC_Gross_Sell_Price_Booking_Currency__c).toBe(240)
    expect(fields.sugati__S_SC_Net_Cost_Booking_Currency__c).toBe(200)
    expect(fields.sugati__S_SC_Profit_Booking_Currency__c).toBe(40)
  })

  it('a Manual, selected cost in the trip currency', () => {
    const entry: PriceEntry = { lineId: 'L', costId: null, unitCost: 150, quantity: 3, markup: 18, currency: 'EUR' }
    expect(costFields(entry, 'USD')).toEqual({
      sugati__SC_Cost__c: 150,
      sugati__SC_Quantity__c: 3,
      sugati__SC_Margin__c: 18,
      sugati__SC_Margin_Type__c: 'Percentage',
      sugati__SC_Supplier_Currency__c: 'EUR',
      CurrencyIsoCode: 'USD',
      sugati__SC_Costing_Source__c: 'Manual',
      sugati__SC_Selected__c: true,
    })
  })
})

describe('checkEntry', () => {
  const ok: PriceEntry = { lineId: 'L', costId: null, unitCost: 10, quantity: 1, markup: 20, currency: 'USD' }
  it('accepts a valid entry and refuses bad numbers or currency', () => {
    expect(checkEntry(ok)).toBeNull()
    expect(checkEntry({ ...ok, unitCost: -1 })).toBe('badCost')
    expect(checkEntry({ ...ok, quantity: 0 })).toBe('badQuantity')
    expect(checkEntry({ ...ok, markup: Number.NaN })).toBe('badMarkup')
    expect(checkEntry({ ...ok, currency: 'JPY' as never })).toBe('badCurrency')
  })
})

describe('defaultQuantity / priceChangeNeedsConfirm / estimateTotals', () => {
  it('a stay is nights × rooms; anything else 1', () => {
    expect(defaultQuantity({ recordTypeName: 'Accommodation', nights: 3 }, 2)).toBe(6)
    expect(defaultQuantity({ recordTypeName: 'Accommodation', nights: null }, null)).toBe(1)
    expect(defaultQuantity({ recordTypeName: 'Rail', nights: 3 }, 2)).toBe(1)
  })

  it('asks before changing the price of a signed trip', () => {
    expect(priceChangeNeedsConfirm('Contract Signed')).toBe(true)
    expect(priceChangeNeedsConfirm('Pricing Sent')).toBe(false)
  })

  it('totals in the trip currency with the margin on sell', () => {
    const a = costFigures({ unitCost: 100, quantity: 2, markup: 20, costingType: 'Markup', roe: 1 })
    const b = costFigures({ unitCost: 60, quantity: 1, markup: 0, costingType: 'Markup', roe: 1 })
    expect(estimateTotals([a, b])).toEqual({ net: 260, sell: 300, marginPct: 13.33 })
    expect(estimateTotals([])).toEqual({ net: 0, sell: 0, marginPct: null })
  })
})
