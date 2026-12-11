import { describe, expect, it } from 'vitest'

import {
  DERIVED_FLAG_KEYS,
  OLDER_TRAVELER_AGE,
  rollUpTravelerFlags,
  type FlaggableTraveler,
  type TravelerFlagConfig,
} from './traveler-flags'

const CONFIG: TravelerFlagConfig[] = [
  { key: 'Mobility', label: 'Mobility / accessibility', icon: '♿', translationKey: 'Mobility', sortOrder: 1, active: true },
  { key: 'Dietary', label: 'Dietary', icon: '🍽', translationKey: 'Dietary', sortOrder: 2, active: true },
  { key: 'Kids', label: 'Kids / infant', icon: '🧒', translationKey: 'Kids', sortOrder: 3, active: true },
  { key: 'Older', label: 'Older travellers', icon: '👵', translationKey: 'Older', sortOrder: 4, active: true },
  { key: 'Nervous', label: 'Nervous traveller', icon: '😬', translationKey: 'Nervous', sortOrder: 5, active: true },
  { key: 'FirstTime', label: 'First time in Italy', icon: '🇮🇹', translationKey: 'FirstTime', sortOrder: 6, active: true },
  { key: 'Celebration', label: 'Celebration', icon: '🎉', translationKey: 'Celebration', sortOrder: 7, active: true },
  { key: 'VIP', label: 'Repeat / VIP', icon: '⭐', translationKey: 'VIP', sortOrder: 8, active: true },
]

const person = (over: Partial<FlaggableTraveler> = {}): FlaggableTraveler => ({
  id: 'gm1',
  name: 'Sarah',
  ...over,
})

const keys = (flags: ReturnType<typeof rollUpTravelerFlags>) => flags.map((f) => f.key)

describe('derivation from the client form fields', () => {
  it('flags mobility from the traveller requirement', () => {
    const flags = rollUpTravelerFlags([person({ mobilityRequirements: 'Wheelchair user' })], {}, CONFIG)
    expect(keys(flags)).toEqual(['Mobility'])
    expect(flags[0].details).toEqual(['Wheelchair user: Sarah'])
  })

  it('falls back to the contact medical requirement when the traveller field is empty', () => {
    const flags = rollUpTravelerFlags([person({ medicalRequirements: 'Limited walking' })], {}, CONFIG)
    expect(flags[0].details).toEqual(['Limited walking: Sarah'])
  })

  it('flags dietary with the detail, which is the point of the tooltip', () => {
    const flags = rollUpTravelerFlags([person({ dietaryRequirements: 'Gluten-free' })], {}, CONFIG)
    expect(flags[0].details).toEqual(['Gluten-free: Sarah'])
  })

  it.each(['None', 'none', 'N/A', 'no', 'nothing', '-', '  None. '])(
    'does not flag %s as a dietary requirement — real data contains these',
    (answer) => {
      expect(rollUpTravelerFlags([person({ dietaryRequirements: answer })], {}, CONFIG)).toEqual([])
    },
  )

  it('treats only "Yes" as a first visit, not "Familiar with International Travel"', () => {
    expect(keys(rollUpTravelerFlags([person({ firstTimeAnswer: 'Yes' })], {}, CONFIG))).toContain('FirstTime')
    expect(
      keys(rollUpTravelerFlags([person({ firstTimeAnswer: 'Familiar with International Travel' })], {}, CONFIG)),
    ).not.toContain('FirstTime')
  })

  it('flags a repeat visitor from the free-text answer', () => {
    expect(keys(rollUpTravelerFlags([person({ beenBefore: 'Rome in 2019' })], {}, CONFIG))).toContain('VIP')
    expect(keys(rollUpTravelerFlags([person({ beenBefore: '   ' })], {}, CONFIG))).not.toContain('VIP')
  })

  it('flags kids by occupancy type or by age', () => {
    expect(keys(rollUpTravelerFlags([person({ occupancyType: 'Child' })], {}, CONFIG))).toContain('Kids')
    expect(keys(rollUpTravelerFlags([person({ ageAtDeparture: 9 })], {}, CONFIG))).toContain('Kids')
    expect(keys(rollUpTravelerFlags([person({ ageAtDeparture: 30 })], {}, CONFIG))).not.toContain('Kids')
  })

  it('flags older travellers at the threshold, not below it', () => {
    expect(keys(rollUpTravelerFlags([person({ ageAtDeparture: OLDER_TRAVELER_AGE })], {}, CONFIG))).toContain('Older')
    expect(keys(rollUpTravelerFlags([person({ ageAtDeparture: OLDER_TRAVELER_AGE - 1 })], {}, CONFIG))).not.toContain('Older')
  })

  it('takes the celebration from the trip, not the traveller', () => {
    const flags = rollUpTravelerFlags([person()], { specialOccasion: 'Honeymoon' }, CONFIG)
    expect(keys(flags)).toEqual(['Celebration'])
    expect(flags[0].details).toEqual(['Honeymoon: Sarah'])
  })

  it('does not treat "None" as a celebration', () => {
    expect(keys(rollUpTravelerFlags([person()], { specialOccasion: 'None' }, CONFIG))).toEqual([])
  })

  it('has no derivation for Nervous, which has no field anywhere', () => {
    expect(DERIVED_FLAG_KEYS).not.toContain('Nervous')
  })
})

describe('the manual picklist overlay', () => {
  it('raises a flag that no field could derive', () => {
    const flags = rollUpTravelerFlags([person({ manualFlags: 'Nervous' })], {}, CONFIG)
    expect(keys(flags)).toEqual(['Nervous'])
    expect(flags[0].details).toEqual(['Sarah'])
  })

  it('applies trip-level flags to the whole party', () => {
    const flags = rollUpTravelerFlags([person()], { manualFlags: 'Nervous;Celebration' }, CONFIG)
    expect(keys(flags).sort()).toEqual(['Celebration', 'Nervous'])
    expect(flags.find((f) => f.key === 'Nervous')!.details).toEqual(['Whole party'])
  })

  it('does not show the same person twice when a flag is both set and derived', () => {
    const flags = rollUpTravelerFlags(
      [person({ dietaryRequirements: 'Gluten-free', manualFlags: 'Dietary' })],
      {},
      CONFIG,
    )
    const dietary = flags.find((f) => f.key === 'Dietary')!
    expect(dietary.details).toEqual(['Gluten-free: Sarah', 'Sarah'])
    expect(new Set(dietary.details).size).toBe(dietary.details.length)
  })

  it('ignores a key that is not in the config', () => {
    expect(rollUpTravelerFlags([person({ manualFlags: 'NotARealFlag' })], {}, CONFIG)).toEqual([])
  })
})

describe('roll-up across a party', () => {
  const party = [
    person({ id: 'a', name: 'Sarah', dietaryRequirements: 'Gluten-free' }),
    person({ id: 'b', name: 'Tom', mobilityRequirements: 'Wheelchair user' }),
    person({ id: 'c', name: 'Mia', ageAtDeparture: 8, occupancyType: 'Child' }),
  ]

  it('returns one entry per flag, in config order', () => {
    expect(keys(rollUpTravelerFlags(party, {}, CONFIG))).toEqual(['Mobility', 'Dietary', 'Kids'])
  })

  it('names the person behind each flag', () => {
    const flags = rollUpTravelerFlags(party, {}, CONFIG)
    expect(flags.find((f) => f.key === 'Dietary')!.details).toEqual(['Gluten-free: Sarah'])
    expect(flags.find((f) => f.key === 'Mobility')!.details).toEqual(['Wheelchair user: Tom'])
  })

  it('lists every affected traveller under one flag', () => {
    const flags = rollUpTravelerFlags(
      [person({ name: 'Sarah', dietaryRequirements: 'Gluten-free' }), person({ id: 'b', name: 'Tom', dietaryRequirements: 'Nut allergy' })],
      {},
      CONFIG,
    )
    expect(flags[0].details).toEqual(['Gluten-free: Sarah', 'Nut allergy: Tom'])
  })

  it('omits retired flags even when they would fire', () => {
    const retired = CONFIG.map((c) => (c.key === 'Dietary' ? { ...c, active: false } : c))
    expect(keys(rollUpTravelerFlags(party, {}, retired))).toEqual(['Mobility', 'Kids'])
  })

  it('shortens long free text so a tooltip stays readable', () => {
    const long = 'Coeliac, also severe nut allergy, plus no shellfish and no dairy of any kind whatsoever'
    const flags = rollUpTravelerFlags([person({ dietaryRequirements: long })], {}, CONFIG)
    expect(flags[0].details[0].length).toBeLessThan(long.length)
    expect(flags[0].details[0]).toContain('…')
  })

  it('returns nothing for a party with no flags', () => {
    expect(rollUpTravelerFlags([person({ name: 'Plain' })], {}, CONFIG)).toEqual([])
  })
})

describe('trip-level flag notes and per-line flags', () => {
  it('a notes line raises its flag with the detail, by key or English label', async () => {
    const { parseFlagNotes } = await import('./traveler-flags')
    const notes = parseFlagNotes('Dietary: gluten free\nmobility / accessibility: wheelchair\nRandom line\nDietary: none', CONFIG)
    expect(notes.get('Dietary')).toEqual(['gluten free'])
    expect(notes.has('Mobility') || CONFIG.every((c) => c.label.toLowerCase() !== 'mobility / accessibility')).toBe(true)
    const flags = rollUpTravelerFlags([], { notes: 'Dietary: gluten free', manualFlags: 'Dietary;Nervous' }, CONFIG)
    expect(flags.find((f) => f.key === 'Dietary')?.details).toEqual(['gluten free'])
    expect(flags.find((f) => f.key === 'Nervous')?.details).toEqual(['Whole party'])
  })

  it('writes the notes back, one Label: detail line per flag', async () => {
    const { formatFlagNotes, parseFlagNotes } = await import('./traveler-flags')
    const text = formatFlagNotes({ Dietary: ' gluten free ', Nervous: '' }, CONFIG)
    expect(parseFlagNotes(text, CONFIG).get('Dietary')).toEqual(['gluten free'])
    expect(text.split('\n')).toHaveLength(1)
  })

  it('shows only the flags that matter for a line', async () => {
    const { flagsForLine } = await import('./traveler-flags')
    const withScope = CONFIG.map((c) => ({ ...c, appliesTo: c.key === 'Dietary' ? ['Dinner Reservation'] : [] }))
    const flags = rollUpTravelerFlags([person({ dietaryRequirements: 'Coeliac', mobilityRequirements: 'Wheelchair' })], {}, withScope)
    expect(flagsForLine(flags, 'Dinner Reservation').map((f) => f.key)).toEqual(['Dietary'])
    expect(flagsForLine(flags, 'Accommodation')).toEqual([])
    expect(flagsForLine(flags, null)).toEqual([])
  })
})