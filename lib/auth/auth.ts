/**
 * Sign-in: Salesforce login by default, Google SSO kept but off (decision #5, Dec 8).
 *
 * While every staff member has a Salesforce licence, signing in *is* a Salesforce login
 * (OAuth through the "IWB Team App" External Client App). Google SSO stays in the code for
 * after the licence cut and is switched on with `AUTH_PROVIDER=google`.
 *
 * Either way, sign-in only establishes *who you are*. What you can see is decided per
 * request by the Salesforce JWT exchange, which acts as that user (lib/salesforce/jwt.ts).
 * A user without the "IWB Team App Access" permission set signs in and still reaches no data.
 */

import NextAuth from 'next-auth'
import Google from 'next-auth/providers/google'
import Salesforce from 'next-auth/providers/salesforce'

const domain = process.env.ALLOWED_EMAIL_DOMAIN || 'italywithbella.com'

export type AuthProviderId = 'salesforce' | 'google'

export function authProvider(): AuthProviderId {
  return process.env.AUTH_PROVIDER === 'google' ? 'google' : 'salesforce'
}

/** The org's My Domain; its OIDC discovery document lives at /.well-known/openid-configuration. */
const salesforceIssuer =
  process.env.AUTH_SALESFORCE_ISSUER ||
  process.env.SF_LOGIN_URL ||
  'https://italy-with-bella.my.salesforce.com'

const providers =
  authProvider() === 'google'
    ? [Google({ authorization: { params: { hd: domain, prompt: 'select_account' } } })]
    : [
        Salesforce({
          issuer: salesforceIssuer,
          authorization: { params: { scope: 'openid profile email' } },
          // The IWB Team App has "require secret" off and PKCE on. Without a secret, Auth.js
          // would send the literal "undefined" as the password (invalid_client), so sign in
          // as a public client (PKCE only) until AUTH_SALESFORCE_SECRET is set.
          ...(process.env.AUTH_SALESFORCE_SECRET
            ? {}
            : { client: { token_endpoint_auth_method: 'none' as const } }),
        }),
      ]

/**
 * The Salesforce username to act as. From Salesforce it is `preferred_username` (the real
 * username, not a guess from the email); from Google it is the verified Workspace email,
 * which at IWB is also the username.
 */
function usernameFrom(provider: string, profile: Record<string, unknown> | undefined): string {
  const pick = (key: string) => String(profile?.[key] ?? '').toLowerCase()
  return provider === 'salesforce' ? pick('preferred_username') || pick('email') : pick('email')
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers,
  session: { strategy: 'jwt' },
  pages: { signIn: '/login', error: '/login' },
  trustHost: true,
  callbacks: {
    signIn({ account, profile }) {
      const provider = account?.provider ?? ''
      const username = usernameFrom(provider, profile as Record<string, unknown> | undefined)
      if (!username.endsWith(`@${domain}`)) return false
      // Google: `hd` is a hint the client can tamper with, so the domain and verification
      // are re-checked here. Salesforce: the org itself vouches for the user.
      return provider === 'google' ? Boolean(profile?.email_verified) : true
    },
    jwt({ token, account, profile }) {
      if (account && profile) {
        token.email = usernameFrom(account.provider, profile as Record<string, unknown>)
      }
      return token
    },
    session({ session, token }) {
      if (session.user && typeof token.email === 'string') session.user.email = token.email
      return session
    },
  },
})
