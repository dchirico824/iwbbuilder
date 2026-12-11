/**
 * Reads the data the traveller-flag derivation needs.
 *
 * Field mapping (what the post-signing form in `IWB_TravellerConfirmCtrl` writes):
 *
 * | Flag        | Source |
 * |-------------|--------|
 * | Mobility    | `sugati__S_GM_Mobility_Requirements__c`, falling back to the Contact's `sugati__S_C_Medical_Requirements__c` |
 * | Dietary     | `sugati__S_GM_Dietary_Requirements__c`, falling back to the Contact's `sugati__Dietary_Requirements__c` |
 * | FirstTime   | `Is_this_your_first_time_to_Italy__c` on Group Member |
 * | VIP         | `Been_to_Italy_before_Briefly_describe__c` on Group Member |
 * | Kids        | `sugati__GM_Occupancy_Type__c`, or age at departure under 18 |
 * | Older       | `sugati__S_GM_Age_at_departure_date__c` |
 * | Celebration | `O_Special_Occasion__c` on the trip |
 * | Nervous     | **no field** — manual picklist only |
 *
 * Manual overlay: `IWB_Traveler_Flags__c` on Contact (per person) and on Opportunity (whole
 * party).
 */

import { soqlString, type SalesforceClient } from './client'
import { parseAppliesTo, type FlaggableTraveler, type FlaggableTripContext, type TravelerFlagConfig } from '../traveler-flags'

let cachedConfig: TravelerFlagConfig[] | null = null

export async function loadTravelerFlagConfig(
  client: SalesforceClient,
): Promise<TravelerFlagConfig[]> {
  if (cachedConfig) return cachedConfig
  const rows = await client.soql<Record<string, unknown>>(
    `SELECT Flag_Key__c, Label__c, Icon__c, Translation_Key__c, Sort_Order__c, Active__c, Applies_To__c
     FROM IWB_Traveler_Flag__mdt ORDER BY Sort_Order__c`,
  )
  cachedConfig = rows.map((row) => ({
    key: row.Flag_Key__c as string,
    label: (row.Label__c as string) ?? (row.Flag_Key__c as string),
    icon: (row.Icon__c as string) ?? '•',
    translationKey: (row.Translation_Key__c as string) ?? (row.Flag_Key__c as string),
    sortOrder: (row.Sort_Order__c as number) ?? 99,
    active: row.Active__c !== false,
    appliesTo: parseAppliesTo(row.Applies_To__c),
  }))
  return cachedConfig
}

export function clearTravelerFlagConfigCache(): void {
  cachedConfig = null
}

const MEMBER_FIELDS = `Id, sugati__GM_Opportunity__c, sugati__GM_Name__c, sugati__GM_First_Name__c, sugati__GM_Last_Name__c, sugati__GM_DOB__c,
              sugati__S_GM_Mobility_Requirements__c, sugati__S_GM_Dietary_Requirements__c,
              sugati__S_GM_Age_at_departure_date__c, sugati__GM_Occupancy_Type__c,
              Is_this_your_first_time_to_Italy__c, Been_to_Italy_before_Briefly_describe__c,
              sugati__GM_Contact__r.sugati__S_C_Medical_Requirements__c,
              sugati__GM_Contact__r.sugati__Dietary_Requirements__c,
              sugati__GM_Contact__r.IWB_Traveler_Flags__c`

function toTraveler(row: Record<string, unknown>): FlaggableTraveler {
  const contact = row['sugati__GM_Contact__r'] as Record<string, unknown> | null
  const first = (row.sugati__GM_First_Name__c as string) ?? ''
  const last = (row.sugati__GM_Last_Name__c as string) ?? ''
  // Prefer the first name in tooltips: "Gluten-free: Sarah" reads better than the full name.
  const name = first || ((row.sugati__GM_Name__c as string) ?? '').trim().split(/\s+/)[0] || last
  return {
    id: row.Id as string,
    name,
    fullName: ((row.sugati__GM_Name__c as string) || [first, last].filter(Boolean).join(' ')).replace(/\s+/g, ' ').trim() || name,
    dob: (row.sugati__GM_DOB__c as string) ?? null,
    mobilityRequirements: (row.sugati__S_GM_Mobility_Requirements__c as string) ?? null,
    dietaryRequirements:
      (row.sugati__S_GM_Dietary_Requirements__c as string) ?? ((contact?.sugati__Dietary_Requirements__c as string) || null),
    medicalRequirements: (contact?.sugati__S_C_Medical_Requirements__c as string) ?? null,
    firstTimeAnswer: (row.Is_this_your_first_time_to_Italy__c as string) ?? null,
    beenBefore: (row.Been_to_Italy_before_Briefly_describe__c as string) ?? null,
    ageAtDeparture: (row.sugati__S_GM_Age_at_departure_date__c as number) ?? null,
    occupancyType: (row.sugati__GM_Occupancy_Type__c as string) ?? null,
    manualFlags: (contact?.IWB_Traveler_Flags__c as string) ?? null,
  }
}

const toTripContext = (row: Record<string, unknown>): FlaggableTripContext => ({
  specialOccasion: (row.O_Special_Occasion__c as string) ?? null,
  manualFlags: (row.IWB_Traveler_Flags__c as string) ?? null,
  notes: (row.IWB_Traveler_Flag_Notes__c as string) ?? null,
})

export async function loadTravelersForFlags(
  client: SalesforceClient,
  tripId: string,
): Promise<{ travelers: FlaggableTraveler[]; trip: FlaggableTripContext }> {
  return (await loadTravelersForFlagsMany(client, [tripId]))[tripId] ?? { travelers: [], trip: {} }
}

/**
 * Several trips at once (the homepage cards): two queries in all, however many trips, to keep
 * Cloudflare's subrequest budget.
 */
export async function loadTravelersForFlagsMany(
  client: SalesforceClient,
  tripIds: readonly string[],
): Promise<Record<string, { travelers: FlaggableTraveler[]; trip: FlaggableTripContext }>> {
  const ids = [...new Set(tripIds)].filter(Boolean)
  if (ids.length === 0) return {}
  const list = ids.map(soqlString).join(',')
  const [members, trips] = await Promise.all([
    client.soql<Record<string, unknown>>(
      `SELECT ${MEMBER_FIELDS}
       FROM sugati__Group_Member__c
       WHERE sugati__GM_Opportunity__c IN (${list})
       ORDER BY sugati__GM_Lead_Passenger__c DESC, sugati__GM_Last_Name__c`,
    ),
    client.soql<Record<string, unknown>>(`SELECT Id, O_Special_Occasion__c, IWB_Traveler_Flags__c, IWB_Traveler_Flag_Notes__c FROM Opportunity WHERE Id IN (${list})`),
  ])
  const result: Record<string, { travelers: FlaggableTraveler[]; trip: FlaggableTripContext }> = {}
  for (const trip of trips) result[trip.Id as string] = { travelers: [], trip: toTripContext(trip) }
  for (const member of members) result[member.sugati__GM_Opportunity__c as string]?.travelers.push(toTraveler(member))
  return result
}
/** Trip-level flags (the whole party) and their details, on the Opportunity. */
export async function saveTripFlags(client: SalesforceClient, tripId: string, keys: readonly string[], notes: string): Promise<void> {
  await client.update('Opportunity', tripId, {
    IWB_Traveler_Flags__c: keys.length > 0 ? keys.join(';') : null,
    IWB_Traveler_Flag_Notes__c: notes.trim() || null,
  })
}

/** One traveller's dietary and mobility answers, the Sugati fields the post-signing form writes. */
export async function saveTravelerNeeds(
  client: SalesforceClient,
  tripId: string,
  memberId: string,
  needs: { dietary: string; mobility: string },
): Promise<void> {
  const rows = await client.soql<{ Id: string }>(
    `SELECT Id FROM sugati__Group_Member__c WHERE Id = ${soqlString(memberId)} AND sugati__GM_Opportunity__c = ${soqlString(tripId)}`,
  )
  if (rows.length === 0) throw new Error('Traveller not on this trip')
  await client.update('sugati__Group_Member__c', memberId, {
    sugati__S_GM_Dietary_Requirements__c: needs.dietary.trim() || null,
    sugati__S_GM_Mobility_Requirements__c: needs.mobility.trim() || null,
  })
}