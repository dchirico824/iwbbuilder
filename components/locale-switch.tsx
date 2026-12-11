'use client'

import { useRouter } from 'next/navigation'
import { useTransition } from 'react'

import { setLocaleAction } from '@/app/locale-actions'
import { LOCALES } from '@/lib/i18n'
import { useLocale, useStrings } from '@/lib/i18n/client'

/** EN | IT in the top bar. The choice is per person, kept in a cookie (lib/i18n/index.ts). */
export function LocaleSwitch() {
  const t = useStrings().nav
  const current = useLocale()
  const router = useRouter()
  const [pending, startTransition] = useTransition()

  function choose(locale: string) {
    if (locale === current) return
    startTransition(async () => {
      await setLocaleAction(locale)
      router.refresh()
    })
  }

  return (
    <span role="group" aria-label={t.language} className="flex items-center gap-1 text-xs">
      {LOCALES.map((locale, index) => (
        <span key={locale} className="flex items-center gap-1">
          {index > 0 && <span aria-hidden className="text-iwb-canvas/40">|</span>}
          <button
            type="button"
            onClick={() => choose(locale)}
            disabled={pending}
            aria-pressed={locale === current}
            lang={locale}
            title={t.languageNames[locale]}
            className={
              locale === current
                ? 'font-button font-semibold text-iwb-apricot'
                : 'font-button text-iwb-canvas/70 hover:text-white disabled:opacity-50'
            }
          >
            {locale.toUpperCase()}
          </button>
        </span>
      ))}
    </span>
  )
}
