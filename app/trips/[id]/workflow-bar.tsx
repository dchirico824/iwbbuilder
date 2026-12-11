'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'

import { intlLocale } from '@/lib/i18n'
import { useLocale, useStrings } from '@/lib/i18n/client'
import { useWorking } from '@/components/working'
import {
  canApproveItinerary,
  canSendPricing,
  emailBlocked,
  itineraryEmail,
  pricingBeforeApproval,
  pricingEmail,
  stepIndex,
  WORKFLOW_STEPS,
  workflowStep,
} from '@/lib/workflow'
import type { TripWorkflow } from '@/lib/salesforce/workflow'
import { approveItineraryAction, sendItineraryAction, sendPricingAction } from './workflow-actions'

/** The Pricing tab's "Send pricing" button opens the bar's panel through this event. */
export const SEND_PRICING_EVENT = 'iwb:send-pricing'

type PanelMode = 'itinerary' | 'pricing'

/**
 * Peter's workflow on every trip tab: Build → Itinerary sent → Itinerary approved → Pricing →
 * Pricing sent → Contract signed → Booking, with the next step's button.
 */
export function WorkflowBar({ workflow, senderName, canEdit }: { workflow: TripWorkflow; senderName: string; canEdit: boolean }) {
  const all = useStrings()
  const t = all.workflow
  const router = useRouter()
  const working = useWorking()
  const busy = working.busy
  const [panel, setPanel] = useState<PanelMode | null>(null)
  const setMessage = (next: { text: string; error?: boolean }) => working.toast(next.text, next.error ? 'error' : 'success')
  const step = workflowStep(workflow.stage)
  const tripId = workflow.tripId

  /** Pricing before the client approved the itinerary is allowed, after a confirm. */
  function openPricing() {
    if (pricingBeforeApproval(workflow.stage) && !window.confirm(t.confirmBeforeApproval)) return
    setPanel('pricing')
  }

  useEffect(() => {
    if (!canEdit || !canSendPricing(workflow.stage)) return
    const open = () => openPricing()
    window.addEventListener(SEND_PRICING_EVENT, open)
    return () => window.removeEventListener(SEND_PRICING_EVENT, open)
  })

  if (step === null) {
    return <p className="mt-3 text-xs text-iwb-charcoal/60">{t.offPath(workflow.stage ?? '—')}</p>
  }
  const current = stepIndex(step)

  function approve() {
    if (!window.confirm(t.confirmApproved)) return
    void working.run(all.working.updatingStage, async () => {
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
            <button type="button" className={step === 'build' ? 'iwb-button !py-1.5' : 'iwb-button-secondary !py-1.5'} onClick={() => setPanel('itinerary')} disabled={busy}>
              {step === 'build' ? t.sendItinerary : t.resendItinerary}
            </button>
          )}
          {canApproveItinerary(workflow.stage) && (
            <button type="button" className="iwb-button !py-1.5" onClick={approve} disabled={busy}>
              {t.clientApproved}
            </button>
          )}
          {step === 'itineraryApproved' && (
            <Link href={`/trips/${tripId}/pricing` as never} className="iwb-button-secondary !py-1.5">
              {t.goToPricing}
            </Link>
          )}
          {canSendPricing(workflow.stage) && (
            <button
              type="button"
              className={step === 'itineraryApproved' || step === 'pricing' ? 'iwb-button !py-1.5' : 'iwb-button-secondary !py-1.5'}
              onClick={openPricing}
              disabled={busy}
            >
              {step === 'pricingSent' ? t.resendPricing : t.sendPricing}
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

      {panel && (
        <SendPanel
          mode={panel}
          workflow={workflow}
          senderName={senderName}
          onClose={() => setPanel(null)}
          onSent={() => {
            setMessage({ text: panel === 'pricing' ? t.pricingSent : t.sent })
            setPanel(null)
            router.refresh()
          }}
        />
      )}
    </div>
  )
}

function SendPanel({
  mode,
  workflow,
  senderName,
  onClose,
  onSent,
}: {
  mode: PanelMode
  workflow: TripWorkflow
  senderName: string
  onClose: () => void
  onSent: () => void
}) {
  const all = useStrings()
  const t = all.workflow
  const router = useRouter()
  const working = useWorking()
  const busy = working.busy
  const pricing = mode === 'pricing'
  const locale = useLocale()
  const price =
    workflow.amount === null
      ? null
      : new Intl.NumberFormat(intlLocale(locale), { style: 'currency', currency: workflow.currency }).format(workflow.amount)
  const draft = pricing
    ? pricingEmail({
        clientFirstName: workflow.contact?.firstName ?? null,
        senderName,
        link: workflow.itineraryUrl,
        price,
        approved: !pricingBeforeApproval(workflow.stage),
      })
    : itineraryEmail({ clientFirstName: workflow.contact?.firstName ?? null, senderName, link: workflow.itineraryUrl })
  const [subject, setSubject] = useState(draft.subject)
  const [body, setBody] = useState(draft.body)
  const [error, setError] = useState<string | null>(null)
  const contact = workflow.contact
  const blocked = contact ? emailBlocked(contact.email) : 'noContact'
  const noPrice = pricing && !workflow.amount
  const perPersonNoPax = pricing && workflow.pricingMode !== 'summary' && !workflow.pax
  const canSend = !blocked && !noPrice && Boolean(workflow.configId) && subject.trim() !== '' && body.trim() !== ''

  function send() {
    if (!contact || !canSend) return
    // Never automatic: the user confirms the exact recipient.
    const question = pricing ? t.confirmSendPricing(contact.name, contact.email ?? '') : t.confirmSend(contact.name, contact.email ?? '')
    if (!window.confirm(question)) return
    void working.run(pricing ? all.working.sendingPricing : all.working.sendingItinerary, async () => {
      const email = { subject, body, recipientId: contact.id }
      const result = pricing ? await sendPricingAction(workflow.tripId, email) : await sendItineraryAction(workflow.tripId, email)
      if (result.sent) {
        onSent()
        return
      }
      const reason = result.reason
      setError(reason === 'error' ? ('detail' in result ? result.detail : 'Error') : t[reason])
    })
  }

  return (
    <aside
      className="fixed inset-y-0 right-0 z-30 flex w-full max-w-lg flex-col border-l border-iwb-sand bg-white shadow-xl"
      aria-label={pricing ? t.pricingPanelTitle : t.panelTitle}
    >
      <header className="flex items-center gap-3 border-b border-iwb-sand px-5 py-4">
        <h2 className="flex-1 font-display text-lg text-iwb-green">{pricing ? t.pricingPanelTitle : t.panelTitle}</h2>
        <button type="button" onClick={onClose} className="text-xl text-iwb-charcoal/60" aria-label={t.cancel}>
          ×
        </button>
      </header>
      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-sm">
        <a href={workflow.itineraryUrl} target="_blank" rel="noreferrer" className="iwb-button-secondary inline-block">
          {t.openItinerary} ↗
        </a>
        {pricing && (
          <p className="text-base">
            <span className="text-xs text-iwb-charcoal/70">{t.tripPrice} </span>
            <strong className="font-display text-iwb-green">{price ?? '—'}</strong>
          </p>
        )}
        {!workflow.configId ? (
          <p className="rounded-xl bg-iwb-apricot/20 px-3 py-2 text-xs text-iwb-green">
            {t.noConfig}{' '}
            <button type="button" className="underline" onClick={() => router.refresh()}>
              {t.checkAgain}
            </button>
          </p>
        ) : pricing ? (
          <p className="text-xs text-iwb-charcoal/70">{t.priceWillShow(workflow.pricingMode === 'summary' ? t.modeSummary : t.modePerPerson)}</p>
        ) : (
          <p className="text-xs text-iwb-charcoal/70">{workflow.showPricing === false ? t.priceHidden : t.priceWillHide}</p>
        )}
        {noPrice && <p className="text-xs text-red-700">{t.noPrice}</p>}
        {perPersonNoPax && !noPrice && <p className="rounded-xl bg-iwb-apricot/20 px-3 py-2 text-xs text-iwb-green">{t.noPax}</p>}

        <div>
          <span className="text-xs text-iwb-charcoal/70">{t.to}</span>
          <p className="font-semibold text-iwb-green">{contact ? `${contact.name} <${contact.email ?? '—'}>` : '—'}</p>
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
