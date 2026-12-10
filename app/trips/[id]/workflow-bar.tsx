'use client'

import Link from 'next/link'
import { useState } from 'react'
import { useRouter } from 'next/navigation'

import { strings } from '@/lib/i18n'
import { useWorking } from '@/components/working'
import { canApproveItinerary, emailBlocked, itineraryEmail, stepIndex, WORKFLOW_STEPS, workflowStep } from '@/lib/workflow'
import type { TripWorkflow } from '@/lib/salesforce/workflow'
import { approveItineraryAction, sendItineraryAction } from './workflow-actions'

/**
 * Peter's workflow on every trip tab: Build → Itinerary sent → Itinerary approved → Pricing →
 * Pricing sent → Contract signed → Booking, with the next step's button.
 */
export function WorkflowBar({ workflow, senderName, canEdit }: { workflow: TripWorkflow; senderName: string; canEdit: boolean }) {
  const t = strings().workflow
  const router = useRouter()
  const working = useWorking()
  const busy = working.busy
  const [panelOpen, setPanelOpen] = useState(false)
  const setMessage = (next: { text: string; error?: boolean }) => working.toast(next.text, next.error ? 'error' : 'success')
  const step = workflowStep(workflow.stage)
  const tripId = workflow.tripId

  if (step === null) {
    return <p className="mt-3 text-xs text-iwb-charcoal/60">{t.offPath(workflow.stage ?? '—')}</p>
  }
  const current = stepIndex(step)

  function approve() {
    if (!window.confirm(t.confirmApproved)) return
    void working.run(strings().working.updatingStage, async () => {
      const result = await approveItineraryAction(tripId)
      setMessage(result.ok ? { text: t.approved } : { text: result.error, error: true })
      if (result.ok) router.refresh()
    })
  }

  return (
    <div className="mt-3">
      <ol className="flex flex-wrap items-center gap-1 text-xs">
        {WORKFLOW_STEPS.map((name, index) => (
          <li key={name} className="flex items-center gap-1">
            <span
              className={`rounded-full px-2.5 py-1 ${
                index < current
                  ? 'bg-iwb-green/10 text-iwb-green'
                  : index === current
                    ? 'bg-iwb-green font-semibold text-iwb-canvas'
                    : 'border border-iwb-sand text-iwb-charcoal/60'
              }`}
              aria-current={index === current ? 'step' : undefined}
            >
              {index < current && <span aria-hidden>✓ </span>}
              {t.steps[name]}
            </span>
            {index < WORKFLOW_STEPS.length - 1 && <span className="text-iwb-charcoal/30" aria-hidden>→</span>}
          </li>
        ))}
      </ol>

      {canEdit && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          {(step === 'build' || step === 'itinerarySent') && (
            <button type="button" className={step === 'build' ? 'iwb-button !py-1.5' : 'iwb-button-secondary !py-1.5'} onClick={() => setPanelOpen(true)} disabled={busy}>
              {step === 'build' ? t.sendItinerary : t.resendItinerary}
            </button>
          )}
          {canApproveItinerary(workflow.stage) && (
            <button type="button" className="iwb-button !py-1.5" onClick={approve} disabled={busy}>
              {t.clientApproved}
            </button>
          )}
          {step === 'itineraryApproved' && (
            <Link href={`/trips/${tripId}/pricing` as never} className="iwb-button !py-1.5">
              {t.goToPricing}
            </Link>
          )}
          {step === 'pricing' && (
            <button type="button" className="iwb-button-secondary !py-1.5" disabled title={t.comingNext}>
              {t.sendPricing} · {t.comingNext}
            </button>
          )}
          {step === 'pricingSent' && <span className="text-xs text-iwb-charcoal/70">{t.contractInSalesforce}</span>}
          {(step === 'contractSigned' || step === 'booking') && (
            <Link href={`/trips/${tripId}/bookings` as never} className="iwb-button !py-1.5">
              {t.openBookings}
            </Link>
          )}
        </div>
      )}

      {panelOpen && (
        <SendItineraryPanel
          workflow={workflow}
          senderName={senderName}
          onClose={() => setPanelOpen(false)}
          onSent={() => {
            setPanelOpen(false)
            setMessage({ text: t.sent })
            router.refresh()
          }}
        />
      )}
    </div>
  )
}

function SendItineraryPanel({
  workflow,
  senderName,
  onClose,
  onSent,
}: {
  workflow: TripWorkflow
  senderName: string
  onClose: () => void
  onSent: () => void
}) {
  const t = strings().workflow
  const router = useRouter()
  const working = useWorking()
  const busy = working.busy
  const draft = itineraryEmail({ clientFirstName: workflow.contact?.firstName ?? null, senderName, link: workflow.itineraryUrl })
  const [subject, setSubject] = useState(draft.subject)
  const [body, setBody] = useState(draft.body)
  const [error, setError] = useState<string | null>(null)
  const contact = workflow.contact
  const blocked = contact ? emailBlocked(contact.email) : 'noContact'
  const canSend = !blocked && Boolean(workflow.configId) && subject.trim() !== '' && body.trim() !== ''

  function send() {
    if (!contact || !canSend) return
    // Never automatic: the user confirms the exact recipient.
    if (!window.confirm(t.confirmSend(contact.name, contact.email ?? ''))) return
    void working.run(strings().working.sendingItinerary, async () => {
      const result = await sendItineraryAction(workflow.tripId, { subject, body, recipientId: contact.id })
      if (result.sent) {
        onSent()
        return
      }
      const reason = result.reason
      setError(reason === 'error' ? ('detail' in result ? result.detail : 'Error') : t[reason])
    })
  }

  return (
    <aside className="fixed inset-y-0 right-0 z-30 flex w-full max-w-lg flex-col border-l border-iwb-sand bg-white shadow-xl" aria-label={t.panelTitle}>
      <header className="flex items-center gap-3 border-b border-iwb-sand px-5 py-4">
        <h2 className="flex-1 font-display text-lg text-iwb-green">{t.panelTitle}</h2>
        <button type="button" onClick={onClose} className="text-xl text-iwb-charcoal/60" aria-label={t.cancel}>
          ×
        </button>
      </header>
      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-sm">
        <a href={workflow.itineraryUrl} target="_blank" rel="noreferrer" className="iwb-button-secondary inline-block">
          {t.openItinerary} ↗
        </a>
        {!workflow.configId ? (
          <p className="rounded-xl bg-iwb-apricot/20 px-3 py-2 text-xs text-iwb-green">
            {t.noConfig}{' '}
            <button type="button" className="underline" onClick={() => router.refresh()}>
              {t.checkAgain}
            </button>
          </p>
        ) : (
          <p className="text-xs text-iwb-charcoal/70">{workflow.showPricing === false ? t.priceHidden : t.priceWillHide}</p>
        )}

        <div>
          <span className="text-xs text-iwb-charcoal/70">{t.to}</span>
          <p className="font-semibold text-iwb-green">
            {contact ? `${contact.name} <${contact.email ?? '—'}>` : '—'}
          </p>
          {blocked && <p className="mt-1 text-xs text-red-700">{t[blocked]}</p>}
        </div>
        <label className="block">
          <span className="text-xs text-iwb-charcoal/70">{t.subject}</span>
          <input value={subject} onChange={(e) => setSubject(e.target.value)} className="mt-1 w-full rounded-full border border-iwb-sand px-4 py-1.5" />
        </label>
        <label className="block">
          <span className="text-xs text-iwb-charcoal/70">{t.message}</span>
          <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={14} className="mt-1 w-full rounded-2xl border border-iwb-sand px-4 py-2" />
        </label>
        <p className="text-xs text-iwb-charcoal/60">{t.sentFrom}</p>
        {error && (
          <p role="alert" className="text-xs text-red-700">
            {error}
          </p>
        )}
      </div>
      <footer className="flex justify-end gap-2 border-t border-iwb-sand px-5 py-3">
        <button type="button" className="iwb-button-secondary" onClick={onClose} disabled={busy}>
          {t.cancel}
        </button>
        <button type="button" className="iwb-button" onClick={send} disabled={busy || !canSend}>
          {busy ? t.sending : t.send}
        </button>
      </footer>
    </aside>
  )
}
