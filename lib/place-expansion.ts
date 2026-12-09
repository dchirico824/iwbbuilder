/**
 * Start step: turn a template's generic lunch / aperitivo / dinner line into real places.
 *
 * Templates carry one line per meal slot pointing at a generic activity ("Lunch (your
 * choice)", "Aperitivo Time" — activities with no Labels_Tags__c) and name the restaurants
 * in the line's description ("Latteria Trastevere and Essenza Wine Bar are among the nearby
 * options"). Peter, Dec 9 2026: lay those out as real ticked places, as long as that creates
 * no redundant or duplicate rows. So:
 *
 * - only generic lines are expanded (a line whose activity is a real, tagged place stays);
 * - names are matched against that city's places tagged for the meal (whole words, ≥ 4
 *   characters, accents and case ignored), in the order the description mentions them;
 * - Salesforce has duplicate places (two "Adelaide Ristorante & Salotto"): one per name,
 *   the oldest record;
 * - a place already on that day (any line) is skipped;
 * - the generic line is replaced by its places, and kept only when no name matches.
 */

export interface ExpandableLine {
  id: string
  day: number | null
  recordTypeName: string
  whereToGoId: string | null
  activityId: string | null
  activityName: string | null
  /** Labels_Tags__c of the line's activity: empty means a generic activity. */
  activityTags: string | null
  itineraryTitle: string | null
  itineraryDescription: string | null
}

export interface CityPlace {
  id: string
  name: string
  tags: string | null
}

/** Record type → the place tags that fit it. */
const MEAL_TAGS: Record<string, RegExp> = {
  'Lunch Options': /\blunch\b/i,
  'Lunch Reservation': /\blunch\b/i,
  'Aperitivo Time': /\b(aperitivo|bar)\b/i,
  'Walk In Dinner Options': /\b(dinner|walk-in dinner)\b/i,
  'Dinner Reservation': /\bdinner\b/i,
}

export const EXPANDABLE_RECORD_TYPES = Object.keys(MEAL_TAGS)

export function normalise(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’']/g, "'")
    .toLowerCase()
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function isGeneric(line: ExpandableLine): boolean {
  return EXPANDABLE_RECORD_TYPES.includes(line.recordTypeName) && !(line.activityTags ?? '').trim()
}

/** The places a text names, in the order it names them; one record per name. */
export function placesNamedIn(text: string, places: readonly CityPlace[]): CityPlace[] {
  const haystack = normalise(text)
  const byName = new Map<string, CityPlace>()
  for (const place of [...places].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const key = normalise(place.name)
    if (key.length >= 4 && !byName.has(key)) byName.set(key, place)
  }
  const found: Array<{ at: number; place: CityPlace }> = []
  for (const [key, place] of byName) {
    const match = new RegExp(`(^|[^a-z0-9])${escape(key)}($|[^a-z0-9])`).exec(haystack)
    if (match) found.push({ at: match.index, place })
  }
  // A longer name that contains a shorter one ("Bar San Calisto" vs "San Calisto") wins.
  const kept = found.filter(
    (f) => !found.some((g) => g !== f && normalise(g.place.name).includes(normalise(f.place.name)) && g.place.name.length > f.place.name.length),
  )
  return kept.sort((a, b) => a.at - b.at).map((f) => f.place)
}

/**
 * Expand generic meal lines into one line per named place. `placesByCity` holds each city's
 * places with their tags. New lines get ids `<generic id>#<n>`, so they sort where the
 * generic line was.
 */
export function expandGenericPlaces<T extends ExpandableLine>(
  lines: readonly T[],
  placesByCity: ReadonlyMap<string, readonly CityPlace[]>,
): T[] {
  // What each day already has: real places by activity and by name.
  const onDay = new Map<number, Set<string>>()
  const remember = (day: number | null, key: string) => {
    if (day === null) return
    const set = onDay.get(day) ?? new Set<string>()
    set.add(key)
    onDay.set(day, set)
  }
  for (const line of lines) {
    if (isGeneric(line) || !line.activityId) continue
    remember(line.day, line.activityId)
    if (line.activityName) remember(line.day, normalise(line.activityName))
  }

  const out: T[] = []
  for (const line of lines) {
    if (!isGeneric(line) || !line.whereToGoId) {
      out.push(line)
      continue
    }
    const fits = MEAL_TAGS[line.recordTypeName]
    const candidates = (placesByCity.get(line.whereToGoId) ?? []).filter((place) => fits.test(place.tags ?? ''))
    const named = placesNamedIn(`${line.itineraryTitle ?? ''} ${line.itineraryDescription ?? ''}`, candidates)
    if (named.length === 0) {
      out.push(line)
      continue
    }
    const seen = onDay.get(line.day ?? -1) ?? new Set<string>()
    named.forEach((place, index) => {
      if (seen.has(place.id) || seen.has(normalise(place.name))) return
      remember(line.day, place.id)
      remember(line.day, normalise(place.name))
      out.push({
        ...line,
        id: `${line.id}#${index + 1}`,
        activityId: place.id,
        activityName: place.name,
        activityTags: place.tags,
        itineraryTitle: place.name,
        itineraryDescription: null,
      })
    })
  }
  return out
}
