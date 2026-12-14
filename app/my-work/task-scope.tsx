'use client'

import { useRouter } from 'next/navigation'

import { useStrings } from '@/lib/i18n/client'

/** My tasks | All tasks, the same pills as My trips | All trips on the home page. */
export function TaskScope({ scope }: { scope: 'mine' | 'all' }) {
  const t = useStrings().myWork
  const router = useRouter()
  return (
    <div role="group" aria-label={t.scopeLabel} className="mt-4 flex items-center gap-2">
      {(['mine', 'all'] as const).map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={scope === value}
          onClick={() => router.push((value === 'all' ? '/my-work?scope=all' : '/my-work') as never)}
          className={`rounded-full border px-4 py-1.5 font-button font-bold text-sm focus-ring ${
            scope === value ? 'border-iwb-green bg-iwb-green text-iwb-cream' : 'border-[#cdbda9] hover:border-iwb-green'
          }`}
        >
          {t.scopes[value]}
        </button>
      ))}
    </div>
  )
}
