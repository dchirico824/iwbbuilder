/**
 * My Workspace: the seven journey stages a travel designer thinks in, and how the org's
 * Opportunity StageNames map onto them. Display only — Salesforce's stages stay the record.
 *
 * PROPOSED MAPPING (Dec 9 2026), to confirm with IWB: the org has 14 active stage values and
 * no "Trip Building" or "Pricing Approved" stage, so several real stages share a journey
 * stage and "Pricing Approved" has none yet.
 */

export const JOURNEY_STAGES = [
  'Presentation Scheduled',
  'Trip Building',
  'Itinerary Sent',
  'Itinerary Approved',
  'Pricing Sent',
  'Pricing Approved',
  'Contract Signed',
] as const

export type JourneyStage = number // 0–6, an index into JOURNEY_STAGES

/** Real StageName → journey stage index. Missing = not shown (Template) or handled below. */
export const STAGE_MAP: Record<string, JourneyStage> = {
  Enquiry: 0,
  'Presentation Scheduled': 0,
  'Qualified to buy (Deposit email sent)': 1,
  'Decision maker bought in (Deposit paid)': 1,
  Proposal: 1,
  'In Progress': 1,
  'Itinerary Sent': 2,
  'Itinerary Approved': 3,
  'Quote Pending': 4,
  'Pricing Sent': 4,
  'Quoted to Client': 4,
  // 5 — Pricing Approved: no org stage maps here yet.
  'Contract Signed': 6,
  Tour: 6,
}

/** Shown only when the Deferred filter is chosen. */
export const DEFERRED_STAGE = 'Deferred'

export function journeyStage(stageName: string | null): JourneyStage | null {
  if (!stageName) return null
  if (stageName === DEFERRED_STAGE) return 0
  return STAGE_MAP[stageName] ?? null
}

export function isDeferred(stageName: string | null): boolean {
  return stageName === DEFERRED_STAGE
}
