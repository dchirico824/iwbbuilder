/**
 * "Add photo" (Peter's Dec 11 review: "can we upload new photos into items while building?").
 * Pure parts, tested without Salesforce; the Salesforce side is lib/salesforce/library-photo.ts.
 *
 * How Sugati keeps library photos (checked in the org, Dec 11 2026): a photo is a Salesforce File
 * on the library record (a hotel's Supplier, a place's or tour's What to do), with a public
 * ContentDistribution named "Itinerary Image <ContentDocumentId>" for the digital itinerary. Each
 * trip line gets its own copies as Supplier Booking Images (sugati__SupplierBookingImage__c,
 * Image Parent Id = the library record), and Build and Journey show those.
 */

import { extensionOf, MAX_FILE_BYTES, titleOf } from './booking-files'
import { kindOf } from './day-view'

/** Photo types a browser and the itinerary can show (no HEIC, no PDF). */
export const PHOTO_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
}

export const PHOTO_ACCEPT = Object.keys(PHOTO_TYPES).map((ext) => `.${ext}`).join(',')

export type PhotoProblem = 'empty' | 'tooBig' | 'type'

export function photoProblem(file: { name: string; size: number }): PhotoProblem | null {
  if (file.size <= 0) return 'empty'
  if (file.size > MAX_FILE_BYTES) return 'tooBig'
  if (!PHOTO_TYPES[extensionOf(file.name)]) return 'type'
  return null
}

export interface PhotoLine {
  recordTypeName: string
  supplierId: string | null
  supplierName: string | null
  activityId: string | null
  activityName: string | null
}

/**
 * The library record a line's photo belongs to: a stay's hotel (Supplier), otherwise the place or
 * tour (What to do), else the supplier. None for a TBD placeholder or a line with no place.
 */
export function photoParent(line: PhotoLine): { id: string; name: string } | null {
  const tbd = (name: string | null) => /\bTBD\b/i.test(name ?? '')
  const supplier = line.supplierId && !tbd(line.supplierName) ? { id: line.supplierId, name: line.supplierName ?? '' } : null
  if (kindOf(line.recordTypeName) === 'stay') return supplier
  if (line.activityId && !tbd(line.activityName)) return { id: line.activityId, name: line.activityName ?? '' }
  return supplier
}

/** The File's title, as IWB's library names them: "<place> - <file name>". */
export function photoTitle(placeName: string, fileName: string): string {
  const own = titleOf(fileName)
  return (placeName.trim() ? `${placeName.trim()} - ${own}` : own).slice(0, 255)
}

/** Sugati's name for a library photo's public link. */
export const distributionName = (documentId: string) => `Itinerary Image ${documentId}`
