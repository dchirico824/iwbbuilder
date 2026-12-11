/**
 * Locale for server components and server actions: the `iwb_locale` cookie, or the role
 * default when there is none yet (see ./index.ts).
 */

import { cookies } from 'next/headers'

import { roleFor } from '../config/roles'
import { LOCALE_COOKIE, resolveLocale, strings, type Locale, type Strings } from './index'

async function signedInRole() {
  if (process.env.NODE_ENV !== 'production' && process.env.DEV_LOGIN_AS) return roleFor(process.env.DEV_LOGIN_AS)
  // Lazy, like lib/auth/session.ts: keeps NextAuth out of unit tests and scripts.
  const { auth } = await import('../auth/auth')
  const email = (await auth())?.user?.email
  return email ? roleFor(email) : null
}

export async function getLocale(): Promise<Locale> {
  const value = (await cookies()).get(LOCALE_COOKIE)?.value
  return resolveLocale(value, value ? null : await signedInRole())
}

export async function getStrings(): Promise<Strings> {
  return strings(await getLocale())
}
