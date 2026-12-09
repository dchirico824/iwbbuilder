/**
 * Traveller flags: what the Italian team should know at a glance about the people on a trip.
 *
 * Not to be confused with deadline alerts (`lib/deadline-alerts.ts`), which are about late
 * work. These are about people — a wheelchair user, a coeliac, a nervous flyer, a honeymoon.
 *
 * Two sources, merged:
 *
 *  1. **Derived** from fields the post-signing client form already writes
 *     (`IWB_TravellerConfirmCtrl`). This is the bulk of it and needs no extra data entry.
 *  2. **Manual**, from the `IWB_Traveler_Flags__c` picklist on Contact and on the trip, for
 *     anything the form does not capture — today that is Nervous traveller, which has no
 *     field anywhere.
 *
 * A flag set both ways appears once. The flag list itself (label, icon, order) is config in
 * `IWB_Traveler_Flag__mdt`, so IWB can relabel or reorder without a deploy; only the
 * *derivation* is code, keyed on Flag_Key__c.
 */

export interface TravelerFlagConfig {
  key: string
  label: string
  icon: string
  translationKey: string
  sortOrder: number
  active: boolean
}

/** One traveller, in the shape the derivation needs. */
export interface FlaggableTraveler {
  id: string
  name: string
  /** `sugati__S_GM_Mobility_Requirements__c` */
  mobilityRequirements?: string | null
  /** `sugati__S_GM_Dietary_Requirements__c`, or the Contact's Special Food Restrictions */
  dietaryRequirements?: string | null
  /** `sugati__S_C_Medical_Requirements__c` on the Contact */
  medicalRequirements?: string | null
  /** `Is_this_your_first_time_to_Italy__c` — multipicklist, semicolon separated */
  firstTimeAnswer?: string | null
  /** `Been_to_Italy_before_Briefly_describe__c` — free text, non-empty means a repeat visitor */
  beenBefore?: string | null
  /** `sugati__S_GM_Age_at_departure_date__c` */
  ageAtDeparture?: number | null
  /** `sugati__GM_Occupancy_Type__c` — Adult / Child / Infant */
  occupancyType?: string | null
  /** `Contact.IWB_Traveler_Flags__c` — semicolon separated keys set by hand */
  manualFlags?: string | null
}

export interface FlaggableTripContext {
  /** `O_Special_Occasion__c` — None / Wedding / Honeymoon / Birthday / Graduation / Holiday */
  specialOccasion?: string | null
  /** `Opportunity.IWB_Traveler_Flags__c` — applies to the whole party */
  manualFlags?: string | null
}

/** A flag that fired, with who it is about and why. */
export interface RaisedTravelerFlag {
  key: string
  config: TravelerFlagConfig
  /** "Gluten-free: Sarah" style detail lines, one per traveller. */
  details: string[]
}

/**
 * Age at which a traveller counts as "older".
 *
 * A judgement call, not a fact: it exists so the booker thinks about stairs, walking pace and
 * long transfer days. Deliberately generous rather than cautious — flagging everyone over 60
 * would make the icon meaningless.
 */
export const OLDER_TRAVELER_AGE = 70

/**
 * Answers that mean "nothing to report".
 *
 * Real data has travellers whose dietary requirement is literally "None" — treating that as
 * a flag would put a knife-and-fork icon on the card and tell the booker "None: Bake", which
 * is worse than silence. Clients also type "n/a" and "no".
 */
const NO_OP_ANSWERS = new Set(['none', 'n/a', 'na', 'no', 'nil', 'nothing', '-'])

const hasText = (value?: string | null): boolean => {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  return trimmed.length > 0 && !NO_OP_ANSWERS.has(trimmed.toLowerCase().replace(/[.!]+$/, ''))
}

const splitMulti = (value?: string | null): string[] =>
  typeof value === 'string' && value.length > 0 ? value.split(';').map((v) => v.trim()).filter(Boolean) : []

/** Trim free text to something that fits a tooltip without losing the point. */
function summarise(value: string, limit = 60): string {
  const clean = value.replace(/\s+/g, ' ').trim()
  return clean.length <= limit ? clean : `${clean.slice(0, limit - 1)}…`
}

type Derivation = (traveler: FlaggableTraveler, trip: FlaggableTripContext) => string | null

/**
 * One derivation per flag key. Returning a string raises the flag with that detail;
 * returning null means it does not apply.
 *
 * A config row whose key has no derivation still works through the manual picklist — it just
 * never fires automatically. That is deliberate: IWB can add a flag today and we can teach it
 * to derive itself later.
 */
const DERIVATIONS: Record<string, Derivation> = {
  Mobility: (t) =>
    hasText(t.mobilityRequirements)
      ? summarise(t.mobilityRequirements!)
      : hasText(t.medicalRequirements)
        ? summarise(t.medicalRequirements!)
        : null,

  Dietary: (t) => (hasText(t.dietaryRequirements) ? summarise(t.dietaryRequirements!) : null),

  // The multipicklist offers "Yes" and "Familiar with International Travel"; only the former
  // means a first visit to Italy.
  FirstTime: (t) => (splitMulti(t.firstTimeAnswer).includes('Yes') ? 'First time in Italy' : null),

  VIP: (t) => (hasText(t.beenBefore) ? summarise(t.beenBefore!) : null),

  Kids: (t) => {
    const type = (t.occupancyType ?? '').toLowerCase()
    if (type === 'child' || type === 'infant') return t.occupancyType!
    if (typeof t.ageAtDeparture === 'number' && t.ageAtDeparture < 18) return `Age ${t.ageAtDeparture}`
    return null
  },

  Older: (t) =>
    typeof t.ageAtDeparture === 'number' && t.ageAtDeparture >= OLDER_TRAVELER_AGE
      ? `Age ${t.ageAtDeparture}`
      : null,

  // Trip-level, not per traveller: the occasion belongs to the party.
  Celebration: (_t, trip) =>
    hasText(trip.specialOccasion) && trip.specialOccasion !== 'None' ? trip.specialOccasion! : null,

  // Nervous has no field anywhere — manual picklist only, until the form captures it.
}

/** Keys this module knows how to derive, for config validation. */
export const DERIVED_FLAG_KEYS = Object.keys(DERIVATIONS)

/**
 * Roll every traveller's flags up to the trip, newest config order, with per-person detail.
 */
export function rollUpTravelerFlags(
  travelers: readonly FlaggableTraveler[],
  trip: FlaggableTripContext,
  config: readonly TravelerFlagConfig[],
): RaisedTravelerFlag[] {
  const active = config.filter((c) => c.active)
  const byKey = new Map(active.map((c) => [c.key, c]))
  const raised = new Map<string, string[]>()

  const add = (key: string, detail: string) => {
    if (!byKey.has(key)) return // config was retired, or the key is unknown
    const existing = raised.get(key)
    // A flag set by hand AND derived must not show the same person twice.
    if (existing) {
      if (!existing.includes(detail)) existing.push(detail)
    } else raised.set(key, [detail])
  }

  // Trip-level manual flags apply to the party, so they carry no name.
  for (const key of splitMulti(trip.manualFlags)) add(key, 'Whole party')

  for (const traveler of travelers) {
    const who = traveler.name || 'Traveller'
    for (const [key, derive] of Object.entries(DERIVATIONS)) {
      const detail = derive(traveler, trip)
      if (detail) add(key, `${detail}: ${who}`)
    }
    for (const key of splitMulti(traveler.manualFlags)) add(key, who)
  }

  return active
    .filter((c) => raised.has(c.key))
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((config) => ({ key: config.key, config, details: raised.get(config.key)! }))
}
