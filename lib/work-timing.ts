/**
 * How long the long steps usually take, for the progress ring (components/working.tsx). Rough
 * figures from use (Dec 16 2026); the ring only estimates, it never claims 100% before the end.
 */
export const EXPECTED_MS = {
  readCalls: 30_000,
  planDays: 80_000,
  buildPlan: 25_000,
  buildDays: 15_000,
} as const
