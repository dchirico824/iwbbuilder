/**
 * Add a photo to a line's library place (lib/library-photo.ts), as the signed-in user: the File on
 * the library record, its public link for the itinerary, and a Supplier Booking Image so this
 * trip's line shows it at once.
 */

import { distributionName, photoParent, photoTitle } from '../library-photo'
import { soqlString, type SalesforceClient } from './client'
import { safeFileName } from '../booking-files'

export class PhotoError extends Error {}

export async function addLibraryPhoto(
  client: SalesforceClient,
  tripId: string,
  lineId: string,
  fileName: string,
  base64: string,
): Promise<{ versionId: string; onLine: boolean }> {
  const [line] = await client.soql<{
    Id: string
    RecordType: { Name: string } | null
    sugati__SB_Supplier__c: string | null
    sugati__SB_Supplier__r: { Name: string } | null
    sugati__SB_What_to_do__c: string | null
    sugati__SB_What_to_do__r: { Name: string } | null
    sugati__SB_Itinerary_Title__c: string | null
  }>(
    `SELECT Id, RecordType.Name, sugati__SB_Supplier__c, sugati__SB_Supplier__r.Name, sugati__SB_What_to_do__c, sugati__SB_What_to_do__r.Name, sugati__SB_Itinerary_Title__c
     FROM sugati__Supplier_Booking__c
     WHERE Id = ${soqlString(lineId)} AND sugati__SB_Opportunity__c = ${soqlString(tripId)}`,
  )
  if (!line) throw new PhotoError('NOT_ON_TRIP')
  const parent = photoParent({
    recordTypeName: line.RecordType?.Name ?? '',
    supplierId: line.sugati__SB_Supplier__c,
    supplierName: line.sugati__SB_Supplier__r?.Name ?? null,
    activityId: line.sugati__SB_What_to_do__c,
    activityName: line.sugati__SB_What_to_do__r?.Name ?? null,
  })
  // No library place yet (Hotel – TBD, a new or City Info line; Derek, Dec 18 2026): the photo
  // goes on the line itself, and moves to the library item when the line gets one (adoptLinePhotos).
  const home = parent ?? { id: line.Id, name: line.sugati__SB_Itinerary_Title__c ?? '' }

  const title = photoTitle(home.name, fileName)
  const versionId = await client.create('ContentVersion', {
    Title: title,
    PathOnClient: safeFileName(fileName),
    VersionData: base64,
    FirstPublishLocationId: home.id,
  })
  const [version] = await client.soql<{ ContentDocumentId: string }>(
    `SELECT ContentDocumentId FROM ContentVersion WHERE Id = ${soqlString(versionId)}`,
  )
  // The public link Journey loads the photo from (same settings as the library's own photos).
  await client.create('ContentDistribution', {
    Name: distributionName(version.ContentDocumentId),
    ContentVersionId: versionId,
    PreferencesAllowViewInBrowser: true,
    PreferencesAllowOriginalDownload: true,
    PreferencesLinkLatestVersion: true,
    PreferencesNotifyOnVisit: false,
    PreferencesPasswordRequired: false,
  })
  const [last] = await client.soql<{ expr0: number | null }>(
    `SELECT MAX(sugati__SBI_Order__c) FROM sugati__SupplierBookingImage__c WHERE sugati__SBI_Supplier_Booking__c = ${soqlString(lineId)}`,
  )
  await client.create('sugati__SupplierBookingImage__c', {
    sugati__SBI_Supplier_Booking__c: lineId,
    sugati__SBI_Attachement_Id__c: versionId,
    sugati__SB_Image_Parent_Id__c: home.id,
    sugati__S_SBI_Is_File__c: true,
    sugati__S_SBI_Filename__c: title,
    sugati__SBI_Order__c: Math.min(999, (last?.expr0 ?? 0) + 1),
  })
  return { versionId, onLine: !parent }
}

/**
 * A line's own photos (added before it had a library place) move to the library item it now has,
 * so the next trip with that place gets them too: the File is shared with the library record and
 * the line's image points at it. Photos already on a library record are left alone.
 */
export async function adoptLinePhotos(client: SalesforceClient, lineId: string, libraryId: string): Promise<number> {
  const own = await client.soql<{ Id: string; sugati__SBI_Attachement_Id__c: string | null }>(
    `SELECT Id, sugati__SBI_Attachement_Id__c FROM sugati__SupplierBookingImage__c
     WHERE sugati__SBI_Supplier_Booking__c = ${soqlString(lineId)} AND sugati__SB_Image_Parent_Id__c = ${soqlString(lineId)}`,
  )
  if (own.length === 0) return 0
  const versionIds = own.map((image) => image.sugati__SBI_Attachement_Id__c).filter((id): id is string => Boolean(id))
  const versions = versionIds.length
    ? await client.soql<{ Id: string; ContentDocumentId: string }>(`SELECT Id, ContentDocumentId FROM ContentVersion WHERE Id IN (${versionIds.map(soqlString).join(',')})`)
    : []
  for (const version of versions) {
    await client
      .create('ContentDocumentLink', { ContentDocumentId: version.ContentDocumentId, LinkedEntityId: libraryId, ShareType: 'V' })
      .catch(() => undefined) // already shared with it
  }
  for (const image of own) await client.update('sugati__SupplierBookingImage__c', image.Id, { sugati__SB_Image_Parent_Id__c: libraryId })
  return own.length
}
