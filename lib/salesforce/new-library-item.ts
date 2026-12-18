/**
 * Reads and writes for a new library item from Build (lib/new-library-item.ts has the rules):
 * the duplicate search over every city, and the create.
 */

import { soqlString, type SalesforceClient } from './client'
import type { LibraryPlace } from './day-lines'
import { STAY_RECORD_TYPES, TRANSFER_RECORD_TYPES } from './library'
import { saveLibraryText } from './itinerary-text'
import { SUPPLIER_TYPES } from './suppliers'
import { RECORD_TYPE_FOR_KIND, type RowKind } from '../day-view'
import { toHtml } from '../html-text'
import {
  SUPPLIER_RECORD_TYPE,
  activityFields,
  checkNewItem,
  objectFor,
  rankSimilar,
  searchWords,
  supplierFields,
  type NewItemInput,
  type RankedSimilar,
  type SimilarItem,
} from '../new-library-item'

const like = (word: string) => soqlString(`%${word.replace(/[%_\\]/g, (ch) => `\\${ch}`)}%`)

/** Supplier record types a new stay / transfer is compared with. */
const SIMILAR_SUPPLIER_TYPES: Partial<Record<RowKind, readonly string[]>> = {
  stay: STAY_RECORD_TYPES,
  car: [...TRANSFER_RECORD_TYPES, 'Car Hire', 'Boat'],
}

/** Library items with a name like this one, in any city (same city first). */
export async function findSimilar(
  client: SalesforceClient,
  kind: RowKind,
  name: string,
  cityId: string | null,
): Promise<RankedSimilar[]> {
  const object = objectFor(kind)
  const words = searchWords(name)
  if (!object || words.length === 0) return []
  const nameMatch = `(${words.map((word) => `Name LIKE ${like(word)}`).join(' OR ')})`
  let candidates: SimilarItem[]
  if (object === 'supplier') {
    const types = SIMILAR_SUPPLIER_TYPES[kind] ?? []
    const rows = await client.soql<Record<string, unknown>>(
      `SELECT Id, Name, RecordType.Name, sugati__S_Where_to_go__c, sugati__S_Where_to_go__r.Name FROM sugati__Supplier__c
       WHERE ${nameMatch} AND RecordType.Name IN (${types.map(soqlString).join(',')}) AND (NOT Name LIKE '%RETIRED%')
       ORDER BY Name LIMIT 60`,
    )
    candidates = rows.map((row) => ({
      id: row.Id as string,
      name: row.Name as string,
      cityId: (row.sugati__S_Where_to_go__c as string) ?? null,
      cityName: ((row.sugati__S_Where_to_go__r as { Name?: string } | null)?.Name as string) ?? null,
      type: ((row.RecordType as { Name?: string } | null)?.Name as string) ?? null,
    }))
  } else {
    // Every activity, tour or place: a lunch spot added as a "drinks" place is still a duplicate.
    const rows = await client.soql<Record<string, unknown>>(
      `SELECT Id, Name, sugati__WH_Supplier__c, sugati__WH_Where_to_go__c, sugati__WH_Where_to_go__r.Name FROM sugati__Activity__c
       WHERE ${nameMatch} AND sugati__WH_Archive__c = false ORDER BY Name LIMIT 60`,
    )
    candidates = rows.map((row) => ({
      id: row.Id as string,
      name: row.Name as string,
      cityId: (row.sugati__WH_Where_to_go__c as string) ?? null,
      cityName: ((row.sugati__WH_Where_to_go__r as { Name?: string } | null)?.Name as string) ?? null,
      type: row.sugati__WH_Supplier__c ? 'Tour' : 'Place',
      supplierId: (row.sugati__WH_Supplier__c as string) ?? null,
    }))
  }
  return rankSimilar(name, cityId, candidates)
}

export async function supplierRecordTypeId(client: SalesforceClient, name: string): Promise<string> {
  const [row] = await client.soql<{ Id: string }>(
    `SELECT Id FROM RecordType WHERE SobjectType = 'sugati__Supplier__c' AND IsActive = true AND Name = ${soqlString(name)}`,
  )
  if (!row) throw new Error(`No Supplier record type "${name}"`)
  return row.Id
}

export class DuplicateItemError extends Error {
  constructor(public readonly matches: RankedSimilar[]) {
    super('DUPLICATE')
  }
}

/**
 * Create the item (and a tour's new supplier), its library text when a description is given,
 * and return it as a library place, ready to put on the day. Refuses an exact name match in the
 * same city unless `confirmDuplicate` (the panel showed it and the builder chose to add anyway).
 */
export async function createLibraryItem(
  client: SalesforceClient,
  kind: RowKind,
  input: NewItemInput,
  options: { confirmDuplicate?: boolean } = {},
): Promise<LibraryPlace> {
  const object = objectFor(kind)
  if (!object) throw new Error('This kind of line has no library')
  const problem = checkNewItem(kind, input)
  if (problem) throw new Error(`INVALID_${problem.toUpperCase()}`)
  if (!options.confirmDuplicate) {
    const exact = (await findSimilar(client, kind, input.name, input.whereToGoId)).filter((item) => item.exact)
    if (exact.length > 0) throw new DuplicateItemError(exact)
  }

  let place: LibraryPlace
  if (object === 'supplier') {
    const id = await client.create(
      'sugati__Supplier__c',
      supplierFields({ ...input, recordTypeId: await supplierRecordTypeId(client, SUPPLIER_RECORD_TYPE[kind]!), whereToGoId: input.whereToGoId }),
    )
    place = { id, name: input.name.trim(), detail: null, rating: input.rating?.trim() || null, tags: [], field: 'supplier', supplierId: null }
  } else {
    let supplierId: string | null = null
    if (kind === 'tour') {
      if (input.supplierId) {
        // Only a supplier of a tour type: the same list the line's supplier picker offers.
        const types = SUPPLIER_TYPES.tour ?? []
        const [row] = await client.soql<{ Id: string }>(
          `SELECT Id FROM sugati__Supplier__c WHERE Id = ${soqlString(input.supplierId)} AND RecordType.Name IN (${types.map(soqlString).join(',')})`,
        )
        if (!row) throw new Error('INVALID_SUPPLIER')
        supplierId = row.Id
      } else {
        supplierId = await client.create(
          'sugati__Supplier__c',
          supplierFields({ ...input.newSupplier!, recordTypeId: await supplierRecordTypeId(client, SUPPLIER_RECORD_TYPE.tour!), whereToGoId: input.whereToGoId }),
        )
      }
    }
    const fields = activityFields(kind, input, supplierId)
    const id = await client.create('sugati__Activity__c', fields)
    const tags = typeof fields.Labels_Tags__c === 'string' ? fields.Labels_Tags__c.split(', ') : []
    place = { id, name: input.name.trim(), detail: input.neighborhood?.trim() || null, rating: null, tags, field: 'activity', supplierId }
  }

  if (input.description?.trim()) {
    await saveLibraryText(
      client,
      {
        recordTypeName: RECORD_TYPE_FOR_KIND[kind],
        supplierId: place.field === 'supplier' ? place.id : place.supplierId,
        activityId: place.field === 'activity' ? place.id : null,
        whereToGoId: input.whereToGoId,
      },
      toHtml(input.description.trim()),
    )
  }
  return place
}
