import { Buffer } from 'node:buffer'

import { getSession } from '@/lib/auth/session'
import { photoProblem } from '@/lib/library-photo'
import { addLibraryPhoto, PhotoError } from '@/lib/salesforce/library-photo'

export const dynamic = 'force-dynamic'

const SF_ID = /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/

/**
 * Add a photo to a Build line's library place (lib/library-photo.ts), as the signed-in user.
 * A route rather than a server action: server actions cap request bodies at 1 MB.
 * Form fields: file, tripId. Answers JSON: { ok: true } or { ok: false, problem }.
 */
export async function POST(request: Request, { params }: { params: Promise<{ lineId: string }> }) {
  const { lineId } = await params
  if (!SF_ID.test(lineId)) return Response.json({ ok: false, problem: 'notFound' }, { status: 404 })
  const session = await getSession()
  if (!session.can.build) return Response.json({ ok: false, problem: 'forbidden' }, { status: 403 })

  let file: File | null = null
  let tripId = ''
  try {
    const form = await request.formData()
    const value = form.get('file')
    file = value instanceof File ? value : null
    tripId = String(form.get('tripId') ?? '')
  } catch {
    return Response.json({ ok: false, problem: 'empty' }, { status: 400 })
  }
  if (!SF_ID.test(tripId)) return Response.json({ ok: false, problem: 'notFound' }, { status: 404 })
  if (!file) return Response.json({ ok: false, problem: 'empty' }, { status: 400 })
  const problem = photoProblem(file)
  if (problem) return Response.json({ ok: false, problem }, { status: problem === 'tooBig' ? 413 : 400 })

  try {
    const base64 = Buffer.from(await file.arrayBuffer()).toString('base64')
    await addLibraryPhoto(session.sf, tripId, lineId, file.name, base64)
    return Response.json({ ok: true })
  } catch (error) {
    if (error instanceof PhotoError) return Response.json({ ok: false, problem: error.message }, { status: 400 })
    console.error('[library-photo] upload failed', error instanceof Error ? error.message : error)
    return Response.json({ ok: false, problem: 'failed' }, { status: 502 })
  }
}
