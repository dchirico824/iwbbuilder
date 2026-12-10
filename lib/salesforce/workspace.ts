import { rollUpTravelerFlags, type RaisedTravelerFlag } from '../traveler-flags'
import { loadTravelerFlagConfig, loadTravelersForFlagsMany } from './traveler-flags'
/**
 * My Workspace data: the signed-in designer's trips with what the homepage shows. Built for
 * the Workers subrequest budget: one query for the trips (with their stay cities as a
 * subquery), one bulk query for the bookings behind the deadline alerts, the cached alert
 * config. Read-only.
 */

import { soqlString, type SalesforceClient } from './client'
import { loadConfig } from './config'
import { FLAGGABLE_BOOKING_FIELDS, toFlaggableBooking } from './trip'
import { evaluateDeadlineAlerts, type FlaggableBooking } from '../deadline-alerts'
import { isDeferred, journeyStage } from '../workspace/stages'
import { prioritise, type Prioritised } from '../workspace/priority'

export type WorkspaceImage = 'rome' | 'coast' | 'tuscany' | 'venice' | null

export interface WorkspaceTrip {
  id: string
  name: string
  stageName: string
  /** 0–6 along the journey (lib/workspace/stages.ts). */
  stage: number
  deferred: boolean
  departureDate: string | null
  destinations: string[]
  /** Short factual context: special occasion, party size. */
  context: string[]
  image: WorkspaceImage
  priority: Prioritised
  ownerId: string | null
  ownerName: string | null
  /** Traveller flags rolled up for the trip (icons on the card). */
  travelerFlags: RaisedTravelerFlag[]
}

export interface Workspace {
  trips: WorkspaceTrip[]
  /** True when the user owns no open trip and the list falls back to recent trips. */
  fallback: boolean
}

const IMAGE_RULES: Array<[RegExp, Exclude<WorkspaceImage, null>]> = [
  [/amalfi|positano|capri|sorrento|ischia|ravello|coast/i, 'coast'],
  [/florence|firenze|tuscany|toscana|siena|cortona|chianti|lucca|montepulciano/i, 'tuscany'],
  [/venice|venezia|dolomit|lake|lago|como|garda|verona/i, 'venice'],
]

/** The trip's picture, from its destinations: coast, Tuscany, Venice & lakes, else Rome. */
export function imageFor(destinations: readonly string[]): WorkspaceImage {
  if (destinations.length === 0) return null
  for (const destination of destinations) {
    for (const [pattern, image] of IMAGE_RULES) if (pattern.test(destination)) return image
  }
  return 'rome'
}

/**
 * Before any stay is built, the enquiry's free-text "Cities requested" is all there is. Keep
 * only what reads as a place name (capitalised, three words at most), so a sentence like
 * "but want to be in nature" does not become a destination.
 */
export function requestedCities(text: unknown): string[] {
  return String(text ?? '')
    .split(/[,;\n/&+]| and /)
    .map((part) => part.trim().replace(/[.!?]+$/, ''))
    .filter((part) => /^\p{Lu}[\p{L}'’ .-]{1,40}$/u.test(part) && part.split(/\s+/).length <= 3)
}

const TRIP_FIELDS = `Id, Name, StageName, OwnerId, Owner.Name, LastStageChangeDate, sugati__O_Departure_Date__c, sugati__O_Booking_Date__c,
  sugati__O_Pax__c, O_Special_Occasion__c, O_Cities_Requested__c,
  (SELECT sugati__SB_Where_to_go__r.Name FROM sugati__Supplier_Booking__r
   WHERE RecordType.Name = 'Accommodation' ORDER BY sugati__SB_Day__c NULLS LAST LIMIT 30)`

// Open trips, and signed ones still to travel (Contract Signed is a closed-won stage).
const OPEN_OR_UPCOMING = `sugati__O_Is_Template__c = false AND StageName != 'Template'
  AND (IsClosed = false OR (StageName = 'Contract Signed' AND sugati__O_Departure_Date__c >= TODAY))`

/** "mine" = trips the user owns (falls back to recent team trips when none); "all" = every open team trip. */
export type WorkspaceScope = 'mine' | 'all'

export async function loadWorkspace(
  client: SalesforceClient,
  userId: string,
  now: Date = new Date(),
  scope: WorkspaceScope = 'mine',
): Promise<Workspace> {
  let fallback = false
  let rows = scope === 'all'
    ? await client.soql<Record<string, unknown>>(
        `SELECT ${TRIP_FIELDS} FROM Opportunity WHERE ${OPEN_OR_UPCOMING}
         ORDER BY sugati__O_Departure_Date__c NULLS LAST LIMIT 200`,
      )
    : await client.soql<Record<string, unknown>>(
    `SELECT ${TRIP_FIELDS} FROM Opportunity
     WHERE OwnerId = ${soqlString(userId)} AND ${OPEN_OR_UPCOMING}
     ORDER BY sugati__O_Departure_Date__c NULLS LAST LIMIT 100`,
  )
  if (rows.length === 0 && scope === 'mine') {
    fallback = true
    rows = await client.soql<Record<string, unknown>>(
      `SELECT ${TRIP_FIELDS} FROM Opportunity WHERE ${OPEN_OR_UPCOMING} ORDER BY LastModifiedDate DESC LIMIT 50`,
    )
  }
  rows = rows.filter((row) => journeyStage(row.StageName as string) !== null)
  if (rows.length === 0) return { trips: [], fallback }

  const [bookingRows, config, flagConfig, flagPeople] = await Promise.all([
    client.soql<Record<string, unknown>>(
      `SELECT ${FLAGGABLE_BOOKING_FIELDS}, sugati__SB_Opportunity__c FROM sugati__Supplier_Booking__c
       WHERE sugati__SB_Opportunity__c IN (${rows.map((row) => soqlString(row.Id as string)).join(',')})
         AND Booking_Stage__c != null`,
    ),
    loadConfig(client),
    loadTravelerFlagConfig(client),
    loadTravelersForFlagsMany(client, rows.map((row) => row.Id as string)),
  ])
  const bookingsByTrip = new Map<string, FlaggableBooking[]>()
  for (const row of bookingRows) {
    const tripId = row.sugati__SB_Opportunity__c as string
    bookingsByTrip.set(tripId, [...(bookingsByTrip.get(tripId) ?? []), toFlaggableBooking(row)])
  }

  const trips = rows.map((row): WorkspaceTrip => {
    const id = row.Id as string
    const stageName = row.StageName as string
    const departureDate = (row.sugati__O_Departure_Date__c as string) ?? null
    const stays = ((row.sugati__Supplier_Booking__r as { records?: Array<Record<string, unknown>> } | null)?.records ?? [])
      .map((b) => (b.sugati__SB_Where_to_go__r as { Name?: string } | null)?.Name)
      .filter((name): name is string => Boolean(name))
    const requested = requestedCities(row.O_Cities_Requested__c)
    const destinations = [...new Set(stays.length > 0 ? stays : requested)]
    const alerts = evaluateDeadlineAlerts(
      { id, name: row.Name as string, departureDate, bookingDate: (row.sugati__O_Booking_Date__c as string) ?? null, stage: stageName },
      bookingsByTrip.get(id) ?? [],
      config.deadlineAlerts,
      now,
    ).map((alert) => alert.message)
    const pax = row.sugati__O_Pax__c as number | null
    const occasion = row.O_Special_Occasion__c as string | null
    return {
      id,
      name: row.Name as string,
      ownerId: (row.OwnerId as string) ?? null,
      ownerName: ((row.Owner as { Name?: string } | null)?.Name as string) ?? null,
      stageName,
      stage: journeyStage(stageName) ?? 0,
      deferred: isDeferred(stageName),
      departureDate,
      destinations,
      context: [occasion && occasion !== 'None' ? occasion : null, pax ? `pax:${pax}` : null].filter(Boolean) as string[],
      image: imageFor(destinations),
      travelerFlags: flagPeople[id] ? rollUpTravelerFlags(flagPeople[id].travelers, flagPeople[id].trip, flagConfig) : [],
      priority: prioritise({ id, name: row.Name as string, stageName, stageChangedAt: (row.LastStageChangeDate as string) ?? null, departureDate, alerts }, now),
    }
  })
  return { trips, fallback }
}
