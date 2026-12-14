import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'

import { clientEmails, transcriptText, verifyWebhook } from './fathom'

const secret = 'whsec_' + Buffer.from('a-test-signing-key-32-bytes-long!').toString('base64')
const body = JSON.stringify({ recording_id: 1, title: 'Call' })
const id = 'msg_123'
const now = 1_800_000_000
const timestamp = String(now)
const good = createHmac('sha256', Buffer.from(secret.slice(6), 'base64')).update(`${id}.${timestamp}.${body}`).digest('base64')

describe('verifyWebhook', () => {
  it('accepts Fathom’s signature, also among several', async () => {
    expect(await verifyWebhook(secret, { id, timestamp, signature: `v1,${good}` }, body, now)).toBe(true)
    expect(await verifyWebhook(secret, { id, timestamp, signature: `v1,AAAA v1,${good}` }, body, now)).toBe(true)
  })
  it('refuses a changed body, a wrong secret, an old timestamp or missing headers', async () => {
    expect(await verifyWebhook(secret, { id, timestamp, signature: `v1,${good}` }, body + ' ', now)).toBe(false)
    expect(await verifyWebhook('whsec_' + Buffer.from('other').toString('base64'), { id, timestamp, signature: `v1,${good}` }, body, now)).toBe(false)
    expect(await verifyWebhook(secret, { id, timestamp, signature: `v1,${good}` }, body, now + 301)).toBe(false)
    expect(await verifyWebhook(secret, { id: null, timestamp, signature: `v1,${good}` }, body, now)).toBe(false)
    expect(await verifyWebhook('', { id, timestamp, signature: `v1,${good}` }, body, now)).toBe(false)
  })
})

describe('meeting helpers', () => {
  it('finds the client by email outside the company', () => {
    expect(
      clientEmails(
        {
          calendar_invitees: [
            { name: 'Bella', email: 'Bella@ItalyWithBella.com', is_external: false },
            { name: 'Ann', email: 'Ann@example.com', is_external: true },
            { name: 'Ann', email: 'ann@example.com', is_external: true },
            { name: 'Room', email: null, is_external: false },
          ],
        },
        'italywithbella.com',
      ),
    ).toEqual(['ann@example.com'])
  })
  it('writes the transcript as speaker lines', () => {
    expect(
      transcriptText([
        { speaker: { display_name: 'Derek' }, text: 'Where to?', timestamp: '00:00:01' },
        { speaker: null, text: ' Rome, then Florence. ' },
        { speaker: { display_name: 'Ann' }, text: '' },
      ]),
    ).toBe('Derek: Where to?\nSpeaker: Rome, then Florence.')
  })
})
