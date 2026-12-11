/**
 * Translation lookup.
 *
 * Deliberately tiny. Decision #5 only requires that no UI string is hard-coded in a
 * component, so the seam exists from day one and adding a locale is a new file plus a row
 * here, not a rewrite. Swapping in a real i18n library later is a change to this file alone.
 *
 * Which locale a person sees is per person, chosen with the EN | IT switch in the top bar and
 * kept in the `iwb_locale` cookie (every IWB user is en_US in Salesforce, so Salesforce can't
 * tell us). With no cookie yet, the booking team start in Italian and everyone else in English.
 *
 * - Server components: `const t = await getStrings()` from `@/lib/i18n/server`.
 * - Client components: `const t = useStrings()` from `@/lib/i18n/client`.
 * - `strings(locale)` here is the pure lookup both of those use.
 */

import type { Role } from '../config/roles'
import { en, type Strings } from './en'
import { it } from './it'

export type Locale = 'en' | 'it'

export const LOCALES: readonly Locale[] = ['en', 'it']

/** Cookie that holds the person's choice. */
export const LOCALE_COOKIE = 'iwb_locale'

const TABLES: Record<Locale, Strings> = { en, it }

/** A cookie value → a locale we have, or null for anything else. */
export function parseLocale(value: string | null | undefined): Locale | null {
  return value === 'en' || value === 'it' ? value : null
}

/** Before someone picks: the Italian booking team start in Italian, everyone else in English. */
export function defaultLocaleFor(role: Role | null | undefined): Locale {
  return role === 'booker' ? 'it' : 'en'
}

/** The cookie if it holds a locale, else the role default. */
export function resolveLocale(cookieValue: string | null | undefined, role: Role | null | undefined): Locale {
  return parseLocale(cookieValue) ?? defaultLocaleFor(role)
}

/** BCP 47 tag for Intl number and date formatting. */
export function intlLocale(locale: Locale): string {
  return locale === 'it' ? 'it-IT' : 'en-US'
}

export function strings(locale: Locale): Strings {
  return TABLES[locale] ?? en
}

export { en, it }
export type { Strings }
