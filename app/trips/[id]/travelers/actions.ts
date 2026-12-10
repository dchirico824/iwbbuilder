'use server'

import { revalidatePath } from 'next/cache'

import { getSession } from '@/lib/auth/session'
import { formatFlagNotes } from '@/lib/traveler-flags'
import { loadTravelerFlagConfig, saveTravelerNeeds, saveTripFlags } from '@/lib/salesforce/traveler-flags'

const SF_ID = /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/
type Result = { ok: true } | { ok: false; error: string }
const fail = (error: unknown): Result => ({ ok: false, error: error instanceof Error ? error.message : String(error) })

/**
 * Trip-level flags: which are on, and a detail for each ("gluten free"). A detail turns its flag
 * on. Keys are checked against the flag config so only real flags reach the picklist.
 */
export async function saveTripFlagsAction(tripId: string, flags: Record<string, { on: boolean; detail: string }>): Promise<Result> {
  try {
    const session = await getSession()
    if (!session.can.build && !session.can.editChecklist) return { ok: false, error: 'Not allowed to edit traveller flags' }
    if (!SF_ID.test(tripId)) return { ok: false, error: 'invalid' }
    const config = (await loadTravelerFlagConfig(session.sf)).filter((c) => c.active)
    const known = new Set(config.map((c) => c.key))
    const details: Record<string, string> = {}
    const keys: string[] = []
    for (const [key, value] of Object.entries(flags)) {
      if (!known.has(key)) continue
      const detail = String(value?.detail ?? '').slice(0, 200)
      if (value?.on || detail.trim()) keys.push(key)
      if (detail.trim()) details[key] = detail
    }
    await saveTripFlags(session.sf, tripId, keys, formatFlagNotes(details, config))
    revalidatePath(`/trips/${tripId}`, 'layout')
    return { ok: true }
  } catch (error) {
    return fail(error)
  }
}

/** One traveller's dietary and mobility answers. */
export async function saveTravelerNeedsAction(tripId: string, memberId: string, dietary: string, mobility: string): Promise<Result> {
  try {
    const session = await getSession()
    if (!session.can.build && !session.can.editChecklist) return { ok: false, error: 'Not allowed to edit traveller flags' }
    if (!SF_ID.test(tripId) || !SF_ID.test(memberId)) return { ok: false, error: 'invalid' }
    await saveTravelerNeeds(session.sf, tripId, memberId, { dietary: String(dietary).slice(0, 1000), mobility: String(mobility).slice(0, 1000) })
    revalidatePath(`/trips/${tripId}`, 'layout')
    return { ok: true }
  } catch (error) {
    return fail(error)
  }
}