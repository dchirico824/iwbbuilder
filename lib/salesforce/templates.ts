/**
 * Template loading, by city block.
 *
 * Live templates run 114–335 lines (docs/spec-trip-builder.md, "Template facts"), which is
 * exactly the friction the Build tab exists to remove. So the unit the UI asks for is a
 * CITY BLOCK — one city's days — never the whole template at once.
 */

import { soqlString, type SalesforceClient } from './client'
import { expandGenericPlaces, isGeneric, type CityPlace } from '../place-expansion'

export interface TemplateSummary {
  id: string
  name: string
  nights: number | null
}

export interface TemplateLine {
  id: string
  day: number | null
  order: number | null
  recordTypeName: string
  supplierId: string | null
  supplierName: string | null
  activityId: string | null
  whereToGoId: string | null
  whereToGoName: string | null
  itineraryTitle: string | null
  nights: number | null
  optionNumber: number | null
  choiceId: string | null
}

export interface CityBlock {
  whereToGoId: string
  whereToGoName: string
  /** Day numbers this city occupies in the template, ascending. */
  days: number[]
  lines: TemplateLine[]
}

const LINE_FIELDS = `Id, sugati__SB_Day__c, sugati__SB_Order__c, RecordType.Name,
   sugati__SB_Supplier__c, sugati__SB_Supplier_Name__c, sugati__SB_What_to_do__c,
   sugati__SB_Where_to_go__c, sugati__SB_Where_to_go__r.Name, sugati__SB_Itinerary_Title__c,
   sugati__SB_Night__c, sugati__S_SB_Option_Number__c, sugati__S_SB_Supplier_Booking_Choice__c`

/**
 * The templates a builder may start from: flagged as a template, published, and actually
 * buildable.
 *
 * Buildable means at least one line carries a Where to go, because the Build tab copies a
 * template city block by city block. "Hidden Gems Sample Template" has 36 lines and not one
 * has a city, so it would offer an empty city picker. Peter's call (Dec 8 2026): hide such
 * templates rather than show a "no cities" message.
 */
export async function listLiveTemplates(client: SalesforceClient): Promise<TemplateSummary[]> {
  const rows = await client.soql<Record<string, unknown>>(
    `SELECT Id, Name, sugati__O_Nights__c
     FROM Opportunity
     WHERE sugati__O_Is_Template__c = true AND sugati__O_Template_Live__c = true
     ORDER BY Name`,
  )
  if (rows.length === 0) return []

  // One aggregate query rather than one per template.
  const ids = rows.map((row) => soqlString(row.Id as string)).join(',')
  const withCities = await client.soql<Record<string, unknown>>(
    `SELECT sugati__SB_Opportunity__c
     FROM sugati__Supplier_Booking__c
     WHERE sugati__SB_Opportunity__c IN (${ids})
       AND sugati__SB_Where_to_go__c != null
     GROUP BY sugati__SB_Opportunity__c`,
  )
  const buildable = new Set(withCities.map((row) => row.sugati__SB_Opportunity__c as string))

  return rows
    .filter((row) => buildable.has(row.Id as string))
    .map((row) => ({
      id: row.Id as string,
      name: row.Name as string,
      nights: (row.sugati__O_Nights__c as number) ?? null,
    }))
}

function toLine(row: Record<string, unknown>): TemplateLine {
  const whereToGo = row['sugati__SB_Where_to_go__r'] as { Name?: string } | null
  const recordType = row['RecordType'] as { Name?: string } | null
  return {
    id: row.Id as string,
    day: (row.sugati__SB_Day__c as number) ?? null,
    order: (row.sugati__SB_Order__c as number) ?? null,
    recordTypeName: recordType?.Name ?? '',
    supplierId: (row.sugati__SB_Supplier__c as string) ?? null,
    supplierName: (row.sugati__SB_Supplier_Name__c as string) ?? null,
    activityId: (row.sugati__SB_What_to_do__c as string) ?? null,
    whereToGoId: (row.sugati__SB_Where_to_go__c as string) ?? null,
    whereToGoName: whereToGo?.Name ?? null,
    itineraryTitle: (row.sugati__SB_Itinerary_Title__c as string) ?? null,
    nights: (row.sugati__SB_Night__c as number) ?? null,
    optionNumber: (row.sugati__S_SB_Option_Number__c as number) ?? null,
    choiceId: (row.sugati__S_SB_Supplier_Booking_Choice__c as string) ?? null,
  }
}

/**
 * Which cities a template covers and how many days each gets — cheap enough to load up
 * front because it is the shape the builder picks from before any lines are fetched.
 */
export async function listTemplateCities(
  client: SalesforceClient,
  templateId: string,
): Promise<Array<{ whereToGoId: string; whereToGoName: string; days: number[]; lineCount: number }>> {
  const rows = await client.soql<Record<string, unknown>>(
    `SELECT sugati__SB_Where_to_go__c, sugati__SB_Where_to_go__r.Name, sugati__SB_Day__c
     FROM sugati__Supplier_Booking__c
     WHERE sugati__SB_Opportunity__c = ${soqlString(templateId)}
       AND sugati__SB_Where_to_go__c != null
     ORDER BY sugati__SB_Day__c`,
  )

  const byCity = new Map<string, { whereToGoId: string; whereToGoName: string; days: Set<number>; lineCount: number }>()
  for (const row of rows) {
    const id = row.sugati__SB_Where_to_go__c as string
    const name = (row['sugati__SB_Where_to_go__r'] as { Name?: string } | null)?.Name ?? ''
    const entry = byCity.get(id) ?? { whereToGoId: id, whereToGoName: name, days: new Set<number>(), lineCount: 0 }
    const day = row.sugati__SB_Day__c as number | null
    if (day !== null) entry.days.add(day)
    entry.lineCount += 1
    byCity.set(id, entry)
  }

  return [...byCity.values()]
    .map((entry) => ({ ...entry, days: [...entry.days].sort((a, b) => a - b) }))
    .sort((a, b) => (a.days[0] ?? 0) - (b.days[0] ?? 0))
}

/** Load one city's lines from a template — the unit the Build tab actually copies. */
export async function loadCityBlock(
  client: SalesforceClient,
  templateId: string,
  whereToGoId: string,
): Promise<CityBlock> {
  const rows = await client.soql<Record<string, unknown>>(
    `SELECT ${LINE_FIELDS}
     FROM sugati__Supplier_Booking__c
     WHERE sugati__SB_Opportunity__c = ${soqlString(templateId)}
       AND sugati__SB_Where_to_go__c = ${soqlString(whereToGoId)}
     ORDER BY sugati__SB_Day__c NULLS FIRST, sugati__SB_Order__c NULLS FIRST`,
  )

  const lines = rows.map(toLine)
  const days = [...new Set(lines.map((line) => line.day).filter((day): day is number => day !== null))].sort(
    (a, b) => a - b,
  )

  return {
    whereToGoId,
    whereToGoName: lines[0]?.whereToGoName ?? '',
    days,
    lines,
  }
}

/**
 * Template lines that have NO Where to go, and so appear in no city block.
 *
 * Measured Dec 8 2026 across the live templates: most carry 4–6 of these (trip-level notes,
 * day summaries, international flights), and "Hidden Gems Sample Template" is entirely
 * city-less — 36 lines, none with a city, so it yields no city blocks at all.
 *
 * Copying a template city block by city block would silently drop these. The Build tab must
 * surface them separately rather than pretending a template is fully covered.
 */
export async function loadCitylessLines(
  client: SalesforceClient,
  templateId: string,
): Promise<TemplateLine[]> {
  const rows = await client.soql<Record<string, unknown>>(
    `SELECT ${LINE_FIELDS}
     FROM sugati__Supplier_Booking__c
     WHERE sugati__SB_Opportunity__c = ${soqlString(templateId)}
       AND sugati__SB_Where_to_go__c = null
     ORDER BY sugati__SB_Day__c NULLS FIRST, sugati__SB_Order__c NULLS FIRST`,
  )
  return rows.map(toLine)
}

/** All lines on a trip, grouped by day — what the Build tab's day columns render. */
export async function loadTripLines(client: SalesforceClient, tripId: string): Promise<TemplateLine[]> {
  const rows = await client.soql<Record<string, unknown>>(
    `SELECT ${LINE_FIELDS}
     FROM sugati__Supplier_Booking__c
     WHERE sugati__SB_Opportunity__c = ${soqlString(tripId)}
     ORDER BY sugati__SB_Day__c NULLS FIRST, sugati__SB_Order__c NULLS FIRST`,
  )
  return rows.map(toLine)
}

/** A template line as the Start step needs it: enough to lay it out and to copy it. */
export interface StartLine {
  id: string
  day: number | null
  order: number | null
  recordTypeId: string
  recordTypeName: string
  whereToGoId: string | null
  whereToGoName: string | null
  supplierId: string | null
  activityId: string | null
  activityName: string | null
  /** Labels_Tags__c of the activity: empty for the generic meal activities. */
  activityTags: string | null
  nights: number | null
  fromDate: string | null
  toDate: string | null
  choiceId: string | null
  optionNumber: number | null
  itineraryTitle: string | null
  itineraryDescription: string | null
  itineraryAtAGlance: string | null
  bookingNote: string | null
}

/**
 * Every line of a template, for the Start step. Read once per layout: the city picker and
 * the line counts work on this in the browser, and the save re-reads it on the server.
 * Only live templates are accepted, so a trip id cannot be passed off as a template.
 */
export async function loadTemplateForStart(client: SalesforceClient, templateId: string): Promise<StartLine[]> {
  const [template] = await client.soql<{ Id: string }>(
    `SELECT Id FROM Opportunity
     WHERE Id = ${soqlString(templateId)}
       AND sugati__O_Is_Template__c = true AND sugati__O_Template_Live__c = true`,
  )
  if (!template) throw new Error(`Not a live template: ${templateId}`)

  const rows = await client.soql<Record<string, unknown>>(
    `SELECT Id, sugati__SB_Day__c, sugati__SB_Order__c, RecordTypeId, RecordType.Name,
       sugati__SB_Where_to_go__c, sugati__SB_Where_to_go__r.Name, sugati__SB_Supplier__c,
       sugati__SB_What_to_do__c, sugati__SB_What_to_do__r.Name, sugati__SB_What_to_do__r.Labels_Tags__c,
       sugati__SB_Night__c, sugati__SB_From_Date__c, sugati__SB_To_Date__c,
       sugati__S_SB_Supplier_Booking_Choice__c, sugati__S_SB_Option_Number__c, sugati__SB_Itinerary_Title__c,
       sugati__SB_Itinerary_Description__c, sugati__SB_Itinerary_At_A_Glance__c, Booking_Note__c
     FROM sugati__Supplier_Booking__c
     WHERE sugati__SB_Opportunity__c = ${soqlString(templateId)}
     ORDER BY sugati__SB_Day__c NULLS FIRST, sugati__SB_Order__c NULLS FIRST, Id`,
  )
  const lines: StartLine[] = rows.map((row) => ({
    id: row.Id as string,
    day: (row.sugati__SB_Day__c as number) ?? null,
    order: (row.sugati__SB_Order__c as number) ?? null,
    recordTypeId: row.RecordTypeId as string,
    recordTypeName: (row['RecordType'] as { Name?: string } | null)?.Name ?? '',
    whereToGoId: (row.sugati__SB_Where_to_go__c as string) ?? null,
    whereToGoName: (row['sugati__SB_Where_to_go__r'] as { Name?: string } | null)?.Name ?? null,
    supplierId: (row.sugati__SB_Supplier__c as string) ?? null,
    activityId: (row.sugati__SB_What_to_do__c as string) ?? null,
    activityName: (row['sugati__SB_What_to_do__r'] as { Name?: string } | null)?.Name ?? null,
    activityTags: (row['sugati__SB_What_to_do__r'] as { Labels_Tags__c?: string } | null)?.Labels_Tags__c ?? null,
    nights: (row.sugati__SB_Night__c as number) ?? null,
    fromDate: (row.sugati__SB_From_Date__c as string) ?? null,
    toDate: (row.sugati__SB_To_Date__c as string) ?? null,
    choiceId: (row.sugati__S_SB_Supplier_Booking_Choice__c as string) ?? null,
    optionNumber: (row.sugati__S_SB_Option_Number__c as number) ?? null,
    itineraryTitle: (row.sugati__SB_Itinerary_Title__c as string) ?? null,
    itineraryDescription: (row.sugati__SB_Itinerary_Description__c as string) ?? null,
    itineraryAtAGlance: (row.sugati__SB_Itinerary_At_A_Glance__c as string) ?? null,
    bookingNote: (row.Booking_Note__c as string) ?? null,
  }))

  // Lines whose record type is no longer active cannot be inserted through the API (Dec 9
  // 2026: a 335-line build failed on "Days at Leisure"). One query for the record types.
  const recordTypes = await client.soql<{ Id: string; Name: string; IsActive: boolean }>(
    `SELECT Id, Name, IsActive FROM RecordType WHERE SobjectType = 'sugati__Supplier_Booking__c'`,
  )
  const adapted = adaptRecordTypes(lines, recordTypes)

  // Generic lunch / aperitivo / dinner lines become the places their text names (Peter,
  // Dec 9 2026). Places are read once, for the cities that have such a line.
  const cities = [...new Set(adapted.filter(isGeneric).map((line) => line.whereToGoId).filter(Boolean) as string[])]
  if (cities.length === 0) return adapted
  const places = await client.soql<{ Id: string; Name: string; Labels_Tags__c: string; sugati__WH_Where_to_go__c: string }>(
    `SELECT Id, Name, Labels_Tags__c, sugati__WH_Where_to_go__c FROM sugati__Activity__c
     WHERE sugati__WH_Where_to_go__c IN (${cities.map(soqlString).join(',')}) AND Labels_Tags__c != null`,
  )
  const byCity = new Map<string, CityPlace[]>()
  for (const place of places) {
    const list = byCity.get(place.sugati__WH_Where_to_go__c) ?? []
    list.push({ id: place.Id, name: place.Name, tags: place.Labels_Tags__c })
    byCity.set(place.sugati__WH_Where_to_go__c, list)
  }
  return expandGenericPlaces(adapted, byCity)
}

/** Inactive record types still used by live templates → the active type that carries them. */
const INACTIVE_RECORD_TYPE_REPLACEMENT: Record<string, string> = {
  // Self-guided walks, hikes and free days: the itinerary's "free time" line.
  'Days at Leisure': 'Free Time',
}

/**
 * Template lines on an inactive record type: moved to its active replacement (keeping their
 * own title and text), or left out when there is none ("Image", only on the hidden Hidden
 * Gems template). Salesforce refuses to insert a record with an inactive record type.
 */
export function adaptRecordTypes<T extends { recordTypeId: string; recordTypeName: string }>(
  lines: readonly T[],
  recordTypes: ReadonlyArray<{ Id: string; Name: string; IsActive: boolean }>,
): T[] {
  const byId = new Map(recordTypes.map((rt) => [rt.Id, rt]))
  const activeByName = new Map(recordTypes.filter((rt) => rt.IsActive).map((rt) => [rt.Name, rt.Id]))
  const out: T[] = []
  for (const line of lines) {
    const type = byId.get(line.recordTypeId)
    if (!type || type.IsActive) {
      out.push(line)
      continue
    }
    const replacement = INACTIVE_RECORD_TYPE_REPLACEMENT[type.Name]
    const replacementId = replacement ? activeByName.get(replacement) : undefined
    if (replacementId) out.push({ ...line, recordTypeId: replacementId, recordTypeName: replacement })
  }
  return out
}
