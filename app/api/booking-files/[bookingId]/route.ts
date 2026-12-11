import { Buffer } from 'node:buffer'

import { getSession } from '@/lib/auth/session'
import { uploadProblem } from '@/lib/booking-files'
import { uploadBookingFile } from '@/lib/salesforce/booking-files'

export const dynamic = 'force-dynamic'

const BOOKING_ID = /^a[a-zA-Z0-9]{14}(?:[a-zA-Z0-9]{3})?$/

/**
 * Upload a document to a Supplier Booking as a Salesforce File, as the signed-in user.
 * A route rather than a server action: server actions cap request bodies at 1 MB.
 * Answers JSON: { ok: true, versionId } or { ok: false, problem }.
 */
export async function POST(request: Request, { params }: { params: Promise<{ bookingId: string }> }) {
  const { bookingId } = await params
  if (!BOOKING_ID.test(bookingId)) return Response.json({ ok: false, problem: 'notFound' }, { status: 404 })
  const session = await getSession()

  let file: File | null = null
  try {
    const value = (await request.formData()).get('file')
    file = value instanceof File ? value : null
  } catch {
    return Response.json({ ok: false, problem: 'empty' }, { status: 400 })
  }
  if (!file) return Response.json({ ok: false, problem: 'empty' }, { status: 400 })
  const problem = uploadProblem(file)
  if (problem) return Response.json({ ok: false, problem }, { status: problem === 'tooBig' ? 413 : 400 })

  try {
    const base64 = Buffer.from(await file.arrayBuffer()).toString('base64')
    const versionId = await uploadBookingFile(session.sf, bookingId, file.name, base64)
    return Response.json({ ok: true, versionId })
  } catch (error) {
    console.error('[booking-files] upload failed', error instanceof Error ? error.message : error)
    return Response.json({ ok: false, problem: 'failed' }, { status: 502 })
  }
}
