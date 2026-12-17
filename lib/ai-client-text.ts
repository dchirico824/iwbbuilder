/**
 * Client text the AI writes for a line the library has no text for (Derek, Dec 17 2026: "I don't
 * want any client text to be empty", e.g. Hilton Airport put in for Hotel – TBD, or "Welcome to
 * Cortona"). Plain and safe: it says only what the name, type and city tell, never invented
 * amenities, prices or times.
 */

import { claudeJson } from './ai/claude'
import { getEnv } from './env'
import { soqlString, type SalesforceClient } from './salesforce/client'
import { SUPPLIER_BOOKING } from './salesforce/stamping'

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['text'],
  properties: { text: { type: 'string' } },
} as const

export const CLIENT_TEXT_SYSTEM = [
  'You write one item of an Italy With Bella client itinerary: 1–3 warm, plain sentences the client reads under the item title.',
  'Write only what the item name, its type, the city and the address tell you, plus well-known facts about the city. Never invent amenities, ratings, prices, times, names or bookings.',
  'No [brackets], no TBD, no placeholders, no prices. English. Return the text only, no title.',
].join('\n')

export function clientTextPrompt(line: { type: string; title: string | null; supplier: string | null; city: string | null; address: string | null }): string {
  return [
    `Item type: ${line.type}`,
    line.title ? `Title: ${line.title}` : null,
    line.supplier ? `Supplier / place: ${line.supplier}` : null,
    line.city ? `City: ${line.city}` : null,
    line.address ? `Address: ${line.address}` : null,
  ]
    .filter(Boolean)
    .join('\n')
}

/** Write AI text into a line whose client text is empty (or always, with `force`). Returns the text written, or null. */
export async function fillEmptyClientText(client: SalesforceClient, tripId: string, lineId: string, force = false): Promise<string | null> {
  const [row] = await client.soql<Record<string, unknown>>(
    `SELECT Id, RecordType.Name, sugati__SB_Itinerary_Title__c, sugati__SB_Itinerary_Description__c, sugati__SB_Supplier__r.Name,
            sugati__SB_Supplier__r.sugati__S_Street__c, sugati__SB_Where_to_go__r.Name
     FROM ${SUPPLIER_BOOKING} WHERE Id = ${soqlString(lineId)} AND sugati__SB_Opportunity__c = ${soqlString(tripId)}`,
  )
  if (!row) return null
  const current = String(row.sugati__SB_Itinerary_Description__c ?? '').replace(/<[^>]*>|&nbsp;/g, '').trim()
  if (current && !force) return null
  const supplier = (row.sugati__SB_Supplier__r as { Name?: string; sugati__S_Street__c?: string } | null) ?? null
  // A placeholder supplier is not a place: nothing to write about.
  if (supplier?.Name && /\bTBD\b/i.test(supplier.Name)) return null
  const raw = (await claudeJson({
    apiKey: getEnv().ANTHROPIC_API_KEY,
    system: CLIENT_TEXT_SYSTEM,
    user: clientTextPrompt({
      type: ((row.RecordType as { Name?: string } | null)?.Name as string) ?? 'Item',
      title: (row.sugati__SB_Itinerary_Title__c as string) ?? null,
      supplier: supplier?.Name ?? null,
      city: ((row.sugati__SB_Where_to_go__r as { Name?: string } | null)?.Name as string) ?? null,
      address: supplier?.sugati__S_Street__c ?? null,
    }),
    schema: SCHEMA as unknown as Record<string, unknown>,
    maxTokens: 1000,
  })) as { text?: unknown }
  const text = typeof raw?.text === 'string' ? raw.text.trim().slice(0, 1500) : ''
  if (!text || /\[|\bTBD\b/i.test(text)) return null
  const html = text
    .split(/\n+/)
    .map((p) => `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`)
    .join('')
  await client.update(SUPPLIER_BOOKING, lineId, { sugati__SB_Itinerary_Description__c: html })
  return html
}
