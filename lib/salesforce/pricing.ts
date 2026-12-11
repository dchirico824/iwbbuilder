/**
 * The Pricing tab's reads and writes: a trip's Supplier Costs (sugati__Supplier_Cost__c), one Manual
 * cost per priced line, and Sugati's own totals on the trip. See lib/pricing.ts for the model.
 */

import { soqlString, type SalesforceClient } from './client'
import {
  checkEntry,
  costFields,
  costFigures,
  figureFields,
  priceChangeNeedsConfirm,
  type CostingType,
  type PriceEntry,
} from '../pricing'

const COST = 'sugati__Supplier_Cost__c'

export interface TripPricing {
  name: string
  stage: string | null
  currency: string
  /** Sugati's totals, in the trip's currency. */
  amount: number | null
  netCost: number | null
  /** Percent, e.g. 16.67. */
  liveMargin: number | null
  marginWarning: boolean
  /** Sugati's suggested margin for the trip, percent; null when none is set. */
  suggestedMargin: number | null
}

export interface LineCost {
  id: string
  lineId: string
  unitCost: number | null
  quantity: number | null
  markup: number | null
  currency: string | null
  source: string | null
  selected: boolean
  /** Sugati's figures on the cost, in the trip's currency. */
  net: number | null
  sell: number | null
}

export interface LinePricingInfo {
  rooms: number | null
  costingType: CostingType
}

const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null)

export async function loadTripPricing(client: SalesforceClient, tripId: string): Promise<TripPricing | null> {
  const [row] = await client.soql<Record<string, unknown>>(
    `SELECT Name, StageName, CurrencyIsoCode, Amount, sugati__S_O_Total_Net_Cost_in_Selling_Currency__c,
       sugati__O_Live_Margin__c, sugati__O_Margin_Warning__c, sugati__O_Suggested_Margin_Value__c
     FROM Opportunity WHERE Id = ${soqlString(tripId)}`,
  )
  if (!row) return null
  const suggested = num(row.sugati__O_Suggested_Margin_Value__c)
  return {
    name: row.Name as string,
    stage: (row.StageName as string) ?? null,
    currency: (row.CurrencyIsoCode as string) ?? 'USD',
    amount: num(row.Amount),
    netCost: num(row.sugati__S_O_Total_Net_Cost_in_Selling_Currency__c),
    liveMargin: num(row.sugati__O_Live_Margin__c),
    marginWarning: Boolean(row.sugati__O_Margin_Warning__c),
    // A percent formula: Salesforce returns 20 for 20 %. 0 means no suggested margin is set.
    suggestedMargin: suggested ? suggested : null,
  }
}

export async function loadLineCosts(client: SalesforceClient, tripId: string): Promise<LineCost[]> {
  const rows = await client.soql<Record<string, unknown>>(
    `SELECT Id, sugati__SC_Supplier_Booking__c, sugati__SC_Cost__c, sugati__SC_Quantity__c, sugati__SC_Margin__c,
       sugati__SC_Supplier_Currency__c, sugati__SC_Costing_Source__c, sugati__SC_Selected__c,
       sugati__S_SC_Net_Cost_Booking_Currency__c, sugati__S_SC_Gross_Sell_Price_Booking_Currency__c
     FROM ${COST} WHERE sugati__SC_Supplier_Booking__r.sugati__SB_Opportunity__c = ${soqlString(tripId)}
     ORDER BY CreatedDate, Id`,
  )
  return rows.map((row) => ({
    id: row.Id as string,
    lineId: row.sugati__SC_Supplier_Booking__c as string,
    unitCost: num(row.sugati__SC_Cost__c),
    quantity: num(row.sugati__SC_Quantity__c),
    markup: num(row.sugati__SC_Margin__c),
    currency: (row.sugati__SC_Supplier_Currency__c as string) ?? null,
    source: (row.sugati__SC_Costing_Source__c as string) ?? null,
    selected: Boolean(row.sugati__SC_Selected__c),
    net: num(row.sugati__S_SC_Net_Cost_Booking_Currency__c),
    sell: num(row.sugati__S_SC_Gross_Sell_Price_Booking_Currency__c),
  }))
}

export async function loadLinePricingInfo(client: SalesforceClient, tripId: string): Promise<Record<string, LinePricingInfo>> {
  const rows = await client.soql<Record<string, unknown>>(
    `SELECT Id, sugati__SB_No_of_Rooms__c, sugati__SB_Costing_Type__c FROM sugati__Supplier_Booking__c
     WHERE sugati__SB_Opportunity__c = ${soqlString(tripId)}`,
  )
  return Object.fromEntries(
    rows.map((row) => [
      row.Id as string,
      { rooms: num(row.sugati__SB_No_of_Rooms__c), costingType: row.sugati__SB_Costing_Type__c === 'Margin' ? 'Margin' : 'Markup' },
    ]),
  )
}

/**
 * Sugati's current rates into the trip's currency, by supplier currency ("supplier units per 1 trip
 * unit"), for the tab's estimate. On save, Sugati's own trigger picks the rate each cost uses.
 */
export async function loadRates(client: SalesforceClient, tripCurrency: string): Promise<Record<string, number>> {
  const rows = await client.soql<{ sugati__ER_Base_Currency__c: string; sugati__ER_Exchange_Rate__c: number }>(
    `SELECT sugati__ER_Base_Currency__c, sugati__ER_Exchange_Rate__c FROM sugati__Exchange_Rate__c
     WHERE sugati__ER_Sales_Currency__c = ${soqlString(tripCurrency)} AND sugati__ER_Book_From__c <= TODAY
       AND sugati__ER_Book_To__c >= TODAY AND sugati__ER_Exchange_Rate__c > 0
     ORDER BY CreatedDate DESC`,
  )
  const rates: Record<string, number> = { [tripCurrency]: 1 }
  for (const row of rows) if (!(row.sugati__ER_Base_Currency__c in rates)) rates[row.sugati__ER_Base_Currency__c] = row.sugati__ER_Exchange_Rate__c
  return rates
}

/**
 * The Client Group a cost belongs to (required by Sugati): the trip's lead group, else its first
 * group, else a new group for the trip, which becomes the lead group.
 */
async function clientGroupFor(client: SalesforceClient, tripId: string): Promise<string> {
  const [trip] = await client.soql<{ Name: string; AccountId: string | null; sugati__O_Lead_CG__c: string | null }>(
    `SELECT Name, AccountId, sugati__O_Lead_CG__c FROM Opportunity WHERE Id = ${soqlString(tripId)}`,
  )
  if (!trip) throw new Error('Trip not found')
  if (trip.sugati__O_Lead_CG__c) return trip.sugati__O_Lead_CG__c
  const [first] = await client.soql<{ Id: string }>(
    `SELECT Id FROM sugati__Client_Group__c WHERE sugati__CG_Opportunity__c = ${soqlString(tripId)} ORDER BY CreatedDate, Id LIMIT 1`,
  )
  if (first) return first.Id
  const id = await client.create('sugati__Client_Group__c', {
    Name: trip.Name.slice(0, 80),
    sugati__CG_Opportunity__c: tripId,
    ...(trip.AccountId ? { sugati__CG_Account__c: trip.AccountId } : {}),
  })
  await client.update('Opportunity', tripId, { sugati__O_Lead_CG__c: id })
  return id
}

export type SavePricesResult = { saved: number } | { confirm: true }

/**
 * Price lines: one Manual cost per line, created or updated (never a second one), then the cost's
 * figures from Sugati's own rate of exchange. Sugati's triggers total the line and the trip.
 * Bulk calls throughout (the Free plan allows 50 subrequests per request).
 */
export async function savePrices(
  client: SalesforceClient,
  tripId: string,
  entries: readonly PriceEntry[],
  confirmed: boolean,
): Promise<SavePricesResult> {
  if (entries.length === 0) return { saved: 0 }
  for (const entry of entries) {
    const problem = checkEntry(entry)
    if (problem) throw new Error(`Invalid price: ${problem}`)
  }
  const trip = await loadTripPricing(client, tripId)
  if (!trip) throw new Error('Trip not found')
  if (priceChangeNeedsConfirm(trip.stage) && !confirmed) return { confirm: true }

  const lineIds = [...new Set(entries.map((entry) => entry.lineId))]
  if (lineIds.length !== entries.length) throw new Error('One price per line')
  const [info, costs] = await Promise.all([loadLinePricingInfo(client, tripId), loadLineCosts(client, tripId)])
  for (const entry of entries) {
    if (!info[entry.lineId]) throw new Error('Some lines are not on this trip')
    const lineCosts = costs.filter((cost) => cost.lineId === entry.lineId)
    if (entry.costId === null && lineCosts.length > 0) throw new Error('This line already has a cost: edit it')
    if (entry.costId !== null && !(lineCosts.length === 1 && lineCosts[0].id === entry.costId)) {
      throw new Error('That cost is not the line’s only cost')
    }
  }

  const toCreate = entries.filter((entry) => entry.costId === null)
  const toUpdate = entries.filter((entry) => entry.costId !== null)
  const clientGroup = toCreate.length > 0 ? await clientGroupFor(client, tripId) : null
  const created = toCreate.length
    ? await client.createMany(
        COST,
        toCreate.map((entry) => ({
          ...costFields(entry, trip.currency),
          sugati__SC_Supplier_Booking__c: entry.lineId,
          sugati__SC_Client_Group__c: clientGroup,
          sugati__SC_Option__c: '1',
          sugati__SC_Occupancy_No__c: 1,
          sugati__SC_Occupancy_Type__c: 'Adult',
        })),
      )
    : []
  if (toUpdate.length) {
    await client.updateMany(COST, toUpdate.map((entry) => ({ id: entry.costId!, fields: costFields(entry, trip.currency) })))
  }

  // Sugati's trigger has now set each cost's rate of exchange; work the figures out with it.
  const costIdFor = new Map<string, string>([
    ...toCreate.map((entry, index) => [entry.lineId, created[index]] as [string, string]),
    ...toUpdate.map((entry) => [entry.lineId, entry.costId!] as [string, string]),
  ])
  const ids = [...costIdFor.values()]
  const rates = await client.soql<{ Id: string; sugati__S_SC_Effective_ROE__c: number | null }>(
    `SELECT Id, sugati__S_SC_Effective_ROE__c FROM ${COST} WHERE Id IN (${ids.map(soqlString).join(',')})`,
  )
  const roe = new Map(rates.map((row) => [row.Id, row.sugati__S_SC_Effective_ROE__c ?? 1]))
  await client.updateMany(
    COST,
    entries.map((entry) => {
      const id = costIdFor.get(entry.lineId)!
      const figures = costFigures({
        unitCost: entry.unitCost,
        quantity: entry.quantity,
        markup: entry.markup,
        costingType: info[entry.lineId].costingType,
        roe: roe.get(id) ?? 1,
      })
      return { id, fields: figureFields(figures) }
    }),
  )
  return { saved: entries.length }
}
