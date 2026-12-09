import type { ComponentIcon } from '@/lib/my-work'

/** One stroke icon per component family, in the task app prototype's tinted tiles. */
const ICONS: Record<ComponentIcon, { path: string; tile: string }> = {
  stay: { path: 'M3 20V9l9-5 9 5v11M9 20v-6h6v6', tile: 'bg-violet-50 text-violet-800' },
  car: { path: 'M5 16l1.5-5h11L19 16M5 16h14v3H5zM7 19v1M17 19v1', tile: 'bg-emerald-50 text-emerald-800' },
  tour: { path: 'M4 20l5-14 4 8 3-4 4 10z', tile: 'bg-amber-50 text-amber-800' },
  food: { path: 'M7 3v8M5 3v4a2 2 0 004 0V3M7 11v10M17 3c-2 2-2 6 0 8v10', tile: 'bg-orange-50 text-orange-800' },
  train: { path: 'M6 4h12v11H6zM6 11h12M9 19l-2 2M15 19l2 2M9 15v.01M15 15v.01', tile: 'bg-sky-50 text-sky-800' },
  flight: { path: 'M2 14l20-6-8 13-3-5z', tile: 'bg-sky-50 text-sky-800' },
  other: { path: 'M5 5h14v14H5zM9 9h6M9 13h6', tile: 'bg-iwb-sand text-iwb-charcoal' },
}

export function ComponentIconTile({ kind, label, large = false }: { kind: ComponentIcon; label: string; large?: boolean }) {
  const icon = ICONS[kind]
  const size = large ? 'h-10 w-10 rounded-xl' : 'h-8 w-8 rounded-lg'
  return (
    <span title={label} className={`inline-flex shrink-0 items-center justify-center ${size} ${icon.tile}`}>
      <svg
        width={large ? 22 : 18}
        height={large ? 22 : 18}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d={icon.path} />
      </svg>
    </span>
  )
}
