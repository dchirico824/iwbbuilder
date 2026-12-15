/**
 * Fathom (call recorder) webhooks and API: https://developers.fathom.ai
 *
 * A "new meeting content ready" webhook POSTs the meeting (with its transcript when the webhook
 * has "include transcript" on). It is signed the Standard Webhooks way: HMAC-SHA256 over
 * `${webhook-id}.${webhook-timestamp}.${raw body}`, keyed with the base64 part of the
 * `whsec_…` secret, sent as space-separated `v1,<base64>` in `webhook-signature`.
 */

export interface FathomInvitee {
  name: string | null
  email: string | null
  email_domain?: string | null
  is_external: boolean
}

export interface FathomTranscriptItem {
  speaker?: { display_name?: string | null; matched_calendar_invitee_email?: string | null } | null
  text?: string | null
  timestamp?: string | null
}

export interface FathomMeeting {
  recording_id?: number
  title?: string | null
  meeting_title?: string | null
  url?: string | null
  share_url?: string | null
  created_at?: string | null
  recording_start_time?: string | null
  scheduled_start_time?: string | null
  recorded_by?: { name?: string | null; email?: string | null } | null
  calendar_invitees?: FathomInvitee[] | null
  transcript?: FathomTranscriptItem[] | null
  default_summary?: { markdown_formatted?: string | null } | null
}

export const SIGNATURE_TOLERANCE_SECONDS = 300

function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value)
  const bytes = new Uint8Array(new ArrayBuffer(binary.length))
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function bytesToBase64(bytes: ArrayBuffer): string {
  let binary = ''
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export async function signWebhook(secret: string, id: string, timestamp: string, body: string): Promise<string> {
  const keyBytes = base64ToBytes(secret.startsWith('whsec_') ? secret.slice('whsec_'.length) : secret)
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return bytesToBase64(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${timestamp}.${body}`)))
}

/** True when the headers carry a valid, recent signature of this exact body. */
export async function verifyWebhook(
  secret: string,
  headers: { id: string | null; timestamp: string | null; signature: string | null },
  body: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  if (!secret || !headers.id || !headers.timestamp || !headers.signature) return false
  const sent = Number(headers.timestamp)
  if (!Number.isFinite(sent) || Math.abs(nowSeconds - sent) > SIGNATURE_TOLERANCE_SECONDS) return false
  let expected: string
  try {
    expected = await signWebhook(secret, headers.id, headers.timestamp, body)
  } catch {
    return false
  }
  return headers.signature
    .split(' ')
    .map((part) => part.slice(part.indexOf(',') + 1))
    .some((candidate) => constantTimeEqual(candidate, expected))
}

/** "Speaker: text" lines, the form the AI reads best. */
export function transcriptText(items: readonly FathomTranscriptItem[] | null | undefined): string {
  return (items ?? [])
    .filter((item) => item.text?.trim())
    .map((item) => `${item.speaker?.display_name?.trim() || 'Speaker'}: ${item.text!.trim()}`)
    .join('\n')
}

/** The client's emails: invitees outside the company's domain. */
export function clientEmails(meeting: FathomMeeting, companyDomain: string): string[] {
  const domain = companyDomain.toLowerCase()
  const emails = (meeting.calendar_invitees ?? [])
    .map((invitee) => invitee.email?.trim().toLowerCase() ?? '')
    .filter((email) => email.includes('@') && !email.endsWith(`@${domain}`))
  return [...new Set(emails)]
}

export function meetingTitle(meeting: FathomMeeting): string {
  return meeting.meeting_title?.trim() || meeting.title?.trim() || 'Fathom call'
}

export function meetingDate(meeting: FathomMeeting): string | null {
  const when = meeting.recording_start_time ?? meeting.scheduled_start_time ?? meeting.created_at
  return when ? when.slice(0, 10) : null
}

/** GET /recordings/{id}/transcript, for a webhook sent without the transcript. */
export async function fetchTranscript(apiKey: string, recordingId: number, fetchImpl: typeof fetch = fetch): Promise<FathomTranscriptItem[]> {
  const response = await fetchImpl(`https://api.fathom.ai/external/v1/recordings/${recordingId}/transcript`, {
    headers: { 'X-Api-Key': apiKey },
  })
  if (!response.ok) throw new Error(`Fathom transcript ${recordingId}: HTTP ${response.status}`)
  const body = (await response.json()) as { transcript?: FathomTranscriptItem[] }
  return body.transcript ?? []
}

/**
 * Recent client calls straight from Fathom's API (GET /meetings), so calls show even when the
 * webhook has not delivered them. Only what the API key's owner can see: their calls and calls
 * shared with them. Newest first; at most `pages` pages.
 */
export async function listRecentMeetings(
  apiKey: string,
  options: { createdAfter: string; pages?: number },
  fetchImpl: typeof fetch = fetch,
): Promise<FathomMeeting[]> {
  const meetings: FathomMeeting[] = []
  let cursor: string | null = null
  for (let page = 0; page < (options.pages ?? 3); page++) {
    const params = new URLSearchParams({ created_after: options.createdAfter, calendar_invitees_domains_type: 'one_or_more_external' })
    if (cursor) params.set('cursor', cursor)
    const response = await fetchImpl(`https://api.fathom.ai/external/v1/meetings?${params}`, { headers: { 'X-Api-Key': apiKey } })
    if (!response.ok) throw new Error(`Fathom meetings: HTTP ${response.status}`)
    const body = (await response.json()) as { items?: FathomMeeting[]; next_cursor?: string | null }
    meetings.push(...(body.items ?? []))
    cursor = body.next_cursor ?? null
    if (!cursor) break
  }
  return meetings
}
