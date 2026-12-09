/**
 * Translation lookup.
 *
 * Deliberately tiny. Decision #5 only requires that no UI string is hard-coded in a
 * component, so the seam exists from day one and adding Italian is a new file plus a
 * locale source, not a rewrite. Swapping in a real i18n library later is a change to this
 * file alone.
 */

import { en, type Strings } from './en'

export type Locale = 'en' | 'it'

const LOCALES: Partial<Record<Locale, Strings>> = { en }

/**
 * Current locale. Hard-wired to English until the Italian strings exist; it will read the
 * user's preference once there is something to choose between.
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

export { en }
export type { Strings }
