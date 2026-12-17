/**
 * Choosing a line's supplier (meeting notes, Dec 10): one service, such as a Venice water taxi,
 * can be run by several suppliers. Sugati keeps the supplier on the line (sugati__SB_Supplier__c),
 * separate from the place or service (sugati__SB_What_to_do__c), so a line can switch supplier.
 *
 * Switching is blocked while the line has a Supplier Cost: the cost was agreed with the current
 * supplier, so the price would silently belong to the wrong one.
 */

import { soqlString, type SalesforceClient } from './client'
import { STAY_RECORD_TYPES, TRANSFER_RECORD_TYPES } from './library'
import type { RowKind } from '../day-view'

/** Supplier record types offered for each kind of row. */
export const SUPPLIER_TYPES: Partial<Record<RowKind, readonly string[]>> = {
  stay: STAY_RECORD_TYPES,
  car: [...TRANSFER_RECORD_TYPES, 'Car Hire', 'Boat'],
  tour: ['Activity', 'Guide', 'Driver Guide', 'DMC', 'Transport', 'Boat'],
}

export interface SupplierOption {
  id: string
  name: string
  type: string | null
  city: string | null
}

export async function searchSuppliers(
  client: SalesforceClient,
  options: { kind: RowKind; whereToGoId: string | null; text: string },
): Promise<SupplierOption[]> {
  const types = SUPPLIER_TYPES[options.kind]
  if (!types) return []
  const conditions = [`RecordType.Name IN (${types.map(soqlString).join(',')})`, `(NOT Name LIKE '%RETIRED%')`]
  if (options.whereToGoId) conditions.push(`sugati__S_Where_to_go__c = ${soqlString(options.whereToGoId)}`)
  const text = options.text.trim()
  if (text) conditions.push(`Name LIKE ${soqlString(`%${text.replace(/[%_\\]/g, (ch) => `\\${ch}`)}%`)}`)
  const rows = await client.soql<Record<string, unknown>>(
    `SELECT Id, Name, RecordType.Name, sugati__S_Where_to_go__r.Name FROM sugati__Supplier__c
     WHERE ${conditions.join(' AND ')} ORDER BY Name LIMIT 40`,
  )
  return rows.map((row) => ({
    id: row.Id as string,
    name: row.Name as string,
    type: ((row.RecordType as { Name?: string } | null)?.Name as string) ?? null,
    city: ((row.sugati__S_Where_to_go__r as { Name?: string } | null)?.Name as string) ?? null,
  }))
}

/** Put another supplier on a line, unless it already has a Supplier Cost. */
export async function setLineSupplier(client: SalesforceClient, tripId: string, lineId: string, supplierId: string | null): Promise<void> {
  const [line] = await client.soql<Record<string, unknown>>(
    `SELECT Id, (SELECT Id FROM sugati__Supplier_Costs__r LIMIT 1) FROM sugati__Supplier_Booking__c
     WHERE Id = ${soqlString(lineId)} AND sugati__SB_Opportunity__c = ${soqlString(tripId)}`,
  )
  if (!line) throw new Error('That line is not on this trip')
  const costs = (line.sugati__Supplier_Costs__r as { totalSize?: number } | null)?.totalSize ?? 0
  if (costs > 0) throw new Error('HAS_COST')
  await client.update('sugati__Supplier_Booking__c', lineId, { sugati__SB_Supplier__c: supplierId })
}