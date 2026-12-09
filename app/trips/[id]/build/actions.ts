'use server'

import { revalidatePath } from 'next/cache'

import { getSession } from '@/lib/auth/session'
import { layoutTrip, type PlanCity } from '@/lib/build-layout'
import { createPlannedLines } from '@/lib/salesforce/build-save'
import { soqlString } from '@/lib/salesforce/client'
import { loadTemplateForStart, type StartLine } from '@/lib/salesforce/templates'
import { getTripHeader } from '@/lib/salesforce/trip'

const SF_ID = /^[a-zA-Z0-9]{15,18}$/

/** The template's lines, for the Start panel to lay out and count in the browser. */
export async function loadStartTemplate(templateId: string): Promise<StartLine[]> {
  const session = await getSession()
  if (!session.can.build || !SF_ID.test(templateId)) return []
  return loadTemplateForStart(session.sf, templateId)
}

export type BuildDaysResult = { ok: true; created: number } | { ok: false; error: 'notEmpty' | 'invalid' | 'failed' }

/**
 * Lay the template out on an empty trip. Re-reads the template here rather than trusting the
 * browser's copy, and refuses a trip that already has lines so a double click or a second tab
 * cannot copy the template twice.
 */
export async function buildDays(tripId: string, templateId: string, plan: PlanCity[]): Promise<BuildDaysResult> {
  const session = await getSession()
  if (!session.can.build || !SF_ID.test(tripId) || !SF_ID.test(templateId)) return { ok: false, error: 'invalid' }
  const valid =
    Array.isArray(plan) &&
    plan.length > 0 &&
    plan.length <= 20 &&
    plan.every(
      (city) =>
        Number.isInteger(city.nights) &&
        city.nights >= 1 &&
        city.nights <= 30 &&
        SF_ID.test(city.whereToGoId) &&
        (city.segment === null || (Number.isInteger(city.segment) && city.segment >= 0)),
    )
  if (!valid) return { ok: false, error: 'invalid' }

  const client = session.sf
  const [trip, [existing]] = await Promise.all([
    getTripHeader(client, tripId),
    client.soql<{ expr0: number }>(
      `SELECT COUNT(Id) FROM sugati__Supplier_Booking__c WHERE sugati__SB_Opportunity__c = ${soqlString(tripId)}`,
    ),
  ])
  if (!trip) return { ok: false, error: 'invalid' }
  if ((existing?.expr0 ?? 0) > 0) return { ok: false, error: 'notEmpty' }

  try {
    const lines = await loadTemplateForStart(client, templateId)
    const planned = layoutTrip(lines, plan, trip.departureDate ?? null)
    const created = await createPlannedLines(client, tripId, planned)
    revalidatePath(`/trips/${tripId}`, 'layout')
    return { ok: true, created }
  } catch (error) {
    console.error('buildDays failed', error)
    return { ok: false, error: 'failed' }
  }
}
