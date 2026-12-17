/**
 * The planning AI call (lib/trip-plan.ts): the confirmed route, the call(s), Derek's standard,
 * the sample trip and the route cities' library → a day-by-day plan with questions. Writes nothing.
 */

import { claudeJson } from './ai/claude'
import { getEnv } from './env'
import { loadBuildStandard } from './salesforce/build-standard'
import { loadLessons } from './salesforce/ai-lessons'
import type { SalesforceClient } from './salesforce/client'
import { loadPlanLibrary, useAirportDrivers } from './salesforce/plan-library'
import { libraryText, normalisePlan, parsePlan, PLAN_SCHEMA, planAsText, planSystemPrompt, planUserMessage, planWarnings, type TripPlan } from './trip-plan'

export interface PlannedTrip {
  plan: TripPlan
  warnings: string[]
  /** How much of the source was read (Derek's audit, point 1). */
  sourceChars: number
  libraryItems: number
}

export async function planTrip(
  client: SalesforceClient,
  input: {
    transcript: string
    route: ReadonlyArray<{ whereToGoId: string; name: string; nights: number }>
    departureDate: string | null
    facts: string
    /** Places mentioned on the call that are not on the route: their tours are offered for day trips. */
    dayTrips?: ReadonlyArray<{ id: string; name: string }>
    /** "Change the plan" (Derek, Dec 16 2026): the current plan and the builder's typed changes. */
    revise?: { plan: TripPlan; instructions: string } | null
  },
): Promise<PlannedTrip> {
  const [refs, standard, lessons] = await Promise.all([
    loadPlanLibrary(client, input.route.map((c) => ({ id: c.whereToGoId, name: c.name })), input.dayTrips ?? [], input.transcript),
    loadBuildStandard(client),
    loadLessons(client),
  ])
  const raw = await claudeJson({
    apiKey: getEnv().ANTHROPIC_API_KEY,
    system: planSystemPrompt({ standard, library: libraryText(refs), lessons }),
    user: planUserMessage({
      transcript: input.transcript,
      cities: input.route,
      departureDate: input.departureDate,
      facts: input.facts,
      revision: input.revise ? { previous: planAsText(input.revise.plan, refs), instructions: input.revise.instructions } : null,
    }),
    schema: PLAN_SCHEMA as unknown as Record<string, unknown>,
    // Planning a whole trip needs more thought than reading the route.
    effort: 'medium',
    maxTokens: 32000,
  })
  const plan = normalisePlan(parsePlan(raw, refs, input.route.map((c) => c.name)))
  // Arrival transfers: the driver from the airport's city (Derek, Dec 17 2026).
  await useAirportDrivers(
    client,
    plan.days.flatMap((d) => d.items.map((i) => Object.assign(i, { city: i.city ?? d.city }))),
  ).catch((error) => console.error('airport drivers not checked', error))
  return { plan, warnings: planWarnings(plan, input.route), sourceChars: input.transcript.length, libraryItems: refs.length }
}
