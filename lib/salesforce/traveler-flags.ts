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
import type { FlaggableTraveler, FlaggableTripContext, TravelerFlagConfig } from '../traveler-flags'

let cachedConfig: TravelerFlagConfig[] | null = null

export async function loadTravelerFlagConfig(
  client: SalesforceClient,
): Promise<TravelerFlagConfig[]> {
  if (cachedConfig) return cachedConfig
  const rows = await client.soql<Record<string, unknown>>(
    `SELECT Flag_Key__c, Label__c, Icon__c, Translation_Key__c, Sort_Order__c, Active__c
     FROM IWB_Traveler_Flag__mdt ORDER BY Sort_Order__c`,
  )
  cachedConfig = rows.map((row) => ({
    key: row.Flag_Key__c as string,
    label: (row.Label__c as string) ?? (row.Flag_Key__c as string),
    icon: (row.Icon__c as string) ?? '•',
    translationKey: (row.Translation_Key__c as string) ?? (row.Flag_Key__c as string),
    sortOrder: (row.Sort_Order__c as number) ?? 99,
    active: row.Active__c !== false,
  }))
  return cachedConfig
}

export function clearTravelerFlagConfigCache(): void {
  cachedConfig = null
}

export async function loadTravelersForFlags(
  client: SalesforceClient,
  tripId: string,
): Promise<{ travelers: FlaggableTraveler[]; trip: FlaggableTripContext }> {
  const [members, tripRows] = await Promise.all([
    client.soql<Record<string, unknown>>(
      `SELECT Id, sugati__GM_Name__c, sugati__GM_First_Name__c, sugati__GM_Last_Name__c,
              sugati__S_GM_Mobility_Requirements__c, sugati__S_GM_Dietary_Requirements__c,
              sugati__S_GM_Age_at_departure_date__c, sugati__GM_Occupancy_Type__c,
              Is_this_your_first_time_to_Italy__c, Been_to_Italy_before_Briefly_describe__c,
              sugati__GM_Contact__r.sugati__S_C_Medical_Requirements__c,
              sugati__GM_Contact__r.sugati__Dietary_Requirements__c,
              sugati__GM_Contact__r.IWB_Traveler_Flags__c
       FROM sugati__Group_Member__c
       WHERE sugati__GM_Opportunity__c = ${soqlString(tripId)}
       ORDER BY sugati__GM_Lead_Passenger__c DESC, sugati__GM_Last_Name__c`,
    ),
    client.soql<Record<string, unknown>>(
      `SELECT O_Special_Occasion__c, IWB_Traveler_Flags__c
       FROM Opportunity WHERE Id = ${soqlString(tripId)}`,
    ),
  ])

  const travelers: FlaggableTraveler[] = members.map((row) => {
    const contact = row['sugati__GM_Contact__r'] as Record<string, unknown> | null
    const first = (row.sugati__GM_First_Name__c as string) ?? ''
    const last = (row.sugati__GM_Last_Name__c as string) ?? ''
    // Prefer the first name in tooltips: "Gluten-free: Sarah" reads better than the full name.
    const name = first || ((row.sugati__GM_Name__c as string) ?? '').trim().split(/\s+/)[0] || last
    return {
      id: row.Id as string,
      name,
      mobilityRequirements: (row.sugati__S_GM_Mobility_Requirements__c as string) ?? null,
      dietaryRequirements:
        (row.sugati__S_GM_Dietary_Requirements__c as string) ??
        ((contact?.sugati__Dietary_Requirements__c as string) || null),
      medicalRequirements: (contact?.sugati__S_C_Medical_Requirements__c as string) ?? null,
      firstTimeAnswer: (row.Is_this_your_first_time_to_Italy__c as string) ?? null,
      beenBefore: (row.Been_to_Italy_before_Briefly_describe__c as string) ?? null,
      ageAtDeparture: (row.sugati__S_GM_Age_at_departure_date__c as number) ?? null,
      occupancyType: (row.sugati__GM_Occupancy_Type__c as string) ?? null,
      manualFlags: (contact?.IWB_Traveler_Flags__c as string) ?? null,
    }
  })

  const tripRow = tripRows[0] ?? {}
  return {
    travelers,
    trip: {
      specialOccasion: (tripRow.O_Special_Occasion__c as string) ?? null,
      manualFlags: (tripRow.IWB_Traveler_Flags__c as string) ?? null,
    },
  }
}
