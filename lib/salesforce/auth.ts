/**
 * Salesforce JWT bearer auth.
 *
 * Signed with Web Crypto rather than a Node JWT library so the same code runs on
 * Cloudflare Workers (the deploy target) and in `next dev`. Nothing here is specific
 * to a user yet: the Worker will later map the Google SSO email to a Salesforce user
 * and set `sub` accordingly. See docs/salesforce-auth.md.
 */

export interface SalesforceCredentials {
  /** Consumer key of the "IWB Team App" External Client App. */
  clientId: string
  /** Salesforce username to act as. */
  subject: string
  /** PKCS#8 PEM private key matching the app's certificate. */
  privateKeyPem: string
  /** https://login.salesforce.com for production. */
  loginUrl: string
}

export interface SalesforceSession {
  accessToken: string
  instanceUrl: string
  /** Epoch ms. */
  expiresAt: number
}

/** Salesforce access tokens outlive this; we refresh early to avoid mid-request expiry. */
const TOKEN_TTL_MS = 30 * 60 * 1000
const REFRESH_MARGIN_MS = 5 * 60 * 1000

const sessionCache = new Map<string, SalesforceSession>()

function base64UrlEncode(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let binary = ''
  for (const byte of view) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function pemToPkcs8(pem: string): ArrayBuffer {
  const body = pem
    .replace(/-----BEGIN [^-]+-----/, '')
    .replace(/-----END [^-]+-----/, '')
    .replace(/\s+/g, '')
  const binary = atob(body)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes.buffer
}

async function signAssertion(credentials: SalesforceCredentials): Promise<string> {
  const header = base64UrlEncode(new TextEncoder().encode(JSON.stringify({ alg: 'RS256' })))
  const claims = base64UrlEncode(
    new TextEncoder().encode(
      JSON.stringify({
        iss: credentials.clientId,
        sub: credentials.subject,
        aud: credentials.loginUrl,
        exp: Math.floor((Date.now() + TOKEN_TTL_MS) / 1000),
      }),
    ),
  )
  const signingInput = `${header}.${claims}`

  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToPkcs8(credentials.privateKeyPem),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(signingInput),
  )
  return `${signingInput}.${base64UrlEncode(signature)}`
}

/** Exchange a signed assertion for an access token, cached per Salesforce user. */
export async function getSession(credentials: SalesforceCredentials): Promise<SalesforceSession> {
  const cached = sessionCache.get(credentials.subject)
  if (cached && cached.expiresAt - REFRESH_MARGIN_MS > Date.now()) return cached

  const assertion = await signAssertion(credentials)
  const response = await fetch(`${credentials.loginUrl}/services/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  })

  const body = (await response.json()) as Record<string, string>
  if (!response.ok) {
    // error_description carries the useful part ("user hasn't approved this consumer", etc.)
    throw new Error(`Salesforce JWT auth failed: ${body.error} — ${body.error_description}`)
  }

  const session: SalesforceSession = {
    accessToken: body.access_token,
    instanceUrl: body.instance_url,
    expiresAt: Date.now() + TOKEN_TTL_MS,
  }
  sessionCache.set(credentials.subject, session)
  return session
}

/**
 * Local development only: read the JWT key from the path the `sf` CLI already uses, so a
 * production private key is never copied into a second file. Deployed, the key comes from a
 * Wrangler secret (SF_PRIVATE_KEY) and this path is never taken.
 */
function readKeyFromDisk(path: string): string {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SF_PRIVATE_KEY_PATH is a development convenience; use a Wrangler secret in production.')
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { readFileSync } = require('node:fs') as typeof import('node:fs')
  return readFileSync(path, 'utf8')
}

/** Reads credentials from the environment. Secrets live in Wrangler, never in the repo. */
export function credentialsFromEnv(subject?: string): SalesforceCredentials {
  const { SF_CLIENT_ID, SF_USERNAME, SF_PRIVATE_KEY, SF_PRIVATE_KEY_PATH, SF_LOGIN_URL } = process.env
  const privateKeyPem = SF_PRIVATE_KEY
    ? SF_PRIVATE_KEY.replace(/\\n/g, '\n')
    : SF_PRIVATE_KEY_PATH
      ? readKeyFromDisk(SF_PRIVATE_KEY_PATH)
      : undefined

  if (!SF_CLIENT_ID || !SF_USERNAME || !privateKeyPem) {
    throw new Error(
      'Missing Salesforce credentials. Set SF_CLIENT_ID, SF_USERNAME and SF_PRIVATE_KEY (or SF_PRIVATE_KEY_PATH in dev).',
    )
  }
  return {
    clientId: SF_CLIENT_ID,
    subject: subject ?? SF_USERNAME,
    privateKeyPem,
    loginUrl: SF_LOGIN_URL ?? 'https://login.salesforce.com',
  }
}

/** Test seam: drop cached sessions. */
export function clearSessionCache(): void {
  sessionCache.clear()
}
