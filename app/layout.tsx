import type { Metadata } from 'next'
import Link from 'next/link'

import { auth, signOut } from '@/lib/auth/auth'
import { strings } from '@/lib/i18n'

import './globals.css'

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
  const t = strings()

  return (
    <nav className="flex items-center gap-6 border-b border-stone-200 bg-white px-8 py-3 text-sm">
      <Link href="/" className="font-semibold">
        {t.app.name}
      </Link>
      <Link href={'/my-work' as never} className="text-stone-600 hover:text-stone-900">
        {t.nav.myWork}
      </Link>
      <Link href="/" className="text-stone-600 hover:text-stone-900">
        {t.nav.trips}
      </Link>
      <span className="ml-auto text-stone-500">{session.user.name ?? session.user.email}</span>
      <form
        action={async () => {
          'use server'
          await signOut({ redirectTo: '/login' })
        }}
      >
        <button type="submit" className="text-stone-500 hover:text-stone-900">
          {t.nav.signOut}
        </button>
      </form>
    </nav>
  )
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-stone-50 text-stone-900 antialiased">
        <TopNav />
        {children}
      </body>
    </html>
  )
}
