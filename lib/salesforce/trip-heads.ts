/** The facts a "By trip" header shows, for many trips in one query. */

import { soqlString, type SalesforceClient } from './client'
import type { TripHead } from '../by-trip'

export async function loadTripHeads(client: SalesforceClient, tripIds: readonly string[]): Promise<Record<string, TripHead>> {
  const ids = [...new Set(tripIds)].filter(Boolean).slice(0, 200)
  if (ids.length === 0) return {}
  const rows = await client.soql<{
    Id: string
    Name: string
    Account: { Name?: string } | null
    sugati__O_Departure_Date__c: string | null
    sugati__O_Return_Date__c: string | null
  }>(
    `SELECT Id, Name, Account.Name, sugati__O_Departure_Date__c, sugati__O_Return_Date__c
     FROM Opportunity WHERE Id IN (${ids.map(soqlString).join(',')})`,
  )
  const heads: Record<string, TripHead> = {}
  for (const row of rows) {
    heads[row.Id] = {
      id: row.Id,
      name: row.Name,
      clientName: row.Account?.Name ?? null,
      departureDate: row.sugati__O_Departure_Date__c,
      returnDate: row.sugati__O_Return_Date__c,
    }
  }
  return heads
}
