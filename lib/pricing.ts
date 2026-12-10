/**
 * The Pricing tab, as data: which lines are priced (the included option of each slot, and each
 * train, ferry and flight), and a line's cost → its sell price, the way Sugati's Trip Planner
 * works it out. Pure, so it is unit-tested and shared by the server and the browser.
 *
 * Decision (Peter, Dec 10 2026): "Cost per line, Sugati totals it". This replaces, for this tab
 * only, the earlier rule that the app writes no prices (decisions #6/#8). How it fits Sugati:
 * - each line gets one Manual Supplier Cost (sugati__Supplier_Cost__c): unit cost, quantity,
 *   markup % (sugati__SC_Margin__c) and the supplier's currency;
 * - Sugati's trigger picks the exchange rate (base = supplier currency, sales = trip currency,
 *   "supplier units per 1 trip unit"), so booking-currency figures = supplier figures ÷ that rate;
 * - Sugati's planner works out the cost's net / sell / profit itself and writes them on the cost,
 *   and Sugati's triggers add them up into the line and the trip (Amount, live margin). The app
 *   writes those cost figures exactly as the planner would; Sugati does every total.
 * Prices never reach the client: Preview and client output don't read costs.
 */

import { buildRows, kindOf, PRICED_KINDS, type DayLine } from './day-view'

/** Kinds priced as one line each (no options): trains, ferries, flights. */
const SINGLE_PRICED = ['rail', 'travel'] as const

export interface PricingRow {
  /** The line that carries the price: the included option, or the single line. */
  line: DayLine
  /** Client options of the slot (internal: price differences never reach the client). */
  alternatives: DayLine[]
}

export interface PricingDay {
  day: number
  date: string | null
  rows: PricingRow[]
}

/** The trip's priced rows, day by day, in the Build tab's order. */
export function pricingDays(lines: readonly DayLine[]): PricingDay[] {
  const byDay = new Map<number, DayLine[]>()
  for (const line of lines) if (line.day !== null) byDay.set(line.day, [...(byDay.get(line.day) ?? []), line])
  return [...byDay.keys()]
    .sort((a, b) => a - b)
    .map((day) => {
      const dayLines = byDay.get(day)!
      const rows: PricingRow[] = []
      for (const row of buildRows(dayLines, { glutenFree: false })) {
        if (PRICED_KINDS.includes(row.kind) && row.included) rows.push({ line: row.included, alternatives: row.alternatives })
        else if ((SINGLE_PRICED as readonly string[]).includes(row.kind) && row.lines[0]) rows.push({ line: row.lines[0], alternatives: [] })
      }
      return { day, date: dayLines.find((line) => line.fromDate)?.fromDate ?? null, rows }
    })
    .filter((day) => day.rows.length > 0)
}

/** Sugati's costing type on the line (sugati__SB_Costing_Type__c). Markup is Sugati's default. */
export type CostingType = 'Markup' | 'Margin'

export interface CostInput {
  /** Unit cost, in the supplier's currency. */
  unitCost: number
  quantity: number
  /** Percent, e.g. 20 for 20 %. */
  markup: number
  costingType: CostingType
  /** Sugati's effective rate of exchange: supplier units per 1 unit of the trip's currency. */
  roe: number
}

export interface CostFigures {
  netSupplier: number
  sellSupplier: number
  profitSupplier: number
  netBooking: number
  sellBooking: number
  profitBooking: number
}

const round2 = (value: number) => Math.round(value * 100) / 100

/**
 * One cost's figures. Markup: sell = net × (1 + m). Margin: sell = net ÷ (1 − m), so the margin is
 * m of the sell price. Booking currency = supplier currency ÷ the rate of exchange.
 */
export function costFigures(input: CostInput): CostFigures {
  const net = input.unitCost * input.quantity
  const m = input.markup / 100
  const sell = input.costingType === 'Margin' ? (m < 1 ? net / (1 - m) : net) : net * (1 + m)
  const roe = input.roe > 0 ? input.roe : 1
  return {
    netSupplier: round2(net),
    sellSupplier: round2(sell),
    profitSupplier: round2(sell - net),
    netBooking: round2(net / roe),
    sellBooking: round2(sell / roe),
    profitBooking: round2((sell - net) / roe),
  }
}

/** The cost's result fields, as Sugati's planner writes them (no agency commission). */
export function figureFields(f: CostFigures): Record<string, number> {
  return {
    sugati__S_SC_Gross_Cost_Supplier_Currency__c: f.netSupplier,
    sugati__S_SC_Gross_Cost_Booking_Currency__c: f.netBooking,
    sugati__S_SC_Net_Cost_Supplier_Currency__c: f.netSupplier,
    sugati__S_SC_Net_Cost_Booking_Currency__c: f.netBooking,
    sugati__S_SC_Gross_Sell_Price_Supplier_Currency__c: f.sellSupplier,
    sugati__S_SC_Gross_Sell_Price_Booking_Currency__c: f.sellBooking,
    sugati__S_SC_Net_Sell_Price_Supplier_Currency__c: f.sellSupplier,
    sugati__S_SC_Net_Sell_Price_Booking_Currency__c: f.sellBooking,
    sugati__S_SC_Profit_Supplier_Currency__c: f.profitSupplier,
    sugati__S_SC_Profit_Booking_Currency__c: f.profitBooking,
    sugati__S_SC_Profit_Agency_Commission_Supplier__c: f.profitSupplier,
    sugati__S_SC_Profit_Agency_Commission_Booking__c: f.profitBooking,
  }
}

export const CURRENCIES = ['EUR', 'USD', 'GBP'] as const
export type Currency = (typeof CURRENCIES)[number]

/** What the Pricing tab sends for one line. */
export interface PriceEntry {
  lineId: string
  /** The existing Manual cost to update; null creates one. */
  costId: string | null
  unitCost: number
  quantity: number
  markup: number
  currency: Currency
}

export type PriceProblem = 'badCost' | 'badQuantity' | 'badMarkup' | 'badCurrency'

export function checkEntry(entry: PriceEntry): PriceProblem | null {
  if (!Number.isFinite(entry.unitCost) || entry.unitCost < 0) return 'badCost'
  if (!Number.isFinite(entry.quantity) || entry.quantity <= 0) return 'badQuantity'
  if (!Number.isFinite(entry.markup) || entry.markup < 0 || entry.markup >= 1000) return 'badMarkup'
  if (!(CURRENCIES as readonly string[]).includes(entry.currency)) return 'badCurrency'
  return null
}

/** The cost record's own fields (created or updated). Never client-facing. */
export function costFields(entry: PriceEntry, tripCurrency: string): Record<string, unknown> {
  return {
    sugati__SC_Cost__c: entry.unitCost,
    sugati__SC_Quantity__c: entry.quantity,
    sugati__SC_Margin__c: entry.markup,
    sugati__SC_Margin_Type__c: 'Percentage',
    sugati__SC_Supplier_Currency__c: entry.currency,
    CurrencyIsoCode: tripCurrency,
    sugati__SC_Costing_Source__c: 'Manual',
    sugati__SC_Selected__c: true,
  }
}

/** A sensible starting quantity: a stay's nights × rooms, else 1. */
export function defaultQuantity(line: Pick<DayLine, 'recordTypeName' | 'nights'>, rooms: number | null): number {
  if (kindOf(line.recordTypeName) !== 'stay') return 1
  const nights = line.nights && line.nights > 0 ? line.nights : 1
  return nights * (rooms && rooms > 0 ? rooms : 1)
}

/**
 * Stages after which changing the price moves the payment schedule (IWBOpportunityTriggerHandler
 * builds it from Amount at Contract Signed and pushes Amount changes into the final payment).
 */
export function priceChangeNeedsConfirm(stage: string | null): boolean {
  return stage === 'Contract Signed' || stage === 'Booked'
}

/** Header estimate before saving: totals in the trip's currency, and the margin on sell. */
export function estimateTotals(figures: readonly CostFigures[]): { net: number; sell: number; marginPct: number | null } {
  const net = round2(figures.reduce((sum, f) => sum + f.netBooking, 0))
  const sell = round2(figures.reduce((sum, f) => sum + f.sellBooking, 0))
  return { net, sell, marginPct: sell > 0 ? round2(((sell - net) / sell) * 100) : null }
}
