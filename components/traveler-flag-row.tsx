import type { RaisedTravelerFlag } from '@/lib/traveler-flags'
import { strings } from '@/lib/i18n'

/**
 * The traveller-flag strip: icons only, one row, no wrapping.
 *
 * It sits on every booking card and on the trip header, so it has to stay out of the way —
 * a booker scanning a queue should register "wheelchair + coeliac" without reading anything.
 * The label and the per-person detail live in the tooltip.
 *
 * `title` is deliberate rather than a custom popover: it works on a native scan, needs no JS,
 * and survives inside a server component. The trade-off is no touch support, which matters
 * less for a desk tool.
 */
export function TravelerFlagRow({
  flags,
  className = '',
}: {
  flags: readonly RaisedTravelerFlag[]
  className?: string
}) {
  if (flags.length === 0) return null
  const t = strings()

  return (
    <span className={`inline-flex shrink-0 items-center gap-1 ${className}`} aria-label={t.travelerFlags.label}>
      {flags.map((flag) => {
        const label = t.travelerFlags.names[flag.config.translationKey] ?? flag.config.label
        return (
          <span
            key={flag.key}
            title={`${label}\n${flag.details.join('\n')}`}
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
