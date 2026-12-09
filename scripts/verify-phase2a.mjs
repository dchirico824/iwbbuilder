#!/usr/bin/env node
// Verifies the phase 2a Flows against a throwaway TEST- trip (CLAUDE.md rule 10: query the
// org to confirm the result). Creates its own trip; never touches an existing one.
//
//   node scripts/verify-phase2a.mjs

import { execSync } from 'node:child_process'

const ORG = 'iwb'
const API = 'v68.0'
const RT_TRIP_FIT = '012QH000004O18oYAC'
const RT_ACCOMMODATION = '012QH000004O18uYAC'
const TOUR_ACCOUNT = '001QH00002DZqL5YAL'
const ROME = 'a2QQH0000070wXp2AI'
const HOTEL = 'a23P1000002k5A2IAI'

const sfJson = (cmd) => {
  const raw = execSync(cmd, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return JSON.parse(raw.slice(raw.indexOf('{')))
}
const INSTANCE = sfJson(`sf org display --target-org ${ORG} --json`).result.instanceUrl
const TOKEN = sfJson(`sf org auth show-access-token --target-org ${ORG} --json`).result.accessToken

async function call(method, path, body) {
  const res = await fetch(`${INSTANCE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  const parsed = text ? JSON.parse(text) : null
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${text}`)
  return parsed
}
const soql = async (q) => (await call('GET', `/services/data/${API}/query?q=${encodeURIComponent(q)}`)).records
const create = (o, f) => call('POST', `/services/data/${API}/sobjects/${o}`, f).then((r) => r.id)
const update = (o, id, f) => call('PATCH', `/services/data/${API}/sobjects/${o}/${id}`, f)

const iso = (d) => d.toISOString().slice(0, 10)

/**
 * Salesforce TODAY() resolves in the RUNNING USER's timezone, not UTC and not the org's.
 * Comparing against a UTC date makes these assertions fail for part of every day, which is a
 * bug in the test rather than the Flow.
 */
const RUNNING_USER_TZ = sfJson(
  `sf data query --target-org ${ORG} -q "SELECT TimeZoneSidKey FROM User WHERE Username = '${sfJson(`sf org display --target-org ${ORG} --json`).result.username}'" --json`,
).result.records[0].TimeZoneSidKey
const orgToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: RUNNING_USER_TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date())
const addDays = (date, days) => {
  const copy = new Date(date)
  copy.setUTCDate(copy.getUTCDate() + days)
  return copy
}

const results = []
function check(name, actual, expected) {
  const pass = String(actual) === String(expected)
  results.push({ name, actual, expected, pass })
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}\n      expected ${expected}, got ${actual}`)
}

const today = new Date()
const serviceDate = addDays(today, 200) // far enough out that no rule floors at TODAY
const SERVICE = iso(serviceDate)

const tripId = await create('Opportunity', {
  Name: 'TEST- Phase 2a Flow Verification',
  AccountId: TOUR_ACCOUNT,
  RecordTypeId: RT_TRIP_FIT,
  StageName: 'Enquiry',
  CloseDate: iso(today),
  CurrencyIsoCode: 'USD',
  sugati__O_Booking_Currency__c: 'USD',
  sugati__O_Departure_Date__c: SERVICE,
  sugati__O_Return_Date__c: iso(addDays(serviceDate, 4)),
  Description: 'Phase 2a Flow verification. Safe to delete.',
})
console.log(`trip ${tripId}  service date ${SERVICE}\n`)

const lineId = await create('sugati__Supplier_Booking__c', {
  RecordTypeId: RT_ACCOMMODATION,
  CurrencyIsoCode: 'USD',
  sugati__SB_Opportunity__c: tripId,
  sugati__SB_Supplier__c: HOTEL,
  sugati__SB_Where_to_go__c: ROME,
  sugati__SB_Day__c: 1,
  sugati__SB_From_Date__c: SERVICE,
  sugati__SB_To_Date__c: iso(addDays(serviceDate, 3)),
})

const dueDate = async () => {
  const [row] = await soql(
    `SELECT Booking_Action_By__c FROM sugati__Supplier_Booking__c WHERE Id = '${lineId}'`,
  )
  return row.Booking_Action_By__c
}

// Create-time flow: Accommodation lead is 90 days.
check('create -> Research due = service - 90', await dueDate(), iso(addDays(serviceDate, -90)))

async function moveTo(stage) {
  await update('sugati__Supplier_Booking__c', lineId, { Booking_Stage__c: stage })
  return dueDate()
}

check('Book -> service - 90 (accommodation ladder)', await moveTo('Book'), iso(addDays(serviceDate, -90)))
check('Confirm -> service - 30 (default lead)', await moveTo('Confirm'), iso(addDays(serviceDate, -30)))

// Per-booking override wins over the supplier value and the default.
await update('sugati__Supplier_Booking__c', lineId, { Confirm_Lead_Days_Override__c: 10 })
await update('sugati__Supplier_Booking__c', lineId, { Booking_Stage__c: 'Book' })
check('Confirm with override 10 -> service - 10', await moveTo('Confirm'), iso(addDays(serviceDate, -10)))

// Supplier has no payment terms, so the spec says leave the date alone.
const beforePayDeposit = await dueDate()
check('Pay Deposit with no supplier terms -> unchanged', await moveTo('Pay Deposit'), beforePayDeposit)

check('Final Details -> service date', await moveTo('Final Details'), SERVICE)
check('Modify -> today (org timezone)', await moveTo('Modify'), orgToday())
check('Booking Complete -> cleared', await moveTo('Booking Complete'), 'null')

// Waiting stages must preserve whatever date was there.
await update('sugati__Supplier_Booking__c', lineId, { Booking_Stage__c: 'Book' })
const beforeWaiting = await dueDate()
check('Waiting on Partner -> unchanged', await moveTo('Waiting on Partner'), beforeWaiting)

// Contract Signed: Booking Date stamped, assignment no-ops on an empty lane table.
await update('Opportunity', tripId, { StageName: 'Contract Signed' })
const [trip] = await soql(`SELECT sugati__O_Booking_Date__c FROM Opportunity WHERE Id = '${tripId}'`)
check('Contract Signed -> Booking Date stamped', trip.sugati__O_Booking_Date__c, orgToday())

// Rome has no IWB_Region__c yet, so no lane matches and the fallback booker takes it.
const [fallbackSetting] = await soql(
  `SELECT Value__c FROM IWB_Setting__mdt WHERE DeveloperName = 'Lane_Fallback_Booker'`,
)
const [fallbackUser] = await soql(
  `SELECT Id FROM User WHERE Username = '${fallbackSetting.Value__c}' AND IsActive = true`,
)
const [assigned] = await soql(
  `SELECT Booking_Assignee__c FROM sugati__Supplier_Booking__c WHERE Id = '${lineId}'`,
)
check(
  'no region on the city -> fallback booker assigned',
  assigned.Booking_Assignee__c,
  fallbackUser ? fallbackUser.Id : 'null',
)

const failed = results.filter((r) => !r.pass)
console.log(`\n${results.length - failed.length}/${results.length} passed`)
console.log(`cleanup: trip ${tripId}`)
process.exit(failed.length === 0 ? 0 : 1)
