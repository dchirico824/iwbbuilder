/**
 * Slack direct messages from the IWB Slack app (Peter, Dec 15 2026: "Small IWB Slack app").
 * The bot token is the Worker secret SLACK_BOT_TOKEN, with scopes chat:write, users:read and
 * users:read.email. People are found by their Salesforce email, so nobody links accounts.
 * Without a token, nothing is sent (the conversation still saves in Salesforce).
 */

export type SlackResult = 'sent' | 'noToken' | 'noUser' | 'failed'

async function slack(token: string, method: string, body: Record<string, string>): Promise<Record<string, unknown>> {
  const response = await fetch(`https://slack.com/api/${method}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body),
  })
  return (await response.json()) as Record<string, unknown>
}

export async function slackDirectMessage(token: string, email: string, text: string): Promise<SlackResult> {
  if (!token) return 'noToken'
  try {
    const found = await slack(token, 'users.lookupByEmail', { email })
    const userId = (found.user as { id?: string } | undefined)?.id
    if (!found.ok || !userId) return 'noUser'
    // A bot posting to a user id lands in that person's DM with the app.
    const sent = await slack(token, 'chat.postMessage', { channel: userId, text, unfurl_links: 'false' })
    if (!sent.ok) {
      console.error('[slack] postMessage failed', sent.error)
      return 'failed'
    }
    return 'sent'
  } catch (error) {
    console.error('[slack] request failed', error instanceof Error ? error.message : error)
    return 'failed'
  }
}
