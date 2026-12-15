/**
 * The booking conversation in Salesforce: Chatter text posts on the Supplier Booking
 * (lib/booking-chat.ts). Read and written as the signed-in user, so each post shows its author.
 */

import { chatterText, type ChatMessage } from '../booking-chat'
import { soqlString, type SalesforceClient } from './client'

/** The booking's posts, oldest first (the drawer reads like a chat). */
export async function listChat(client: SalesforceClient, bookingId: string): Promise<ChatMessage[]> {
  const rows = await client.soql<Record<string, unknown>>(
    `SELECT Id, Body, CreatedDate, CreatedById, CreatedBy.Name FROM FeedItem
     WHERE ParentId = ${soqlString(bookingId)} AND Type = 'TextPost'
     ORDER BY CreatedDate DESC LIMIT 100`,
  )
  return rows
    .map((row) => ({
      id: row.Id as string,
      authorId: row.CreatedById as string,
      authorName: ((row.CreatedBy as { Name?: string } | null)?.Name as string) ?? '',
      createdAt: row.CreatedDate as string,
      text: chatterText(row.Body as string | null),
    }))
    .filter((message) => message.text)
    .reverse()
}

/** Post a message on the booking's feed. Chatter posts hold 10,000 characters. */
export async function postChat(client: SalesforceClient, bookingId: string, text: string): Promise<void> {
  const body = text.trim()
  if (!body) throw new RangeError('empty')
  if (body.length > 10000) throw new RangeError('too long')
  await client.create('FeedItem', { ParentId: bookingId, Body: body, Type: 'TextPost' })
}

/** What the Slack ping needs about the booking and the two people on it. */
export interface ChatContext {
  assigneeId: string | null
  tripOwnerId: string | null
  client: string | null
  line: string
  serviceDate: string | null
  emails: Map<string, string>
  names: Map<string, string>
}

export async function chatContext(client: SalesforceClient, bookingId: string, posterId: string): Promise<ChatContext | null> {
  const [row] = await client.soql<Record<string, unknown>>(
    `SELECT Name, sugati__SB_Itinerary_Title__c, sugati__SB_From_Date__c, Booking_Assignee__c,
       sugati__SB_Opportunity__r.OwnerId, sugati__SB_Opportunity__r.Account.Name
     FROM sugati__Supplier_Booking__c WHERE Id = ${soqlString(bookingId)}`,
  )
  if (!row) return null
  const trip = row.sugati__SB_Opportunity__r as { OwnerId?: string; Account?: { Name?: string } | null } | null
  const assigneeId = (row.Booking_Assignee__c as string) ?? null
  const tripOwnerId = trip?.OwnerId ?? null
  const ids = [...new Set([assigneeId, tripOwnerId, posterId].filter((id): id is string => Boolean(id)))]
  const users = await client.soql<{ Id: string; Email: string | null; Name: string | null }>(
    `SELECT Id, Email, Name FROM User WHERE Id IN (${ids.map(soqlString).join(',')})`,
  )
  const key = (id: string) => id.slice(0, 15)
  return {
    assigneeId,
    tripOwnerId,
    client: trip?.Account?.Name ?? null,
    line: (row.sugati__SB_Itinerary_Title__c as string) || (row.Name as string),
    serviceDate: (row.sugati__SB_From_Date__c as string) ?? null,
    emails: new Map(users.filter((u) => u.Email).map((u) => [key(u.Id), u.Email!])),
    names: new Map(users.filter((u) => u.Name).map((u) => [key(u.Id), u.Name!])),
  }
}
