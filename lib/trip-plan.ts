/**
 * "Review the plan" (Peter, Dec 16 2026, from Derek's audit of the Antonucci build): after the
 * cities and nights are confirmed, the AI plans every day with real library items, asks the
 * builder what it cannot decide, and nothing is built until the builder confirms.
 *
 * Pure: the item kinds, the AI's output schema, reading its answer against the library it was
 * given, the completion check and applying the builder's answers. The AI call is in
 * lib/plan-draft.ts; the library and the build are in lib/salesforce/plan-library.ts and
 * lib/salesforce/plan-build.ts.
 */

/** What a plan item becomes in Sugati: the line's record type. */
export const PLAN_KINDS = {
  flight: 'Int Flight',
  domestic_flight: 'Dom Flights',
  /** A private car service (NCC driver): a supplier, booked. */
  transfer: 'Private Road Transfer',
  /** Walk or taxi to the station or a meeting point (Derek, Dec 17 2026): a note, no supplier. */
  local_transfer: 'Transfer',
  rail: 'Rail',
  ferry: 'Ferry',
  car_hire: 'Car Hire',
  hotel: 'Accommodation',
  checkout: 'Check Out',
  tour: 'Excursion',
  lunch_options: 'Lunch Options',
  dinner_reservation: 'Dinner Reservation',
  walk_in_dinner: 'Walk In Dinner Options',
  city_info: 'City Info',
  aperitivo: 'Aperitivo Time',
  free_time: 'Free Time',
} as const

export type PlanKind = keyof typeof PLAN_KINDS
export const PLAN_KIND_NAMES = Object.keys(PLAN_KINDS) as PlanKind[]

/**
 * Kinds that point at a library item: H… hotels, E… experiences, R… restaurants, T… transfer
 * suppliers, G… general items with no company ("Aperitivo Rooftop"). Kinds not listed take any.
 */
const REF_PREFIX: Partial<Record<PlanKind, readonly string[]>> = { hotel: ['H'], tour: ['E', 'G'], dinner_reservation: ['R'], transfer: ['T'], aperitivo: ['G', 'E'], city_info: ['G', 'E'], free_time: ['G', 'E'] }

/** A library item the AI may pick, under a short code so it cannot invent an Id. */
export interface LibraryRef {
  ref: string
  id: string
  name: string
  kind: 'hotel' | 'experience' | 'restaurant' | 'transfer' | 'general'
  cityId: string
  city: string
  /** Experiences and restaurants: the activity's own supplier. */
  supplierId: string | null
  /** A place mentioned on the call that is not on the route: its tours, for day trips. */
  dayTrip?: boolean
  detail?: string | null
  /** The start of its library text and the words of it said on the call (Peter, Dec 17 2026). */
  about?: string | null
}

export interface PlanItem {
  kind: PlanKind
  /** The library item (resolved from the AI's code), or null. */
  libraryId: string | null
  libraryName: string | null
  supplierId: string | null
  /** The client-facing title the AI proposes (library items keep their own name). */
  title: string
  /** City the item happens in (Where to go name, from the trip's cities). */
  city: string | null
  /** Hotels: nights from this day. */
  nights: number | null
  /** Transport: station or airport names as said ("Roma Termini", "Rome Fiumicino Airport"). */
  from: string | null
  to: string | null
  /** "HH:mm" proposed start and end, when the call or the library gives one. */
  startTime: string | null
  endTime: string | null
  /** One or two sentences for the builder (why, what was said), never shown to the client. */
  note: string | null
  /** True when IWB arranges it; false when the client does it independently. */
  arranged: boolean
  /**
   * The client-facing text the AI writes (Derek, Dec 17 2026: no client text may be empty). Used
   * when the library has no text for the item; library text always wins.
   */
  clientText: string | null
  /**
   * Mentioned on the call as optional (Peter, Dec 17 2026: St Mark's Basilica, Doge's Palace):
   * built into the trip, marked "(Optional)", and removed later if the client does not want it.
   */
  optional?: boolean
}

export interface PlanDay {
  day: number
  city: string | null
  /** The day's short title ("Rome · Vatican tour", "Travel to Florence"): a Day Summary line. */
  title: string | null
  items: PlanItem[]
}

export interface PlanOption {
  label: string
  libraryId: string | null
  libraryName: string | null
  supplierId: string | null
}

export interface PlanQuestion {
  id: string
  text: string
  day: number | null
  /** The item the answer fills in (an index into that day's items), if any. */
  itemIndex: number | null
  options: PlanOption[]
}

export interface TripPlan {
  days: PlanDay[]
  questions: PlanQuestion[]
  /** Requirements heard on the call that the plan defers or cannot place, with why. */
  deferred: string[]
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

export const PLAN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['days', 'questions', 'deferred'],
  properties: {
    days: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['day', 'city', 'title', 'items'],
        properties: {
          day: { type: 'integer' },
          city: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          title: { type: 'string', description: 'Short client-facing day title: the city and what they do.' },
          items: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['kind', 'ref', 'title', 'city', 'nights', 'from', 'to', 'startTime', 'endTime', 'note', 'arranged', 'questionId', 'clientText', 'optional'],
              properties: {
                kind: { type: 'string', enum: PLAN_KIND_NAMES },
                ref: { anyOf: [{ type: 'string', description: 'The library code (H…, E…, R…) of the item, or null.' }, { type: 'null' }] },
                title: { type: 'string' },
                city: { anyOf: [{ type: 'string' }, { type: 'null' }] },
                nights: { anyOf: [{ type: 'integer' }, { type: 'null' }] },
                from: { anyOf: [{ type: 'string' }, { type: 'null' }] },
                to: { anyOf: [{ type: 'string' }, { type: 'null' }] },
                startTime: { anyOf: [{ type: 'string' }, { type: 'null' }] },
                endTime: { anyOf: [{ type: 'string' }, { type: 'null' }] },
                note: { anyOf: [{ type: 'string' }, { type: 'null' }] },
                arranged: { type: 'boolean' },
                questionId: { anyOf: [{ type: 'string', description: 'The id of the question that decides this item, if any.' }, { type: 'null' }] },
                clientText: { type: 'string', description: 'What the client reads for this item on the itinerary: 1–3 sentences.' },
                optional: { type: 'boolean', description: 'True for a tour mentioned on the call as optional or "maybe": built, and removed later if not wanted.' },
              },
            },
          },
        },
      },
    },
    questions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'text', 'options'],
        properties: {
          id: { type: 'string' },
          text: { type: 'string' },
          options: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['label', 'ref'],
              properties: { label: { type: 'string' }, ref: { anyOf: [{ type: 'string' }, { type: 'null' }] } },
            },
          },
        },
      },
    },
    deferred: { type: 'array', items: { type: 'string' } },
  },
} as const

/** The library as the AI reads it: one line per item, grouped by city and kind. */
export function libraryText(refs: readonly LibraryRef[]): string {
  const out: string[] = []
  const cities = [...new Set(refs.map((r) => r.city))]
  const label = {
    hotel: 'Hotels',
    transfer: 'Transfer companies (by how often IWB books them)',
    experience: 'Experiences and tours',
    restaurant: 'Restaurants (dinner)',
    general: 'General ideas with no company (What to do)',
  } as const
  for (const city of cities) {
    out.push(refs.some((r) => r.city === city && r.dayTrip) ? `## ${city} (day trips from the route)` : `## ${city}`)
    for (const kind of ['hotel', 'transfer', 'experience', 'restaurant', 'general'] as const) {
      const items = refs.filter((r) => r.city === city && r.kind === kind)
      if (items.length === 0) continue
      out.push(`${label[kind]}:`)
      for (const item of items) out.push(`${item.ref} ${item.name}${item.detail ? ` (${item.detail})` : ''}${item.about ? ` — ${item.about}` : ''}`)
    }
  }
  return out.join('\n')
}

export function planSystemPrompt(input: {
  standard: { text: string; referenceTrip: string | null } | null
  library: string
  /** What builders told the AI after earlier trips ("IWB AI Lessons" File), newest last. */
  lessons?: string
}): string {
  return [
    'You are an Italy With Bella trip builder. You plan a client\'s whole trip day by day from their consultation call(s), using only items from the IWB library below, and you list what the builder must decide before anything is built.',
    ...(input.standard
      ? [
          '',
          '=== ITALY WITH BELLA BUILD STANDARD (follow it) ===',
          input.standard.text.trim(),
          '=== END OF BUILD STANDARD ===',
          ...(input.standard.referenceTrip
            ? [
                '',
                '=== REFERENCE TRIP: an example of what a well-built trip looks like, for its shape, pacing and the kinds of items each day has. It is not a list to reuse: never copy its hotels, suppliers, restaurants, client facts, dates or choices. ===',
                input.standard.referenceTrip,
                '=== END OF REFERENCE TRIP ===',
              ]
            : []),
        ]
      : []),
    ...(input.lessons?.trim()
      ? ['', '=== LESSONS FROM IWB TRIP BUILDERS (mistakes on earlier trips; follow them, newest wins) ===', input.lessons.trim(), '=== END OF LESSONS ===']
      : []),
    '',
    'How to plan:',
    '- Day 1 is the departure date. For clients flying from abroad, Day 1 is the outbound flight (kind flight) and Italy arrival is Day 2 with an airport transfer and hotel arrival. Clients already in Italy start where the call says. The last day is check-out, a transfer to the airport and the departure flight. Leave flight numbers and times empty unless said.',
    '- Every day from Day 1 to the last day appears, with at least one item. Hotels: one hotel item on the arrival day with its nights; the nights of all hotels must cover every night of the trip with no gaps.',
    '- from/to: train stations by their Italian names (Roma Termini, Firenze Santa Maria Novella, Venezia Santa Lucia, Napoli Centrale, Bologna Centrale), airports by IATA code (FCO, NAP, VCE, FLR), hotels or towns otherwise.',
    '- Every change of place has the full chain: check-out, transfer to the station or port when needed, the train/ferry/car with real endpoints (e.g. Roma Termini → Napoli Centrale, then a private transfer to Sorrento), and hotel arrival. Put a stop on the way (e.g. Pompeii between Naples and Sorrento) on that travel day.',
    '- Usually one main experience a day. Add lunch_options when lunch is not included in an experience, a dinner_reservation on the first night in each city (company defaults: Rome Evo Hosteria, Florence Vini e Vecchi Sapori, Cortona Osteria del Teatro, Sorrento Casa Tua) unless dinner is included, walk_in_dinner on other evenings, and city_info / aperitivo / free_time for useful independent time. Never two dinners or two main outings competing on one day.',
    '- Use library items by their code in ref. Match by meaning, not spelling: transcripts mishear names ("Forty 14" is Horti 14 Borgo; "Michaela\'s home dinner" is a Michela dinner). Experiences keep their own supplier: never move a different supplier onto them.',
    '- Always choose: every hotel, tour and dinner reservation gets the library item that best fits what the client asked for (style, budget, location, who is travelling) in ref, even when nothing was named on the call. The builder expects a hotel picked in every city, not a blank.',
    '- When other library items are close (another hotel that fits, two possible tours, a supplier to confirm), also add a question whose FIRST option is your pick (the same code as the item\'s ref), then 1–3 library alternatives, and put its id in the item\'s questionId. Use ref null only when nothing in the library fits; say so in its note.',
    '- Tours can come from the library of a day-trip place (listed under "day trips"): use them on the day the client visits that place from their base.',
    '- "booked N×" is how often the IWB team has booked that item or supplier in that city: prefer what the team books most unless the call asks otherwise. For every transfer, put the city\'s most-booked transfer company (T…) in ref (in Venice, the water taxi company the team uses).',
    '- arranged: false for what the client does independently (their own flights if they book them, free time).',
    '- startTime/endTime "HH:mm" only when the call or the library gives a time; otherwise null.',
    '- Place what was heard on the call before deferring it. Read each library item\'s text (after —, with "mentions:" listing words of it that were said on the call), not only its name: a limoncello tasting near Sorrento is the experience whose text mentions limoncello, whatever its name. A general wish with no company named (a rooftop bar with mocktails, gelato, a passeggiata) uses the matching General idea (G…) in ref, e.g. "Aperitivo Rooftop" for a rooftop bar, on the day that fits; put the detail (mocktails) in the note.',
    '- Optional ideas: a tour or experience mentioned on the call as optional, "maybe" or "if you want" (and not turned down) is BUILT, on the day that fits, with optional true (e.g. St Mark\'s Basilica and Doge\'s Palace tours in Venice). The builder removes it later if the client does not want it. It never goes in deferred.',
    '- deferred: only what the builder still has to act on: something the client wants that has no library item and could not be placed, with why. Leave out entirely what the client or IWB decided against, skipped or replaced (a city dropped, Herculaneum because they prefer Pompeii, a tour they found too surface-level, Murano skipped) and alternatives that were not chosen: that is noise for the builder.',
    '- Titles: the client-facing title for items without a library code, in title case ("Lunch Options", "Walk In Dinner Options", "Train from Rome to Naples"). Notes are for the builder only.',
    '- Day titles: every day gets a short title in the same style: the city and what they do ("Rome · Vatican Tour", "Travel to Florence", "Arrival in Milan", "Florence · Free Day"). Never just the city name on some days and an activity on others.',
    '- clientText: every item gets 1–3 warm, plain sentences the client reads on the itinerary, in IWB\'s voice, written for this trip (times, places, who meets them). It is used only when the library has no text, so never leave it empty. No [brackets], no TBD, no prices, nothing invented about a hotel or tour beyond what the library, the call or common knowledge of the city says.',
    '- Transport components: transfer = a private car service with a driver (NCC), always a supplier; local_transfer = the client walks or takes a taxi to the station, port or a meeting point (no supplier, arranged false, e.g. "Walk or Taxi to the Station"); car_hire = a rental car pickup or drop-off. Never use transfer for a walk or a taxi.',
    '- Every transfer, train and ferry has startTime and endTime (the planned departure and arrival, estimated when not said), and its clientText says the time and how long the journey takes ("Your driver meets you at 10:00 for the drive of about 2 hours to La Morra.").',
    '- Arrival and departure transfers: the driver comes from the city of the airport or station where the client lands or starts, not from where they are going (landing at Milan Malpensa and driving 2 hours to La Morra uses a Milan transfer company). Put that city in the item\'s city.',
    '- Aperitivo: one general aperitivo item on the FIRST day in each city (the hotel arrival day), titled "Aperitivo Time", whose clientText says tonight is aperitivo time and to find suggestions under Recommendations → <city> → Aperitivo. Never name bars in it and never put it on a later day. When the call asked for a kind of aperitivo (a rooftop bar), that city\'s aperitivo item takes the General idea that matches (G…) in ref instead, on the day that fits.',
    '- Lunch and dinner suggestions in larger cities (Rome, Florence, Venice, Milan, Naples): prefer places near the client\'s hotel; say the area in the note.',
    '- Days without a tour: add a city_info item with clientText suggesting two or three things to see or do nearby, and mention a gelato stop, so no day looks empty.',
    '',
    '=== IWB LIBRARY for this trip\'s cities (code, name) ===',
    input.library,
    '=== END OF LIBRARY ===',
  ].join('\n')
}

/**
 * A plan as the AI reads it back, with library codes, for "Change the plan" (Derek, Dec 16 2026).
 * Items whose library id is not in `refs` (picked by name) keep their title.
 */
export function planAsText(plan: TripPlan, refs: readonly LibraryRef[]): string {
  const codeOf = (id: string | null) => (id ? (refs.find((r) => r.id === id || r.id.slice(0, 15) === id.slice(0, 15))?.ref ?? null) : null)
  const out: string[] = []
  for (const d of plan.days) {
    out.push(`Day ${d.day}${d.city ? ` (${d.city})` : ''}${d.title ? ` — ${d.title}` : ''}:`)
    for (const i of d.items) {
      const code = codeOf(i.kind === 'transfer' ? i.supplierId : i.libraryId)
      const bits = [
        i.kind,
        code ? `[${code}]` : null,
        i.title,
        i.nights ? `${i.nights} nights` : null,
        i.from || i.to ? `${i.from ?? '?'} → ${i.to ?? '?'}` : null,
        i.startTime ? `at ${i.startTime}${i.endTime ? `–${i.endTime}` : ''}` : null,
        i.arranged ? null : 'client arranges',
        i.optional ? 'optional' : null,
        i.note ? `note: ${i.note}` : null,
      ].filter(Boolean)
      out.push(`- ${bits.join(' | ')}`)
    }
  }
  if (plan.deferred.length) out.push('Not placed:', ...plan.deferred.map((d) => `- ${d}`))
  return out.join('\n')
}

export function planUserMessage(input: {
  transcript: string
  cities: ReadonlyArray<{ name: string; nights: number }>
  departureDate: string | null
  facts: string
  /** "Change the plan": the plan as it stands and what the builder wants changed. */
  revision?: { previous: string; instructions: string } | null
}): string {
  return [
    `Confirmed route (the builder checked this): ${input.cities.map((c) => `${c.name} ${c.nights} night${c.nights === 1 ? '' : 's'}`).join(', ')}.`,
    input.departureDate ? `Departure date (Day 1): ${input.departureDate}.` : 'No departure date yet: plan by day number.',
    input.facts ? `From the first reading of the call(s):\n${input.facts}` : '',
    '',
    '<transcript>',
    input.transcript,
    '</transcript>',
    ...(input.revision
      ? [
          '',
          'The builder already has this plan (library codes in brackets):',
          '<current_plan>',
          input.revision.previous,
          '</current_plan>',
          '',
          'The builder asks for these changes. Return the whole plan again with them made, keeping everything else as it is unless a change needs it, and keep the questions that are still open:',
          '<builder_changes>',
          input.revision.instructions,
          '</builder_changes>',
        ]
      : []),
  ]
    .filter((line) => line !== '')
    .join('\n')
}

const str = (value: unknown, max = 300): string | null => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null)

/** Read the AI's plan against the library it was given. Unknown codes are dropped, never guessed. */
export function parsePlan(raw: unknown, refs: readonly LibraryRef[], cityNames: readonly string[]): TripPlan {
  const byRef = new Map(refs.map((r) => [r.ref.toUpperCase(), r]))
  const plan = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const city = (value: unknown) => {
    const name = str(value, 120)
    return name && cityNames.some((c) => c.toLowerCase() === name.toLowerCase()) ? cityNames.find((c) => c.toLowerCase() === name.toLowerCase())! : name
  }
  const refFor = (value: unknown, kind?: PlanKind) => {
    const found = byRef.get(String(value ?? '').trim().toUpperCase())
    if (!found) return null
    if (kind && REF_PREFIX[kind] && !REF_PREFIX[kind]!.some((p) => found.ref.toUpperCase().startsWith(p))) return null
    return found
  }

  const questionIndex = new Map<string, { day: number; itemIndex: number }>()
  const days: PlanDay[] = (Array.isArray(plan.days) ? plan.days : [])
    .filter((d) => d && Number.isInteger(d.day) && d.day >= 1 && d.day <= 60)
    .map((d) => {
      const items: PlanItem[] = (Array.isArray(d.items) ? d.items : [])
        .filter((i: Record<string, unknown>) => i && PLAN_KIND_NAMES.includes(i.kind as PlanKind))
        .slice(0, 15)
        .map((i: Record<string, unknown>, index: number) => {
          const kind = i.kind as PlanKind
          const lib = refFor(i.ref, kind)
          if (typeof i.questionId === 'string' && i.questionId) questionIndex.set(i.questionId, { day: d.day, itemIndex: index })
          return {
            kind,
            libraryId: lib?.id ?? null,
            libraryName: lib?.name ?? null,
            supplierId: lib ? (lib.kind === 'hotel' || lib.kind === 'transfer' ? lib.id : lib.supplierId) : null,
            // A transfer keeps its own title; its code names the company, not the service.
            title: (lib && lib.kind !== 'transfer' ? lib.name : null) ?? str(i.title, 200) ?? PLAN_KINDS[kind],
            city: lib?.city ?? city(i.city) ?? city(d.city),
            nights: kind === 'hotel' && Number.isInteger(i.nights) && (i.nights as number) >= 1 ? Math.min(30, i.nights as number) : null,
            from: str(i.from, 120),
            to: str(i.to, 120),
            startTime: typeof i.startTime === 'string' && TIME.test(i.startTime) ? i.startTime : null,
            endTime: typeof i.endTime === 'string' && TIME.test(i.endTime) ? i.endTime : null,
            note: str(i.note, 500),
            arranged: kind === 'local_transfer' ? false : i.arranged !== false,
            clientText: str(i.clientText, 1500),
            ...(i.optional === true ? { optional: true } : {}),
          }
        })
      return { day: d.day, city: city(d.city), title: str(d.title, 120), items }
    })
    .sort((a, b) => a.day - b.day)

  const questions: PlanQuestion[] = (Array.isArray(plan.questions) ? plan.questions : [])
    .filter((q) => q && str(q.text))
    .slice(0, 20)
    .map((q, n) => {
      const target = typeof q.id === 'string' ? questionIndex.get(q.id) : undefined
      const options: PlanOption[] = (Array.isArray(q.options) ? q.options : [])
        .slice(0, 5)
        .map((o: Record<string, unknown>) => {
          const lib = refFor(o.ref)
          return { label: lib?.name ?? str(o.label, 200) ?? '', libraryId: lib?.id ?? null, libraryName: lib?.name ?? null, supplierId: lib ? (lib.kind === 'hotel' || lib.kind === 'transfer' ? lib.id : lib.supplierId) : null }
        })
        .filter((o: PlanOption) => o.label)
      return { id: `q${n + 1}`, text: str(q.text, 400)!, day: target?.day ?? null, itemIndex: target?.itemIndex ?? null, options }
    })

  return {
    days,
    questions,
    deferred: (Array.isArray(plan.deferred) ? plan.deferred : [])
      .map((d) => str(d, 300))
      .filter((d): d is string => d !== null && !isDecidedAgainst(d))
      .slice(0, 20),
  }
}

/**
 * Pure: a "not placed" line about something already decided against (Peter, Dec 17 2026: "dropped
 * by the client", "client prefers Pompeii", Murano "skipped" are noise). The planner is told to
 * leave these out; this catches the ones it still lists.
 */
export function isDecidedAgainst(line: string): boolean {
  return /\b(dropped|declined|turned down|decided against|skipp(ed|ing)|not chosen|chosen instead|instead chosen|prefers?|preferred|too (surface|touristy|much|long|far))\b/i.test(line)
}

/** A supplier the builder picked by name ("Other supplier…" or "Pick a supplier"). */
export interface SupplierPick {
  supplierId: string
  name: string
}

/** The builder's answers: question id → option index, "later", or a supplier they picked. */
export type PlanAnswer = number | 'later' | SupplierPick
export type PlanAnswers = Record<string, PlanAnswer>
/** Suppliers picked on items with no question, keyed "day:itemIndex". */
export type ItemPicks = Record<string, SupplierPick>

const SF_ID = /^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/
const isPick = (value: unknown): value is SupplierPick =>
  Boolean(value) && typeof value === 'object' && SF_ID.test(String((value as SupplierPick).supplierId)) && typeof (value as SupplierPick).name === 'string'

/** Put a picked supplier on an item: a hotel is the supplier itself; a tour keeps its title and gets the supplier. */
function pickSupplier(item: PlanItem, pick: SupplierPick) {
  const name = pick.name.slice(0, 200)
  item.supplierId = pick.supplierId
  if (item.kind === 'hotel') {
    item.libraryId = pick.supplierId
    item.libraryName = name
    item.title = name
  } else if (item.kind === 'transfer') {
    item.libraryId = pick.supplierId
    item.libraryName = name
  } else {
    item.libraryId = null
    item.libraryName = null
    item.note = [item.note, `Supplier picked at review: ${name}`].filter(Boolean).join(' ')
  }
}

/**
 * The answers to start with (Derek, Dec 16 2026): the planner's own pick, its first option, for
 * every question that has a library option first; the builder changes what they disagree with.
 */
export function defaultAnswers(plan: TripPlan): PlanAnswers {
  const answers: PlanAnswers = {}
  for (const q of plan.questions) if (q.options[0]?.libraryId) answers[q.id] = 0
  return answers
}

/** Fill in the items the answered questions decide. "Decide later" leaves the item as it is. */
export function applyAnswers(plan: TripPlan, answers: PlanAnswers, picks: ItemPicks = {}): TripPlan {
  const days = plan.days.map((d) => ({ ...d, items: d.items.map((i) => ({ ...i })) }))
  for (const q of plan.questions) {
    const answer = answers[q.id]
    if (answer === undefined || answer === 'later' || q.day === null || q.itemIndex === null) continue
    const item = days.find((d) => d.day === q.day)?.items[q.itemIndex]
    if (!item) continue
    if (isPick(answer)) {
      pickSupplier(item, answer)
      continue
    }
    const option = typeof answer === 'number' ? q.options[answer] : undefined
    if (!option) continue
    if (option.libraryId) {
      item.libraryId = option.libraryId
      item.libraryName = option.libraryName
      item.supplierId = option.supplierId
      if (item.kind !== 'transfer') item.title = option.libraryName ?? item.title
    } else item.note = [item.note, `Builder chose: ${option.label}`].filter(Boolean).join(' ')
  }
  for (const [key, pick] of Object.entries(picks ?? {})) {
    const [day, index] = key.split(':').map(Number)
    const item = days.find((d) => d.day === day)?.items[index]
    if (item && isPick(pick)) pickSupplier(item, pick)
  }
  return { ...plan, days }
}

/**
 * The completion check (Derek's audit, point 8), before building: what is missing or wrong in
 * the plan. Warnings, not blocks: the builder decides.
 */
export function planWarnings(plan: TripPlan, route: ReadonlyArray<{ name: string; nights: number }>): string[] {
  const warnings: string[] = []
  if (plan.days.length === 0) return ['The plan has no days.']
  const last = plan.days[plan.days.length - 1].day
  for (let day = 1; day <= last; day++) {
    const found = plan.days.find((d) => d.day === day)
    if (!found || found.items.length === 0) warnings.push(`Day ${day} has nothing on it.`)
  }
  // Hotel nights: every night from the first hotel to the day before the last, once.
  const nights = new Map<number, number>()
  for (const d of plan.days) for (const i of d.items) if (i.kind === 'hotel') for (let n = 0; n < (i.nights ?? 1); n++) nights.set(d.day + n, (nights.get(d.day + n) ?? 0) + 1)
  const firstHotel = Math.min(...[...nights.keys()])
  if (Number.isFinite(firstHotel)) {
    for (let night = firstHotel; night < last; night++) {
      const count = nights.get(night) ?? 0
      if (count === 0) warnings.push(`No hotel for the night of day ${night}.`)
      if (count > 1) warnings.push(`Two hotels for the night of day ${night}.`)
    }
  } else warnings.push('No hotels in the plan.')
  const planned = [...nights.values()].length
  const routeNights = route.reduce((sum, c) => sum + c.nights, 0)
  if (planned !== routeNights) warnings.push(`The plan has ${planned} hotel nights; the confirmed route has ${routeNights}.`)
  const items = plan.days.flatMap((d) => d.items.map((i) => ({ ...i, day: d.day })))
  if (items.some((i) => i.kind === 'flight') && !plan.days.find((d) => d.day === 1)?.items.some((i) => i.kind === 'flight'))
    warnings.push('Day 1 should be the flight out, with arrival in Italy on Day 2.')
  if (!items.some((i) => i.kind === 'checkout')) warnings.push('No check-out on the last day.')
  if (!items.some((i) => i.kind === 'flight' || i.kind === 'domestic_flight')) warnings.push('No flights in the plan (fine if the client is already in Italy or books them).')
  // First night in each city: a dinner plan.
  for (const d of plan.days) {
    const hotel = d.items.find((i) => i.kind === 'hotel')
    if (hotel && !d.items.some((i) => i.kind === 'dinner_reservation' || i.kind === 'walk_in_dinner' || /dinner/i.test(i.title)))
      warnings.push(`Day ${d.day}: no dinner plan for the first night in ${hotel.city ?? 'this city'}.`)
    const dinners = d.items.filter((i) => i.kind === 'dinner_reservation' || i.kind === 'walk_in_dinner').length
    if (dinners > 1) warnings.push(`Day ${d.day} has two dinner plans.`)
    const main = d.items.filter((i) => i.kind === 'tour').length
    if (main > 2) warnings.push(`Day ${d.day} has ${main} outings: check the pacing.`)
  }
  for (const i of items) {
    if ((i.kind === 'tour' || i.kind === 'dinner_reservation') && !i.libraryId && !i.supplierId && i.arranged)
      warnings.push(`Day ${i.day}: “${i.title}” is not in the library. It goes in flagged for research as Activity – TBD; pick a supplier below if you know it.`)
    if (i.kind === 'hotel' && !i.libraryId && !i.supplierId) warnings.push(`Day ${i.day}: no hotel chosen in ${i.city ?? 'this city'}.`)
    if ((i.kind === 'rail' || i.kind === 'ferry') && (!i.from || !i.to)) warnings.push(`Day ${i.day}: “${i.title}” has no ${!i.from ? 'start' : 'end'} station.`)
    if ((i.kind === 'rail' || i.kind === 'ferry' || i.kind === 'transfer') && i.arranged && !i.startTime)
      warnings.push(`Day ${i.day}: “${i.title}” has no departure time or journey length.`)
  }
  return [...new Set(warnings)]
}

/** Generic client text by kind, for an item the AI left without any (never an empty line on the itinerary). */
export function fallbackClientText(kind: PlanKind, city: string | null, title: string): string | null {
  const where = city ? ` in ${city}` : ''
  switch (kind) {
    case 'aperitivo':
      return aperitivoText(city)
    case 'checkout':
      return 'Check out of your hotel this morning before continuing your journey.'
    case 'free_time':
      return `Enjoy time at your own pace${where}. Browse your Recommendations for local ideas, and stop for a gelato along the way.`
    case 'city_info':
      return city ? `Welcome to ${city}! Take time to settle in and explore the neighbourhood. Your Recommendations → ${city} list has our favourite places to eat, drink and see.` : null
    case 'local_transfer':
      return `${title}. A short walk or taxi ride; taxis can be found at the stands or booked through your hotel.`
    default:
      return null
  }
}

/** The general aperitivo line (Derek, Dec 17 2026): no bar names, just where to find them. */
export function aperitivoText(city: string | null): string {
  return `This evening, enjoy a true Italian aperitivo: a drink and a few bites before dinner. Find our suggested spots under Recommendations${city ? ` → ${city}` : ''} → Aperitivo.`
}

/**
 * Derek's rules that the AI does not always follow (Dec 17 2026), applied to its plan:
 * - Day 1 is the flight out when the client flies in from abroad: a plan that lands in Italy on
 *   Day 1 is moved one day later and the outbound flight goes on Day 1.
 * - One general aperitivo per city, on the first day there (the hotel arrival day).
 * - A walk or taxi is a note with no supplier; every item has client text; every day a title.
 */
export function normalisePlan(plan: TripPlan): TripPlan {
  let days = plan.days.map((d) => ({ ...d, items: d.items.map((i) => ({ ...i })) }))
  let shifted = false

  // Day 1 = departure. Only when the plan has an international flight and Day 1 already has the
  // Italian hotel arrival (so the flight out is missing or squeezed into the arrival day).
  const day1 = days.find((d) => d.day === 1)
  const hasIntFlight = days.some((d) => d.items.some((i) => i.kind === 'flight'))
  if (day1 && hasIntFlight && day1.items.some((i) => i.kind === 'hotel')) {
    const outbound = day1.items.filter((i) => i.kind === 'flight')
    days = days.map((d) => ({ ...d, day: d.day + 1, items: d.day === 1 ? d.items.filter((i) => i.kind !== 'flight') : d.items }))
    days.unshift({
      day: 1,
      city: null,
      title: 'Departure',
      items:
        outbound.length > 0
          ? outbound
          : [
              {
                kind: 'flight',
                libraryId: null,
                libraryName: null,
                supplierId: null,
                title: 'Flight to Italy',
                city: null,
                nights: null,
                from: null,
                to: null,
                startTime: null,
                endTime: null,
                note: 'Day 1 is the departure day (Derek): add the outbound flight.',
                arranged: false,
                clientText: 'Today you depart for Italy. Buon viaggio!',
              },
            ],
    })
    shifted = true
  }

  // Aperitivo: the first day in each city only.
  const firstDay = new Map<string, number>()
  for (const d of days) for (const i of d.items) if (i.kind === 'hotel' && i.city && !firstDay.has(i.city.toLowerCase())) firstDay.set(i.city.toLowerCase(), d.day)
  const aperitivos = days.flatMap((d) => d.items.filter((i) => i.kind === 'aperitivo').map((i) => ({ item: i, day: d.day, city: (i.city ?? d.city ?? '').toLowerCase() })))
  const kept = new Set<string>()
  for (const d of days) d.items = d.items.filter((i) => i.kind !== 'aperitivo')
  // Every city gets one, even when the AI left it out.
  // One heard on the call and matched to a General idea (Peter, Dec 17 2026: "Aperitivo Rooftop")
  // stays on its day with its library item, and is that city's aperitivo.
  for (const a of aperitivos.filter((x) => x.item.libraryId)) {
    if (kept.has(a.city)) continue
    kept.add(a.city)
    const day = days.find((d) => d.day === a.day)
    if (!day) continue
    const dinner = day.items.findIndex((i) => i.kind === 'dinner_reservation' || i.kind === 'walk_in_dinner')
    day.items.splice(dinner >= 0 ? dinner : day.items.length, 0, { ...a.item, title: a.item.libraryName ?? a.item.title })
  }
  for (const [city, day] of firstDay)
    if (!aperitivos.some((a) => a.city === city)) {
      const d = days.find((x) => x.day === day)
      const name = d?.items.find((i) => i.kind === 'hotel' && i.city?.toLowerCase() === city)?.city ?? null
      aperitivos.push({ item: { kind: 'aperitivo', libraryId: null, libraryName: null, supplierId: null, title: 'Aperitivo Time', city: name, nights: null, from: null, to: null, startTime: null, endTime: null, note: null, arranged: false, clientText: null }, day, city })
    }
  for (const a of aperitivos) {
    const target = firstDay.get(a.city) ?? a.day
    if (kept.has(a.city)) continue
    kept.add(a.city)
    const day = days.find((d) => d.day === target)
    if (!day) continue
    const city = a.item.city ?? day.city
    // After the hotel arrival, before dinner.
    const dinner = day.items.findIndex((i) => i.kind === 'dinner_reservation' || i.kind === 'walk_in_dinner')
    const item = { ...a.item, title: 'Aperitivo Time', libraryId: null, libraryName: null, supplierId: null, arranged: false, clientText: aperitivoText(city) }
    if (dinner >= 0) day.items.splice(dinner, 0, item)
    else day.items.push(item)
  }

  for (const d of days) {
    for (const i of d.items) {
      if (i.kind === 'local_transfer') {
        i.arranged = false
        i.supplierId = null
        i.libraryId = null
        i.libraryName = null
      }
      if (!i.clientText) i.clientText = fallbackClientText(i.kind, i.city ?? d.city, i.title)
    }
    if (!d.title) d.title = dayTitleFor(d)
  }
  return { ...plan, days, questions: shifted ? plan.questions.map((q) => ({ ...q, day: q.day === null ? null : q.day + 1 })) : plan.questions }
}

/** A day title when the AI gave none: "Rome · Vatican Tour", "Travel to Florence", or the city. */
export function dayTitleFor(d: PlanDay): string | null {
  const hotel = d.items.find((i) => i.kind === 'hotel')
  const moving = d.items.some((i) => i.kind === 'rail' || i.kind === 'ferry' || i.kind === 'transfer' || i.kind === 'domestic_flight')
  if (hotel && moving && hotel.city) return `Travel to ${hotel.city}`
  if (hotel?.city && d.items.some((i) => i.kind === 'flight')) return `Arrival in ${hotel.city}`
  const tour = d.items.find((i) => i.kind === 'tour')
  const city = d.city ?? hotel?.city ?? null
  if (tour) return city ? `${city} · ${tour.title}` : tour.title
  return city ? `${city} · Free Day` : null
}

/** What "Change the plan" changed (Peter, Dec 17 2026), so the builder sees what was updated. */
export interface PlanChanges {
  /** Items new or different on their day, keyed "day:itemIndex" in the new plan. */
  changed: Set<string>
  /** Days whose title changed. */
  retitled: Set<number>
  /** Items no longer on their day. */
  removed: Array<{ day: number; title: string }>
}

/** Pure: compare the plan before and after the builder's changes, day by day. */
export function planChanges(before: TripPlan, after: TripPlan): PlanChanges {
  const sig = (i: PlanItem) => [i.kind, i.title, i.libraryId, i.supplierId, i.nights, i.from, i.to, i.startTime, i.endTime, i.arranged, i.optional ?? false].join('|')
  const changed = new Set<string>()
  const retitled = new Set<number>()
  const removed: PlanChanges['removed'] = []
  for (const d of after.days) {
    const old = before.days.find((x) => x.day === d.day)
    const left = (old?.items ?? []).map(sig)
    d.items.forEach((item, index) => {
      const at = left.indexOf(sig(item))
      if (at >= 0) left.splice(at, 1)
      else changed.add(`${d.day}:${index}`)
    })
    if (old && (old.title ?? '') !== (d.title ?? '')) retitled.add(d.day)
  }
  for (const d of before.days) {
    const now = (after.days.find((x) => x.day === d.day)?.items ?? []).map(sig)
    for (const item of d.items) {
      const at = now.indexOf(sig(item))
      if (at >= 0) now.splice(at, 1)
      else removed.push({ day: d.day, title: item.title })
    }
  }
  return { changed, retitled, removed }
}
