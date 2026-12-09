/**
 * Translation lookup.
 *
 * Deliberately tiny. Decision #5 only requires that no UI string is hard-coded in a
 * component, so the seam exists from day one and adding a locale is a new file plus a row
 * here, not a rewrite. Swapping in a real i18n library later is a change to this file alone.
 */

import { en, type Strings } from './en'
import { it } from './it'

export type Locale = 'en' | 'it'

const LOCALES: Record<Locale, Strings> = { en, it }

/**
 * Current locale.
 *
 * Still English for everyone. The Italian strings exist and are wired up, but the switch
 * should follow the signed-in user's Salesforce `LanguageLocaleKey` rather than a guess, and
 * that belongs with the session work — not hidden in a lookup helper.
 */
export function currentLocale(): Locale {
  return 'en'
}

export function strings(locale: Locale = currentLocale()): Strings {
  return LOCALES[locale] ?? en
}

/** Convenience for components: `const t = useStrings()`. */
export function useStrings(): Strings {
  return strings()
}

export { en, it }
export type { Strings }
