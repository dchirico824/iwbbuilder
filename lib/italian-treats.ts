/** Long-work treats (components/italian-treats.tsx, Peter, Dec 17 2026): which one shows when. */

export const TREATS = ['espresso', 'gelato', 'negroni', 'limoncello'] as const
export type Treat = (typeof TREATS)[number]
const EVERY_MS = 7000

/** Which treat shows `elapsedMs` into a run that started at `startedAt` (a different first one each run). */
export function treatAt(startedAt: number, elapsedMs: number): Treat {
  const first = Math.floor(startedAt / 1000) % TREATS.length
  return TREATS[(first + Math.floor(Math.max(0, elapsedMs) / EVERY_MS)) % TREATS.length]
}
