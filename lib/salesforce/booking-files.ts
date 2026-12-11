/**
 * Salesforce Files on a Supplier Booking, read and written as the signed-in user (so their
 * sharing applies). See lib/booking-files.ts for what is accepted and how it is served.
 */

import { soqlString, type SalesforceClient } from './client'
import { safeFileName, titleOf } from '../booking-files'

export interface BookingFile {
  /** ContentDocument Id (069…): what is deleted. */
  documentId: string
  /** Latest ContentVersion Id (068…): what is downloaded. */
  versionId: string
  title: string
  extension: string | null
  size: number
  createdById: string
  createdByName: string | null
  createdDate: string
  /** Uploaded by the signed-in user: they may remove it. Set by the caller. */
  mine?: boolean
}

/** Same Salesforce user, comparing 15- and 18-character Ids alike. */
export function sameUser(a: string, b: string): boolean {
  return a.slice(0, 15) === b.slice(0, 15)
}

const BOOKING_ID = /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/

export async function listBookingFiles(client: SalesforceClient, bookingId: string): Promise<BookingFile[]> {
  if (!BOOKING_ID.test(bookingId)) return []
  const rows = await client.soql<{
    ContentDocumentId: string
    ContentDocument: {
      Title: string
      FileExtension: string | null
      ContentSize: number
      LatestPublishedVersionId: string
      CreatedById: string
      CreatedBy: { Name: string } | null
      CreatedDate: string
    }
  }>(
    `SELECT ContentDocumentId, ContentDocument.Title, ContentDocument.FileExtension, ContentDocument.ContentSize,
            ContentDocument.LatestPublishedVersionId, ContentDocument.CreatedById, ContentDocument.CreatedBy.Name,
            ContentDocument.CreatedDate
     FROM ContentDocumentLink
     WHERE LinkedEntityId = ${soqlString(bookingId)}
     ORDER BY ContentDocument.CreatedDate DESC`,
  )
  return rows.map((row) => ({
    documentId: row.ContentDocumentId,
    versionId: row.ContentDocument.LatestPublishedVersionId,
    title: row.ContentDocument.Title,
    extension: row.ContentDocument.FileExtension,
    size: row.ContentDocument.ContentSize,
    createdById: row.ContentDocument.CreatedById,
    createdByName: row.ContentDocument.CreatedBy?.Name ?? null,
    createdDate: row.ContentDocument.CreatedDate,
  }))
}

/** Upload one file to the booking. `base64` is the file's bytes. Returns the ContentVersion Id. */
export async function uploadBookingFile(client: SalesforceClient, bookingId: string, fileName: string, base64: string): Promise<string> {
  return client.create('ContentVersion', {
    Title: titleOf(fileName),
    PathOnClient: safeFileName(fileName),
    VersionData: base64,
    FirstPublishLocationId: bookingId,
  })
}

/** A version on this booking (the download route checks this before streaming). */
export async function fileOnBooking(
  client: SalesforceClient,
  bookingId: string,
  versionId: string,
): Promise<{ title: string; extension: string | null } | null> {
  const [version] = await client.soql<{ ContentDocumentId: string; Title: string; FileExtension: string | null }>(
    `SELECT ContentDocumentId, Title, FileExtension FROM ContentVersion WHERE Id = ${soqlString(versionId)}`,
  )
  if (!version) return null
  const [link] = await client.soql<{ Id: string }>(
    `SELECT Id FROM ContentDocumentLink
     WHERE ContentDocumentId = ${soqlString(version.ContentDocumentId)} AND LinkedEntityId = ${soqlString(bookingId)} LIMIT 1`,
  )
  return link ? { title: version.Title, extension: version.FileExtension } : null
}

/**
 * Remove a file the user uploaded themselves (the whole document goes to the recycle bin).
 * Throws if it is not on this booking or someone else uploaded it.
 */
export async function removeBookingFile(client: SalesforceClient, bookingId: string, documentId: string, userId: string): Promise<void> {
  const files = await listBookingFiles(client, bookingId)
  const file = files.find((f) => f.documentId === documentId)
  if (!file) throw new Error('not on this booking')
  if (!sameUser(file.createdById, userId)) throw new Error('not yours')
  await client.deleteMany([documentId])
}
