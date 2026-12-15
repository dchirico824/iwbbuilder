/**
 * Derek's build standard and a sample trip, read from Salesforce for the call-drafting AI
 * (Peter, Dec 15 2026: "use that ChatGPT prompt and a sample trip for reference").
 *
 * The standard is the latest version of the Salesforce File titled "IWB Build Standard". Its first
 * line names the reference trip ("Reference trip: <Opportunity Id or link>"). Derek edits the File
 * (Upload New Version) with no code change. Kept in memory for 10 minutes per Worker isolate, so a
 * busy afternoon does not re-read it on every draft.
 */

import { soqlString, type SalesforceClient } from './client'

export const BUILD_STANDARD_TITLE = 'IWB Build Standard'
const CACHE_MS = 10 * 60 * 1000

export interface BuildStandard {
  /** The File's text, as Derek wrote it. */
  text: string
  /** The reference trip as a short day-by-day outline, or null when none is named or readable. */
  referenceTrip: string | null
  versionId: string
}

let cached: { at: number; value: BuildStandard | null } | null = null

/** The Opportunity Id on the "Reference trip:" line (an Id or any link containing one). */
export function referenceTripId(text: string): string | null {
  const line = text.split(/\r?\n/).find((l) => /^\s*reference trip\s*:/i.test(l))
  const id = line?.match(/\b(006[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?)\b/)
  return id ? id[1] : null
}

export interface ReferenceLine {
  day: number | null
  kind: string | null
  title: string | null
  supplier: string | null
  place: string | null
  city: string | null
}

/** "Day 1: Accommodation — Hotel X (supplier: Y), Rome" lines, grouped by day. */
export function outlineTrip(name: string, nights: number | null, lines: readonly ReferenceLine[]): string {
  const days = new Map<number, string[]>()
  for (const line of lines) {
    const day = line.day ?? 0
    const what = line.title || line.place || line.supplier || ''
    if (!what) continue
    const supplier = line.supplier && line.supplier !== what && !/TBD/i.test(line.supplier) ? ` (supplier: ${line.supplier})` : ''
    const entry = `- ${line.kind ?? 'Item'}: ${what}${supplier}${line.city ? `, ${line.city}` : ''}`
    days.set(day, [...(days.get(day) ?? []), entry])
  }
  const out = [`${name}${nights ? ` (${nights} nights)` : ''}`]
  for (const day of [...days.keys()].sort((a, b) => a - b)) out.push(day === 0 ? 'Trip-level' : `Day ${day}`, ...days.get(day)!)
  return out.join('\n')
}

async function readReferenceTrip(client: SalesforceClient, tripId: string): Promise<string | null> {
  const [trip] = await client.soql<{ Name: string; sugati__O_Nights__c: number | null }>(
    `SELECT Name, sugati__O_Nights__c FROM Opportunity WHERE Id = ${soqlString(tripId)}`,
  )
  if (!trip) return null
  const rows = await client.soql<{
    sugati__SB_Day__c: number | null
    RecordType: { Name?: string } | null
    sugati__SB_Itinerary_Title__c: string | null
    sugati__SB_Supplier__r: { Name?: string } | null
    sugati__SB_What_to_do__r: { Name?: string } | null
    sugati__SB_Where_to_go__r: { Name?: string } | null
  }>(
    `SELECT sugati__SB_Day__c, RecordType.Name, sugati__SB_Itinerary_Title__c, sugati__SB_Supplier__r.Name,
            sugati__SB_What_to_do__r.Name, sugati__SB_Where_to_go__r.Name
     FROM sugati__Supplier_Booking__c
     WHERE sugati__SB_Opportunity__c = ${soqlString(tripId)}
       AND sugati__SB_Show_in_Itinerary__c = true AND sugati__SB_Hide_In_Itinerary_Day_By_Day__c = false
     ORDER BY sugati__SB_Day__c, sugati__SB_Order__c LIMIT 300`,
  )
  return outlineTrip(
    trip.Name,
    trip.sugati__O_Nights__c,
    rows.map((row) => ({
      day: row.sugati__SB_Day__c,
      kind: row.RecordType?.Name ?? null,
      title: row.sugati__SB_Itinerary_Title__c,
      supplier: row.sugati__SB_Supplier__r?.Name ?? null,
      place: row.sugati__SB_What_to_do__r?.Name ?? null,
      city: row.sugati__SB_Where_to_go__r?.Name ?? null,
    })),
  )
}

/** The standard and its reference trip, or null when the File is missing or unreadable (the draft still works without it). */
export async function loadBuildStandard(client: SalesforceClient, now = Date.now()): Promise<BuildStandard | null> {
  if (cached && now - cached.at < CACHE_MS) return cached.value
  let value: BuildStandard | null = null
  try {
    const [version] = await client.soql<{ Id: string }>(
      `SELECT Id FROM ContentVersion WHERE Title = ${soqlString(BUILD_STANDARD_TITLE)} AND IsLatest = true ORDER BY CreatedDate DESC LIMIT 1`,
    )
    if (version && client.fileData) {
      const response = await client.fileData(version.Id)
      if (response.ok) {
        const text = (await response.text()).slice(0, 120_000)
        const tripId = referenceTripId(text)
        const referenceTrip = tripId ? await readReferenceTrip(client, tripId).catch(() => null) : null
        value = { text, referenceTrip, versionId: version.Id }
      }
    }
  } catch (error) {
    console.error('build standard not read', error)
  }
  cached = { at: now, value }
  return value
}

/** Tests only. */
export function clearBuildStandardCache() {
  cached = null
}
