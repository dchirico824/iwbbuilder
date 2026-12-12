import { NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'

import { claimDelivery } from '@/lib/call-queue'
import { draftFromTranscript } from '@/lib/draft-transcript'
import { getEnv } from '@/lib/env'
import { fetchTranscript, verifyWebhook, type FathomMeeting } from '@/lib/fathom'
import { processFathomCall } from '@/lib/fathom-draft'
import { createClient } from '@/lib/salesforce/client'

export const dynamic = 'force-dynamic'

/**
 * Fathom "new meeting content ready" webhook → draft the client's trip (lib/fathom-draft.ts).
 *
 * Open to the internet (middleware.ts lets it through), so nothing happens unless the Fathom
 * signature checks out. The work runs before the reply: Fathom resends on a timeout, and the
 * delivery id makes a resend a no-op.
 */
export async function POST(request: Request) {
  const env = getEnv()
  const body = await request.text()
  const ok = await verifyWebhook(
    env.FATHOM_WEBHOOK_SECRET,
    {
      id: request.headers.get('webhook-id'),
      timestamp: request.headers.get('webhook-timestamp'),
      signature: request.headers.get('webhook-signature'),
    },
    body,
  )
  if (!ok) return NextResponse.json({ error: 'bad signature' }, { status: 401 })

  const deliveryId = request.headers.get('webhook-id')!
  if (!(await claimDelivery(env.SF_TOKENS, deliveryId))) return NextResponse.json({ status: 'duplicate' })

  let meeting: FathomMeeting
  try {
    meeting = JSON.parse(body) as FathomMeeting
  } catch {
    return NextResponse.json({ error: 'not JSON' }, { status: 400 })
  }

  try {
    const outcome = await processFathomCall(meeting, {
      companyDomain: env.ALLOWED_EMAIL_DOMAIN,
      kv: env.SF_TOKENS,
      sfFor: (username) => createClient(username),
      draft: draftFromTranscript,
      fetchTranscript: env.FATHOM_API_KEY ? (id) => fetchTranscript(env.FATHOM_API_KEY, id) : undefined,
    })
    console.log('fathom call', meeting.recording_id, JSON.stringify(outcome))
    if (outcome.status === 'built') revalidatePath(`/trips/${outcome.tripId}`, 'layout')
    return NextResponse.json(outcome)
  } catch (error) {
    // Logged for Workers Logs; Fathom gets a 2xx so it does not resend a call that will fail the same way.
    console.error('fathom call failed', meeting.recording_id, error)
    return NextResponse.json({ status: 'failed' })
  }
}
