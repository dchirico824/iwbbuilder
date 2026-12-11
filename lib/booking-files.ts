/**
 * Documents on a Supplier Booking (supplier confirmations, tickets, vouchers): which files the
 * app accepts and how it serves them back. Pure, so it is tested without Salesforce.
 *
 * Files are Salesforce Files (ContentVersion, FirstPublishLocationId = the booking), so they
 * also show in Salesforce on the booking's Files related list.
 */

/** Uploads are refused above this. The whole file passes through the Worker in memory. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024

/** File extension → content type, for the uploads the booking team need. */
export const ACCEPTED: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  heic: 'image/heic',
}

/** For the file picker's `accept`. */
export const ACCEPT_ATTRIBUTE = Object.keys(ACCEPTED).map((ext) => `.${ext}`).join(',')

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : ''
}

export type UploadProblem = 'empty' | 'tooBig' | 'type'

export function uploadProblem(file: { name: string; size: number }): UploadProblem | null {
  if (file.size <= 0) return 'empty'
  if (file.size > MAX_FILE_BYTES) return 'tooBig'
  if (!ACCEPTED[extensionOf(file.name)]) return 'type'
  return null
}

/** A file name safe for a Content-Disposition header and as a Salesforce title. */
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? ''
  const cleaned = base.replace(/[\u0000-\u001f"<>|]/g, '').trim()
  return (cleaned || 'file').slice(0, 255)
}

/** The title Salesforce shows: the file name without its extension. */
export function titleOf(name: string): string {
  const safe = safeFileName(name)
  const dot = safe.lastIndexOf('.')
  return dot > 0 ? safe.slice(0, dot) : safe
}

/**
 * How to send a stored file back: PDFs and images open in the browser, anything else (a file
 * someone added in Salesforce) downloads, so the app never serves HTML or SVG from its origin.
 */
export function servedAs(fileExtension: string | null): { contentType: string; inline: boolean } {
  const ext = (fileExtension ?? '').toLowerCase()
  const type = ACCEPTED[ext]
  return type && ext !== 'heic' ? { contentType: type, inline: true } : { contentType: 'application/octet-stream', inline: false }
}

/** Content-Disposition with an ASCII fallback and the UTF-8 name (RFC 6266). */
export function contentDisposition(fileName: string, inline: boolean): string {
  const safe = safeFileName(fileName)
  const ascii = safe.replace(/[^\x20-\x7e]/g, '_').replace(/[\\"]/g, '_')
  return `${inline ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(safe)}`
}

/** 1536 → "1.5 KB". */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
