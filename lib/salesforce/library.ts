/**
 * The Build tab's place library: what you can drop onto a day, filtered by city.
 *
 * Every filter here uses a field that already exists in the org (docs/spec-trip-builder.md,
 * "Library filters (existing fields only)"). No new schema was added for the library.
 */

import { soqlString, type SalesforceClient } from './client'
import { mapQuery, mapsUrl, type MapSource } from '../line-media'

/** Supplier record types that represent somewhere to sleep. */
export const STAY_RECORD_TYPES = ['Hotel', 'Accommodation', 'Lodging']
/** Supplier record types that represent a private car service. */
export const TRANSFER_RECORD_TYPES = ['Transfer', 'Driver', 'Driver Guide', 'Transport', 'Taxi']

export interface Stay {
  id: string
  name: string
  /** Sugati stores the star rating as a picklist of text, e.g. "4". */
  rating: string | null
  /**
   * Supplier has no Neighborhood field — that lives on Activity. The nearest thing is
   * BE_Operating_Region__c, which is what the stay list shows instead.
   */
  region: string | null
  /** Free-text partner/recommendation label the IWB team maintains. */
  recommendedLabel: string | null
}

export interface Transfer {
  id: string
  name: string
}

export interface Place {
  id: string
  name: string
  categories: string[]
  tags: string | null
  neighborhood: string | null
  /** Google Maps link (the place's own URL, coordinates or address), lib/line-media.ts. */
  mapUrl: string | null
  /** "lat,lng" or a name search, for Build's inline map and distances. */
  mapQuery: string | null
  /** Null for recommendation-only places that nobody invoices. */
  supplierId: string | null
}

function quoteList(values: readonly string[]): string {
  return values.map(soqlString).join(',')
}

function splitMultipicklist(value: unknown): string[] {
  return typeof value === 'string' && value.length > 0 ? value.split(';') : []
}

/** Hotels and apartments in a city, best-rated first. */
export async function listStays(client: SalesforceClient, whereToGoId: string): Promise<Stay[]> {
  const rows = await client.soql<Record<string, unknown>>(
    `SELECT Id, Name, sugati__S_Rating__c, BE_Operating_Region__c, sugati__S_S_Recommended_Label__c
     FROM sugati__Supplier__c
     WHERE sugati__S_Where_to_go__c = ${soqlString(whereToGoId)}
       AND RecordType.Name IN (${quoteList(STAY_RECORD_TYPES)})
     ORDER BY sugati__S_Rating__c DESC NULLS LAST, Name`,
  )
  return rows.map((row) => ({
    id: row.Id as string,
    name: row.Name as string,
    rating: (row.sugati__S_Rating__c as string) ?? null,
    region: (row.BE_Operating_Region__c as string) ?? null,
    recommendedLabel: (row.sugati__S_S_Recommended_Label__c as string) ?? null,
  }))
}

/** Private car services operating in a city. */
export async function listTransfers(client: SalesforceClient, whereToGoId: string): Promise<Transfer[]> {
  const rows = await client.soql<Record<string, unknown>>(
    `SELECT Id, Name
     FROM sugati__Supplier__c
     WHERE sugati__S_Where_to_go__c = ${soqlString(whereToGoId)}
       AND RecordType.Name IN (${quoteList(TRANSFER_RECORD_TYPES)})
     ORDER BY Name`,
  )
  return rows.map((row) => ({ id: row.Id as string, name: row.Name as string }))
}

/**
 * Experiences: activities that have a supplier behind them, so they can be priced and booked.
 * Recommendations (lunch, gelato, a walk) deliberately have no supplier — see listRecommendations.
 */
export async function listExperiences(
  client: SalesforceClient,
  whereToGoId: string,
  categories: readonly string[] = [],
): Promise<Place[]> {
  return queryActivities(client, whereToGoId, categories, { requireSupplier: true })
}

/**
 * Recommendation places: lunch, aperitivo, gelato, walk-in dinner. One line per place,
 * no cost. Extra filters exist here because this is the list builders browse most.
 */
export async function listRecommendations(
  client: SalesforceClient,
  whereToGoId: string,
  options: { categories?: readonly string[]; neighborhood?: string; tag?: string } = {},
): Promise<Place[]> {
  return queryActivities(client, whereToGoId, options.categories ?? [], {
    requireSupplier: false,
    neighborhood: options.neighborhood,
    tag: options.tag,
  })
}

async function queryActivities(
  client: SalesforceClient,
  whereToGoId: string,
  categories: readonly string[],
  options: { requireSupplier: boolean; neighborhood?: string; tag?: string },
): Promise<Place[]> {
  const conditions = [`sugati__WH_Where_to_go__c = ${soqlString(whereToGoId)}`]

  if (options.requireSupplier) conditions.push('sugati__WH_Supplier__c != null')

  // Multipicklist: INCLUDES matches a record carrying any of the listed categories.
  if (categories.length > 0) {
    conditions.push(`sugati__S_WH_Excursion_Categories__c INCLUDES (${quoteList(categories)})`)
  }
  if (options.neighborhood) {
    conditions.push(`Neighborhood__c = ${soqlString(options.neighborhood)}`)
  }
  if (options.tag) {
    conditions.push(`Labels_Tags__c LIKE ${soqlString(`%${options.tag}%`)}`)
  }

  const rows = await client.soql<Record<string, unknown>>(
    `SELECT Id, Name, sugati__S_WH_Excursion_Categories__c, Labels_Tags__c, Neighborhood__c, sugati__WH_Supplier__c,
            sugati_journey__WH_Google_Map_URL__c, sugati__WH_Location__Latitude__s, sugati__WH_Location__Longitude__s, Address__c
     FROM sugati__Activity__c
     WHERE ${conditions.join(' AND ')}
     ORDER BY Name`,
  )

  return rows.map((row) => ({
    id: row.Id as string,
    name: row.Name as string,
    categories: splitMultipicklist(row.sugati__S_WH_Excursion_Categories__c),
    tags: (row.Labels_Tags__c as string) ?? null,
    neighborhood: (row.Neighborhood__c as string) ?? null,
    supplierId: (row.sugati__WH_Supplier__c as string) ?? null,
    ...mapFields({
      googleMapUrl: row.sugati_journey__WH_Google_Map_URL__c as string,
      latitude: row.sugati__WH_Location__Latitude__s as number,
      longitude: row.sugati__WH_Location__Longitude__s as number,
      address: row.Address__c as string,
      name: row.Name as string,
    }),
  }))
}

/** Cities, for the city picker and the City picks rail. */
export async function listCities(client: SalesforceClient): Promise<Array<{ id: string; name: string }>> {
  const rows = await client.soql<Record<string, unknown>>(
    `SELECT Id, Name FROM sugati__Where_to_go__c ORDER BY Name`,
  )
  return rows.map((row) => ({ id: row.Id as string, name: row.Name as string }))
}

function mapFields(source: MapSource): { mapUrl: string | null; mapQuery: string | null } {
  return { mapUrl: mapsUrl(source), mapQuery: mapQuery(source) }
}
