/**
 * Google SSO, IWB Workspace only (decision #2).
 *
 * Ported from the `phase-1` branch. Signing in with Google only establishes *who you are*;
 * what you can see is decided per request by the Salesforce JWT exchange, which acts as that
 * user. A verified @italywithbella.com account without the "IWB Team App Access" permission
 * set authenticates here and still reaches no data.
 */

import NextAuth from 'next-auth'
import Google from 'next-auth/providers/google'

const domain = process.env.ALLOWED_EMAIL_DOMAIN || 'italywithbella.com'

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [Google({ authorization: { params: { hd: domain, prompt: 'select_account' } } })],
  session: { strategy: 'jwt' },
  pages: { signIn: '/login' },
  trustHost: true,
  callbacks: {
    signIn({ profile }) {
      const email = (profile?.email ?? '').toLowerCase()
      // `hd` is a hint the client can tamper with, so the domain is re-checked server-side.
      return Boolean(profile?.email_verified) && email.endsWith(`@${domain}`)
    },
  },
})
