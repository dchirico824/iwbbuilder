/**
 * Reads for library text (lib/itinerary-text.ts): the IWB Itinerary Text rows for a set of
 * places in one query, and which lines' descriptions were edited after they were created. The
 * writes go through build-save.ts (setLinesDescription), the one module that writes lines.
 */

import { soqlString, type SalesforceClient } from './client'
import {
  candidateKeys,
  editedAfterCreation,
  inTripRefresh,
  libraryKey,
  libraryRowToUpdate,
  pickTexts,
  type LibraryKey,
  type LibraryTextRow,
  planRefresh,
  type LibraryTexts,
  type RefreshLine,
  type RefreshPlan,
  type TextSource,
} from '../itinerary-text'

const FIELD = {
  supplier: 'sugati__IT_Supplier__c',
  activity: 'sugati__IT_What_to_do__c',
  transfer: 'sugati__IT_Transfer_Option__c',
} as const

/** The Approved library rows for a set of places, in one query. */
async function loadLibraryRows(
  client: SalesforceClient,
  ids: Record<keyof typeof FIELD, Set<string>>,
): Promise<LibraryTextRow[]> {
  const clauses = (Object.keys(FIELD) as Array<keyof typeof FIELD>)
    .filter((field) => ids[field].size > 0)
    .map((field) => `${FIELD[field]} IN (${[...ids[field]].map(soqlString).join(',')})`)
  if (clauses.length === 0) return []
  const rows = await client.soql<Record<string, unknown>>(
    `SELECT Id, sugati__IT_Supplier__c, sugati__IT_What_to_do__c, sugati__IT_Transfer_Option__c, sugati__IT_Status__c,
       sugati__S_IT_Language__c, sugati__IT_Room_Type__c, sugati__IT_Hotel__c, sugati__S_IT_Opportunity_Stage__c,
       sugati__IT_Message__c, LastModifiedDate
     FROM sugati__Itinerary_Text__c
     WHERE sugati__IT_Status__c = 'Approved' AND (${clauses.join(' OR ')})`,
  )
  return rows.map(toRow)
}

function toRow(row: Record<string, unknown>): LibraryTextRow {
  return {
    id: row.Id as string,
    supplierId: (row.sugati__IT_Supplier__c as string) ?? null,
    activityId: (row.sugati__IT_What_to_do__c as string) ?? null,
    transferOptionId: (row.sugati__IT_Transfer_Option__c as string) ?? null,
    status: (row.sugati__IT_Status__c as string) ?? null,
    language: (row.sugati__S_IT_Language__c as string) ?? null,
    variant: Boolean(row.sugati__IT_Room_Type__c || row.sugati__IT_Hotel__c || row.sugati__S_IT_Opportunity_Stage__c),
    message: (row.sugati__IT_Message__c as string) ?? null,
    lastModified: (row.LastModifiedDate as string) ?? '',
  }
}

/**
 * The library texts of every activity and supplier in these cities, in one query (Peter, Dec 17
 * 2026: the planner matches what was heard on the call against what the library says, not only
 * names). Keys as in LibraryTexts ("activity:<id15>", "supplier:<id15>").
 */
export async function loadCityLibraryTexts(client: SalesforceClient, cityIds: readonly string[]): Promise<LibraryTexts> {
  if (cityIds.length === 0) return new Map()
  const ids = cityIds.map(soqlString).join(',')
  const rows = await client.soql<Record<string, unknown>>(
    `SELECT Id, sugati__IT_Supplier__c, sugati__IT_What_to_do__c, sugati__IT_Transfer_Option__c, sugati__IT_Status__c,
       sugati__S_IT_Language__c, sugati__IT_Room_Type__c, sugati__IT_Hotel__c, sugati__S_IT_Opportunity_Stage__c,
       sugati__IT_Message__c, LastModifiedDate
     FROM sugati__Itinerary_Text__c
     WHERE sugati__IT_Status__c = 'Approved' AND sugati__IT_Transfer_Option__c = null
       AND (sugati__IT_What_to_do__r.sugati__WH_Where_to_go__c IN (${ids}) OR sugati__IT_Supplier__r.sugati__S_Where_to_go__c IN (${ids}))
     LIMIT 3000`,
  )
  return pickTexts(rows.map(toRow))
}

/** The library texts for these lines' places: one query, whatever the number of lines. */
export async function loadLibraryTexts(client: SalesforceClient, lines: readonly TextSource[]): Promise<LibraryTexts> {
  const ids = { supplier: new Set<string>(), activity: new Set<string>(), transfer: new Set<string>() }
  for (const line of lines) for (const key of candidateKeys(line)) ids[key.field].add(key.id)
  return pickTexts(await loadLibraryRows(client, ids))
}

/** Sugati's one Holiday Type for IWB library texts ("Generic"), required on a new row. */
async function genericHolidayTypeId(client: SalesforceClient): Promise<string> {
  const [row] = await client.soql<{ Id: string }>(`SELECT Id FROM sugati__Holiday_Type__c WHERE Name = 'Generic' LIMIT 1`)
  if (!row) throw new Error('No "Generic" Holiday Type for library text')
  return row.Id
}

export type LibrarySave = { action: 'updated' | 'created'; key: LibraryKey }

/**
 * "This trip and the library": write a line's new client text to its place's library text
 * (sugati__Itinerary_Text__c.IT_Message__c), the text Sugati's "Refresh all" and Build's refresh
 * copy onto future trips. Updates the row Build reads for that place, or creates an Approved
 * Generic one when the place has none. Returns null for a line with no library place.
 */
export async function saveLibraryText(
  client: SalesforceClient,
  line: TextSource & { whereToGoId?: string | null },
  html: string,
): Promise<LibrarySave | null> {
  const key = libraryKey(line)
  if (!key) return null
  const ids = { supplier: new Set<string>(), activity: new Set<string>(), transfer: new Set<string>() }
  ids[key.field].add(key.id)
  const row = libraryRowToUpdate(key, await loadLibraryRows(client, ids))
  if (row?.id) {
    await client.update('sugati__Itinerary_Text__c', row.id, { sugati__IT_Message__c: html })
    return { action: 'updated', key }
  }
  await client.create('sugati__Itinerary_Text__c', {
    sugati__IT_Holiday_Type__c: await genericHolidayTypeId(client),
    sugati__IT_Status__c: 'Approved',
    [FIELD[key.field]]: key.id,
    ...(line.whereToGoId ? { sugati__IT_Where_to_go__c: line.whereToGoId } : {}),
    sugati__IT_Message__c: html,
  })
  return { action: 'created', key }
}

/**
 * Lines whose description changed after they were created (field history), or null if the
 * history cannot be read — the caller then treats every line with text as possibly edited.
 */
export async function loadEditedLines(
  client: SalesforceClient,
  lines: ReadonlyArray<{ id: string; createdDate: string }>,
): Promise<Set<string> | null> {
  if (lines.length === 0) return new Set()
  try {
    const history: Array<{ ParentId: string; CreatedDate: string }> = []
    for (let start = 0; start < lines.length; start += 200) {
      const chunk = lines.slice(start, start + 200)
      history.push(
        ...(await client.soql<{ ParentId: string; CreatedDate: string }>(
          `SELECT ParentId, CreatedDate FROM sugati__Supplier_Booking__History
           WHERE Field = 'sugati__SB_Itinerary_Description__c' AND ParentId IN (${chunk.map((l) => soqlString(l.id)).join(',')})`,
        )),
      )
    }
    const byLine = new Map<string, string[]>()
    for (const row of history) byLine.set(row.ParentId, [...(byLine.get(row.ParentId) ?? []), row.CreatedDate])
    return new Set(lines.filter((line) => editedAfterCreation(line.createdDate, byLine.get(line.id) ?? [])).map((line) => line.id))
  } catch (error) {
    console.warn('field history unreadable', error)
    return null
  }
}

interface TripTextLine extends RefreshLine {
  createdDate: string
}

async function loadTripTextLines(client: SalesforceClient, tripId: string, lineIds?: readonly string[]): Promise<TripTextLine[]> {
  const only = lineIds ? ` AND Id IN (${lineIds.map(soqlString).join(',')})` : ''
  const rows = await client.soql<Record<string, unknown>>(
    `SELECT Id, RecordType.Name, sugati__SB_Supplier__c, sugati__SB_What_to_do__c, sugati__SB_Transfer_Car_Hire_Option__c,
       sugati__SB_Itinerary_Description__c, CreatedDate
     FROM sugati__Supplier_Booking__c
     WHERE sugati__SB_Opportunity__c = ${soqlString(tripId)}${only}`,
  )
  if (lineIds && rows.length !== new Set(lineIds).size) throw new Error('Some lines are not on this trip')
  return rows.map((row) => ({
    id: row.Id as string,
    recordTypeName: ((row.RecordType as { Name?: string } | null)?.Name as string) ?? '',
    supplierId: (row.sugati__SB_Supplier__c as string) ?? null,
    activityId: (row.sugati__SB_What_to_do__c as string) ?? null,
    transferOptionId: (row.sugati__SB_Transfer_Car_Hire_Option__c as string) ?? null,
    description: (row.sugati__SB_Itinerary_Description__c as string) ?? null,
    createdDate: row.CreatedDate as string,
  }))
}

/**
 * What "Refresh text from library" would change. Trip-wide (no lineIds): stays, tours and city lines, never a
 * line edited after it was created. For chosen lines (the details card): any type, and an edited
 * line only with `overwriteEdited` (the card asks first).
 */
export async function planLibraryRefresh(
  client: SalesforceClient,
  tripId: string,
  options: { lineIds?: readonly string[]; overwriteEdited?: boolean } = {},
): Promise<RefreshPlan> {
  const all = await loadTripTextLines(client, tripId, options.lineIds)
  const lines = options.lineIds ? all : all.filter(inTripRefresh)
  const [texts, edited] = await Promise.all([loadLibraryTexts(client, lines), loadEditedLines(client, lines)])
  return planRefresh(lines, texts, edited, { overwriteEdited: options.lineIds ? options.overwriteEdited : false })
}
