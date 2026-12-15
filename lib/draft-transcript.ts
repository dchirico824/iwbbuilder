/**
 * Transcript → draft on the Salesforce city list: the one place the AI is called, shared by the
 * Build tab's "Draft from a call" and the Fathom webhook.
 */

import { claudeJson } from './ai/claude'
import { getEnv } from './env'
import { listCities } from './salesforce/library'
import { loadBuildStandard } from './salesforce/build-standard'
import type { SalesforceClient } from './salesforce/client'
import { DRAFT_SCHEMA, draftSystemPrompt, draftUserMessage, matchDraft, type MatchedDraft } from './transcript-draft'

export async function draftFromTranscript(
  client: SalesforceClient,
  transcript: string,
  context: { title?: string | null; date?: string | null } = {},
): Promise<MatchedDraft> {
  const [cities, standard] = await Promise.all([listCities(client), loadBuildStandard(client)])
  const raw = await claudeJson({
    apiKey: getEnv().ANTHROPIC_API_KEY,
    system: draftSystemPrompt(cities.map((city) => city.name), standard),
    user: draftUserMessage(transcript, context),
    schema: DRAFT_SCHEMA as unknown as Record<string, unknown>,
  })
  return matchDraft(raw, cities)
}
