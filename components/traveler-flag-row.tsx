'use client'

import type { RaisedTravelerFlag } from '@/lib/traveler-flags'
import { useStrings } from '@/lib/i18n/client'

/**
 * The traveller-flag strip.
 *
 * Compact (default): icons only, one row, no wrapping. It sits on booking rows, Build lines and
 * homepage cards, so it has to stay out of the way: a booker scanning a queue registers
 * "wheelchair + coeliac" without reading anything. Label and per-person detail are in the
 * tooltip and the accessible name, never emoji-only.
 *
 * With `labels` (the trip header): icon + label chips, detail on hover or keyboard focus.
 */
export function TravelerFlagRow({
  flags,
  className = '',
  labels = false,
}: {
  flags: readonly RaisedTravelerFlag[]
  className?: string
  labels?: boolean
}) {
  const t = useStrings()
  if (flags.length === 0) return null

  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 ${labels ? 'flex-wrap' : ''} ${className}`}
      role="list"
      aria-label={t.travelerFlags.label}
    >
      {flags.map((flag) => {
        const label = t.travelerFlags.names[flag.config.translationKey] ?? flag.config.label
        const detail = flag.details.join('\n')
        return labels ? (
          <span
            key={flag.key}
            role="listitem"
            tabIndex={0}
            title={detail}
            aria-label={`${label}: ${flag.details.join(', ')}`}
            className="inline-flex cursor-default items-center gap-1 rounded-full border border-iwb-sand bg-white px-2 py-0.5 text-xs text-iwb-green focus:outline-none focus:ring-2 focus:ring-iwb-apricot"
          >
            <span aria-hidden>{flag.config.icon}</span>
            {label}
          </span>
        ) : (
          <span
            key={flag.key}
            role="listitem"
            title={`${label}\n${detail}`}
            aria-label={`${label}: ${flag.details.join(', ')}`}
            className="cursor-default text-sm leading-none"
          >
            {flag.config.icon}
          </span>
        )
      })}
    </span>
  )
}
