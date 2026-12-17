'use client'

import { useStrings } from '@/lib/i18n/client'
import { treatAt, type Treat } from '@/lib/italian-treats'

/**
 * A little Italian break on long work (Peter, Dec 17 2026: "an espresso cup, gelato, negroni and
 * a message like 'while we pick suppliers go grab an espresso'"). Drawn in SVG with CSS
 * animation (app/globals.css, .iwb-treat-*): no image files, still for reduced motion. The treat
 * changes every few seconds, starting at a different one each time.
 */

export function ItalianBreak({ startedAt, now }: { startedAt: number; now: number }) {
  const t = useStrings().working.treats
  const treat = treatAt(startedAt, now - startedAt)
  return (
    <div key={treat} className="iwb-treat-in flex flex-col items-center gap-1">
      <TreatPicture treat={treat} />
      <span className="max-w-[15rem] text-sm italic text-iwb-green">{t[treat]}</span>
    </div>
  )
}

export function TreatPicture({ treat }: { treat: Treat }) {
  const common = { width: 72, height: 72, viewBox: '0 0 72 72', 'aria-hidden': true } as const
  switch (treat) {
    case 'espresso':
      return (
        <svg {...common}>
          {[26, 34, 42].map((x, i) => (
            <path key={x} className="iwb-treat-steam" style={{ animationDelay: `${i * 0.5}s` }} d={`M${x} 30 q-4 -5 0 -10 q4 -5 0 -10`} fill="none" stroke="#113433" strokeOpacity="0.35" strokeWidth="2.5" strokeLinecap="round" />
          ))}
          <path d="M18 34 h36 l-4 18 a8 8 0 0 1 -8 6 h-12 a8 8 0 0 1 -8 -6 z" fill="#FFFFFF" stroke="#113433" strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M54 38 a6 6 0 0 1 0 12 h-2" fill="none" stroke="#113433" strokeWidth="2.5" />
          <ellipse cx="36" cy="35" rx="17" ry="2.5" fill="#6B3E26" />
          <ellipse cx="36" cy="62" rx="24" ry="3.5" fill="#E1AF78" />
        </svg>
      )
    case 'gelato':
      return (
        <svg {...common} className="iwb-treat-wobble">
          <path d="M24 34 l12 32 l12 -32 z" fill="#E1AF78" stroke="#113433" strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M28 40 l14 0 M30 47 l10 0" stroke="#113433" strokeOpacity="0.3" strokeWidth="1.5" />
          <circle cx="36" cy="22" r="11" fill="#F6C6D0" stroke="#113433" strokeWidth="2.5" />
          <circle cx="29" cy="31" r="9" fill="#B9D48C" stroke="#113433" strokeWidth="2.5" />
          <circle cx="43" cy="31" r="9" fill="#FFF3D6" stroke="#113433" strokeWidth="2.5" />
          <path className="iwb-treat-drip" d="M45 39 q1 4 0 6" stroke="#FFF3D6" strokeWidth="3" strokeLinecap="round" fill="none" />
        </svg>
      )
    case 'negroni':
      return (
        <svg {...common}>
          <path d="M20 22 h32 l-3 36 a5 5 0 0 1 -5 4 h-16 a5 5 0 0 1 -5 -4 z" fill="#FFFFFF" fillOpacity="0.6" stroke="#113433" strokeWidth="2.5" strokeLinejoin="round" />
          <path className="iwb-treat-slosh" d="M22 32 q14 -3 28 0 l-2.3 26 a4 4 0 0 1 -4 3 h-15.4 a4 4 0 0 1 -4 -3 z" fill="#C2361F" />
          <rect x="28" y="38" width="9" height="9" rx="1.5" fill="#FFFFFF" fillOpacity="0.55" transform="rotate(12 32 42)" />
          <g className="iwb-treat-spin" style={{ transformOrigin: '50px 24px' }}>
            <circle cx="50" cy="24" r="8" fill="#F29A2E" stroke="#113433" strokeWidth="2" />
            <path d="M50 17 v14 M43 24 h14 M45 19 l10 10 M55 19 l-10 10" stroke="#FFD9A0" strokeWidth="1.2" />
          </g>
        </svg>
      )
    case 'limoncello':
      return (
        <svg {...common}>
          <path d="M14 14 q10 -6 18 2 q-6 10 -18 -2 z" className="iwb-treat-wobble" fill="#6E9B4A" />
          <ellipse cx="22" cy="26" rx="9" ry="7" fill="#F4D23C" stroke="#113433" strokeWidth="2" />
          <path d="M40 30 h14 l-2 26 a3 3 0 0 1 -3 3 h-4 a3 3 0 0 1 -3 -3 z" fill="#FFFFFF" fillOpacity="0.6" stroke="#113433" strokeWidth="2.5" strokeLinejoin="round" />
          <path className="iwb-treat-slosh" d="M41.4 40 h11.2 l-1.2 15.5 a2.5 2.5 0 0 1 -2.5 2.5 h-3.8 a2.5 2.5 0 0 1 -2.5 -2.5 z" fill="#F4D23C" />
          <ellipse cx="36" cy="63" rx="24" ry="3.5" fill="#E1AF78" />
        </svg>
      )
  }
}
