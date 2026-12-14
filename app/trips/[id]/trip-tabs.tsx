'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

/**
 * The trip's tab row. Sans-serif, and the open tab is marked (Peter, Dec 14 2026: the row didn't
 * show which tab you were on).
 */
export function TripTabs({ tabs }: { tabs: Array<{ href: string; label: string }> }) {
  const pathname = usePathname()
  return (
    <nav className="mt-4 flex gap-1">
      {tabs.map((tab) => {
        const active = pathname === tab.href || pathname.startsWith(`${tab.href}/`)
        return (
          <Link
            key={tab.href}
            href={tab.href as never}
            aria-current={active ? 'page' : undefined}
            className={`-mb-px border-b-[3px] px-4 py-2.5 font-button text-sm ${
              active
                ? 'border-iwb-green font-bold text-iwb-green'
                : 'border-transparent text-iwb-charcoal/70 hover:border-iwb-sand hover:text-iwb-green'
            }`}
          >
            {tab.label}
          </Link>
        )
      })}
    </nav>
  )
}
