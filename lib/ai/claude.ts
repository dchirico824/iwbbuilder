/**
 * One structured-output call to the Claude API (Messages API, JSON schema output).
 *
 * Plain fetch rather than the Anthropic SDK: it is a single request shape, the Worker bundle
 * stays small, and the SDK's install pulls platform binaries this repo's Windows/ARM dev
 * machine cannot add (Dec 12 2026). The key is the Wrangler secret ANTHROPIC_API_KEY.
 */

export const DRAFT_MODEL = 'claude-opus-5-5'

export class ClaudeError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message)
    this.name = 'ClaudeError'
  }
}

interface ContentBlock {
  type: string
  text?: string
}

/** Ask for JSON matching `schema`; returns the parsed object. Throws ClaudeError on any failure. */
export async function claudeJson(input: {
  apiKey: string
  system: string
  user: string
  schema: Record<string, unknown>
  /** Thinking depth; extraction needs little. */
  effort?: 'low' | 'medium' | 'high'
  /** Room for the answer; a whole trip plan needs more than a route. */
  maxTokens?: number
  fetchImpl?: typeof fetch
}): Promise<unknown> {
  if (!input.apiKey) throw new ClaudeError('ANTHROPIC_API_KEY is not set', null)
  const doFetch = input.fetchImpl ?? fetch
  const response = await doFetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': input.apiKey,
      'anthropic-version': '2023-06-01',
      // If the model declines (a safety false positive), the API retries on a fallback model in the same call.
      'anthropic-beta': 'server-side-fallback-2026-07-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: DRAFT_MODEL,
      max_tokens: input.maxTokens ?? 16000,
      fallbacks: 'default',
      output_config: { effort: input.effort ?? 'low', format: { type: 'json_schema', schema: input.schema } },
      // The instructions and city list repeat call to call: cache them.
      system: [{ type: 'text', text: input.system, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: input.user }],
    }),
  })
  const text = await response.text()
  let body: { content?: ContentBlock[]; stop_reason?: string; error?: { message?: string } } | null = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = null
  }
  if (!response.ok) throw new ClaudeError(`Claude API ${response.status}: ${body?.error?.message ?? text.slice(0, 200)}`, response.status)
  if (body?.stop_reason === 'refusal') throw new ClaudeError('Claude declined this transcript', response.status)
  if (body?.stop_reason === 'max_tokens') throw new ClaudeError('Claude ran out of room before finishing', response.status)
  const json = (body?.content ?? []).filter((block) => block.type === 'text').map((block) => block.text ?? '').join('')
  try {
    return JSON.parse(json)
  } catch {
    throw new ClaudeError('Claude did not return JSON', response.status)
  }
}
