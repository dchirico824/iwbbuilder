/**
 * Start a trip from scratch: find or create the client, create the trip as the web form's
 * trips look (FIT Booking, "{client} - Italy", Close Date 90 days out), and add the client as
 * the lead traveller so the Travelers tab and traveller flags work from day one.
 *
 * Checked Dec 10 2026 (TEST- trip 006P100000gI6q1IAC): on insert Salesforce sets the deposit
 * (IWB_Default_Deposit_Amount, 500) and works out Pax from Adult/Child; no email, task, client
 * group or background job is created. Sugati's Account/Contact triggers are before-insert only.
 *
 * Stage: Presentation Scheduled, where website trips start (Peter, Dec 10 2026; IWB_WebsiteInquiry and
 * the Calendly flow use it too). Nothing fires on that stage by itself: the flows that name it are
 * buttons or the website/Calendly path.
 */

import { soqlString, type SalesforceClient } from './client'
import { citiesValue, closeDateFor, type NewTripInput } from '../new-trip'

export interface ClientMatch {
  contactId: string
  name: string
  email: string | null
  accountName: string | null
}

/** Clients by name or email, for the New trip form. */
export async function searchClients(client: SalesforceClient, text: string): Promise<ClientMatch[]> {
  const q = text.trim()
  if (q.length < 2) return []
  const like = soqlString(`%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`)
  const rows = await client.soql<Record<string, unknown>>(
    `SELECT Id, Name, Email, Account.Name FROM Contact
     WHERE Name LIKE ${like} OR Email LIKE ${like}
     ORDER BY LastModifiedDate DESC LIMIT 10`,
  )
  return rows.map((row) => ({
    contactId: row.Id as string,
    name: row.Name as string,
    email: (row.Email as string) ?? null,
    accountName: ((row.Account as { Name?: string } | null)?.Name as string) ?? null,
  }))
}

/** People who can own a trip: active users who own one already, plus the signed-in user. */
export async function listTripOwners(
  client: SalesforceClient,
  me: { id: string; name: string },
): Promise<Array<{ id: string; name: string }>> {
  // (A semi-join cannot sit inside an OR, so the signed-in user is added here.)
  const rows = await client.soql<{ Id: string; Name: string }>(
    `SELECT Id, Name FROM User
     WHERE IsActive = true AND Id IN (SELECT OwnerId FROM Opportunity WHERE CreatedDate = LAST_N_DAYS:365)
     ORDER BY Name`,
  )
  const owners = rows.map((row) => ({ id: row.Id, name: row.Name }))
  return owners.some((o) => o.id === me.id) ? owners : [me, ...owners]
}

export async function createTrip(client: SalesforceClient, input: NewTripInput, today: Date = new Date()): Promise<string> {
  // 1. The client: existing Contact, or a new Account + Contact (no person accounts here).
  let contactId = input.contactId
  let accountId: string | null = null
  let first = ''
  let last = ''
  if (contactId) {
    const [contact] = await client.soql<{ AccountId: string | null; FirstName: string | null; LastName: string | null }>(
      `SELECT AccountId, FirstName, LastName FROM Contact WHERE Id = ${soqlString(contactId)}`,
    )
    if (!contact) throw new Error('Client not found')
    accountId = contact.AccountId
    first = contact.FirstName ?? ''
    last = contact.LastName ?? ''
  } else if (input.newClient) {
    first = input.newClient.firstName.trim()
    last = input.newClient.lastName.trim()
    accountId = await client.create('Account', { Name: [first, last].filter(Boolean).join(' ') })
    contactId = await client.create('Contact', {
      FirstName: first || null,
      LastName: last,
      Email: input.newClient.email.trim() || null,
      Phone: input.newClient.phone.trim() || null,
      AccountId: accountId,
    })
  }

  // 2. The trip, like the web form's.
  const [recordType] = await client.soql<{ Id: string }>(
    `SELECT Id FROM RecordType WHERE SobjectType = 'Opportunity' AND DeveloperName = 'FIT_Booking' AND IsActive = true LIMIT 1`,
  )
  const tripId = await client.create('Opportunity', {
    Name: input.name.trim(),
    RecordTypeId: recordType?.Id,
    StageName: 'Presentation Scheduled',
    CloseDate: closeDateFor(today),
    AccountId: accountId,
    OwnerId: input.ownerId,
    sugati__O_Booking_Contact__c: contactId,
    sugati__O_Departure_Date__c: input.departureDate || null,
    sugati__O_Return_Date__c: input.returnDate || null,
    sugati__Adult_Old__c: input.adults,
    sugati__O_Child_Old__c: input.children || null,
    O_Cities_Requested__c: citiesValue(input.cities),
  })

  // 3. The client as lead traveller.
  await client.create('sugati__Group_Member__c', {
    sugati__GM_Opportunity__c: tripId,
    sugati__GM_Contact__c: contactId,
    sugati__GM_Lead_Passenger__c: true,
    sugati__GM_First_Name__c: first || null,
    sugati__GM_Last_Name__c: last || null,
  })
  return tripId
}