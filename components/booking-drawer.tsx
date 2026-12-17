'use client'
import type { RaisedTravelerFlag } from '@/lib/traveler-flags'
import { TravelerFlagRow } from '@/components/traveler-flag-row'

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

import { useWorking } from '@/components/working'
import { BookingFiles } from '@/components/booking-files'
import { PauseLabel } from '@/components/pause-label'
import { ReassignLine } from '@/components/reassign'
import { RelatedTasks } from '@/components/tasks'
import type { BookerOption } from '@/lib/team-load'
import type { TripHead } from '@/lib/by-trip'
import { missingFor, recordUrl } from '@/lib/find-more'
import { isCarService, lineDetails, showsSupplier } from '@/lib/line-details'
import { ACTUAL_COST_CURRENCIES, afterBookingKeys, bookedTimeKind, parseCost, type AfterBookingEdit } from '@/lib/after-booking'
import { textMismatch } from '@/lib/booking-changes'
import { digitalItineraryUrl } from '@/lib/workflow'
import { dueChangedByHand, type StepDates } from '@/lib/salesforce/step-dates'

import type { BookingDetail, BookingStage, DrawerTraveller } from '@/lib/salesforce/booking-types'
import { TOUR_TYPES, formatDob, missingDobs } from '@/lib/drawer-travellers'
import { stripHtml } from '@/lib/html-text'
import { RESUME_FALLBACK, SIDE_STAGES, componentIcon, isPause, isTbdSupplier, showsPayments, stepper } from '@/lib/my-work'
import { ComponentIconTile } from '@/components/component-icon'
import { useLocale, useStrings } from '@/lib/i18n/client'
import { partnerEmail } from '@/lib/partner-email'
import { allergiesChecked, isFoodTour, isRestaurant, showsTickets, voucherUrl, websiteFrom } from '@/lib/booking-confirm'
import { cancelLine, changeDueDate, checkAllergies, emailedPartner, loadStepDatesAction, markConfirmed, markSupplierPaid, modify, moveStage, resume, saveConfirmation, saveNote, saveTourDetails, saveCarDetails, saveAfterBooking, type DrawerResult } from '@/app/my-work/actions'
import { BookingChat } from '@/components/booking-chat'
import { DATE_DETAIL_KEYS, taskDate, taskDateTime } from '@/lib/task-date'

/**
 * The booking drawer: where a booker moves a line through its stages. A side panel beside
 * the queue, after the task app prototype: the facts, a TBD / research note when relevant,
 * the booking path as a stepper (click a step to move there), the pause states, the note.
 *
 * The due date is shown but never edited. `IWB_Booking_Stage_Due_Date` recomputes it from
 * the stage on save, so after a stage change this takes the re-read record the server
 * action returns rather than updating optimistically — the booker sees the rule's answer,
 * not the app's guess.
 *
 * On wide screens it stays in view beside the list and scrolls on its own (capped to the window
 * height), so its lower half is reachable without scrolling the whole queue (Peter, Dec 11).
 */
export function BookingDrawer({
  booking,
  onClose,
  flags = [],
  travellers = [],
  reassignOptions,
  tripHead,
  meId = null,
}: {
  booking: BookingDetail
  onClose: () => void
  /** Traveller flags that matter for this line (already filtered by its type). */
  flags?: readonly RaisedTravelerFlag[]
  /** Everyone on the trip, with dates of birth and needs (trip context). */
  travellers?: readonly DrawerTraveller[]
  /** Roles that can reassign (liaison, owners) get an "Assigned to" picker. */
  reassignOptions?: readonly BookerOption[]
  /** Client and travel dates, shown at the top. */
  tripHead?: TripHead
  /** The signed-in Salesforce user, to tell own messages in the conversation. */
  meId?: string | null
}) {
  const t = useStrings()
  const locale = useLocale()
  const w = t.work
  const b = t.booking
  const [current, setCurrent] = useState(booking)
  const [note, setNote] = useState(booking.note ?? '')
  const [car, setCar] = useState({
    pickupPoint: booking.tourMeetingPoint ?? '',
    dropOffPoint: booking.dropOffPoint ?? '',
    driverName: booking.driverName ?? '',
    contactPhone: booking.tourContactPhone ?? '',
  })
  const [tour, setTour] = useState({ meetingPoint: booking.tourMeetingPoint ?? '', contactPhone: booking.tourContactPhone ?? '', guideName: booking.tourGuideName ?? '' })
  const [confirm, setConfirm] = useState({ reservationRef: booking.reservationRef ?? '', ticketNo: booking.ticketNo ?? '', pnr: booking.pnr ?? '' })
  const [after, setAfter] = useState<AfterBookingEdit>(() => afterFrom(booking))
  const [error, setError] = useState<string | null>(null)
  /** A completion check that refused a stage move: shown in the drawer until the next save. */
  const [blocked, setBlocked] = useState<string | null>(null)
  /** Moving to Modify asks what changed first (it goes in the note and the owner's Task). */
  /** Every step's date, from Salesforce's own rule (loaded when the drawer opens, and after saves). */
  const [stepDates, setStepDates] = useState<StepDates | null>(null)
  const datesKey = `${current.id}|${current.stage}|${current.dueDate}`
  useEffect(() => {
    let live = true
    loadStepDatesAction(current.id)
      .then((dates) => live && setStepDates(dates))
      .catch(() => undefined)
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datesKey])
  const dateFor = (stage: string) => stepDates?.steps.find((s) => s.stage === stage)
  /** Large centred panel instead of the side panel; remembered per browser. */
  const [expanded, setExpandedState] = useState(false)
  useEffect(() => {
    if (window.localStorage.getItem('iwb.drawerExpanded') === '1') setExpandedState(true)
  }, [])
  const setExpanded = (next: boolean) => {
    setExpandedState(next)
    window.localStorage.setItem('iwb.drawerExpanded', next ? '1' : '0')
  }
  useEffect(() => {
    if (!expanded) return
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setExpanded(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded])
  const [cancelling, setCancelling] = useState(false)
  const [cancel, setCancel] = useState({ amount: '', reason: '' })
  const [modifying, setModifying] = useState(false)
  const [whatChanged, setWhatChanged] = useState('')
  const working = useWorking()
  const pending = working.busy

  /** Run a save; on success take the re-read record, on refusal show Salesforce's reason. */
  function save(label: string, action: () => Promise<DrawerResult>, onRefused: (message: string) => void = setError) {
    setError(null)
    setBlocked(null)
    void working.run(label, async () => {
      try {
        const result = await action()
        if (!result.ok) {
          onRefused(result.error)
          working.toast(result.error, 'error')
          return
        }
        if (result.detail) {
          setCurrent(result.detail)
          setNote(result.detail.note ?? '')
          setAfter(afterFrom(result.detail))
        }
        working.toast(t.working.saved)
      } catch {
        setError(t.errors.saveFailed)
        working.toast(t.errors.saveFailed, 'error')
      }
    })
  }

  function changeStage(stage: BookingStage) {
    if (stage === current.stage) return
    if (stage === 'Modify') {
      setModifying(true)
      return
    }
    save(t.working.updatingStage, () => moveStage(current.id, stage), setBlocked)
  }

  function submitModify() {
    if (!whatChanged.trim()) return
    save(t.working.updatingStage, () => modify(current.id, whatChanged).then((result) => {
      if (result.ok) {
        setModifying(false)
        setWhatChanged('')
      }
      return result
    }), setBlocked)
  }

  const paused = isPause(current.stage)
  const resumeTo = current.pausedFrom ?? RESUME_FALLBACK

  function commitNote() {
    if (note === (current.note ?? '')) return
    save(t.working.saving, () => saveNote(current.id, note))
  }

  function commitTour() {
    if (tour.meetingPoint.trim() === (current.tourMeetingPoint ?? '') && tour.contactPhone.trim() === (current.tourContactPhone ?? '') && tour.guideName.trim() === (current.tourGuideName ?? '')) return
    save(t.working.saving, () => saveTourDetails(current.id, tour))
  }

  function commitCar() {
    const unchanged =
      car.pickupPoint.trim() === (current.tourMeetingPoint ?? '') &&
      car.dropOffPoint.trim() === (current.dropOffPoint ?? '') &&
      car.driverName.trim() === (current.driverName ?? '') &&
      car.contactPhone.trim() === (current.tourContactPhone ?? '')
    if (unchanged) return
    save(t.working.saving, () => saveCarDetails(current.id, car))
  }

  function commitAfter() {
    const saved = afterFrom(current)
    const changed = (Object.keys(after) as Array<keyof AfterBookingEdit>).some((key) => after[key].trim() !== saved[key])
    if (!changed) return
    save(t.working.saving, () => saveAfterBooking(current.id, after))
  }

  function commitConfirmation() {
    const unchanged =
      confirm.reservationRef.trim() === (current.reservationRef ?? '') &&
      confirm.ticketNo.trim() === (current.ticketNo ?? '') &&
      confirm.pnr.trim() === (current.pnr ?? '')
    if (unchanged) return
    save(t.working.saving, () => saveConfirmation(current.id, confirm))
  }

  const tickets = showsTickets(current.recordType)
  const restaurant = isRestaurant(current.recordType)
  // Food and wine tours need the allergies check too (Derek, Dec 17 2026).
  const foodTour = isFoodTour(current.recordType, [current.libraryName, current.taskTitle, current.name, current.serviceDescription])
  const confirmedWhen = current.reservationConfirmed
    ? taskDateTime(current.reservationConfirmed)
    : null

  // The line's booking details by type (dates, times, room, route, class), from existing Sugati fields.
  const details = lineDetails({ ...current, componentType: current.componentType || current.recordType, pickupPoint: current.tourMeetingPoint })
  const facts: Array<[string, string | null]> = [
    [t.booking.stage, current.stage],
    // Restaurants: the restaurant is the place itself, no separate supplier (team notes, Dec 12 2026).
    [t.booking.supplier, showsSupplier(current.componentType || current.recordType) ? current.supplierName : null],
    ...(details.length ? details.map(([key, value]): [string, string] => [b.details[key] ?? key, DATE_DETAIL_KEYS.has(key) ? taskDate(value) : value]) : [[t.booking.serviceDate, current.serviceDate ? taskDate(current.serviceDate) : null] as [string, string | null]]),
    [w.city, current.whereToGoName],
    // The raw "Phone = …, Email = …" text only when there are no email / phone links below.
    [t.booking.contact, current.supplierEmail || current.supplierPhone ? null : current.supplierContact],
  ]
  const c = t.booking.context
  const description = stripHtml(current.serviceDescription)
  const missing = missingDobs(travellers)

  const panel = (
    <aside
      aria-label={current.taskTitle ?? current.name}
      className={
        expanded
          ? 'flex max-h-[calc(100dvh-4rem)] w-full max-w-[900px] flex-col gap-4 overflow-y-auto overscroll-contain rounded-3xl border border-iwb-sand bg-white p-6 shadow-xl'
          : 'flex w-full min-w-0 flex-[1_1_380px] flex-col gap-4 rounded-3xl border border-iwb-sand bg-white p-5 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:max-h-[calc(100dvh-2rem)] lg:max-w-[520px] lg:overflow-y-auto lg:overscroll-contain'
      }
    >
      {/* Pinned while the drawer body scrolls under it. */}
      <div className="flex items-center justify-between gap-2 lg:sticky lg:-top-5 lg:z-10 lg:-mx-5 lg:-mt-5 lg:bg-white lg:px-5 lg:pb-2 lg:pt-5">
        <span className="flex items-center gap-2">
          <ComponentIconTile kind={componentIcon(current.componentType)} label={current.componentType} large />
          <span className="rounded bg-iwb-sand px-1.5 text-[11px] font-semibold text-iwb-green">{current.componentType}</span>
          <PauseLabel stage={current.stage} from={current.pausedFrom} fromText={w.fromStage} />
          <TravelerFlagRow flags={flags} labels />
        </span>
        <span className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          className="hidden h-11 items-center rounded-lg px-2 text-sm text-iwb-green hover:bg-iwb-canvas lg:flex"
        >
          {expanded ? `⇤ ${w.backToSide}` : `⤢ ${w.expand}`}
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label={w.close}
          className="flex h-11 w-11 items-center justify-center rounded-lg text-iwb-green hover:bg-iwb-canvas"
        >
          ×
        </button>
        </span>
      </div>

      <div>
        {tripHead?.clientName && (
          <p className="text-sm font-semibold uppercase tracking-wider text-iwb-apricot">
            {tripHead.clientName}
            {tripHead.departureDate && <span className="ml-2 font-normal normal-case tracking-normal text-iwb-charcoal/70">{w.travelDates(tripHead.departureDate, tripHead.returnDate)}</span>}
          </p>
        )}
        <h2 className="font-display text-xl font-bold leading-tight text-iwb-green">{current.taskTitle ?? current.name}</h2>
        {current.assigneeName && <p className="text-sm text-iwb-charcoal/80">{t.tasks.forWhom(current.assigneeName)}</p>}
        <p className="mt-1 text-sm text-iwb-charcoal/70">
          {current.tripName}
          {current.tripId && (
            <>
              {' · '}
              <a href={`/trips/${current.tripId}/bookings`} className="text-iwb-green underline underline-offset-2 hover:text-iwb-apricot">
                {c.openTrip}
              </a>
              {' · '}
              {/* The client's details and checklist without leaving the task (Derek, Dec 17 2026). */}
              <a href={`/trips/${current.tripId}/travelers`} target="_blank" rel="noopener noreferrer" className="text-iwb-green underline underline-offset-2 hover:text-iwb-apricot">
                {c.clientInfo} ↗
              </a>
              {' · '}
              <a href={`/trips/${current.tripId}/checklist`} target="_blank" rel="noopener noreferrer" className="text-iwb-green underline underline-offset-2 hover:text-iwb-apricot">
                {c.checklist} ↗
              </a>
              {' · '}
              {/* Side-by-side review: the client's itinerary in a new tab (Peter, Dec 11 2026). */}
              <a
                href={`/trips/${current.tripId}/preview`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-iwb-green underline underline-offset-2 hover:text-iwb-apricot"
              >
                {c.previewTrip} ↗
              </a>
            </>
          )}
        </p>
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
        {facts
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label}>
              <dt className="text-[11px] uppercase tracking-wider text-iwb-charcoal/60">{label}</dt>
              <dd className="mt-0.5 break-words font-medium">{value}</dd>
            </div>
          ))}
      </dl>
      {/* The current step's due date: editable (Peter, Dec 11 2026); the flow sets it again at the next stage. */}
      <div className="-mt-1 text-sm">
        <label className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] uppercase tracking-wider text-iwb-charcoal/60">
            {current.stage === 'Book' ? t.booking.bookBy : t.booking.dueDate}
          </span>
          <input
            type="date"
            value={current.dueDate ?? ''}
            disabled={pending}
            onChange={(event) => event.target.value && save(t.working.saving, () => changeDueDate(current.id, event.target.value))}
            className="rounded-full border border-iwb-sand px-3 py-1 text-sm disabled:opacity-50"
          />
          {current.stage === 'Book' && current.bookByRule && <span className="text-xs text-iwb-charcoal/60">{current.bookByRule}</span>}
        </label>
        {stepDates && dueChangedByHand(stepDates) && (
          <p className="mt-1 text-xs text-amber-800">{t.booking.dueByHand(stepDates.ruleDue!)}</p>
        )}
        <p className="mt-0.5 text-xs text-iwb-charcoal/50">{t.booking.dueDateEditable}</p>
      </div>

      {reassignOptions && (
        <label className="-mt-1 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-[11px] uppercase tracking-wider text-iwb-charcoal/60">{t.reassign.assignTo}</span>
          <ReassignLine
            bookingId={current.id}
            assigneeId={current.assigneeId}
            options={reassignOptions}
            onDone={(detail) => detail && setCurrent(detail)}
          />
        </label>
      )}

      {(current.supplierEmail || current.supplierPhone) && (
        <p className="-mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {current.supplierEmail && (
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                const lead = travellers[0]
                const mail = partnerEmail(
                  {
                    supplierEmail: current.supplierEmail!,
                    service: current.taskTitle ?? current.name,
                    clientSurname: lead ? (lead.name.trim().split(/\s+/).pop() ?? null) : null,
                    fromDate: current.serviceDate,
                    toDate: current.toDate,
                    fromTime: current.fromTime,
                    toTime: current.toTime,
                    travellers: travellers.length || current.tripPax || null,
                    roomType: current.roomType,
                    notes: description || null,
                    reference: current.tripReference,
                    senderName: '',
                  },
                  locale,
                )
                window.location.href = mail.href
                save(t.working.saving, () => emailedPartner(current.id, current.taskTitle ?? current.name))
              }}
              className="rounded-full bg-iwb-green px-3 py-1 font-button font-bold text-xs text-iwb-cream hover:opacity-90 disabled:opacity-50"
            >
              ✉ {b.emailPartner}
            </button>
          )}
          {current.supplierEmail && (
            <a href={`mailto:${current.supplierEmail}`} className="text-iwb-green underline underline-offset-2 hover:text-iwb-apricot">
              ✉ {current.supplierEmail}
            </a>
          )}
          {websiteFrom(current.supplierContact) && (current.supplierEmail || current.supplierPhone) && (
            <a href={websiteFrom(current.supplierContact)!} target="_blank" rel="noopener noreferrer" className="text-iwb-green underline underline-offset-2 hover:text-iwb-apricot">
              ↗ {t.booking.website}
            </a>
          )}
          {current.supplierPhone && (
            <a href={`tel:${current.supplierPhone.replace(/[^\d+]/g, '')}`} className="text-iwb-green underline underline-offset-2 hover:text-iwb-apricot">
              ☎ {current.supplierPhone}
            </a>
          )}
        </p>
      )}

      {(description || current.internalNotes) && (
        <section aria-labelledby="line-text" className="space-y-2 text-sm">
          <h3 id="line-text" className="text-xs font-semibold uppercase tracking-wider text-iwb-charcoal/70">{c.thisService}</h3>
          {description && (
            <div>
              <span className="text-[11px] uppercase tracking-wider text-iwb-charcoal/60">{c.clientText}</span>
              <p className="mt-0.5 whitespace-pre-line text-iwb-charcoal/90">{description}</p>
            </div>
          )}
          {current.internalNotes && (
            <div className="rounded-xl bg-iwb-canvas px-3 py-2">
              <span className="text-[11px] uppercase tracking-wider text-iwb-charcoal/60">{c.builderNotes}</span>
              <p className="mt-0.5 whitespace-pre-line">{current.internalNotes}</p>
            </div>
          )}
        </section>
      )}

      <section aria-labelledby="travellers" className="text-sm">
        <h3 id="travellers" className="text-xs font-semibold uppercase tracking-wider text-iwb-charcoal/70">
          {c.travellers(travellers.length)}
        </h3>
        {travellers.length === 0 ? (
          <p className="mt-1 rounded-xl bg-amber-50 px-3 py-2 text-amber-900">{c.noTravellers}</p>
        ) : (
          <>
            {missing > 0 && <p className="mt-1 text-xs font-semibold text-red-700">{c.missingDobs(missing)}</p>}
            {missing > 0 && TOUR_TYPES.includes(current.recordType ?? '') && (
              // Tours are never blocked for DOBs (Peter, Dec 11 2026): a reminder only.
              <p className="mt-1 rounded-xl bg-amber-50 px-3 py-2 text-amber-900">{c.tourDobNote}</p>
            )}
            <ul className="mt-1 divide-y divide-iwb-sand/60">
              {travellers.map((person) => (
                <li key={person.id} className="py-1.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-medium">{person.name}</span>
                    {person.dob ? (
                      <span className="text-xs text-iwb-charcoal/70">{formatDob(person.dob, locale)}</span>
                    ) : (
                      <span className="rounded bg-red-50 px-1.5 text-xs font-semibold text-red-700">{c.noDob}</span>
                    )}
                  </div>
                  {(person.dietary || person.mobility) && (
                    <div className="text-xs text-iwb-charcoal/70">
                      {[person.dietary && `${c.dietary}: ${person.dietary}`, person.mobility && `${c.mobility}: ${person.mobility}`]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {isTbdSupplier(current.supplierName) && (
        <div className="rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
          <b className="block">{w.tbdTitle}</b>
          {w.tbdNote}
        </div>
      )}
      {current.needsResearch && <div className="rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-900">{w.researchNote}</div>}

      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wider text-iwb-charcoal/70">{w.path}</h3>
        <ol className="ml-2 mt-2 border-l-2 border-iwb-sand">
          {stepper(current.stage, current.pausedFrom ?? null).map((step) => (
            <li key={step.stage}>
              <button
                type="button"
                disabled={pending}
                onClick={() => changeStage(step.stage as BookingStage)}
                className={`-ml-[9px] flex min-h-9 items-center gap-2.5 text-sm disabled:opacity-60 ${
                  step.state === 'current' ? 'font-bold text-iwb-green' : step.state === 'done' ? 'text-iwb-green' : 'text-iwb-charcoal/70'
                }`}
              >
                <span
                  aria-hidden
                  className={`h-3.5 w-3.5 shrink-0 rounded-full border-2 ${
                    step.state === 'done'
                      ? 'border-iwb-green bg-iwb-green'
                      : step.state === 'current'
                        ? 'border-[3px] border-iwb-green bg-white'
                        : 'border-iwb-sand bg-white'
                  }`}
                />
                {step.stage}
                {dateFor(step.stage)?.date && (
                  <span
                    className={`text-xs font-normal ${dateFor(step.stage)!.kind === 'expected' ? 'text-iwb-charcoal/50' : 'text-iwb-charcoal/70'}`}
                    title={t.booking.stepDateKinds[dateFor(step.stage)!.kind]}
                  >
                    · {t.booking.stepDateKinds[dateFor(step.stage)!.kind]} {dateFor(step.stage)!.date}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ol>
      </div>

      {paused && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
          <span>{current.pausedFrom ? w.pausedFrom(current.pausedFrom) : w.pausedUnknown}</span>
          <button
            type="button"
            disabled={pending}
            onClick={() => save(t.working.updatingStage, () => resume(current.id), setBlocked)}
            className="rounded-full bg-iwb-green px-4 py-1.5 font-button font-bold text-sm text-iwb-cream hover:opacity-90 disabled:opacity-50"
          >
            {w.resume(resumeTo)}
          </button>
        </div>
      )}

      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wider text-iwb-charcoal/70">{w.sideStates}</h3>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {SIDE_STAGES.map((stage) => (
            <button
              key={stage}
              type="button"
              disabled={pending}
              onClick={() => changeStage(stage)}
              className={`min-h-9 rounded-full border px-3 text-sm disabled:opacity-60 ${
                current.stage === stage ? 'border-amber-600 bg-amber-100 text-amber-900' : 'border-iwb-sand hover:border-iwb-apricot'
              }`}
            >
              {stage}
            </button>
          ))}
        </div>
        {modifying && (
          <div className="mt-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm">
            <label htmlFor="what-changed" className="font-semibold text-amber-900">
              {w.whatChanged}
            </label>
            <textarea
              id="what-changed"
              value={whatChanged}
              disabled={pending}
              autoFocus
              maxLength={200}
              rows={2}
              onChange={(event) => setWhatChanged(event.target.value)}
              placeholder={w.whatChangedPlaceholder}
              className="mt-1 w-full rounded-xl border border-iwb-sand bg-white px-3 py-2"
            />
            <p className="text-xs text-amber-900/80">{w.whatChangedHint}</p>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                disabled={pending || !whatChanged.trim()}
                onClick={submitModify}
                className="rounded-full bg-iwb-green px-4 py-1.5 font-button font-bold text-sm text-iwb-cream hover:opacity-90 disabled:opacity-50"
              >
                {w.moveToModify}
              </button>
              <button type="button" onClick={() => setModifying(false)} className="rounded-full px-3 py-1.5 text-sm text-iwb-charcoal/70 hover:bg-white">
                {w.cancel}
              </button>
            </div>
          </div>
        )}
      </div>

      {blocked && (
        <div role="alert" className="rounded-xl border border-red-300 bg-red-50 px-3 py-2.5 text-sm text-red-900">
          <b className="block">{b.blocked}</b>
          {blocked}
        </div>
      )}

      <section aria-labelledby="confirmations">
        <h3 id="confirmations" className="text-xs font-semibold uppercase tracking-wider text-iwb-charcoal/70">{b.confirmations}</h3>
        <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
          <label className="col-span-2 sm:col-span-1">
            <span className="text-[11px] uppercase tracking-wider text-iwb-charcoal/60">{b.reservationRef}</span>
            <input
              value={confirm.reservationRef}
              disabled={pending}
              maxLength={100}
              onChange={(event) => setConfirm({ ...confirm, reservationRef: event.target.value })}
              onBlur={commitConfirmation}
              className="mt-0.5 w-full rounded-full border border-iwb-sand px-3 py-1.5 disabled:opacity-50"
            />
          </label>
          {tickets && (
            <>
              <label>
                <span className="text-[11px] uppercase tracking-wider text-iwb-charcoal/60">{b.pnr}</span>
                <input
                  value={confirm.pnr}
                  disabled={pending}
                  maxLength={30}
                  onChange={(event) => setConfirm({ ...confirm, pnr: event.target.value })}
                  onBlur={commitConfirmation}
                  className="mt-0.5 w-full rounded-full border border-iwb-sand px-3 py-1.5 disabled:opacity-50"
                />
              </label>
              <label>
                <span className="text-[11px] uppercase tracking-wider text-iwb-charcoal/60">{b.ticketNo}</span>
                <input
                  value={confirm.ticketNo}
                  disabled={pending}
                  maxLength={255}
                  onChange={(event) => setConfirm({ ...confirm, ticketNo: event.target.value })}
                  onBlur={commitConfirmation}
                  className="mt-0.5 w-full rounded-full border border-iwb-sand px-3 py-1.5 disabled:opacity-50"
                />
              </label>
            </>
          )}
          <label className="col-span-2 flex min-h-9 items-center gap-2">
            <input
              type="checkbox"
              checked={Boolean(current.reservationConfirmed)}
              disabled={pending}
              onChange={(event) => save(t.working.saving, () => markConfirmed(current.id, event.target.checked))}
              className="h-4 w-4 accent-iwb-green"
            />
            <span>{confirmedWhen ? b.confirmedAt(confirmedWhen) : b.confirmed}</span>
          </label>
          {showsPayments(current.stage, current.pausedFrom ?? null) &&
            (['deposit', 'balance'] as const).map((which) => {
              const on = which === 'deposit' ? current.depositPaidOn : current.balancePaidOn
              return (
                <div key={which} className="col-span-2 flex min-h-9 flex-wrap items-center gap-2">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(on)}
                      disabled={pending}
                      onChange={(event) =>
                        save(t.working.saving, () => markSupplierPaid(current.id, which, event.target.checked ? new Date().toISOString().slice(0, 10) : null))
                      }
                      className="h-4 w-4 accent-iwb-green"
                    />
                    <span>{which === 'deposit' ? b.paid.deposit : b.paid.balance}</span>
                  </label>
                  {on && (
                    <input
                      type="date"
                      value={on}
                      disabled={pending}
                      aria-label={b.paid.on}
                      onChange={(event) => event.target.value && save(t.working.saving, () => markSupplierPaid(current.id, which, event.target.value))}
                      className="rounded-full border border-iwb-sand px-2 py-0.5 text-xs disabled:opacity-50"
                    />
                  )}
                </div>
              )
            })}
          {(restaurant || foodTour) && (
            <label className="col-span-2 flex min-h-9 items-center gap-2">
              <input
                type="checkbox"
                checked={allergiesChecked(current.note)}
                // Ticking writes a dated line into the note; untick by editing the note.
                disabled={pending || allergiesChecked(current.note)}
                onChange={() => save(t.working.saving, () => checkAllergies(current.id))}
                className="h-4 w-4 accent-iwb-green"
              />
              <span>{allergiesChecked(current.note) ? b.allergiesDone : b.allergies}</span>
            </label>
          )}
          {voucherUrl(current.supplierVoucher) && (
            <a
              href={voucherUrl(current.supplierVoucher)!}
              target="_blank"
              rel="noopener noreferrer"
              className="col-span-2 text-sm text-iwb-green underline underline-offset-2 hover:text-iwb-apricot"
            >
              {b.voucher} ↗
            </a>
          )}
        </div>
      </section>

      <section aria-labelledby="after-booking" className="text-sm">
        <h3 id="after-booking" className="text-xs font-semibold uppercase tracking-wider text-iwb-charcoal/70">{b.after.title}</h3>
        <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2">
          {afterBookingKeys(current.componentType || current.recordType).map((key) => {
            const input = 'mt-0.5 w-full rounded-full border border-iwb-sand px-3 py-1.5 disabled:opacity-50'
            const label = 'text-[11px] uppercase tracking-wider text-iwb-charcoal/60'
            if (key === 'actualCost')
              return (
                <div key={key} className="col-span-2 grid grid-cols-[1fr_6rem] gap-x-3">
                  <label>
                    <span className={label}>{b.after.actualCost}</span>
                    <input
                      value={after.actualCost}
                      disabled={pending}
                      inputMode="decimal"
                      onChange={(event) => setAfter({ ...after, actualCost: event.target.value })}
                      onBlur={commitAfter}
                      className={input}
                    />
                  </label>
                  <label>
                    <span className={label}>{b.after.currency}</span>
                    <select
                      value={after.actualCostCurrency}
                      disabled={pending}
                      onChange={(event) => setAfter({ ...after, actualCostCurrency: event.target.value })}
                      onBlur={commitAfter}
                      className={input}
                    >
                      {ACTUAL_COST_CURRENCIES.map((code) => (
                        <option key={code} value={code}>
                          {code}
                        </option>
                      ))}
                    </select>
                  </label>
                  <PricedLine priced={current.priced ?? null} actual={after.actualCost} actualCurrency={after.actualCostCurrency} />
                </div>
              )
            if (key === 'serviceDate')
              return (
                <label key={key} className="col-span-2 sm:col-span-1">
                  <span className={label}>{b.after.serviceDate}</span>
                  <input
                    type="date"
                    value={after.serviceDate}
                    disabled={pending}
                    onChange={(event) => setAfter({ ...after, serviceDate: event.target.value })}
                    onBlur={commitAfter}
                    className={input}
                  />
                </label>
              )
            const time = key === 'arrivalTime' || key === 'bookedTime'
            const wide = key === 'seats' || key === 'cardUsed' || key === 'bookedTime'
            return (
              <label key={key} className={wide ? 'col-span-2' : 'col-span-2 sm:col-span-1'}>
                <span className={label}>{key === 'bookedTime' ? b.after.bookedTimeFor[bookedTimeKind(current.componentType || current.recordType)] : b.after[key]}</span>
                <input
                  type={time ? 'time' : 'text'}
                  value={after[key]}
                  disabled={pending}
                  maxLength={key === 'cardUsed' ? 20 : key === 'trainNumber' ? 50 : key === 'travelClass' ? 100 : 255}
                  placeholder={key === 'seats' ? b.after.seatsPlaceholder : key === 'cardUsed' ? b.after.cardUsedPlaceholder : undefined}
                  onChange={(event) => setAfter({ ...after, [key]: event.target.value })}
                  onBlur={commitAfter}
                  className={input}
                />
                {key === 'bookedTime' && <span className="mt-0.5 block text-xs text-iwb-charcoal/50">{b.after.bookedTimeHint}</span>}
                {key === 'bookedTime' && textMismatch(current.serviceDescription, current.fromTime) && (
                  <span className="mt-0.5 block rounded-lg bg-amber-50 px-2 py-1 text-xs text-amber-900">
                    {b.after.mismatch(textMismatch(current.serviceDescription, current.fromTime)!.textTimes.join(', '), current.fromTime!.slice(0, 5))}
                  </span>
                )}
              </label>
            )
          })}
        </div>
      </section>

      {TOUR_TYPES.includes(current.recordType ?? '') && (
        <section aria-labelledby="tour-details" className="text-sm">
          <h3 id="tour-details" className="text-xs font-semibold uppercase tracking-wider text-iwb-charcoal/70">{b.tour.title}</h3>
          <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2">
            <label className="col-span-2">
              <span className="text-[11px] uppercase tracking-wider text-iwb-charcoal/60">{b.tour.meetingPoint}</span>
              <input
                value={tour.meetingPoint}
                disabled={pending}
                maxLength={255}
                placeholder={current.libraryMeetingPoint ?? ''}
                onChange={(event) => setTour({ ...tour, meetingPoint: event.target.value })}
                onBlur={commitTour}
                className="mt-0.5 w-full rounded-full border border-iwb-sand px-3 py-1.5 disabled:opacity-50"
              />
            </label>
            <label className="col-span-2 sm:col-span-1">
              <span className="text-[11px] uppercase tracking-wider text-iwb-charcoal/60">{b.tour.guideName}</span>
              <input
                value={tour.guideName}
                disabled={pending}
                maxLength={120}
                onChange={(event) => setTour({ ...tour, guideName: event.target.value })}
                onBlur={commitTour}
                className="mt-0.5 w-full rounded-full border border-iwb-sand px-3 py-1.5 disabled:opacity-50"
              />
            </label>
            <label className="col-span-2 sm:col-span-1">
              <span className="text-[11px] uppercase tracking-wider text-iwb-charcoal/60">{b.tour.phone}</span>
              <input
                value={tour.contactPhone}
                disabled={pending}
                maxLength={40}
                inputMode="tel"
                onChange={(event) => setTour({ ...tour, contactPhone: event.target.value })}
                onBlur={commitTour}
                className="mt-0.5 w-full rounded-full border border-iwb-sand px-3 py-1.5 disabled:opacity-50"
              />
            </label>
          </div>
          {(current.libraryMeetingPoint || current.libraryGuideContact) && (
            <p className="mt-1 text-xs text-iwb-charcoal/60">
              {b.tour.usual}: {[current.libraryMeetingPoint, current.libraryGuideContact].filter(Boolean).join(' · ')}
            </p>
          )}
          <p className="mt-1 text-xs text-iwb-charcoal/50">{b.tour.hint}</p>
        </section>
      )}

      {isCarService(current.componentType || current.recordType) && (
        <section aria-labelledby="car-details" className="text-sm">
          <h3 id="car-details" className="text-xs font-semibold uppercase tracking-wider text-iwb-charcoal/70">{b.car.title}</h3>
          <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2">
            {(
              [
                ['pickupPoint', b.car.pickupPoint, 255, 'col-span-2'],
                ['dropOffPoint', b.car.dropOffPoint, 255, 'col-span-2'],
                ['driverName', b.car.driverName, 255, 'col-span-2 sm:col-span-1'],
                ['contactPhone', b.car.phone, 40, 'col-span-2 sm:col-span-1'],
              ] as const
            ).map(([key, label, max, span]) => (
              <label key={key} className={span}>
                <span className="text-[11px] uppercase tracking-wider text-iwb-charcoal/60">{label}</span>
                <input
                  value={car[key]}
                  disabled={pending}
                  maxLength={max}
                  inputMode={key === 'contactPhone' ? 'tel' : undefined}
                  onChange={(event) => setCar({ ...car, [key]: event.target.value })}
                  onBlur={commitCar}
                  className="mt-0.5 w-full rounded-full border border-iwb-sand px-3 py-1.5 disabled:opacity-50"
                />
              </label>
            ))}
          </div>
          <p className="mt-1 text-xs text-iwb-charcoal/50">{b.car.hint}</p>
        </section>
      )}

      {current.bookingStatus === 'Cancelled' ? (
        <div role="status" className="rounded-xl border border-red-300 bg-red-50 px-3 py-2.5 text-sm text-red-900">
          <b className="block">{b.cancel.cancelled}</b>
          {current.cancellationAmount !== null && b.cancel.amountWas(current.cancellationAmount.toFixed(2))}
        </div>
      ) : cancelling ? (
        <section aria-label={b.cancel.title} className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm">
          <h3 className="font-semibold text-red-900">{b.cancel.title}</h3>
          <label className="mt-2 block">
            <span className="text-[11px] uppercase tracking-wider text-red-900/70">{b.cancel.amount}</span>
            <input
              value={cancel.amount}
              inputMode="decimal"
              disabled={pending}
              onChange={(event) => setCancel({ ...cancel, amount: event.target.value })}
              placeholder="0"
              className="mt-0.5 w-full rounded-full border border-iwb-sand bg-white px-3 py-1.5"
            />
          </label>
          <label className="mt-2 block">
            <span className="text-[11px] uppercase tracking-wider text-red-900/70">{b.cancel.reason}</span>
            <input
              value={cancel.reason}
              maxLength={150}
              disabled={pending}
              onChange={(event) => setCancel({ ...cancel, reason: event.target.value })}
              className="mt-0.5 w-full rounded-full border border-iwb-sand bg-white px-3 py-1.5"
            />
          </label>
          <p className="mt-1 text-xs text-red-900/80">{b.cancel.hint}</p>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              disabled={pending || !cancel.reason.trim()}
              onClick={() => {
                if (!window.confirm(b.cancel.confirm)) return
                save(t.working.saving, () =>
                  cancelLine(current.id, cancel.amount, cancel.reason).then((result) => {
                    if (result.ok) setCancelling(false)
                    return result
                  }),
                )
              }}
              className="rounded-full bg-red-700 px-4 py-1.5 font-button font-bold text-sm text-white hover:opacity-90 disabled:opacity-50"
            >
              {b.cancel.do}
            </button>
            <button type="button" onClick={() => setCancelling(false)} className="rounded-full px-3 py-1.5 text-sm text-red-900/80 hover:bg-white">
              {w.cancel}
            </button>
          </div>
        </section>
      ) : null}

      <section aria-labelledby="find-more" className="rounded-xl border border-iwb-sand bg-iwb-canvas/50 p-3 text-sm">
        <h3 id="find-more" className="text-xs font-semibold uppercase tracking-wider text-iwb-charcoal/70">{c.findMore}</h3>
        <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
          {current.supplierId && (
            <li><a href={recordUrl('sugati__Supplier__c', current.supplierId)} target="_blank" rel="noopener noreferrer" className="text-iwb-green underline underline-offset-2 hover:text-iwb-apricot">{c.supplierInSalesforce} ↗</a></li>
          )}
          {(current.supplierWebsite || websiteFrom(current.supplierContact)) && (
            <li><a href={/^https?:\/\//i.test(current.supplierWebsite ?? '') ? current.supplierWebsite! : (websiteFrom(current.supplierContact) ?? `https://${current.supplierWebsite}`)} target="_blank" rel="noopener noreferrer" className="text-iwb-green underline underline-offset-2 hover:text-iwb-apricot">{t.booking.website} ↗</a></li>
          )}
          {current.libraryId && (
            <li><a href={recordUrl('sugati__Activity__c', current.libraryId)} target="_blank" rel="noopener noreferrer" className="text-iwb-green underline underline-offset-2 hover:text-iwb-apricot">{c.library(current.libraryName ?? '')} ↗</a></li>
          )}
          <li><a href={recordUrl('sugati__Supplier_Booking__c', current.id)} target="_blank" rel="noopener noreferrer" className="text-iwb-green underline underline-offset-2 hover:text-iwb-apricot">{c.lineInSalesforce} ↗</a></li>
          {current.tripId && (
            <>
              <li><a href={`/trips/${current.tripId}/preview`} target="_blank" rel="noopener noreferrer" className="text-iwb-green underline underline-offset-2 hover:text-iwb-apricot">{c.previewTrip} ↗</a></li>
              <li><a href={digitalItineraryUrl(current.tripId, null)} target="_blank" rel="noopener noreferrer" className="text-iwb-green underline underline-offset-2 hover:text-iwb-apricot">{c.digitalItinerary} ↗</a></li>
            </>
          )}
        </ul>
        {missingFor(current, travellers).length > 0 && (
          <div className="mt-2 text-amber-900">
            <b className="text-xs uppercase tracking-wider">{c.missing}</b>
            <ul className="ml-4 list-disc">
              {missingFor(current, travellers).map((key) => (
                <li key={key}>{c.missingItems[key]}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <BookingFiles bookingId={current.id} />

      <RelatedTasks
        relatedIds={[current.id]}
        choices={[
          { id: current.id, label: t.tasks.relatedLine(current.taskTitle ?? current.name) },
          ...(current.tripId ? [{ id: current.tripId, label: t.tasks.relatedTrip(current.tripName ?? '') }] : []),
          { id: null, label: t.tasks.relatedNone },
        ]}
      />

      <BookingChat bookingId={current.id} meId={meId} />

      <div>
        <label htmlFor="note" className="text-xs font-semibold uppercase tracking-wider text-iwb-charcoal/70">
          {t.booking.note}
        </label>
        <textarea
          id="note"
          value={note}
          disabled={pending}
          onChange={(event) => setNote(event.target.value)}
          onBlur={commitNote}
          placeholder={t.booking.notePlaceholder}
          maxLength={255}
          rows={3}
          className="mt-1 w-full rounded-2xl border border-iwb-sand px-3 py-2 text-sm disabled:opacity-50"
        />
      </div>

      {current.finalDetails && (
        <div>
          <span className="text-xs font-semibold uppercase tracking-wider text-iwb-charcoal/70">{t.booking.finalDetails}</span>
          {/* Authored by the IWB team in Salesforce, not user input. */}
          <div className="mt-1 text-sm text-iwb-charcoal/80" dangerouslySetInnerHTML={{ __html: current.finalDetails }} />
        </div>
      )}

      {error && <p className="text-sm text-red-700">{error}</p>}
      {current.bookingStatus !== 'Cancelled' && !cancelling && (
        <button type="button" disabled={pending} onClick={() => setCancelling(true)} className="self-start text-sm text-red-700 underline underline-offset-2 hover:text-red-900 disabled:opacity-50">
          {b.cancel.open}
        </button>
      )}
    </aside>
  )

  // Expanded (Peter, Dec 11 2026): the same drawer as a large centred panel over a dimmed page,
  // portalled to <body> so nothing in the list can paint over it. Esc or the backdrop goes back.
  if (expanded && typeof document !== 'undefined') {
    return createPortal(
      <div
        role="dialog"
        aria-modal="true"
        aria-label={current.taskTitle ?? current.name}
        className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 p-4 pt-8"
        onClick={(event) => event.target === event.currentTarget && setExpanded(false)}
      >
        {panel}
      </div>,
      document.body,
    )
  }
  return panel
}

/** The After booking form's values from the saved line. */
function afterFrom(detail: BookingDetail): AfterBookingEdit {
  return {
    serviceDate: detail.serviceDate ?? '',
    trainNumber: detail.trainNumber ?? '',
    travelClass: detail.travelClass ?? '',
    arrivalTime: detail.toTime ?? '',
    seats: detail.seats ?? '',
    bookedTime: detail.fromTime ?? '',
    cardUsed: detail.cardUsed ?? '',
    actualCost: detail.actualCost === null ? '' : String(detail.actualCost),
    actualCostCurrency: detail.actualCostCurrency ?? 'EUR',
  }
}

/** The priced cost and client price beside what the booker paid (Derek, Dec 17 2026). */
function PricedLine({
  priced,
  actual,
  actualCurrency,
}: {
  priced: { net: number | null; netCurrency: string | null; sell: number | null; sellCurrency: string | null } | null
  actual: string
  actualCurrency: string
}) {
  const b = useStrings().booking
  if (!priced || (priced.net === null && priced.sell === null)) return <p className="col-span-2 mt-1 text-xs text-iwb-charcoal/60">{b.after.notPriced}</p>
  const money = (value: number | null, currency: string | null) => (value === null ? '—' : `${currency ?? ''} ${value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`.trim())
  const paid = parseCost(actual)
  const sameCurrency = priced.netCurrency && priced.netCurrency.toUpperCase() === actualCurrency.toUpperCase()
  const diff = paid !== null && !Number.isNaN(paid) && priced.net !== null && sameCurrency ? Math.round((paid - priced.net) * 100) / 100 : null
  return (
    <p className="col-span-2 mt-1 text-xs text-iwb-charcoal/70">
      {b.after.priced(money(priced.net, priced.netCurrency), money(priced.sell, priced.sellCurrency))}
      {diff !== null && diff !== 0 && (
        <span className={`block ${diff > 0 ? 'text-red-700' : 'text-emerald-800'}`}>{b.after.difference(`${diff > 0 ? '+' : ''}${money(diff, priced.netCurrency)}`)}</span>
      )}
    </p>
  )
}
