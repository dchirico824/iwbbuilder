'use client'

/**
 * Locale for client components. The root layout works the locale out on the server and hands
 * it down here, so the first render and hydration agree.
 */

import { createContext, useContext } from 'react'

import { strings, type Locale, type Strings } from './index'

const LocaleContext = createContext<Locale>('en')

export function LocaleProvider({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>
}

export function useLocale(): Locale {
  return useContext(LocaleContext)
}

export function useStrings(): Strings {
  return strings(useContext(LocaleContext))
}
