/**
 * "Draft from a call" (Peter, Dec 12 2026): turn a consultation transcript or notes into the
 * cities-and-nights plan that "Start without a template" already builds.
 *
 * Pure: the prompt, the output schema and the checks on what comes back. The AI call is in
 * lib/ai/claude.ts. The AI only proposes; the cities must match the Salesforce Where to Go list
 * and nights are clamped to what the Start panel allows, so a bad answer cannot build a bad trip.
 */

import type { PlanCity } from './build-layout'

export type ArriveBy = 'train' | 'car' | 'ferry' | 'flight' | 'unknown'
export const ARRIVE_BY: readonly ArriveBy[] = ['train', 'car', 'ferry', 'flight', 'unknown']

export interface DraftCity {
  /** The city as the AI named it, from the list it was given. */
  name: string
  nights: number
  /** A hotel named for this stay, if one was agreed. */
  hotel: string | null
  /** Tours and experiences named for this stay ("Vatican tour", "cooking class"). */
  experiences: string[]
  /** How they get here from the previous city (unknown for the first city). */
  arriveBy: ArriveBy
  /** Hotels mentioned only as examples ("a hotel such as…"), not agreed (Derek's standard, section 1). */
  hotelExamples: string[]
  /** Ideas offered but not agreed: to-dos, never lines. */
  optionalExperiences: string[]
  /** The restaurant agreed for the first night here, if one was. */
  firstNightDinner: string | null
}

/** Named items for one stay of the plan, matched to the library when the days are built. */
export interface CityExtras {
  whereToGoId: string
  hotel: string | null
  experiences: string[]
  arriveBy: ArriveBy
  hotelExamples?: string[]
  optionalExperiences?: string[]
  firstNightDinner?: string | null
}

/** The party and the call's practical facts (Derek's standard, section 1). Null when not said. */
export interface CallFacts {
  /** Rooms and who shares each ("2 rooms: parents in one, two teens in the other"). */
  rooms: string | null
  mobility: string | null
  dietary: string | null
  occasions: string[]
  budget: string | null
  /** True when IWB books the flights, false when the client does, null when not said. */
  flightsIncluded: boolean | null
  /** What the client arranges themselves. */
  clientArranges: string[]
  /** Offered on the call and turned down: never to be added. */
  rejected: string[]
}

/** What the AI returns (the JSON schema below). */
export interface TranscriptDraft {
  cities: DraftCity[]
  /** YYYY-MM-DD only when a specific start date was said; otherwise null. */
  departureDate: string | null
  /** Dates as said, e.g. "late May 2027, about 12 nights". */
  datesAsSaid: string | null
  adults: number | null
  children: number | null
  interests: string[]
  /** Places mentioned that are not on the city list (e.g. a winery, a region). */
  otherPlaces: string[]
  /** International or domestic flights as said ("arrive Rome FCO 14 May from JFK"). */
  flights: string[]
  /** Decisions left open and things to ask the client, for the builder's to-do list. */
  openQuestions: string[]
  facts: CallFacts
  /** Two to five sentences for the trip builder: occasion, pace, hotels, must-dos, budget. */
  summary: string
}

/** The draft laid onto the app's city list, ready for the Start panel or the automatic build. */
export interface MatchedDraft {
  plan: PlanCity[]
  /** City names from the AI that are not in Salesforce (dropped from the plan). */
  unmatched: string[]
  departureDate: string | null
  datesAsSaid: string | null
  adults: number | null
  children: number | null
  interests: string[]
  otherPlaces: string[]
  flights: string[]
  openQuestions: string[]
  /** Optional for drafts saved before Dec 14 2026. */
  facts?: CallFacts
  /** Named hotels, experiences and travel mode per stay, in plan order (Dec 12 2026). */
  extras: CityExtras[]
  summary: string
}

export const MAX_TRANSCRIPT_CHARS = 400_000

export const DRAFT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['cities', 'departureDate', 'datesAsSaid', 'adults', 'children', 'interests', 'otherPlaces', 'flights', 'openQuestions', 'facts', 'summary'],
  properties: {
    cities: {
      type: 'array',
      description: 'The overnight stops in travel order, each with its number of nights.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'nights', 'hotel', 'experiences', 'arriveBy', 'hotelExamples', 'optionalExperiences', 'firstNightDinner'],
        properties: {
          name: { type: 'string', description: 'Exactly as written in the city list.' },
          nights: { type: 'integer' },
          hotel: { anyOf: [{ type: 'string', description: 'The hotel name as said, only if a specific hotel was agreed.' }, { type: 'null' }] },
          experiences: { type: 'array', items: { type: 'string' }, description: 'Named tours and experiences during this stay.' },
          arriveBy: { type: 'string', enum: [...ARRIVE_BY] },
          hotelExamples: { type: 'array', items: { type: 'string' } },
          optionalExperiences: { type: 'array', items: { type: 'string' } },
          firstNightDinner: { anyOf: [{ type: 'string' }, { type: 'null' }] },
        },
      },
    },
    departureDate: { anyOf: [{ type: 'string', description: 'YYYY-MM-DD, only if a specific first day was agreed.' }, { type: 'null' }] },
    datesAsSaid: { anyOf: [{ type: 'string' }, { type: 'null' }] },
    adults: { anyOf: [{ type: 'integer' }, { type: 'null' }] },
    children: { anyOf: [{ type: 'integer' }, { type: 'null' }] },
    interests: { type: 'array', items: { type: 'string' } },
    otherPlaces: { type: 'array', items: { type: 'string' } },
    flights: { type: 'array', items: { type: 'string' } },
    openQuestions: { type: 'array', items: { type: 'string' } },
    facts: {
      type: 'object',
      additionalProperties: false,
      required: ['rooms', 'mobility', 'dietary', 'occasions', 'budget', 'flightsIncluded', 'clientArranges', 'rejected'],
      properties: {
        rooms: { anyOf: [{ type: 'string' }, { type: 'null' }] },
        mobility: { anyOf: [{ type: 'string' }, { type: 'null' }] },
        dietary: { anyOf: [{ type: 'string' }, { type: 'null' }] },
        occasions: { type: 'array', items: { type: 'string' } },
        budget: { anyOf: [{ type: 'string' }, { type: 'null' }] },
        flightsIncluded: { anyOf: [{ type: 'boolean' }, { type: 'null' }] },
        clientArranges: { type: 'array', items: { type: 'string' } },
        rejected: { type: 'array', items: { type: 'string' } },
      },
    },
    summary: { type: 'string' },
  },
} as const

/**
 * The instructions plus the city list. Stable for a given list, so it is the cacheable part of
 * the request; the transcript goes in the user message.
 */
export function draftSystemPrompt(
  cityNames: readonly string[],
  standard?: { text: string; referenceTrip: string | null } | null,
): string {
  // Derek's full standard and a sample trip from Salesforce (lib/salesforce/build-standard.ts), when there.
  const reference = standard
    ? [
        '',
        '=== ITALY WITH BELLA BUILD STANDARD (the company\'s own guide; follow it where it applies to this draft) ===',
        standard.text.trim(),
        '=== END OF BUILD STANDARD ===',
        ...(standard.referenceTrip
          ? ['', '=== REFERENCE TRIP: an example of what a well-built trip looks like, for its shape, pacing and the kinds of items each day has. It is not a list to reuse: never copy its hotels, suppliers, restaurants, client facts, dates or choices. ===', standard.referenceTrip, '=== END OF REFERENCE TRIP ===']
          : []),
        '',
        'This step only drafts the plan as JSON: the cities and nights, what was agreed, and what the builder still has to decide. Use the standard to read the call well, to choose what goes in experiences versus optionalExperiences, and to write openQuestions in its terms (Hotel choice needed, Supplier confirmation needed, Room selection needed, Schedule needed). The app adds the lines and checks every name against the library.',
      ]
    : []
  return [
    'You help the trip builders at Italy With Bella, a travel company that plans private trips to Italy.',
    'You read the transcript or notes of a consultation call with a client and draft the trip they discussed, as JSON.',
    '',
    'Italy With Bella\'s build standard: read the whole call and reconcile it. Later explicit decisions win over earlier ones. Keep apart what was agreed, what was only offered as an example ("a hotel such as…"), what was turned down, and what was left open. Never treat an example or an idea as a decision, and never add something the client turned down. Get the year right and do not miss an occasion.',
    '',
    'Rules:',
    '- cities: the places the client will sleep, in travel order, with the nights in each. Use the name exactly as it appears in the city list below. If a place is a day trip from a base, do not list it as a city: put it in otherPlaces. If the client was undecided between options, use what the planner recommended or the last thing agreed.',
    '- If nights were not said for a city, split the total trip length sensibly; if no length was said, use 3 nights for a main city and 2 for a smaller stop.',
    '- If a place has no close match in the city list, leave it out of cities and put it in otherPlaces.',
    '- departureDate: only when a specific first travel day (arrival in Italy or departure from home) was agreed, as YYYY-MM-DD. Otherwise null, and put what was said in datesAsSaid.',
    '- hotel: only when a specific hotel was agreed for that stay (e.g. "Hotel de Russie"), as said. Otherwise null. A hotel style ("boutique", "5-star") is not a hotel name: put it in the summary. A hotel given as an example or an option goes in hotelExamples instead.',
    '- experiences: tours and experiences the client agreed to or asked for during that stay, short and specific (e.g. "Vatican tour", "Colosseum underground tour", "pasta making class", "Chianti wine tasting", "Pompeii guided tour"). Put a day trip to another place here, under the city it leaves from. Ideas the planner offered that the client did not take up go in optionalExperiences. Leave out vague wishes ("see the sights").',
    '- firstNightDinner: the restaurant agreed for the first night in that city, as said; otherwise null.',
    '- arriveBy: how they travel to that city from the previous one: train, car (private driver or rental), ferry, flight, or unknown if not said. Use unknown for the first city.',
    '- flights: flights as said, one per entry, with any airline, airport, date or time mentioned (e.g. "Arrive Rome FCO 14 May from Boston").',
    '- openQuestions: what the trip builder still has to decide or ask the client, one short line each (e.g. "Client undecided between Amalfi Coast and Puglia", "Ask whether they want a driver or the train to Tuscany", "Confirm budget per night for hotels", "Check mobility: mother uses a cane"). Only things that came up on the call or are clearly missing for booking. At most 8.',
    '- facts.rooms: how many rooms and who shares each, if said. facts.mobility: walking, stairs or mobility limits. facts.dietary: dietary needs. facts.occasions: birthdays, anniversaries, honeymoons. facts.budget: the budget as said. facts.flightsIncluded: true if Italy With Bella books the flights, false if the client does, null if not said. facts.clientArranges: what the client is handling themselves. facts.rejected: things offered and turned down. Use null or an empty list when not said.',
    '- adults and children: the travelling party if it was said, otherwise null.',
    '- interests: short phrases (e.g. "cooking class", "wine tasting in Chianti", "slow pace").',
    '- summary: 2 to 5 plain sentences for the trip builder: occasion, pace, hotel style, must-dos, budget, anything to watch for. No greeting.',
    '- Only use what is in the transcript. Do not invent details.',
    '',
    ...reference,
    '',
    'City list:',
    cityNames.join('\n'),
  ].join('\n')
}

export function draftUserMessage(transcript: string, context?: { title?: string | null; date?: string | null }): string {
  const header = [context?.title ? `Call: ${context.title}` : null, context?.date ? `Call date: ${context.date}` : null]
    .filter(Boolean)
    .join('\n')
  return `${header ? `${header}\n\n` : ''}<transcript>\n${transcript.slice(0, MAX_TRANSCRIPT_CHARS)}\n</transcript>`
}

/** Lower case, accents off, punctuation to spaces: "Cinque Terre", "cinque-terre" and "Cinqueterre" meet. */
export function normalizeCityName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/** The Salesforce city for a name: exact (normalized), then spacing-insensitive. No fuzzy guessing beyond that. */
export function matchCity<T extends { id: string; name: string }>(name: string, cities: readonly T[]): T | null {
  const wanted = normalizeCityName(name)
  if (!wanted) return null
  const exact = cities.find((city) => normalizeCityName(city.name) === wanted)
  if (exact) return exact
  const squash = (s: string) => normalizeCityName(s).replace(/ /g, '')
  return cities.find((city) => squash(city.name) === squash(name)) ?? null
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

function validDate(value: unknown): string | null {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return null
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : value
}

function count(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 50 ? value : null
}

function strings(value: unknown, max = 20): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && v.trim() !== '').map((v) => v.trim()).slice(0, max) : []
}

/**
 * Check the AI's answer and lay it onto the city list. Nights are clamped to 1–30 (the Start
 * panel's range) and at most 20 cities are kept (buildBlankDays' limit).
 */
export function matchDraft(raw: unknown, cities: ReadonlyArray<{ id: string; name: string }>): MatchedDraft {
  const draft = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof TranscriptDraft, unknown>>
  const plan: PlanCity[] = []
  const extras: CityExtras[] = []
  const unmatched: string[] = []
  for (const item of Array.isArray(draft.cities) ? draft.cities : []) {
    const name = typeof item?.name === 'string' ? item.name.trim() : ''
    if (!name) continue
    const city = matchCity(name, cities)
    if (!city) {
      unmatched.push(name)
      continue
    }
    const nights = Math.min(30, Math.max(1, Math.round(Number(item.nights)) || 1))
    const hotel = typeof item.hotel === 'string' && item.hotel.trim() ? item.hotel.trim().slice(0, 120) : null
    const experiences = strings(item.experiences, 10).map((name) => name.slice(0, 120))
    const arriveBy: ArriveBy = ARRIVE_BY.includes(item.arriveBy) ? item.arriveBy : 'unknown'
    const hotelExamples = strings(item.hotelExamples, 5).map((name) => name.slice(0, 120))
    const optionalExperiences = strings(item.optionalExperiences, 10).map((name) => name.slice(0, 120))
    const firstNightDinner = typeof item.firstNightDinner === 'string' && item.firstNightDinner.trim() ? item.firstNightDinner.trim().slice(0, 120) : null
    const previous = plan[plan.length - 1]
    // "Rome 2, then Rome 1 more" back to back is one stay.
    if (previous && previous.whereToGoId === city.id) {
      previous.nights = Math.min(30, previous.nights + nights)
      const last = extras[extras.length - 1]
      last.hotel ??= hotel
      last.experiences = [...last.experiences, ...experiences].slice(0, 10)
      last.hotelExamples = [...(last.hotelExamples ?? []), ...hotelExamples].slice(0, 5)
      last.optionalExperiences = [...(last.optionalExperiences ?? []), ...optionalExperiences].slice(0, 10)
    } else {
      plan.push({ segment: null, whereToGoId: city.id, whereToGoName: city.name, nights })
      extras.push({
        whereToGoId: city.id,
        hotel,
        experiences,
        arriveBy: plan.length === 1 ? 'unknown' : arriveBy,
        hotelExamples,
        optionalExperiences,
        firstNightDinner,
      })
    }
  }
  return {
    plan: plan.slice(0, 20),
    extras: extras.slice(0, 20),
    unmatched,
    departureDate: validDate(draft.departureDate),
    datesAsSaid: typeof draft.datesAsSaid === 'string' && draft.datesAsSaid.trim() ? draft.datesAsSaid.trim() : null,
    adults: count(draft.adults),
    children: count(draft.children),
    interests: strings(draft.interests),
    otherPlaces: [...strings(draft.otherPlaces), ...unmatched.filter((name) => !strings(draft.otherPlaces).includes(name))],
    flights: strings(draft.flights, 10),
    openQuestions: strings(draft.openQuestions, 8).map((q) => q.slice(0, 200)),
    facts: matchFacts(draft.facts),
    summary: typeof draft.summary === 'string' ? draft.summary.trim().slice(0, 4000) : '',
  }
}

/** The plain-text note left on the trip, so the builder sees what the call said. */
export function draftNote(draft: MatchedDraft, source: { title?: string | null; url?: string | null; urls?: readonly string[] }): string {
  const party =
    draft.adults !== null || draft.children !== null
      ? [draft.adults !== null ? `${draft.adults} adult${draft.adults === 1 ? '' : 's'}` : null, draft.children ? `${draft.children} child${draft.children === 1 ? '' : 'ren'}` : null]
          .filter(Boolean)
          .join(', ')
      : null
  return [
    source.title ? `Call: ${source.title}` : null,
    ...[...(source.urls ?? []), ...(source.url ? [source.url] : [])].map((url) => `Recording: ${url}`),
    '',
    draft.summary || null,
    '',
    draft.plan.length ? `Cities: ${draft.plan.map((city) => `${city.whereToGoName} (${city.nights})`).join(', ')}` : null,
    draft.datesAsSaid || draft.departureDate ? `Dates: ${draft.datesAsSaid ?? draft.departureDate}` : null,
    party ? `Travellers: ${party}` : null,
    draft.interests.length ? `Interests: ${draft.interests.join(', ')}` : null,
    draft.otherPlaces.length ? `Also mentioned: ${draft.otherPlaces.join(', ')}` : null,
    ...factLines(draft.facts),
    ...(draft.flights?.length ? ['', 'Flights:', ...draft.flights.map((flight) => `- ${flight}`)] : []),
    ...namedItems(draft),
  ]
    .filter((line) => line !== null)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** "Rome: Hotel de Russie; Vatican tour" lines for the note. */
function namedItems(draft: MatchedDraft): string[] {
  const lines = (draft.extras ?? []).flatMap((extra) => {
    const city = draft.plan.find((c) => c.whereToGoId === extra.whereToGoId)?.whereToGoName ?? ''
    const named = [extra.hotel, ...extra.experiences].filter(Boolean)
    return named.length ? [`- ${city}: ${named.join('; ')}`] : []
  })
  return lines.length ? ['', 'Named on the call:', ...lines] : []
}

/** To-dos that come from the call itself, after the line-by-line ones from the build. */
export function callTodos(draft: MatchedDraft, tripHasDeparture: boolean): string[] {
  const todos: string[] = []
  const facts = draft.facts
  const cityOf = (id: string) => draft.plan.find((c) => c.whereToGoId === id)?.whereToGoName ?? ''
  if (facts?.flightsIncluded !== false) for (const flight of draft.flights ?? []) todos.push(`Add flight: ${flight}`)
  if (!tripHasDeparture && !draft.departureDate) todos.push(`Confirm travel dates${draft.datesAsSaid ? ` (said: ${draft.datesAsSaid})` : ''}`)
  if (draft.adults === null) todos.push('Ask how many are travelling, and children’s ages')
  if (facts && !facts.rooms) todos.push('Room selection needed: ask how many rooms and who shares each')
  if (facts && facts.flightsIncluded === null && (draft.flights ?? []).length === 0) todos.push('Ask whether we book the flights')
  for (const extra of draft.extras ?? [])
    for (const idea of extra.optionalExperiences ?? []) todos.push(`Optional idea from the call, not agreed (${cityOf(extra.whereToGoId)}): ${idea}. Ask the client before adding it`)
  for (const place of draft.otherPlaces) todos.push(`Mentioned on the call, not on the city list: ${place}. Day trip, extra stop, or skip?`)
  for (const question of draft.openQuestions ?? []) todos.push(question)
  return todos
}

/** The call's practical facts for the note on the trip. */
function factLines(facts: CallFacts | undefined): string[] {
  if (!facts) return []
  return [
    facts.rooms ? `Rooms: ${facts.rooms}` : null,
    facts.occasions.length ? `Occasions: ${facts.occasions.join(', ')}` : null,
    facts.mobility ? `Mobility: ${facts.mobility}` : null,
    facts.dietary ? `Dietary: ${facts.dietary}` : null,
    facts.budget ? `Budget: ${facts.budget}` : null,
    facts.flightsIncluded === true ? 'Flights: we book them' : facts.flightsIncluded === false ? 'Flights: the client books them' : null,
    facts.clientArranges.length ? `Client arranges: ${facts.clientArranges.join(', ')}` : null,
    facts.rejected.length ? `Turned down (do not add): ${facts.rejected.join(', ')}` : null,
  ].filter((line): line is string => line !== null)
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 400) : null
}

function matchFacts(raw: unknown): CallFacts {
  const facts = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    rooms: text(facts.rooms),
    mobility: text(facts.mobility),
    dietary: text(facts.dietary),
    occasions: strings(facts.occasions, 5),
    budget: text(facts.budget),
    flightsIncluded: typeof facts.flightsIncluded === 'boolean' ? facts.flightsIncluded : null,
    clientArranges: strings(facts.clientArranges, 8),
    rejected: strings(facts.rejected, 8),
  }
}

/**
 * The places mentioned on the call that are on the city list but not on the route, for the
 * planner's day-trip tours (Derek, Dec 16 2026). Unknown names are left out.
 */
export function dayTripPlaces<T extends { id: string; name: string }>(
  mentioned: readonly string[],
  cities: readonly T[],
  routeIds: readonly string[],
  limit = 8,
): T[] {
  const found: T[] = []
  for (const name of mentioned) {
    const city = matchCity(name, cities)
    if (city && !routeIds.includes(city.id) && !found.some((c) => c.id === city.id)) found.push(city)
  }
  return found.slice(0, limit)
}
