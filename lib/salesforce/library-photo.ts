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
): Promise<{ versionId: string }> {
  const [line] = await client.soql<{
    Id: string
    RecordType: { Name: string } | null
    sugati__SB_Supplier__c: string | null
    sugati__SB_Supplier__r: { Name: string } | null
    sugati__SB_What_to_do__c: string | null
    sugati__SB_What_to_do__r: { Name: string } | null
  }>(
    `SELECT Id, RecordType.Name, sugati__SB_Supplier__c, sugati__SB_Supplier__r.Name, sugati__SB_What_to_do__c, sugati__SB_What_to_do__r.Name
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
  if (!parent) throw new PhotoError('NO_LIBRARY_PLACE')

  const title = photoTitle(parent.name, fileName)
  const versionId = await client.create('ContentVersion', {
    Title: title,
    PathOnClient: safeFileName(fileName),
    VersionData: base64,
    FirstPublishLocationId: parent.id,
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
    sugati__SB_Image_Parent_Id__c: parent.id,
    sugati__S_SBI_Is_File__c: true,
    sugati__S_SBI_Filename__c: title,
    sugati__SBI_Order__c: Math.min(999, (last?.expr0 ?? 0) + 1),
  })
  return { versionId }
}
