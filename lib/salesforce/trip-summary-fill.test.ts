import { describe, expect, it } from 'vitest'

import type { SalesforceClient } from './client'
import { fillBlankSummary } from './trip-summary'

function fake(config: string | null, stored: string | null, defaultText: string | null) {
  const updates: unknown[] = []
  const client = {
    soql: async (query: string) => {
      if (/FROM Opportunity/.test(query)) return [{ sugati_journey__Itinerary_Configuration__c: config, sugati_journey__Itinerary_Configuration__r: config ? { sugati_journey__Trip_Summary_Content__c: stored } : null }]
      if (/Is_Default__c = true/.test(query)) return [{ sugati_journey__Trip_Summary_Content__c: defaultText }]
      throw new Error(`unexpected query: ${query}`)
    },
    update: async (...args: unknown[]) => updates.push(args),
  } as unknown as SalesforceClient
  return { client, updates }
}

describe('fillBlankSummary (Peter, Dec 17 2026)', () => {
  it('does nothing before the itinerary link was opened', async () => {
    const { client, updates } = fake(null, null, null)
    expect(await fillBlankSummary(client, '006000000000001AAA')).toBe('noConfig')
    expect(updates).toEqual([])
  })

  it('leaves the app’s own summary and a hand-written one alone, in one or two reads', async () => {
    expect(await fillBlankSummary(fake('a1X1', '<!-- iwb-trip-summary:0a1b2c3d --><p>Your 12-day journey</p>', null).client, '006000000000001AAA')).toBe('notBlank')
    expect(await fillBlankSummary(fake('a1X1', '<p>Derek wrote this</p>', '<p>Italy With Bella specializes…</p>').client, '006000000000001AAA')).toBe('notBlank')
  })
})
