/**
 * Integration tests: the real modules against the real org.
 *
 * Skipped unless SF_INTEGRATION=1, so `npm test` stays offline and fast. Run with:
 *   SF_INTEGRATION=1 npx vitest run lib/salesforce/integration.test.ts
 *
 * Writes only to a trip it creates itself, named TEST- per CLAUDE.md rule 5.
 */

import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'

import { createClient, soqlString, type SalesforceClient } from './client'
import { addOption, createLine, setResearchFlag } from './build-save'
import {
  listLiveTemplates,
  listTemplateCities,
  loadCityBlock,
  loadCitylessLines,
  loadTripLines,
} from './templates'
import { listStays, listCities } from './library'
import { getBookingDetail, listMyWork, setBookingStage } from './bookings'
import { loadConfig, loadConfirmLeads } from './config'
import { getFlaggableBookings, getTripHeader, listChecklist, listTravellers } from './trip'
import { evaluateDeadlineAlerts } from '../deadline-alerts'
import { IMPLEMENTED_ALERT_KEYS } from '../deadline-alerts'

const RUN = process.env.SF_INTEGRATION === '1'
const RT_TRIP_FIT = '012QH000004O18oYAC'
const RT_ACCOMMODATION = '012QH000004O18uYAC'
const TOUR_ACCOUNT = '001QH00002DZqL5YAL'
const ROME = 'a2QQH0000070wXp2AI'
const HOTEL_A = 'a23P1000002k5A2IAI'
const HOTEL_B = 'a23QH000005vUGDYA2'

/** Vitest does not read .env.local; load it so this uses the same credentials as `next dev`. */
function loadEnvLocal(): void {
  try {
    for (const line of readFileSync('.env.local', 'utf8').split('\n')) {
      const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim())
      if (match && !process.env[match[1]]) process.env[match[1]] = match[2]
    }
  } catch {
    // Falls through to the credential error in credentialsFromEnv.
  }
}

describe.skipIf(!RUN)('salesforce integration', () => {
  let client: SalesforceClient
  let tripId: string

  beforeAll(async () => {
    loadEnvLocal()
    client = createClient()
    tripId = await client.create('Opportunity', {
      Name: 'TEST- Build save layer integration',
      AccountId: TOUR_ACCOUNT,
      RecordTypeId: RT_TRIP_FIT,
      StageName: 'Enquiry',
      CloseDate: '2026-12-08',
      CurrencyIsoCode: 'USD',
      sugati__O_Booking_Currency__c: 'USD',
      sugati__O_Departure_Date__c: '2027-09-01',
      sugati__O_Return_Date__c: '2027-09-05',
      Description: 'Integration test for the Build tab save layer. Safe to delete.',
    })
    console.log(`integration trip: ${tripId}`)
  }, 60_000)

  it('creates a line and stamps SB_Order__c, which Sugati leaves null', async () => {
    const lineId = await createLine(client, {
      tripId,
      recordTypeId: RT_ACCOMMODATION,
      day: 1,
      supplierId: HOTEL_A,
      whereToGoId: ROME,
      fromDate: '2027-09-01',
      toDate: '2027-09-04',
      rooms: 1,
    })

    const [line] = await client.soql<Record<string, unknown>>(
      `SELECT sugati__SB_Order__c, sugati__SB_Night__c, sugati__SB_Itinerary_Title__c, Booking_Stage__c
       FROM sugati__Supplier_Booking__c WHERE Id = ${soqlString(lineId)}`,
    )

    expect(line.sugati__SB_Order__c).toBe(1)
    // Sugati's trigger and the IWB Flows fill these in; the app deliberately does not.
    expect(line.sugati__SB_Night__c).toBe(3)
    expect(line.sugati__SB_Itinerary_Title__c).toContain('Argentina')
    expect(line.Booking_Stage__c).toBe('Research')
  }, 60_000)

  it('adds an option that is numbered 2, not 1 as Sugati would stamp it', async () => {
    const baseId = await createLine(client, {
      tripId,
      recordTypeId: RT_ACCOMMODATION,
      day: 2,
      supplierId: HOTEL_A,
      whereToGoId: ROME,
      fromDate: '2027-09-01',
      toDate: '2027-09-04',
    })

    const optionId = await addOption(client, baseId, {
      tripId,
      day: 2,
      recordTypeId: RT_ACCOMMODATION,
      supplierId: HOTEL_B,
      whereToGoId: ROME,
      fromDate: '2027-09-01',
      toDate: '2027-09-04',
    })

    const rows = await client.soql<Record<string, unknown>>(
      `SELECT Id, sugati__S_SB_Option_Number__c, sugati__S_SB_Supplier_Booking_Choice__c
       FROM sugati__Supplier_Booking__c WHERE Id IN (${soqlString(baseId)}, ${soqlString(optionId)})`,
    )

    const base = rows.find((row) => row.Id === baseId)!
    const option = rows.find((row) => row.Id === optionId)!

    expect(base.sugati__S_SB_Option_Number__c).toBe(1)
    expect(option.sugati__S_SB_Option_Number__c).toBe(2)
    // Both must sit in the same choice group, which Sugati never creates on an API write.
    expect(option.sugati__S_SB_Supplier_Booking_Choice__c).toBe(
      base.sugati__S_SB_Supplier_Booking_Choice__c,
    )
    expect(option.sugati__S_SB_Supplier_Booking_Choice__c).toBeTruthy()
  }, 60_000)

  it('writes no cost records at all', async () => {
    const costs = await client.soql<{ Id: string }>(
      `SELECT Id FROM sugati__Supplier_Cost__c
       WHERE sugati__SC_Supplier_Booking__r.sugati__SB_Opportunity__c = ${soqlString(tripId)}`,
    )
    expect(costs).toHaveLength(0)

    const [trip] = await client.soql<Record<string, unknown>>(
      `SELECT sugati__O_Total_Selling_Price__c FROM Opportunity WHERE Id = ${soqlString(tripId)}`,
    )
    expect(trip.sugati__O_Total_Selling_Price__c).toBe(0)
  }, 60_000)

  it('sets the research flag the Italian team filters on', async () => {
    const lines = await loadTripLines(client, tripId)
    await setResearchFlag(client, lines[0].id, true)

    const [line] = await client.soql<{ Needs_Research__c: boolean }>(
      `SELECT Needs_Research__c FROM sugati__Supplier_Booking__c WHERE Id = ${soqlString(lines[0].id)}`,
    )
    expect(line.Needs_Research__c).toBe(true)
  }, 60_000)

  it('hides templates with no cities from the picker', async () => {
    const templates = await listLiveTemplates(client)
    expect(templates.length).toBeGreaterThan(0)

    // Peter's call Dec 8 2026: a template whose lines carry no Where to go cannot be built
    // city block by city block, so it is hidden rather than shown with a "no cities" message.
    expect(templates.map((t) => t.name)).not.toContain('Hidden Gems Sample Template')

    // Everything still offered must actually have city data.
    for (const template of templates) {
      const cities = await listTemplateCities(client, template.id)
      expect(cities.length, `${template.name} is offered but has no cities`).toBeGreaterThan(0)
    }
  }, 180_000)

  it('loads a live template one city block at a time', async () => {
    const templates = await listLiveTemplates(client)
    const chosen = templates[0]
    const cities = await listTemplateCities(client, chosen.id)
    expect(cities.length).toBeGreaterThan(0)

    const block = await loadCityBlock(client, chosen.id, cities[0].whereToGoId)
    expect(block.lines.length).toBe(cities[0].lineCount)
    // The whole point: a block is a fraction of a 114-335 line template.
    expect(block.lines.every((line) => line.whereToGoId === cities[0].whereToGoId)).toBe(true)
    console.log(
      `template "${chosen.name}": ${cities.length} cities, first block ${block.whereToGoName} = ${block.lines.length} lines`,
    )
  }, 180_000)

  it('surfaces template lines that belong to no city, rather than dropping them', async () => {
    const templates = await listLiveTemplates(client)

    // Every real template carries a few trip-level lines (notes, day summaries, flights) with
    // no Where to go. Copying city block by city block would lose them silently.
    const counts = await Promise.all(
      templates.map(async (template) => ({
        name: template.name,
        cityless: (await loadCitylessLines(client, template.id)).length,
      })),
    )
    console.log(counts.map((c) => `${c.cityless} cityless  ${c.name}`).join('\n'))

    expect(counts.some((c) => c.cityless > 0)).toBe(true)
  }, 180_000)

  it('moves a stage and lets the Flow own the due date', async () => {
    // Phase 2b's "done when": Book -> Confirm and the due date updates by itself.
    const lineId = await createLine(client, {
      tripId,
      recordTypeId: RT_ACCOMMODATION,
      day: 3,
      supplierId: HOTEL_A,
      whereToGoId: ROME,
      fromDate: '2027-09-01',
      toDate: '2027-09-04',
    })

    const booked = await setBookingStage(client, lineId, 'Book')
    // Accommodation lead is 90 days, so Book is service date - 90.
    expect(booked?.stage).toBe('Book')
    expect(booked?.dueDate).toBe('2027-06-03')

    const confirmed = await setBookingStage(client, lineId, 'Confirm')
    // Confirm is service date - 30 with no supplier override.
    expect(confirmed?.stage).toBe('Confirm')
    expect(confirmed?.dueDate).toBe('2027-08-02')

    // Booking Complete clears it.
    const done = await setBookingStage(client, lineId, 'Booking Complete')
    expect(done?.dueDate).toBeNull()
  }, 120_000)

  it('returns a booking in the assignee queue once assigned', async () => {
    const [me] = await client.soql<{ Id: string }>(
      `SELECT Id FROM User WHERE Username = ${soqlString(process.env.SF_USERNAME ?? '')}`,
    )
    const lineId = await createLine(client, {
      tripId,
      recordTypeId: RT_ACCOMMODATION,
      day: 4,
      supplierId: HOTEL_A,
      whereToGoId: ROME,
      fromDate: '2027-09-01',
      toDate: '2027-09-04',
    })
    await client.update('sugati__Supplier_Booking__c', lineId, { Booking_Assignee__c: me.Id })

    const queue = await listMyWork(client, me.Id)
    expect(queue.map((b) => b.id)).toContain(lineId)

    const detail = await getBookingDetail(client, lineId)
    expect(detail?.supplierName).toContain('Argentina')
  }, 120_000)

  it('loads the placeholder config from custom metadata', async () => {
    const config = await loadConfig(client)

    // Placeholders agreed Dec 8 2026. Editable by IWB without a deploy.
    expect(config.statusAmberDays).toBe(3)
    expect(config.experienceBookByDays).toBe(2)
    expect(config.laneFallbackBooker).toBe('marianne@italywithbella.com')

    // Every seeded rule must have an evaluator, or it is config pointing at nothing.
    expect(config.deadlineAlerts).toHaveLength(7)
    for (const rule of config.deadlineAlerts) {
      expect(IMPLEMENTED_ALERT_KEYS, `no evaluator for ${rule.key}`).toContain(rule.key)
    }
  }, 60_000)

  it('loads confirm leads for every component type the meeting named', async () => {
    const leads = await loadConfirmLeads(client)

    expect(leads.get('Accommodation')).toBe(30)
    expect(leads.get('Private Road Transfer')).toBe(14)
    expect(leads.get('Excursion')).toBe(14)
    expect(leads.get('Car Hire')).toBe(14)
    expect(leads.get('Dinner Reservation')).toBe(7)
    expect(leads.get('Rail')).toBe(7)
    expect(leads.get('Int Flight')).toBe(3)
    expect(leads.get('Default')).toBe(30)
  }, 60_000)

  it('reads a trip header, checklist and travellers for the merged trip page', async () => {
    // A real signed trip with all three populated, rather than the sparse one we create.
    const POPULATED_TRIP = '006P100000cphcwIAA'

    const header = await getTripHeader(client, POPULATED_TRIP)
    expect(header?.name).toContain('Dean Martin')
    expect(header?.stage).toBe('Contract Signed')
    expect(header?.departureDate).toBeTruthy()

    const [checklist, travellers] = await Promise.all([
      listChecklist(client, POPULATED_TRIP),
      listTravellers(client, POPULATED_TRIP),
    ])
    expect(checklist.length).toBeGreaterThan(0)
    expect(travellers.length).toBeGreaterThan(0)
    // Exactly one lead passenger is what the rest of Sugati assumes.
    expect(travellers.filter((t) => t.isLead)).toHaveLength(1)
  }, 120_000)

  it('raises deadline alerts on a real signed trip', async () => {
    const POPULATED_TRIP = '006P100000cphcwIAA'
    const [header, bookings, config] = await Promise.all([
      getTripHeader(client, POPULATED_TRIP),
      getFlaggableBookings(client, POPULATED_TRIP),
      loadConfig(client),
    ])
    expect(bookings.length).toBeGreaterThan(0)

    const flags = evaluateDeadlineAlerts(header!, bookings, config.deadlineAlerts)
    // This trip is signed with unassigned bookings, so that rule must fire.
    expect(flags.map((f) => f.key)).toContain('Unassigned_Booking')
    // Every flagged booking id must be a booking we actually loaded.
    const known = new Set(bookings.map((b) => b.id))
    for (const flag of flags) {
      for (const id of flag.bookingIds) expect(known.has(id)).toBe(true)
    }
  }, 120_000)

  it('reads payment-paid from Balance Paid On (Dec 11 2026), not the stage', async () => {
    const bookings = await getFlaggableBookings(client, '006P100000cphcwIAA')
    const rows = await client.soql<{ Id: string; IWB_Balance_Paid_On__c: string | null }>(
      `SELECT Id, IWB_Balance_Paid_On__c FROM sugati__Supplier_Booking__c WHERE sugati__SB_Opportunity__c = '006P100000cphcwIAA'`,
    )
    const paid = new Map(rows.map((r) => [r.Id, Boolean(r.IWB_Balance_Paid_On__c)]))
    for (const booking of bookings) expect(booking.paymentPaid).toBe(paid.get(booking.id))
  }, 120_000)

  it('lists library places for a city', async () => {
    const cities = await listCities(client)
    expect(cities.some((city) => city.name === 'Rome')).toBe(true)

    const stays = await listStays(client, ROME)
    expect(stays.length).toBeGreaterThan(0)
    expect(stays.every((stay) => stay.name.length > 0)).toBe(true)

    // Quality grades are not used for now (Peter, Dec 8 2026): no grade or top-pick field
    // should reach the library list.
    expect(stays.every((stay) => !('qualityScore' in stay))).toBe(true)
  }, 60_000)
})
