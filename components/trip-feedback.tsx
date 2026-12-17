'use client'

/**
 * "Tell the AI what went wrong" (Derek, Dec 17 2026): a builder who opens the digital itinerary
 * and sees something pulled wrong writes what is wrong; the AI proposes changes to the trip's
 * lines and a lesson for future trips; the builder ticks what to keep and applies it.
 */

import { useState } from 'react'
import { useRouter } from 'next/navigation'

import { applyTripFixes, proposeTripFixes } from '@/app/trips/[id]/build/actions'
import { useStrings } from '@/lib/i18n/client'
import type { FeedbackChange, FeedbackProposal } from '@/lib/trip-feedback'

export function TripFeedback({ tripId, lineNames }: { tripId: string; lineNames: Record<string, string> }) {
  const t = useStrings().feedback
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState<'thinking' | 'applying' | null>(null)
  const [proposal, setProposal] = useState<FeedbackProposal | null>(null)
  const [keep, setKeep] = useState<Set<number>>(new Set())
  const [keepLessons, setKeepLessons] = useState<Set<number>>(new Set())
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null)

  async function propose() {
    setBusy('thinking')
    setMessage(null)
    setProposal(null)
    const result = await proposeTripFixes(tripId, text)
    setBusy(null)
    if (!result.ok) return setMessage({ text: result.error === 'empty' ? t.empty : t.failed, error: true })
    setProposal(result.proposal)
    setKeep(new Set(result.proposal.changes.map((_, i) => i)))
    setKeepLessons(new Set(result.proposal.lessons.map((_, i) => i)))
  }

  async function apply() {
    if (!proposal) return
    setBusy('applying')
    const changes = proposal.changes.filter((_, i) => keep.has(i))
    const lessons = proposal.lessons.filter((_, i) => keepLessons.has(i))
    const result = await applyTripFixes(tripId, changes, lessons)
    setBusy(null)
    if (!result.ok) return setMessage({ text: result.error ?? t.failed, error: true })
    setMessage({ text: t.applied(changes.length, result.lessonsSaved ?? 0), error: false })
    setProposal(null)
    setText('')
    router.refresh()
  }

  const describe = (change: FeedbackChange) => {
    const name = lineNames[change.lineId] ?? change.lineId
    if (change.action === 'remove') return t.remove(name)
    if (change.action === 'move') return t.move(name, change.day)
    return t.update(name, [change.title && `“${change.title}”`, change.time, change.clientText].filter(Boolean).join(' · '))
  }

  return (
    <section className="iwb-card mb-4">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center justify-between text-left font-bold text-iwb-green">
        <span>{t.title}</span>
        <span aria-hidden>{open ? '−' : '+'}</span>
      </button>
      {open && (
        <div className="mt-3 space-y-3 text-sm">
          <p className="text-xs text-iwb-charcoal/70">{t.hint}</p>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={3}
            maxLength={4000}
            placeholder={t.placeholder}
            className="w-full rounded-2xl border border-iwb-sand px-4 py-2"
          />
          <button type="button" disabled={busy !== null || text.trim().length < 5} onClick={propose} className="iwb-button-secondary">
            {busy === 'thinking' ? t.thinking : t.ask}
          </button>
          {message && <p className={message.error ? 'text-red-700' : 'text-emerald-800'}>{message.text}</p>}
          {proposal && (
            <div className="space-y-3 rounded-2xl bg-iwb-canvas p-3">
              {proposal.reply && <p className="text-iwb-charcoal">{proposal.reply}</p>}
              {proposal.changes.length === 0 && <p className="text-xs text-iwb-charcoal/70">{t.noChanges}</p>}
              <ul className="space-y-1">
                {proposal.changes.map((change, i) => (
                  <li key={i}>
                    <label className="flex gap-2">
                      <input
                        type="checkbox"
                        checked={keep.has(i)}
                        onChange={(e) => setKeep((all) => { const next = new Set(all); if (e.target.checked) next.add(i); else next.delete(i); return next })}
                      />
                      <span>
                        {describe(change)}
                        {change.why && <span className="block text-xs text-iwb-charcoal/60">{change.why}</span>}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              {proposal.lessons.length > 0 && (
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-iwb-charcoal/70">{t.lessonsTitle}</h4>
                  <ul className="mt-1 space-y-1">
                    {proposal.lessons.map((lesson, i) => (
                      <li key={i}>
                        <label className="flex gap-2">
                          <input
                            type="checkbox"
                            checked={keepLessons.has(i)}
                            onChange={(e) => setKeepLessons((all) => { const next = new Set(all); if (e.target.checked) next.add(i); else next.delete(i); return next })}
                          />
                          <span>{lesson}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <button type="button" disabled={busy !== null || (keep.size === 0 && keepLessons.size === 0)} onClick={apply} className="iwb-button-secondary">
                {busy === 'applying' ? t.applying : t.apply}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
