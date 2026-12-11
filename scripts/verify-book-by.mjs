#!/usr/bin/env node
// Verifies booking work at Contract Signed (IWBBookingWork + IWB - Booking Stage Due Date v3 +
// IWB_Book_By_Rule__mdt + IWB_Booker__mdt) against two NEW throwaway TEST- trips (CLAUDE.md
// rule 10: query the org to confirm the result). Never touches an existing trip. Sends no email
// (the trips have no Booking Contact).
//
//   node scripts/verify-book-by.mjs

import { execSync } from 'node:child_process'

const ORG = 'iwb'
const API = 'v68.0'
const RT_TRIP_FIT = '012QH000004O18oYAC'
const TOUR_ACCOUNT = '001QH00002DZqL5YAL'
const ROME = 'a2QQH0000070wXp2AI'
const REAL_SUPPLIER = 'a23P1000002k5A2IAI'
const TBD_SUPPLIER = 'a23P1000002nsVxIAI' // "Activity – TBD"

const sfJson = (cmd) => {
  const raw = execSync(cmd, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return JSON.parse(raw.slice(raw.indexOf('{')))
}
const ORG_INFO = sfJson(`sf org display --target-org ${ORG} --json`).result
const TOKEN = sfJson(`sf org auth show-access-token --target-org ${ORG} --json`).result.accessToken

async function call(method, path, body) {
  const res = await fetch(`${ORG_INFO.instanceUrl}${path}`, {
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

// Salesforce TODAY() is the running user's day (see verify-phase2a.mjs).
const [{ TimeZoneSidKey: TZ }] = await soql(`SELECT TimeZoneSidKey FROM User WHERE Username = '${ORG_INFO.username}'`)
const today = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const plus = (iso, days) => {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

const rts = Object.fromEntries(
  (await soql(`SELECT Id, DeveloperName FROM RecordType WHERE SobjectType = 'sugati__Supplier_Booking__c'`)).map((r) => [r.DeveloperName, r.Id]),
)
const bookers = new Set(
  (await soql(`SELECT Id FROM User WHERE Username IN ('daniela@italywithbella.com','giulia@italywithbella.com','leonardo@italywithbella.com','lorenzo@italywithbella.com','valentina@italywithbella.com')`)).map((u) => u.Id),
)

const results = []
function check(name, actual, expected) {
  const pass = String(actual) === String(expected)
  results.push(pass)
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${pass ? '' : `\n      expected ${expected}, got ${actual}`}`)
}

async function makeTrip(name, departureInDays, lines) {
  const departure = plus(today, departureInDays)
  const tripId = await create('Opportunity', {
    Name: name,
    RecordTypeId: RT_TRIP_FIT,
    AccountId: TOUR_ACCOUNT,
    StageName: 'Itinerary Approved',
    CloseDate: departure,
    sugati__O_Departure_Date__c: departure,
    sugati__O_Return_Date__c: plus(departure, 10),
  })
  const ids = {}
  for (const [key, type, supplier, extra] of lines) {
    ids[key] = await create('sugati__Supplier_Booking__c', {
      RecordTypeId: rts[type],
      sugati__SB_Opportunity__c: tripId,
      sugati__SB_Where_to_go__c: ROME,
      sugati__SB_Supplier__c: supplier,
      sugati__SB_From_Date__c: departure,
      sugati__SB_To_Date__c: departure,
      Booking_Note__c: `verify-book-by ${key}`,
      ...(extra ?? {}),
    })
  }
  return { tripId, departure, ids }
}

async function lineState(id) {
  const [row] = await soql(`SELECT Booking_Stage__c, Booking_Action_By__c, Booking_Assignee__c FROM sugati__Supplier_Booking__c WHERE Id = '${id}'`)
  return row
}

// --- Trip A: departs in 200 days, a line of every type, plus TBD / Own Arrangement / City Info.
const A = await makeTrip('TEST- Book-by verify', 200, [
  ['Accommodation', 'Accommodation', REAL_SUPPLIER],
  ['CarHire', 'Car_Hire', REAL_SUPPLIER],
  ['IntFlight', 'Int_Flight', REAL_SUPPLIER],
  ['DomFlights', 'Dom_Flights', REAL_SUPPLIER],
  ['Rail', 'Rail', REAL_SUPPLIER],
  ['Dinner', 'Dinner_Reservation', REAL_SUPPLIER],
  ['Lunch', 'Lunch_Reservation', REAL_SUPPLIER],
  ['PrivateRoad', 'Private_Road_Transfer', REAL_SUPPLIER],
  ['Transfer', 'Transfer', REAL_SUPPLIER],
  ['SpeedBoat', 'Private_Speed_Boat_Transfer', REAL_SUPPLIER],
  ['TransferExcursion', 'Private_Transfer_with_Excursion', REAL_SUPPLIER],
  ['Excursion', 'Excursion', REAL_SUPPLIER],
  ['Tour', 'Tour', REAL_SUPPLIER],
  ['Ferry', 'Ferry', REAL_SUPPLIER],
  ['TbdSupplier', 'Excursion', TBD_SUPPLIER],
  ['OwnArrangement', 'Own_arrangement', null],
  ['CityInfo', 'City_Info', null],
])
// --- Trip B: departs in 60 days (inside the car-service 120-day rule).
const B = await makeTrip('TEST- Book-by verify (departs soon)', 60, [
  ['PrivateRoad', 'Private_Road_Transfer', REAL_SUPPLIER],
  ['Dinner', 'Dinner_Reservation', REAL_SUPPLIER],
])
console.log(`Trips: A ${A.tripId} (departs ${A.departure}), B ${B.tripId} (departs ${B.departure}); today ${today}`)

// Sign both: the trip save must succeed even with the TBD line on it.
await update('Opportunity', A.tripId, { StageName: 'Contract Signed' })
await update('Opportunity', B.tripId, { StageName: 'Contract Signed' })
const [signedA] = await soql(`SELECT StageName, sugati__O_Booking_Date__c FROM Opportunity WHERE Id = '${A.tripId}'`)
check('Trip A saved at Contract Signed (with a TBD line on it)', signedA.StageName, 'Contract Signed')
check('Trip A Booking Date stamped today (S)', signedA.sugati__O_Booking_Date__c, today)

const S = today
const expectA = {
  Accommodation: S,
  CarHire: S,
  IntFlight: S,
  DomFlights: S,
  Rail: S,
  Dinner: plus(A.departure, -45),
  Lunch: plus(A.departure, -45),
  PrivateRoad: plus(S, 7),
  Transfer: plus(S, 7),
  SpeedBoat: plus(S, 7),
  TransferExcursion: plus(S, 7),
  Excursion: plus(S, 2),
  Tour: plus(S, 2),
  Ferry: plus(A.departure, -45),
}
const tripBookerA = (await lineState(A.ids.Accommodation)).Booking_Assignee__c
check('Trip A booker is one of the Italian team', bookers.has(tripBookerA), true)
for (const [key, due] of Object.entries(expectA)) {
  const row = await lineState(A.ids[key])
  check(`A ${key}: stage`, row.Booking_Stage__c, 'Book')
  check(`A ${key}: book by`, row.Booking_Action_By__c, due)
  check(`A ${key}: same trip booker`, row.Booking_Assignee__c, tripBookerA)
}
const tbd = await lineState(A.ids.TbdSupplier)
check('A TBD supplier: stays in Research', tbd.Booking_Stage__c, 'Research')
check('A TBD supplier: no booker', tbd.Booking_Assignee__c, null)
const own = await lineState(A.ids.OwnArrangement)
check('A Own Arrangement: Final Details', own.Booking_Stage__c, 'Final Details')
check('A Own Arrangement: no booker', own.Booking_Assignee__c, null)
const city = await lineState(A.ids.CityInfo)
check('A City Info: no stage', city.Booking_Stage__c, null)
check('A City Info: no booker', city.Booking_Assignee__c, null)

const tripBookerB = (await lineState(B.ids.PrivateRoad)).Booking_Assignee__c
check('Trip B booker is one of the Italian team', bookers.has(tripBookerB), true)
check('B car service departing within 120 days: book at signing', (await lineState(B.ids.PrivateRoad)).Booking_Action_By__c, S)
check('B restaurant: D - 45', (await lineState(B.ids.Dinner)).Booking_Action_By__c, plus(B.departure, -45))

// The validation rule now blocks a "... TBD" supplier from leaving Research by hand too.
let blocked = false
try {
  await update('sugati__Supplier_Booking__c', A.ids.TbdSupplier, { Booking_Stage__c: 'Book' })
} catch (error) {
  blocked = /real supplier/i.test(String(error))
}
check('Validation: a TBD supplier cannot be moved to Book by hand', blocked, true)

// A line added after signing: straight to Book, the trip's booker, its book-by date.
const laterId = await create('sugati__Supplier_Booking__c', {
  RecordTypeId: rts.Excursion,
  sugati__SB_Opportunity__c: A.tripId,
  sugati__SB_Where_to_go__c: ROME,
  sugati__SB_Supplier__c: REAL_SUPPLIER,
  sugati__SB_From_Date__c: A.departure,
  Booking_Note__c: 'verify-book-by added after signing',
})
// IWBBookingWork moves it in its own transaction (a queued job): wait for it.
let later = await lineState(laterId)
for (let i = 0; i < 20 && later.Booking_Stage__c !== 'Book'; i++) {
  await new Promise((r) => setTimeout(r, 1500))
  later = await lineState(laterId)
}
await new Promise((r) => setTimeout(r, 1500))
later = await lineState(laterId)
check('Added after signing: Book', later.Booking_Stage__c, 'Book')
check('Added after signing: the trip booker', later.Booking_Assignee__c, tripBookerA)
check('Added after signing: book by S + 2', later.Booking_Action_By__c, plus(S, 2))

// My Work lists a booker's lines by Booking_Assignee__c (lib/salesforce/bookings.ts).
const mine = await soql(
  `SELECT Id, Booking_Action_By__c FROM sugati__Supplier_Booking__c WHERE Booking_Assignee__c = '${tripBookerA}' AND sugati__SB_Opportunity__c = '${A.tripId}' AND Booking_Stage__c = 'Book'`,
)
check("Trip A's Book lines on its booker's My Work", mine.length, Object.keys(expectA).length + 1)

const failed = results.filter((pass) => !pass).length
console.log(`\n${results.length - failed}/${results.length} passed. Trips kept for inspection: ${A.tripId}, ${B.tripId}`)
process.exit(failed ? 1 : 0)
