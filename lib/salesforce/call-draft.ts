/**
 * The Salesforce side of "Draft from a call": find the client's trip, lay out the days, and leave
 * the call's notes on the trip.
 *
 * `buildBlankTrip` is the body of the Build tab's "Start without a template" (moved here from
 * app/trips/[id]/build/actions.ts so the Fathom webhook can run it too). Business rules stay in
 * Salesforce: this only writes the TBD stays and calls the same Apex the Build tab calls.
 */

import { blankStays, type PlanCity } from '../build-layout'
import { RECORD_TYPE_FOR_KIND } from '../day-view'
import { createLine } from './build-save'
import { soqlString, type SalesforceClient } from './client'
import { recordTypeId, tbdSupplierId } from './day-lines'
import { getTripHeader } from './trip'

const SF_ID = /^[a-zA-Z0-9]{15,18}$/

export type BlankBuildResult =
  | { ok: true; created: number }
  | { ok: false; error: 'notEmpty' | 'invalid' | 'failed'; detail?: string }

export function validPlan(plan: unknown): plan is PlanCity[] {
  return (
    Array.isArray(plan) &&
    plan.length > 0 &&
    plan.length <= 20 &&
    plan.every((city) => Number.isInteger(city?.nights) && city.nights >= 1 && city.nights <= 30 && SF_ID.test(city?.whereToGoId))
  )
}

export async function countTripLines(client: SalesforceClient, tripId: string): Promise<number> {
  const [row] = await client.soql<{ expr0: number }>(
    `SELECT COUNT(Id) FROM sugati__Supplier_Booking__c WHERE sugati__SB_Opportunity__c = ${soqlString(tripId)}`,
  )
  return row?.expr0 ?? 0
}

/** A city's Recommendations bundle (Apex). A failure here never stops the build. */
export async function addCityBundle(client: SalesforceClient, tripId: string, cityId: string) {
  try {
    if (!client.apex || !SF_ID.test(cityId)) return
    await client.apex('IWBCityRecommendations', { tripId, cityId, day: 1 })
  } catch (error) {
    console.error('city recommendations not added', cityId, error)
  }
}

/** TBD hotel stays back to back from day 1, plus each city's Recommendations. Refuses a trip with lines. */
export async function buildBlankTrip(client: SalesforceClient, tripId: string, plan: PlanCity[]): Promise<BlankBuildResult> {
  if (!SF_ID.test(tripId) || !validPlan(plan)) return { ok: false, error: 'invalid' }
  const [trip, existing] = await Promise.all([getTripHeader(client, tripId), countTripLines(client, tripId)])
  if (!trip) return { ok: false, error: 'invalid' }
  if (!trip.departureDate) return { ok: false, error: 'invalid', detail: 'NO_DEPARTURE' }
  if (existing > 0) return { ok: false, error: 'notEmpty' }

  try {
    const [stayType, tbdHotel] = await Promise.all([recordTypeId(client, RECORD_TYPE_FOR_KIND.stay), tbdSupplierId(client, 'stay')])
    let created = 0
    for (const stay of blankStays(plan, trip.departureDate)) {
      await createLine(client, {
        tripId,
        recordTypeId: stayType,
        day: stay.day,
        fromDate: stay.fromDate ?? undefined,
        toDate: stay.toDate ?? undefined,
        whereToGoId: stay.whereToGoId,
        ...(tbdHotel ? { supplierId: tbdHotel } : {}),
      })
      created++
    }
    for (const cityId of new Set(plan.map((city) => city.whereToGoId))) await addCityBundle(client, tripId, cityId)
    return { ok: true, created }
  } catch (error) {
    console.error('buildBlankTrip failed', error)
    return { ok: false, error: 'failed', detail: error instanceof Error ? error.message : String(error) }
  }
}

export interface CandidateTrip {
  id: string
  name: string
  departureDate: string | null
  lineCount: number
}

/**
 * Open trips whose booking contact has one of these emails, newest first, with their line
 * counts. Closed (won/lost) trips are left out: a repeat client's old trip is not the one the
 * call was about.
 */
export async function openTripsForEmails(client: SalesforceClient, emails: readonly string[]): Promise<CandidateTrip[]> {
  const wanted = [...new Set(emails.map((email) => email.trim().toLowerCase()).filter((email) => email.includes('@')))].slice(0, 20)
  if (wanted.length === 0) return []
  const rows = await client.soql<{ Id: string; Name: string; sugati__O_Departure_Date__c: string | null }>(
    `SELECT Id, Name, sugati__O_Departure_Date__c FROM Opportunity
     WHERE IsClosed = false AND sugati__O_Booking_Contact__r.Email IN (${wanted.map(soqlString).join(',')})
     ORDER BY CreatedDate DESC LIMIT 10`,
  )
  if (rows.length === 0) return []
  const counts = await client.soql<{ sugati__SB_Opportunity__c: string; expr0: number }>(
    `SELECT sugati__SB_Opportunity__c, COUNT(Id) FROM sugati__Supplier_Booking__c
     WHERE sugati__SB_Opportunity__c IN (${rows.map((row) => soqlString(row.Id)).join(',')})
     GROUP BY sugati__SB_Opportunity__c`,
  )
  const byTrip = new Map(counts.map((row) => [row.sugati__SB_Opportunity__c, row.expr0]))
  return rows.map((row) => ({
    id: row.Id,
    name: row.Name,
    departureDate: row.sugati__O_Departure_Date__c ?? null,
    lineCount: byTrip.get(row.Id) ?? 0,
  }))
}

/** Set the departure date only when the trip has none (never overwrite what someone entered). */
export async function setDepartureIfEmpty(client: SalesforceClient, tripId: string, date: string): Promise<boolean> {
  const trip = await getTripHeader(client, tripId)
  if (!trip || trip.departureDate) return false
  await client.update('Opportunity', tripId, { sugati__O_Departure_Date__c: date })
  return true
}

/** The call's notes as a completed task on the trip, so they sit in its activity history. */
export async function logCallNote(client: SalesforceClient, tripId: string, subject: string, note: string): Promise<string> {
  return client.create('Task', {
    WhatId: tripId,
    Subject: subject.slice(0, 255),
    Description: note.slice(0, 32000),
    Status: 'Completed',
    ActivityDate: new Date().toISOString().slice(0, 10),
  })
}
