import { NextResponse } from 'next/server'

import { auth } from '@/lib/auth/auth'

/**
 * Everything except /login, the auth endpoints and the Fathom webhook requires a signed-in
 * session (Salesforce login by default, Google when AUTH_PROVIDER=google). The webhook has no
 * session: it is checked by its Fathom signature instead (app/api/fathom/webhook/route.ts).
 *
 * Ported from the `phase-1` branch. The dev bypass is explicitly gated on
 * `NODE_ENV !== 'production'`, so a deploy that is missing its Google credentials fails
 * closed at the door rather than letting anyone through as `DEV_LOGIN_AS`.
 */
export default auth((req) => {
  const { pathname } = req.nextUrl
  const open = pathname.startsWith('/login') || pathname.startsWith('/api/auth') || pathname === '/api/fathom/webhook'
  const devBypass = process.env.NODE_ENV !== 'production' && Boolean(process.env.DEV_LOGIN_AS)

  if (!open && !req.auth && !devBypass) {
    return NextResponse.redirect(new URL('/login', req.nextUrl))
  }
  return NextResponse.next()
})

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'] }
