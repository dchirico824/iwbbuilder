import type { Metadata } from 'next'
import { Cinzel, Lato, PT_Serif } from 'next/font/google'
import Link from 'next/link'

import { auth, signOut } from '@/lib/auth/auth'
import { getLocale, getStrings } from '@/lib/i18n/server'
import { LocaleProvider } from '@/lib/i18n/client'
import { LocaleSwitch } from '@/components/locale-switch'
import { WorkingProvider } from '@/components/working'
import { SUPPLIER_DIRECTORY_URL } from '@/lib/find-more'

import './globals.css'

// Brand fonts, self-hosted by next/font at build time.
const cinzel = Cinzel({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--font-cinzel' })
const lato = Lato({ subsets: ['latin'], weight: ['400', '700'], variable: '--font-lato' })
const ptSerif = PT_Serif({ subsets: ['latin'], weight: ['400', '700'], variable: '--font-pt-serif' })

export const metadata: Metadata = {
  title: 'IWB Team',
  description: 'Italy With Bella team app',
}

/**
 * The top bar. Read from the sign-in session only (no Salesforce call), so it costs nothing
 * per page; with no session — the login page — there is no bar.
 */
async function TopNav() {
  const session = await auth()
  if (!session?.user) return null
  const t = (await getStrings())

  return (
    <nav className="flex items-center gap-6 bg-iwb-green px-8 py-3 text-sm text-iwb-canvas">
      <Link href="/" className="font-display text-base tracking-wide text-iwb-apricot">
        {t.app.name}
      </Link>
      {/* Trips and Tasks only (Peter, Dec 11: My/All in the banner repeated the switch on each
          page). Each opens on "My" and the page's My | All switch shows everyone's. The logo goes
          to Trips. */}
      <Link href="/" className="text-iwb-canvas/80 hover:text-white">
        {t.nav.trips}
      </Link>
      <Link href={'/my-work' as never} className="text-iwb-canvas/80 hover:text-white">
        {t.nav.myWork}
      </Link>
      {/* The supplier directory in Salesforce (Peter, Dec 12 2026), in a new tab. */}
      <a href={SUPPLIER_DIRECTORY_URL} target="_blank" rel="noopener noreferrer" className="text-iwb-canvas/80 hover:text-white">
        {t.nav.suppliers} ↗
      </a>
      <span className="ml-auto">
        <LocaleSwitch />
      </span>
      <span className="text-iwb-canvas/70">{session.user.name ?? session.user.email}</span>
      <form
        action={async () => {
          'use server'
          await signOut({ redirectTo: '/login' })
        }}
      >
        <button
          type="submit"
          className="rounded-full border border-iwb-apricot/60 px-3 py-1 font-button font-bold text-xs text-iwb-apricot hover:bg-iwb-apricot hover:text-iwb-green"
        >
          {t.nav.signOut}
        </button>
      </form>
    </nav>
  )
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale()
  return (
    <html lang={locale} className={`${cinzel.variable} ${lato.variable} ${ptSerif.variable}`}>
      <body className="bg-iwb-canvas font-sans text-iwb-charcoal antialiased">
        <LocaleProvider locale={locale}>
          <TopNav />
          <WorkingProvider>{children}</WorkingProvider>
        </LocaleProvider>
      </body>
    </html>
  )
}
