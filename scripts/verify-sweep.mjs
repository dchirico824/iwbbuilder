#!/usr/bin/env node
// Controlled check for IWB_Booking_Complete_On_Service_Date.
//
//   node scripts/verify-sweep.mjs seed    -> create a throwaway trip with a past-dated booking
//   node scripts/verify-sweep.mjs check <lineId>  -> report that booking's stage
//
// The sweep is a scheduled flow, so the behavioural check is: seed, let the schedule fire,
// then check. Creates its own trip; never touches an existing one.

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
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${text}`)
  return text ? JSON.parse(text) : null
}
const soql = async (q) => (await call('GET', `/services/data/${API}/query?q=${encodeURIComponent(q)}`)).records
const create = (o, f) => call('POST', `/services/data/${API}/sobjects/${o}`, f).then((r) => r.id)

const [command, arg] = process.argv.slice(2)

if (command === 'seed') {
  const tripId = await create('Opportunity', {
    Name: 'TEST- Sweep verification',
    AccountId: TOUR_ACCOUNT,
    RecordTypeId: RT_TRIP_FIT,
    StageName: 'Enquiry',
    CloseDate: '2026-12-08',
    CurrencyIsoCode: 'USD',
    sugati__O_Booking_Currency__c: 'USD',
    sugati__O_Departure_Date__c: '2026-11-01',
    sugati__O_Return_Date__c: '2026-11-05',
    Description: 'Verifies the Booking Complete sweep. Safe to delete.',
  })

  // Service date in the past, so the sweep's entry criteria match on the next run.
  const lineId = await create('sugati__Supplier_Booking__c', {
    RecordTypeId: RT_ACCOMMODATION,
    CurrencyIsoCode: 'USD',
    sugati__SB_Opportunity__c: tripId,
    sugati__SB_Supplier__c: HOTEL,
    sugati__SB_Where_to_go__c: ROME,
    sugati__SB_Day__c: 1,
    sugati__SB_From_Date__c: '2026-11-01',
    sugati__SB_To_Date__c: '2026-11-04',
  })

  const [line] = await soql(
    `SELECT Booking_Stage__c, sugati__SB_To_Date__c FROM sugati__Supplier_Booking__c WHERE Id = '${lineId}'`,
  )
  console.log(`trip  ${tripId}`)
  console.log(`line  ${lineId}`)
  console.log(`stage before sweep: ${line.Booking_Stage__c}  (service ended ${line.sugati__SB_To_Date__c})`)
  if (line.Booking_Stage__c !== 'Research') {
    console.error('expected the new line to start at Research')
    process.exit(1)
  }
} else if (command === 'check') {
  const [line] = await soql(
    `SELECT Booking_Stage__c, Booking_Action_By__c FROM sugati__Supplier_Booking__c WHERE Id = '${arg}'`,
  )
  const pass = line.Booking_Stage__c === 'Booking Complete'
  console.log(`stage after sweep: ${line.Booking_Stage__c}`)
  console.log(`due date: ${line.Booking_Action_By__c}  (cleared by the due-date flow on the stage change)`)
  console.log(pass ? 'PASS' : 'FAIL - sweep has not run or did not match')
  process.exit(pass ? 0 : 1)
} else {
  console.error('usage: verify-sweep.mjs seed | check <lineId>')
  process.exit(1)
}
