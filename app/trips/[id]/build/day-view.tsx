'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'

import {
  PLACE_KINDS,
  PRICED_KINDS,
  newLineTitle,
  addDays,
  buildOutline,
  buildRows,
  daysWithPlace,
  inOrder,
  kindOf,
  lineLabel,
  placeKey,
  reorderKeys,
  rowTime,
  timeBetween,
  type DayLine,
  type Row,
  type RowKind,
  rowMissingEnds,
  weekdayDate,
  RECORD_TYPE_FOR_KIND,
  clientTextLine,
  isMenuLine,
  menuLineTitle,
  MENU_LINES,
} from '@/lib/day-view'
import type { LibraryPlace } from '@/lib/salesforce/day-lines'
import type { SupplierOption } from '@/lib/salesforce/suppliers'
import { checkWhen, describeWhen, type LineWhen } from '@/lib/line-times'
import { noteChanges, rowNote } from '@/lib/line-notes'
import {
  checkTransport,
  describeTransport,
  isFlight,
  missingEnds,
  needsFromTo,
  type PlaceRef,
  type TransportChange,
  type TransportPlace,
} from '@/lib/line-transport'
import type { Locale } from '@/lib/i18n'
import { useLocale, useStrings } from '@/lib/i18n/client'
import { decodeEntities, stripHtml, toHtml } from '@/lib/html-text'
import { hasRichFormatting } from '@/lib/itinerary-text'
import { PHOTO_ACCEPT, photoParent } from '@/lib/library-photo'
import { EXTRA_CATEGORIES, NEW_ITEM_KINDS, PLACE_CATEGORY, checkNewItem, objectFor, type NewItemInput, type RankedSimilar } from '@/lib/new-library-item'
import { distanceKm, formatDistance, mapEmbedUrl, mapPrecision, mapsUrl } from '@/lib/line-media'
import { appendParagraph, placeholdersIn, tourContactText } from '@/lib/tour-contact'
import { textMismatch } from '@/lib/booking-changes'
import { SUPPLIER_DIRECTORY_URL } from '@/lib/find-more'
import { flagsForLine, type RaisedTravelerFlag } from '@/lib/traveler-flags'
import { TravelerFlagRow } from '@/components/traveler-flag-row'
import { useWorking } from '@/components/working'
import {
  addClientOption,
  addLine,
  clearTestTrip,
  includePlace,
  libraryFor,
  moveRow,
  removeRow,
  addCityRecommendations,
  reorderDayRows,
  roomTypesFor,
  saveRoomType,
  saveTourContact,
  saveAtAGlance,
  suppliersFor,
  changeSupplier,
  addSupplierToLine,
  saveSupplierContact,
  savePlaces,
  saveRail,
  saveText,
  carriers,
  saveNotes,
  saveTransport,
  saveWhen,
  transportPlaces,
  setRowTime,
  previewLibraryRefresh,
  refreshTripText,
  refreshLineText,
  similarLibraryItems,
  addLibraryItem,
  saveDayTitle,
  placePreview,
  linePhotos,
  removeLinePhoto,
  saveLocation,
  type EditResult,
  type LinePhoto,
  type Slot,
} from './actions'

interface Props {
  tripId: string
  lines: DayLine[]
  departureDate: string | null
  glutenFree: boolean
  /** Traveller flags rolled up for the trip; each line shows those that apply to its record type. */
  travelerFlags?: RaisedTravelerFlag[]
  /** Salesforce address, for "Open supplier". */
  salesforceUrl?: string
  /** Open on this day (Preview → Build). */
  initialDay?: number
  /** Open this line's panel (Preview → Build). */
  initialLine?: string
  cities: Array<{ id: string; name: string }>
  /** Enquiry call notes, for the library's "From the call" filter. */
  callNotes: string
  /** TEST- trips only: offer to clear every line and start again from a template. */
  canClear?: boolean
  /** Rows for the client's Recommendations section (not on a day), shown as a count only. */
  parkedCount?: number
}

const TILE_COLOURS: Record<RowKind, string> = {
  stay: 'bg-iwb-green text-iwb-canvas',
  car: 'bg-iwb-charcoal text-white',
  tour: 'bg-iwb-apricot text-iwb-green',
  lunch: 'bg-amber-100 text-amber-900',
  drinks: 'bg-rose-100 text-rose-900',
  gelato: 'bg-sky-100 text-sky-900',
  dinner: 'bg-violet-100 text-violet-900',
  rail: 'bg-emerald-100 text-emerald-900',
  travel: 'bg-stone-200 text-stone-800',
  sight: 'bg-lime-100 text-lime-900',
  note: 'bg-iwb-sand text-iwb-charcoal',
}

/** lineId: the option shown in a priced row's panel (default the included one). */
type Panel = { anchor: string; day: number; kind: RowKind; recordTypeName?: string; lineId?: string }

// Client text: HTML in Salesforce, plain text in the box (lib/html-text.ts, tested).

/** A stay's room type when none is set (meeting notes, Dec 10): clients may ask for another. */
const DEFAULT_ROOM_TYPE = 'Standard'

export function DayView({ tripId, lines, departureDate, glutenFree, travelerFlags = [], salesforceUrl = '', initialDay, initialLine, cities, callNotes, canClear = false, parkedCount = 0 }: Props) {
  const all = useStrings()
  const locale = useLocale()
  const t = all.dayView
  const router = useRouter()
  const context = { glutenFree }
  const outline = useMemo(() => buildOutline(lines, departureDate, context), [lines, departureDate, glutenFree]) // eslint-disable-line react-hooks/exhaustive-deps
  const days = outline.flatMap((group) => group.days)
  const firstBusy = days.find((d) => d.day > 1 && d.lineCount > 0)?.day ?? 1
  const linked = initialLine ? lines.find((line) => line.id === initialLine) ?? null : null
  const [selected, setSelected] = useState(
    linked?.day ?? (initialDay && days.some((d) => d.day === initialDay) ? initialDay : firstBusy),
  )
  const [panel, setPanel] = useState<Panel | null>(() =>
    linked && linked.day !== null
      ? { anchor: linked.id, day: linked.day, kind: kindOf(linked.recordTypeName), recordTypeName: linked.recordTypeName }
      : null,
  )
  // A move shown at once while it saves in the background (Derek: drag-and-drop felt slow).
  // Cleared when fresh lines arrive from Salesforce, or put back if the save fails.
  const [pending, setPending] = useState<{ day: number; keys: string[] } | null>(null)
  useEffect(() => setPending(null), [lines])
  // Saves show the shared working overlay and toasts (components/working.tsx).
  const working = useWorking()
  const busy = working.busy
  const setToast = (toast: { text: string; error?: boolean } | null) => {
    if (toast) working.toast(toast.text, toast.error ? 'error' : 'success')
  }

  const summary = days.find((d) => d.day === selected) ?? days[0]
  const dayLines = lines.filter((line) => line.day === selected)
  const rows = inOrder(buildRows(dayLines, context), pending?.day === selected ? pending.keys : null)
  const maxDay = Math.max(1, ...days.map((d) => d.day))

  const slotFor = (kind: RowKind, row: Row | null, day = selected): Slot => {
    const info = days.find((d) => d.day === day)
    const date = info?.date ?? (departureDate ? addDays(departureDate, day - 1) : null)
    const first = row?.included ?? row?.lines[0] ?? null
    return {
      day,
      kind,
      whereToGoId: first?.whereToGoId ?? info?.whereToGoId ?? null,
      fromDate: first?.fromDate ?? date,
      toDate: first?.toDate ?? (kind === 'stay' && date ? addDays(date, 1) : date),
    }
  }

  /** Run an edit, refresh the page data, and show "Sugati lines before → after". */
  function run(action: () => Promise<EditResult>, after?: (result: EditResult & { ok: true }) => void) {
    const before = lines.length
    void working.run(all.working.saving, async () => {
      try {
        const result = await action()
        if (result.ok) {
          setToast({ text: t.toast(before, result.lineCount) })
          after?.(result)
          router.refresh()
        } else {
          setToast({ text: `${t.failed} (${result.error})`, error: true })
        }
      } catch (thrown) {
        // The request itself died: show it, and reload what Salesforce now holds.
        setToast({ text: `${t.failed} (${thrown instanceof Error ? thrown.message : String(thrown)})`, error: true })
        router.refresh()
      }
    })
  }

  /**
   * "Refresh hotel, tour and city text from the library": asks first, saying how many lines change and
   * how many hand-edited ones are kept, then re-plans and writes on the server.
   */
  async function refreshFromLibrary() {
    const preview = await previewLibraryRefresh(tripId)
    if (!preview.ok) {
      setToast({ text: `${t.failed} (${preview.error})`, error: true })
      return
    }
    if (preview.changes === 0) {
      setToast({ text: t.refreshNothing(preview.kept) })
      return
    }
    if (window.confirm(t.refreshConfirm(preview.changes, preview.kept))) run(() => refreshTripText(tripId))
  }

  /**
   * Reorder a day's rows optimistically: the list changes at once, the save runs in the
   * background (no overlay), a toast confirms, and a failure puts the old order back.
   */
  function reorder(
    ordered: Row[],
    then?: () => Promise<EditResult>,
    // What Undo puts back: by default the order on screen now. null = this is the undo itself.
    undo: { ordered: Row[]; then?: () => Promise<EditResult> } | null = { ordered: rows },
  ) {
    const day = selected
    setPending({ day, keys: ordered.map((r) => r.key) })
    const started = performance.now()
    void (async () => {
      try {
        let result = await reorderDayRows(tripId, ordered.map((r) => r.lineIds))
        if (result.ok && then) result = await then()
        console.info(`[build] order saved in ${Math.round(performance.now() - started)} ms`)
        if (result.ok) {
          if (undo) working.toast(t.orderSaved, 'success', { label: t.undo, onClick: () => reorder(undo.ordered, undo.then, null) })
          else working.toast(t.moveUndone)
          router.refresh()
        } else {
          setPending(null)
          working.toast(`${t.failed} (${result.error})`, 'error')
        }
      } catch (thrown) {
        setPending(null)
        working.toast(`${t.failed} (${thrown instanceof Error ? thrown.message : String(thrown)})`, 'error')
        router.refresh()
      }
    })()
  }

  function addFromMenu(choice: string) {
    // One choice per Sugati component (Derek, Dec 17 2026): note, walk or taxi, rental car…
    if (isMenuLine(choice)) {
      const menu = MENU_LINES[choice]
      const city = days.find((d) => d.day === selected)?.cityName ?? null
      run(
        () => addLine(tripId, slotFor(menu.kind, null), menuLineTitle(choice, city), choice),
        (result) => result.lineId && setPanel({ anchor: result.lineId, day: selected, kind: menu.kind }),
      )
      return
    }
    const kind = (choice === 'checkOut' || choice === 'freeTime' ? 'note' : choice) as RowKind
    if (PLACE_KINDS.includes(kind)) {
      const recordTypeName = { lunch: 'Lunch Options', drinks: 'Aperitivo Time', gelato: 'Recommendation', dinner: 'Walk In Dinner Options' }[kind as 'lunch']
      setPanel({ anchor: `places:${recordTypeName}`, day: selected, kind, recordTypeName })
      return
    }
    // A city guide or attraction comes from the library: the panel opens on the library list.
    if (kind === 'sight') {
      setPanel({ anchor: 'new:sight', day: selected, kind, recordTypeName: RECORD_TYPE_FOR_KIND.sight })
      return
    }
    // A new stay or tour starts with a readable title ("Hotel in Rome"), not the TBD
    // placeholder supplier's name; the panel opens on it to rename (team notes, Dec 15 2026).
    const city = days.find((d) => d.day === selected)?.cityName ?? null
    const title =
      choice === 'checkOut'
        ? 'Check Out'
        : choice === 'freeTime'
          ? t.add.freeTime
          : (newLineTitle(kind, city) ?? '')
    run(
      () => addLine(tripId, slotFor(kind, null), title),
      (result) => result.lineId && setPanel({ anchor: result.lineId, day: selected, kind }),
    )
  }

  /**
   * Put a place on a day (City picks "Add to Day n", or a drop). Places join the day's row of
   * their type; a stay or transfer resolves a TBD row or becomes a client option of the
   * included one; an experience resolves a TBD tour or adds a line. Dropped on a row of the
   * same component, the place joins that row.
   */
  function addPlaceToDay(kind: RowKind, place: LibraryPlace, cityId: string, day: number, target?: Row | null) {
    const dayRows = day === selected ? rows : buildRows(lines.filter((l) => l.day === day), context)
    if (dayRows.some((row) => row.lines.some((l) => l.activityId === place.id || (place.field === 'supplier' && l.supplierId === place.id)))) {
      setToast({ text: t.picks.alreadyHere, error: true })
      return
    }
    const sameKind = target && target.kind === kind ? target : null
    const tbdRow = sameKind?.status.kind === 'tbd' ? sameKind : dayRows.find((r) => r.kind === kind && r.status.kind === 'tbd' && r.included)
    const pricedRow = sameKind ?? dayRows.find((r) => r.kind === kind && PRICED_KINDS.includes(kind)) ?? null
    if (tbdRow?.included) {
      return run(() => includePlace(tripId, { ...slotFor(kind, tbdRow, day), whereToGoId: cityId }, place, tbdRow.included!.id))
    }
    // One stay / one car per slot: a second choice is a client option. Experiences add up.
    if (pricedRow?.included && (kind === 'stay' || kind === 'car' || (kind === 'tour' && sameKind))) {
      return run(() => addClientOption(tripId, { ...slotFor(kind, pricedRow, day), whereToGoId: cityId }, pricedRow.included!.id, place))
    }
    return run(() => includePlace(tripId, { ...slotFor(kind, null, day), whereToGoId: cityId }, place, null))
  }

  // Drag and drop (step 4). Payloads travel as JSON in a private MIME type.
  const DRAG_TYPE = 'application/x-iwb-build'
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  type Dragged = { type: 'place'; kind: RowKind; place: LibraryPlace; cityId: string } | { type: 'row'; key: string; day: number }
  const readDrag = (event: React.DragEvent): Dragged | null => {
    try {
      return JSON.parse(event.dataTransfer.getData(DRAG_TYPE)) as Dragged
    } catch {
      return null
    }
  }
  const allowDrop = (id: string) => (event: React.DragEvent) => {
    if (!event.dataTransfer.types.includes(DRAG_TYPE)) return
    event.preventDefault()
    event.stopPropagation()
    setDropTarget(id)
  }
  // Over a row: the top half drops above it, the bottom half below; the drop line shows which.
  const dropPosition = (event: React.DragEvent): 'before' | 'after' => {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
    return event.clientY < box.top + box.height / 2 ? 'before' : 'after'
  }
  const allowDropOnRow = (key: string) => (event: React.DragEvent) => {
    if (!event.dataTransfer.types.includes(DRAG_TYPE)) return
    event.preventDefault()
    event.stopPropagation()
    const id = `row-${key}:${dropPosition(event)}`
    if (dropTarget !== id) setDropTarget(id)
  }

  function dropOnDay(event: React.DragEvent, day: number) {
    event.preventDefault()
    event.stopPropagation()
    setDropTarget(null)
    const dragged = readDrag(event)
    if (!dragged) return
    if (dragged.type === 'place') return addPlaceToDay(dragged.kind, dragged.place, dragged.cityId, day)
    const row = buildRows(lines.filter((l) => l.day === dragged.day), context).find((r) => r.key === dragged.key)
    if (row && dragged.day !== day) run(() => moveRow(tripId, row.lineIds, day))
  }

  function dropOnRow(event: React.DragEvent, target: Row) {
    event.preventDefault()
    event.stopPropagation()
    setDropTarget(null)
    const dragged = readDrag(event)
    if (!dragged) return
    if (dragged.type === 'place') return addPlaceToDay(dragged.kind, dragged.place, dragged.cityId, selected, target)
    if (dragged.day !== selected) {
      const row = buildRows(lines.filter((l) => l.day === dragged.day), context).find((r) => r.key === dragged.key)
      if (row) run(() => moveRow(tripId, row.lineIds, selected))
      return
    }
    const keys = placeKey(rows.map((r) => r.key), dragged.key, target.key, dropPosition(event))
    if (keys.join() === rows.map((r) => r.key).join()) return
    const byKey = new Map(rows.map((r) => [r.key, r]))
    const ordered = keys.map((key) => byKey.get(key)!)
    const moved = byKey.get(dragged.key)!
    const index = ordered.indexOf(moved)
    // A timed row (train, transfer with a time) gets a time that fits its new neighbours.
    const time = rowTime(moved) ? timeBetween(ordered.slice(0, index).map(rowTime).filter(Boolean).pop() ?? null, ordered.slice(index + 1).map(rowTime).find(Boolean) ?? null) : null
    const oldTime = rowTime(moved)
    const timeChanges = Boolean(time && time !== oldTime)
    reorder(ordered, timeChanges ? () => setRowTime(tripId, moved.lineIds, time!) : undefined, {
      ordered: rows,
      // Undo also puts the old time back when the move changed it.
      then: timeChanges && oldTime ? () => setRowTime(tripId, moved.lineIds, oldTime) : undefined,
    })
  }

  const panelRow = panel
    ? rows.find((row) => row.key === panel.anchor || row.lineIds.includes(panel.anchor)) ?? null
    : null

  return (
    <div className="grid gap-6 p-6 lg:grid-cols-[16rem_minmax(0,1fr)] xl:grid-cols-[15rem_minmax(0,1fr)_20rem]">
      {/* Outline */}
      <nav className="space-y-4">
        {outline.map((group, index) => (
          <div key={index}>
            <h3 className="font-display text-xs uppercase tracking-wide text-iwb-charcoal/70">
              {group.cityName ?? t.beforeFirstStay}
            </h3>
            <ul className="mt-1 space-y-1">
              {group.days.map((day) => (
                <li key={day.day}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelected(day.day)
                      setPanel(null)
                    }}
                    onDragOver={allowDrop(`day-${day.day}`)}
                    onDragLeave={() => setDropTarget(null)}
                    onDrop={(event) => dropOnDay(event, day.day)}
                    className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm ${
                      day.day === selected ? 'bg-iwb-green text-iwb-canvas' : 'bg-white hover:bg-iwb-sand'
                    } ${dropTarget === `day-${day.day}` ? 'ring-2 ring-iwb-apricot' : ''}`}
                  >
                    <span
                      aria-hidden
                      className={`h-2 w-2 shrink-0 rounded-full ${day.needsAttention ? 'bg-iwb-apricot' : 'bg-emerald-500'}`}
                    />
                    <span className="min-w-0 flex-1 truncate">
                      {all.build.day(day.day)} · {day.title}
                    </span>
                    <span className="shrink-0 text-xs opacity-70">{day.date ? weekdayDate(day.date, locale) : null}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      {/* Day card: dropping a place anywhere on it adds it to this day */}
      <section
        className={`iwb-card ${dropTarget === 'card' ? 'ring-2 ring-iwb-apricot' : ''}`}
        onDragOver={allowDrop('card')}
        onDragLeave={() => setDropTarget(null)}
        onDrop={(event) => dropOnDay(event, selected)}
      >
        <header className="flex items-start gap-4">
          <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-2xl bg-iwb-green text-iwb-canvas">
            <span className="text-[10px] uppercase tracking-widest opacity-80">{all.build.title}</span>
            <span className="font-display text-xl leading-none">{selected}</span>
          </div>
          <div className="min-w-0 flex-1">
            <DayTitle
              key={`${selected}:${summary?.customTitle ?? ''}`}
              shown={summary?.title || all.build.day(selected)}
              custom={summary?.customTitle ?? null}
              busy={busy}
              onSave={(title) =>
                run(() => saveDayTitle(tripId, selected, title, summary?.date ?? null, summary?.whereToGoId ?? null))
              }
            />
            <p className="text-sm text-iwb-charcoal/80">
              {[summary?.date ? weekdayDate(summary.date, locale, 'long') : null, summary?.cityName, t.rows(rows.length), t.sugatiLines(dayLines.length)].filter(Boolean).join(' · ')}
            </p>
          </div>
          <div className="flex gap-1">
            <RoundButton label={t.previous} disabled={selected <= 1} onClick={() => setSelected(selected - 1)}>
              ‹
            </RoundButton>
            <RoundButton label={t.next} disabled={selected >= maxDay} onClick={() => setSelected(selected + 1)}>
              ›
            </RoundButton>
          </div>
        </header>

        <ul className="mt-5 space-y-2">
          {rows.map((row) => (
            <li
              key={row.key}
              draggable={!busy}
              onDragStart={(event) => {
                event.dataTransfer.setData(DRAG_TYPE, JSON.stringify({ type: 'row', key: row.key, day: selected }))
                event.dataTransfer.effectAllowed = 'move'
              }}
              onDragOver={allowDropOnRow(row.key)}
              onDragLeave={() => setDropTarget(null)}
              onDrop={(event) => dropOnRow(event, row)}
              title={t.dragHint}
              className="relative"
            >
              {(dropTarget === `row-${row.key}:before` || dropTarget === `row-${row.key}:after`) && (
                <span
                  aria-hidden
                  className={`pointer-events-none absolute inset-x-0 z-10 flex items-center ${
                    dropTarget.endsWith(':before') ? '-top-[7px]' : '-bottom-[7px]'
                  }`}
                >
                  <span className="h-2.5 w-2.5 rounded-full border-2 border-iwb-apricot bg-white" />
                  <span className="h-[3px] flex-1 rounded bg-iwb-apricot" />
                </span>
              )}
              <div
                className={`flex cursor-grab items-center gap-3 rounded-2xl border bg-iwb-canvas/60 px-3 py-2 hover:border-iwb-apricot ${
                  dropTarget?.startsWith(`row-${row.key}:`) ? 'border-iwb-apricot' : 'border-iwb-sand'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setPanel({ anchor: row.key, day: selected, kind: row.kind, recordTypeName: row.recordTypeName })}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <span className={`w-16 shrink-0 rounded-lg py-1 text-center text-[10px] font-semibold tracking-wide ${TILE_COLOURS[row.kind]}`}>
                    {t.tiles[row.kind]}
                  </span>
                  {(row.included ?? row.lines[0])?.imageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element -- proxied Salesforce File, not a static asset
                    <img
                      src={(row.included ?? row.lines[0])!.imageUrl!}
                      alt=""
                      loading="lazy"
                      className="h-10 w-14 shrink-0 rounded-lg object-cover"
                    />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-sm font-semibold text-iwb-green">
                        {row.included ? lineLabel(row.included) : PLACE_KINDS.includes(row.kind) ? row.recordTypeName : row.label}
                      </span>
                      <TravelerFlagRow flags={flagsForLine(travelerFlags, row.recordTypeName)} />
                    </span>
                    <span className="block truncate text-xs text-iwb-charcoal/70">
                      {row.alternatives.length > 0
                        ? `${t.alternatives}: ${row.alternatives.map(lineLabel).join(', ')}`
                        : PLACE_KINDS.includes(row.kind)
                          ? row.label
                          : row.lines[0]?.whereToGoName ?? ''}
                    </span>
                    {rowWhen(row, summary?.date ?? null, locale) && (
                      <span className="block text-xs font-semibold text-iwb-green/80">{rowWhen(row, summary?.date ?? null, locale)}</span>
                    )}
                    {rowMissingEnds(row) && (
                      <span className="mt-0.5 inline-block rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-900" role="note">
                        ⚠ {t.missingEnds[rowMissingEnds(row)!]}
                      </span>
                    )}
                    {describeTransport(row.lines[0]?.transport ?? null, t.ref) && (
                      <span className="block truncate text-xs text-iwb-charcoal/80">{describeTransport(row.lines[0]?.transport ?? null, t.ref)}</span>
                    )}
                    {rowNote(row.lines) && (
                      <span className="block truncate text-xs italic text-iwb-charcoal/60" title={rowNote(row.lines) ?? undefined}>
                        <span className="not-italic" aria-hidden>
                          🔒{' '}
                        </span>
                        {t.internalNote}: {rowNote(row.lines)}
                      </span>
                    )}
                  </span>
                  <StatusPill row={row} />
                  <span className="hidden shrink-0 text-xs text-iwb-charcoal/60 md:inline">{t.sugatiLines(row.lineIds.length)}</span>
                </button>
                <RoundButton
                  label={t.removeRow}
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm(t.confirmRemove(row.lineIds.length))) run(() => removeRow(tripId, row.lineIds))
                  }}
                >
                  🗑
                </RoundButton>
              </div>
            </li>
          ))}
          {rows.length === 0 && <li className="text-sm text-iwb-charcoal/70">{t.empty}</li>}
        </ul>

        <AddMenu disabled={busy} onChoose={addFromMenu} />

        {parkedCount > 0 && <p className="mt-4 text-xs text-iwb-charcoal/60">{t.parked(parkedCount)}</p>}

        <button
          type="button"
          disabled={busy}
          onClick={() => void refreshFromLibrary()}
          className="mt-4 block text-xs text-iwb-green underline-offset-2 hover:underline disabled:opacity-40"
        >
          {t.refreshTrip}
        </button>

        {canClear && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (window.confirm(t.clearConfirm(lines.length + parkedCount))) run(() => clearTestTrip(tripId))
            }}
            className="mt-6 block text-xs text-red-700 underline-offset-2 hover:underline disabled:opacity-40"
          >
            {t.clearTrip(lines.length + parkedCount)}
          </button>
        )}
      </section>

      <CityPicks
        key={summary?.whereToGoId ?? 'none'}
        lines={lines}
        day={selected}
        dayRows={rows}
        defaultCity={summary?.whereToGoId ?? null}
        cities={cities}
        callNotes={callNotes}
        busy={busy}
        dragType={DRAG_TYPE}
        onAdd={(kind, place, cityId) => addPlaceToDay(kind, place, cityId, selected)}
        onAddBundle={(cityId) => run(() => addCityRecommendations(tripId, cityId, selected))}
      />

      {panel && (
        <LinePanel
          // Remount when the row first appears (after "+ Add line" refreshes), so its fields fill in.
          key={`${panel.anchor}-${panel.day}-${panelRow ? 'row' : 'new'}-${panel.lineId ?? ''}`}
          tripId={tripId}
          panel={panel}
          row={panelRow}
          rows={rows}
          slot={slotFor(panel.kind, panelRow)}
          maxDay={maxDay}
          cities={cities}
          glutenFree={glutenFree}
          travelerFlags={travelerFlags}
          salesforceUrl={salesforceUrl}
          onReorder={reorder}
          callNotes={callNotes}
          busy={busy}
          run={run}
          onAnchor={(anchor) => setPanel({ ...panel, anchor })}
          onShowOption={(lineId) => setPanel({ ...panel, lineId })}
          onClose={() => setPanel(null)}
        />
      )}

    </div>
  )
}

/** The row's from/to time under its title (its included or first line), e.g. "09:30 → 11:00". */
function rowWhen(row: Row, dayDate: string | null, locale: Locale): string {
  const line = row.included ?? row.lines[0]
  if (!line) return ''
  const short = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(locale === 'it' ? 'it-IT' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
  return describeWhen({ fromDate: line.fromDate, fromTime: line.fromTime, toDate: line.toDate, toTime: line.toTime }, dayDate, short)
}

function StatusPill({ row }: { row: Row }) {
  const t = useStrings().dayView.status
  const s = row.status
  const [text, tone] =
    s.kind === 'tbd'
      ? [t.tbd, 'bg-iwb-apricot/30 text-iwb-green']
      : s.kind === 'included'
        ? [t.included(s.alternatives), 'bg-emerald-100 text-emerald-900']
        : s.kind === 'places'
          ? [t.places(s.count), 'bg-emerald-100 text-emerald-900']
          : s.kind === 'needsGlutenFree'
            ? [t.needsGlutenFree, 'bg-iwb-apricot/30 text-iwb-green']
            : s.kind === 'research'
              ? [t.research, 'bg-iwb-apricot/30 text-iwb-green']
              : [t.note, 'bg-iwb-sand text-iwb-charcoal']
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${tone}`}>{text}</span>
}

/** The client text names a time that is not the line's time (Derek, Dec 17 2026: trip, pricing and task must agree). */
function TimeMismatch({ text, time }: { text: string; time: string | null }) {
  const p = useStrings().dayView.panel
  const found = textMismatch(text, time)
  if (!found) return null
  return <p className="rounded-lg bg-amber-50 px-2 py-1 text-xs text-amber-900">{p.timeMismatch(found.textTimes.join(', '), found.time)}</p>
}

/** "[number]", "[to be confirmed]": gaps left in client text would reach the client (team notes, Dec 15 2026). */
function PlaceholderWarning({ text }: { text: string }) {
  const p = useStrings().dayView.panel
  const found = placeholdersIn(text)
  if (found.length === 0) return null
  return <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">{p.placeholders(found.join(', '))}</p>
}

function RoundButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string
  onClick: () => void
  disabled?: boolean
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-iwb-sand bg-white text-iwb-green hover:border-iwb-apricot disabled:opacity-30"
    >
      {children}
    </button>
  )
}

function AddMenu({ disabled, onChoose }: { disabled: boolean; onChoose: (choice: string) => void }) {
  const t = useStrings().dayView
  const [open, setOpen] = useState(false)
  const choices = Object.entries(t.add) as Array<[string, string]>
  return (
    <div className="relative mt-4">
      <button type="button" className="iwb-button-secondary" disabled={disabled} onClick={() => setOpen(!open)}>
        {t.addLine}
      </button>
      {open && (
        <ul className="absolute z-20 mt-2 w-56 overflow-hidden rounded-2xl border border-iwb-sand bg-white py-1 shadow-lg">
          {choices.map(([key, label]) => (
            <li key={key}>
              <button
                type="button"
                className="w-full px-4 py-2 text-left text-sm hover:bg-iwb-canvas"
                onClick={() => {
                  setOpen(false)
                  onChoose(key)
                }}
              >
                {label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

interface PanelProps {
  tripId: string
  panel: Panel
  row: Row | null
  rows: Row[]
  slot: Slot
  maxDay: number
  cities: Array<{ id: string; name: string }>
  glutenFree: boolean
  travelerFlags: RaisedTravelerFlag[]
  salesforceUrl: string
  /** Optimistic reorder (DayView.reorder): Move up/down shows at once and saves in the background. */
  onReorder: (ordered: Row[]) => void
  callNotes: string
  busy: boolean
  run: (action: () => Promise<EditResult>, after?: (result: EditResult & { ok: true }) => void) => void
  onAnchor: (anchor: string) => void
  onShowOption: (lineId: string) => void
  onClose: () => void
}

function LinePanel({ tripId, panel, row, rows, slot, maxDay, cities, glutenFree, travelerFlags, salesforceUrl, onReorder, callNotes, busy, run, onAnchor, onShowOption, onClose }: PanelProps) {
  const all = useStrings()
  const t = all.dayView
  const p = t.panel
  const kind = row?.kind ?? panel.kind
  const priced = PRICED_KINDS.includes(kind)
  const placeKind = PLACE_KINDS.includes(kind)
  const sightKind = kind === 'sight'
  // Peter's Dec 11 review: a hotel's options can be opened too, not only the included one.
  const first = (panel.lineId ? row?.lines.find((line) => line.id === panel.lineId) : null) ?? row?.lines[0] ?? null
  // The line whose client text the panel edits: for a slot with several picks, the one the
  // itinerary shows (lowest Order; Peter's Dec 11 review: no text box for aperitivo).
  const textLine = placeKind && row && row.lines.length > 1 ? clientTextLine(row.lines) : first

  // Library (priced and place rows)
  const [cityId, setCityId] = useState(slot.whereToGoId ?? '')
  const [library, setLibrary] = useState<LibraryPlace[] | null>(null)
  const [query, setQuery] = useState('')
  const [chip, setChip] = useState<string | null>(null)
  useEffect(() => {
    if (!(priced || placeKind || sightKind) || !cityId) return
    let live = true
    setLibrary(null)
    libraryFor(cityId, kind).then((places) => live && setLibrary(places))
    return () => {
      live = false
    }
  }, [cityId, kind, priced, placeKind, sightKind])

  // Places (recommendation rows)
  const existingPlaces = (row?.lines ?? []).filter((line) => line.activityId)
  const [ticked, setTicked] = useState<Map<string, string>>(
    () => new Map(existingPlaces.map((line) => [line.activityId!, line.activityName ?? lineLabel(line)])),
  )

  // When: From/To date and time, as on Sugati's Trip Planning screen. A train's preferred
  // departure is its From time, so the rail presets set the same value.
  const initialWhen = {
    fromDate: first?.fromDate ?? '',
    fromTime: first?.fromTime ?? '',
    toDate: first?.toDate ?? '',
    toTime: first?.toTime ?? '',
  }
  const [fromDate, setFromDate] = useState(initialWhen.fromDate)
  const [departure, setDeparture] = useState(initialWhen.fromTime)
  const [toDate, setToDate] = useState(initialWhen.toDate)
  const [toTime, setToTime] = useState(initialWhen.toTime)
  const when: LineWhen = { fromDate: fromDate || null, fromTime: departure || null, toDate: toDate || null, toTime: toTime || null }
  const whenChanged =
    fromDate !== initialWhen.fromDate || departure !== initialWhen.fromTime || toDate !== initialWhen.toDate || toTime !== initialWhen.toTime
  // A time box with hours/minutes but no AM/PM holds no value, so it would save blank. Chrome
  // reports that as validity.badInput; block Apply and say so (testers lost 3-4 pm this way).
  const [unfinishedTime, setUnfinishedTime] = useState<{ from: boolean; to: boolean }>({ from: false, to: false })
  const checkTime = (which: 'from' | 'to') => (event: React.SyntheticEvent<HTMLInputElement>) => {
    const bad = event.currentTarget.validity.badInput
    setUnfinishedTime((current) => (current[which] === bad ? current : { ...current, [which]: bad }))
  }
  const timeUnfinished = unfinishedTime.from || unfinishedTime.to
  const whenProblem = checkWhen(when)
  // Day (Position): saved with Apply, like everything else in the panel.
  const [dayChoice, setDayChoice] = useState(panel.day)

  // Internal notes (Sugati's Notes): one per Sugati line, as in the planner.
  const [notes, setNotes] = useState<Record<string, string>>(() =>
    Object.fromEntries((row?.lines ?? []).map((line) => [line.id, line.notes ?? ''])),
  )
  // The line whose note is open: the first that has one, else the row's included/first line.
  const [noteLine, setNoteLine] = useState(() => (row?.lines.find((line) => line.notes?.trim()) ?? row?.lines[0])?.id ?? '')
  const notesToSave = noteChanges(row?.lines ?? [], notes)
  const notesChanged = notesToSave.length > 0

  // Transport (transfers, trains, ferries, flights): the From/To lookups behind Sugati's From/To
  // Place Location formulas, and the travel details; one journey for every line of the row.
  const transport = first?.transport ?? null
  const flight = isFlight(first?.recordTypeName ?? '')
  const [fromStation, setFromStation] = useState<PlaceRef | null>(transport?.fromStation ?? null)
  const [toStation, setToStation] = useState<PlaceRef | null>(transport?.toStation ?? null)
  const [toCity, setToCity] = useState<PlaceRef | null>(transport?.toCity ?? null)
  const [fromHotel, setFromHotel] = useState(transport?.fromHotel ?? null)
  const [toHotel, setToHotel] = useState(transport?.toHotel ?? null)
  const textKeys = ['carrier', 'flightNo', 'checkIn', 'departureTerminal', 'arrivalTerminal', 'bookingRef'] as const
  const [travel, setTravel] = useState<Record<(typeof textKeys)[number], string>>(() => ({
    carrier: transport?.carrier ?? '',
    flightNo: transport?.flightNo ?? '',
    checkIn: transport?.checkIn ?? '',
    departureTerminal: transport?.departureTerminal ?? '',
    arrivalTerminal: transport?.arrivalTerminal ?? '',
    bookingRef: transport?.bookingRef ?? '',
  }))
  const transportChange: TransportChange = {}
  if (transport) {
    if ((fromStation?.id ?? null) !== (transport.fromStation?.id ?? null)) transportChange.fromStationId = fromStation?.id ?? null
    if ((toStation?.id ?? null) !== (transport.toStation?.id ?? null)) transportChange.toStationId = toStation?.id ?? null
    if ((toCity?.id ?? null) !== (transport.toCity?.id ?? null)) transportChange.toCityId = toCity?.id ?? null
    for (const key of textKeys) if (travel[key].trim() !== (transport[key] ?? '')) transportChange[key] = travel[key]
  }
  const transportChanged = Object.keys(transportChange).length > 0
  // The From/To as the panel now has it (picks not yet applied count), for the warning.
  const stillMissing = transport && needsFromTo(first?.recordTypeName ?? '') ? missingEnds({ ...transport, fromStation, toStation, toCity, fromHotel, toHotel }) : null
  const transportProblem = checkTransport(transportChange)
  const [carrierList, setCarrierList] = useState<string[]>([])
  useEffect(() => {
    if (!flight) return
    let live = true
    carriers().then((list) => live && setCarrierList(list)).catch(() => undefined)
    return () => {
      live = false
    }
  }, [flight])

  // Rail
  const railNote = first?.bookingNote ?? ''
  const [travelClass, setTravelClass] = useState(/Class: (\w+)/.exec(railNote)?.[1] ?? '')
  const [queue, setQueue] = useState(first?.needsResearch ?? true)

  // Notes
  const [title, setTitle] = useState(decodeEntities(textLine?.title ?? ''))
  const [text, setText] = useState(stripHtml(textLine?.description ?? null))
  // Room type (stays): free text with the hotel's Sugati room types as suggestions; blank = Standard.
  const initialRoomType = first?.roomType?.trim() || DEFAULT_ROOM_TYPE
  const [roomType, setRoomType] = useState(initialRoomType)
  const [roomTypes, setRoomTypes] = useState<Array<{ id: string; name: string }>>([])
  useEffect(() => {
    if (kind !== 'stay' || !first?.supplierId) return
    let live = true
    roomTypesFor(first.supplierId).then((types) => live && setRoomTypes(types))
    return () => {
      live = false
    }
  }, [kind, first?.supplierId])
  const roomTypeChanged = kind === 'stay' && Boolean(first) && roomType.trim() !== initialRoomType
  // Tours: this trip's meeting / pickup point and contact phone (line fields), and the helper that
  // writes Meeting point / Guide / Suggested tip into the client text (lib/tour-contact.ts).
  const [pickupPoint, setPickupPoint] = useState(first?.pickupPoint ?? '')
  const [contactPhone, setContactPhone] = useState(first?.contactPhone ?? '')
  const [guideName, setGuideName] = useState(first?.guideName ?? '')
  const [tip, setTip] = useState('')
  // Every hotel, transfer and tour has its own this-trip meeting point and contact (Derek, Dec 18
  // 2026: "update meeting point, contact details"), TBD or not; the guide only on tours.
  const tourContactChanged =
    priced && Boolean(first) && (pickupPoint !== (first?.pickupPoint ?? '') || contactPhone !== (first?.contactPhone ?? '') || guideName !== (first?.guideName ?? ''))

  const callText = callNotes.toLowerCase()
  const fromCall = (place: LibraryPlace) => callText.length > 0 && callText.includes(place.name.toLowerCase())
  const chips = useMemo(() => {
    const counts = new Map<string, number>()
    for (const place of library ?? []) for (const tag of place.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1)
    const stars = kind === 'stay' ? ['5★', '4★', '3★'] : []
    return [...stars, ...[...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([tag]) => tag)]
  }, [library, kind])
  const rowIndex = row ? rows.findIndex((r) => r.key === row.key) : -1

  // Inline map (meeting notes, Dec 10): where this place is, and how far from the day's stop
  // before it (lunch near the Vatican after the Vatican tour). A new row counts as the last.
  const stopBefore = previousStop(rows, rowIndex >= 0 ? rowIndex : rows.length)
  const [preview, setPreview] = useState<{ name: string; query: string } | null>(null)
  const [nearest, setNearest] = useState(false)
  const ownStop = first?.mapQuery ? { name: first.activityName ?? lineLabel(first), query: first.mapQuery } : null
  const awayFromStop = (query: string | null | undefined) => {
    const km = stopBefore ? distanceKm(stopBefore.query, query) : null
    return km === null || !stopBefore ? null : p.mapFromStop(formatDistance(km), stopBefore.name)
  }

  const onLine = new Set(placeKind ? existingPlaces.map((line) => line.activityId!) : [])
  const visible = (library ?? [])
    .filter((place) => !query || place.name.toLowerCase().includes(query.toLowerCase()))
    .filter((place) =>
      !chip ? true : chip === 'call' ? fromCall(place) : chip.endsWith('★') ? place.rating?.startsWith(chip[0]) : place.tags.includes(chip),
    )
    .sort((a, b) =>
      nearest && stopBefore
        ? (distanceKm(stopBefore.query, a.mapQuery) ?? 1e9) - (distanceKm(stopBefore.query, b.mapQuery) ?? 1e9)
        : 0,
    )
    // What the line already has comes first, ticked (Peter, Dec 17 2026: no scrolling to find it).
    // Only what was on the line when the panel opened, so rows don't jump while ticking.
    .sort((a, b) => Number(onLine.has(b.id)) - Number(onLine.has(a.id)))
    .slice(0, 80)

  const included = row?.included ?? null
  const includedIsTbd = !included || row?.status.kind === 'tbd'
  const gfMissing =
    glutenFree && placeKind && ticked.size > 0 && ![...ticked.keys()].some((id) => {
      const place = library?.find((l) => l.id === id)
      return /gluten|celiac|coeliac/i.test(`${place?.tags.join(' ') ?? ''} ${place?.name ?? ticked.get(id)}`)
    })

  // As setPlaces works: unticked places' lines go, new places get a line; a place on the day
  // twice keeps both lines.
  const existingIds = new Set(existingPlaces.map((line) => line.activityId!))
  const lineCount = placeKind
    ? (row?.lines.length ?? 0) -
      existingPlaces.filter((line) => !ticked.has(line.activityId!)).length +
      [...ticked.keys()].filter((id) => !existingIds.has(id)).length
    : row?.lineIds.length ?? 0
  const delta = lineCount - (row?.lineIds.length ?? 0)

  /** "Include" (a TBD or empty row) or "+ Client option": a library place onto this row. */
  function putOnLine(place: LibraryPlace) {
    const where = { ...slot, whereToGoId: cityId || slot.whereToGoId }
    // A city line takes the place (and its library text) on its own line, or a new line.
    if (sightKind) run(() => includePlace(tripId, where, place, first?.id ?? null), (result) => result.lineId && onAnchor(result.lineId))
    else if (includedIsTbd) run(() => includePlace(tripId, where, place, included?.id ?? null), (result) => result.lineId && onAnchor(result.lineId))
    else run(() => addClientOption(tripId, where, included!.id, place))
  }

  // "Not in the library? Add it": the new (or matched) place goes on the row like a library pick.
  const [addingItem, setAddingItem] = useState(false)
  function pickNewItem(place: LibraryPlace) {
    setAddingItem(false)
    if (placeKind) {
      setLibrary((current) => (current && !current.some((item) => item.id === place.id) ? [place, ...current] : current))
      setTicked((current) => new Map(current).set(place.id, place.name))
    } else {
      putOnLine(place)
    }
  }

  function moveWithinDay(by: -1 | 1) {
    if (rowIndex < 0) return
    const target = rowIndex + by
    if (target < 0 || target >= rows.length) return
    const order = [...rows]
    ;[order[rowIndex], order[target]] = [order[target], order[rowIndex]]
    onReorder(order)
  }

  // Title and client text: every row with one line to describe (a hotel or tour: its included
  // option). Rows of several places keep each place's own Sugati text.
  // Trains too (meeting notes, Dec 10): the itinerary shows their text, so Build must as well.
  // Saved to this trip's line only.
  const editsText = Boolean(textLine)
  // At a glance (Peter's Dec 11 review): the line's row in the itinerary's overview table.
  const glanceLine = textLine ?? first
  const initialGlance = stripHtml(glanceLine?.atAGlance ?? null)
  const [glance, setGlance] = useState(initialGlance)
  const glanceChanged = Boolean(glanceLine) && glance.trim() !== initialGlance.trim()
  const textChanged = editsText && textLine !== null && (title !== decodeEntities(textLine.title ?? '') || text !== stripHtml(textLine.description ?? null))
  // "This trip only" (default) or "This trip and the library" (meeting notes, Dec 11 2026): only
  // for a line with a real place behind it, and only once the client text itself changed.
  const descriptionChanged = editsText && textLine !== null && text.trim() !== '' && text !== stripHtml(textLine.description ?? null)
  // A note or city line with no library item can become one (Derek, Dec 17 2026: "Welcome to Cortona").
  const canSaveToLibrary =
    Boolean(textLine && (textLine.supplierId || textLine.activityId) && row?.status.kind !== 'tbd') ||
    Boolean(textLine && !textLine.activityId && (row?.kind === 'note' || row?.kind === 'sight') && textLine.whereToGoId && textLine.recordTypeName !== 'Day Summary')
  const [textToLibrary, setTextToLibrary] = useState(false)

  /** This line's library text (any type). Text edited by hand is replaced only after asking. */
  function refreshText() {
    if (!textLine) return
    const lineId = textLine.id
    run(async () => {
      let result = await refreshLineText(tripId, lineId)
      if (!result.ok && result.error === 'edited') {
        if (!window.confirm(p.refreshEdited)) return { ok: false, error: p.refreshEdited }
        result = await refreshLineText(tripId, lineId, true)
      }
      if (!result.ok && result.error === 'noText') return { ok: false, error: p.refreshNoText }
      if (!result.ok && result.error === 'unchanged') return { ok: false, error: p.refreshUnchanged }
      return result
    }, (result) => {
      // Peter (Dec 11 2026): the card stays open and shows the new text.
      const description = (result as { description?: string }).description
      if (description !== undefined) setText(stripHtml(description))
    })
  }

  function apply() {
    if (whenProblem || transportProblem || timeUnfinished) return
    // Saving to the library changes every later trip with this place (Peter, Dec 11 2026): ask again.
    const toLibrary = textChanged && descriptionChanged && canSaveToLibrary && textToLibrary
    if (toLibrary && textLine && !window.confirm(p.textScopeConfirm(textLine.activityName ?? textLine.supplierName ?? lineLabel(textLine)))) return
    // The When, the notes and the transport details (each one bulk update) are saved first, then
    // the section's own fields.
    const extras: Array<() => Promise<EditResult>> = []
    if (whenChanged && row) extras.push(() => saveWhen(tripId, row.lineIds, when))
    if (notesChanged) extras.push(() => saveNotes(tripId, notesToSave))
    if (transportChanged && row) extras.push(() => saveTransport(tripId, row.lineIds, transportChange))
    // Only when the client text was edited: re-saving would turn its HTML into plain paragraphs.
    if (textChanged && textLine)
      extras.push(() => saveText(tripId, textLine.id, title, text ? toHtml(text) : '', toLibrary))
    if (glanceChanged && glanceLine) extras.push(() => saveAtAGlance(tripId, glanceLine.id, glance))
    if (tourContactChanged && first) extras.push(() => saveTourContact(tripId, first.id, pickupPoint, contactPhone, kind === 'tour' ? guideName : undefined))
    if (roomTypeChanged && first) {
      const match = roomTypes.find((type) => type.name.toLowerCase() === roomType.trim().toLowerCase())
      extras.push(() => saveRoomType(tripId, first.id, roomType.trim() || DEFAULT_ROOM_TYPE, match?.id ?? null))
    }
    // Last: a new From date also moves the line's day, and an explicit day choice wins.
    if (row && dayChoice !== panel.day) extras.push(() => moveRow(tripId, row.lineIds, dayChoice))
    const withWhen = (save?: () => Promise<EditResult>) => async (): Promise<EditResult> => {
      let last: EditResult | null = null
      for (const step of extras) {
        last = await step()
        if (!last.ok) return last
      }
      if (save) return save()
      return last ?? { ok: false, error: 'nothing to save' }
    }
    if (placeKind) {
      run(
        withWhen(() =>
          savePlaces(
            tripId,
            { ...slot, whereToGoId: cityId || slot.whereToGoId },
            existingPlaces.map((line) => ({ lineId: line.id, activityId: line.activityId })),
            [...ticked.entries()].map(([activityId, name]) => ({ activityId, name })),
          ),
        ),
        onClose,
      )
    } else if (kind === 'rail' && first) {
      run(withWhen(() => saveRail(tripId, first.id, departure, travelClass, queue)), onClose)
    } else if (extras.length > 0) {
      run(withWhen(), onClose)
    } else {
      onClose()
    }
  }

  return (
    <aside className="fixed inset-y-0 right-0 z-20 flex w-full max-w-md flex-col border-l border-iwb-sand bg-white shadow-xl">
      <header className="flex items-center gap-3 border-b border-iwb-sand px-5 py-4">
        <span className={`rounded-lg px-2 py-1 text-[10px] font-semibold tracking-wide ${TILE_COLOURS[kind]}`}>{t.tiles[kind]}</span>
        <h2 className="min-w-0 flex-1 truncate font-display text-base text-iwb-green">
          {row ? (row.included ? lineLabel(first ?? row.included) : placeKind ? row.recordTypeName : row.label) : panel.recordTypeName ?? ''}
        </h2>
        <RoundButton label={p.close} onClick={onClose}>
          ×
        </RoundButton>
      </header>

      <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4 text-sm">
        {row?.included && first && first.id !== row.included.id && (
          <p className="flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <span className="flex-1">{p.viewingOption(row.lines.indexOf(first) + 1, lineLabel(row.included))}</span>
            <button type="button" className="font-semibold underline" onClick={() => onShowOption(row.included!.id)}>
              {p.backToIncluded}
            </button>
          </p>
        )}
        {first && <LinePhotos key={first.id} tripId={tripId} line={first} busy={busy} run={run} />}
        {first && (first.activityId || (first.supplierId && !/\bTBD\b/i.test(first.supplierName ?? '')) || kind === 'note' || kind === 'sight') && kind !== 'rail' && kind !== 'travel' && (
          <PlaceLocation key={`loc-${first.id}`} tripId={tripId} line={first} kind={kind} busy={busy} run={run} />
        )}
        {(preview ?? ownStop ?? stopBefore) && (
          <InlineMap
            key={(preview ?? ownStop ?? stopBefore)!.query}
            place={(preview ?? ownStop ?? stopBefore)!}
            from={preview || ownStop ? stopBefore : null}
            mapUrl={preview ? null : first?.mapUrl ?? null}
            onClearPreview={preview ? () => setPreview(null) : null}
            dayStopOnly={!preview && !ownStop}
          />
        )}
        {flagsForLine(travelerFlags, row?.recordTypeName ?? panel.recordTypeName).length > 0 && (
          <section aria-label={all.travelerFlags.label}>
            <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-iwb-charcoal/70">{all.travelerFlags.forThisLine}</h3>
            <ul className="space-y-1">
              {flagsForLine(travelerFlags, row?.recordTypeName ?? panel.recordTypeName).map((flag) => (
                <li key={flag.key} className="flex gap-2">
                  <span aria-hidden>{flag.config.icon}</span>
                  <span>
                    <span className="font-semibold text-iwb-green">{all.travelerFlags.names[flag.config.translationKey] ?? flag.config.label}</span>
                    <span className="text-iwb-charcoal/80"> · {flag.details.join(' · ')}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {priced && first && (
          <section className="space-y-3 rounded-2xl border border-iwb-sand p-4" aria-label={p.thisItem[kind as 'stay'] ?? p.thisItem.stay}>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-iwb-charcoal/70">{p.thisItem[kind as 'stay'] ?? p.thisItem.stay}</h3>
            <div>
              {/* The title first, so a new line is named before anything else (team notes, Dec 15
                  2026: a new stay read "Hotel – TBD", the placeholder supplier's name). */}
              <label className="block">
                <span className="text-xs text-iwb-charcoal/70">{p.title}</span>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={lineLabel(first)}
                  autoFocus={!first.title?.trim()}
                  className="mt-1 w-full rounded-full border border-iwb-sand px-4 py-1.5 font-semibold text-iwb-green"
                />
              </label>
              {first.placeAddress && <p className="text-xs text-iwb-charcoal/80">{first.placeAddress}</p>}
              <SupplierRow
                tripId={tripId}
                kind={kind}
                line={first}
                salesforceUrl={salesforceUrl}
                busy={busy}
                run={run}
              />
              {(first.supplierPhone || first.supplierEmail || first.supplierWebsite) && (
                <p className="mt-1 flex flex-wrap gap-x-3 text-xs">
                  {first.supplierPhone && (
                    <a href={`tel:${first.supplierPhone}`} className="text-iwb-green underline underline-offset-2">
                      {first.supplierPhone}
                    </a>
                  )}
                  {first.supplierEmail && (
                    <a href={`mailto:${first.supplierEmail}`} className="text-iwb-green underline underline-offset-2">
                      {first.supplierEmail}
                    </a>
                  )}
                  {first.supplierWebsite && /^https?:\/\//i.test(first.supplierWebsite) && (
                    <a href={first.supplierWebsite} target="_blank" rel="noopener noreferrer" className="text-iwb-green underline underline-offset-2">
                      {p.website}
                    </a>
                  )}
                </p>
              )}
              {first.notes?.trim() && (
                <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  <span className="font-semibold">{p.internalNote}:</span> {first.notes}
                </p>
              )}
            </div>
            {kind === 'tour' && (
              <div className="space-y-3 rounded-xl bg-iwb-canvas px-3 py-3">
                {(first.placeMeetingPoint || first.placeGuideContact || first.placePhone) && (
                  <div className="space-y-1 text-xs text-iwb-charcoal/80">
                    <p className="font-semibold uppercase tracking-wide text-iwb-charcoal/60">{p.tour.fromLibrary}</p>
                    {first.placeMeetingPoint && (
                      <p>
                        <span className="font-semibold">{p.tour.meetingPoint}:</span> {first.placeMeetingPoint}{' '}
                        <a
                          href={mapsUrl({ name: first.placeMeetingPoint, city: first.whereToGoName }) ?? '#'}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-iwb-green underline"
                        >
                          📍
                        </a>
                      </p>
                    )}
                    {first.placeGuideContact && (
                      <p className="whitespace-pre-line">
                        <span className="font-semibold">{p.tour.guide}:</span> {first.placeGuideContact}
                      </p>
                    )}
                    {first.placePhone && (
                      <p>
                        <span className="font-semibold">{p.tour.phone}:</span> {first.placePhone}
                      </p>
                    )}
                  </div>
                )}
                <label className="block">
                  <span className="text-xs text-iwb-charcoal/70">{p.tour.pickup}</span>
                  <input
                    value={pickupPoint}
                    onChange={(e) => setPickupPoint(e.target.value)}
                    placeholder={first.placeMeetingPoint ?? ''}
                    maxLength={255}
                    className="mt-1 w-full rounded-full border border-iwb-sand bg-white px-4 py-1.5"
                  />
                </label>
                <label className="block">
                  <span className="text-xs text-iwb-charcoal/70">{p.tour.contactPhone}</span>
                  <input
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    placeholder={first.placePhone ?? '+39 …'}
                    maxLength={40}
                    className="mt-1 w-full rounded-full border border-iwb-sand bg-white px-4 py-1.5"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="text-xs text-iwb-charcoal/70">{p.tour.guideName}</span>
                    <input value={guideName} onChange={(e) => setGuideName(e.target.value)} className="mt-1 w-full rounded-full border border-iwb-sand bg-white px-3 py-1.5" />
                  </label>
                  <label className="block">
                    <span className="text-xs text-iwb-charcoal/70">{p.tour.tip}</span>
                    <input value={tip} onChange={(e) => setTip(e.target.value)} placeholder="€10 per person" className="mt-1 w-full rounded-full border border-iwb-sand bg-white px-3 py-1.5" />
                  </label>
                </div>
                <button
                  type="button"
                  className="iwb-button-secondary !px-3 !py-1 text-xs"
                  onClick={() =>
                    setText((current) =>
                      appendParagraph(
                        current,
                        tourContactText({
                          meetingPoint: pickupPoint || first.placeMeetingPoint || '',
                          guide: guideName,
                          phone: contactPhone || first.placePhone || '',
                          tip,
                        }),
                      ),
                    )
                  }
                >
                  {p.tour.insert}
                </button>
                <p className="text-xs text-iwb-charcoal/60">{p.tour.insertHint}</p>
              </div>
            )}
            {(kind === 'stay' || kind === 'car') && (
              <div className="space-y-3 rounded-xl bg-iwb-canvas px-3 py-3">
                <label className="block">
                  <span className="text-xs text-iwb-charcoal/70">{p.tripContact[kind].point}</span>
                  <input
                    value={pickupPoint}
                    onChange={(e) => setPickupPoint(e.target.value)}
                    maxLength={255}
                    className="mt-1 w-full rounded-full border border-iwb-sand bg-white px-4 py-1.5"
                  />
                </label>
                <label className="block">
                  <span className="text-xs text-iwb-charcoal/70">{p.tripContact[kind].phone}</span>
                  <input
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    placeholder={first.supplierPhone ?? '+39 …'}
                    maxLength={40}
                    className="mt-1 w-full rounded-full border border-iwb-sand bg-white px-4 py-1.5"
                  />
                </label>
              </div>
            )}
            {kind === 'stay' && (
              <label className="block">
                <span className="text-xs text-iwb-charcoal/70">{p.roomType}</span>
                <input
                  value={roomType}
                  onChange={(e) => setRoomType(e.target.value)}
                  list="room-types"
                  placeholder={DEFAULT_ROOM_TYPE}
                  className="mt-1 w-full rounded-full border border-iwb-sand px-4 py-1.5"
                />
                <datalist id="room-types">
                  {[DEFAULT_ROOM_TYPE, ...roomTypes.map((type) => type.name)].map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
                <span className="mt-1 block text-xs text-iwb-charcoal/60">{p.roomTypeHint(roomTypes.length)}</span>
              </label>
            )}
            <label className="block">
              <span className="text-xs text-iwb-charcoal/70">{p.text}</span>
              <textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} className="mt-1 w-full rounded-2xl border border-iwb-sand px-4 py-2" />
            </label>
            <PlaceholderWarning text={text} />
            <TimeMismatch text={text} time={textLine?.fromTime ?? null} />
            {descriptionChanged && canSaveToLibrary && (
              <TextScope toLibrary={textToLibrary} onChange={setTextToLibrary} rich={hasRichFormatting(first?.description)} />
            )}
            <RefreshTextButton label={p.refreshText} disabled={busy} onClick={refreshText} />
            <p className="text-xs text-iwb-charcoal/60">{p.includedTextHint}</p>
          </section>
        )}

        {row && first && (
          <section>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-iwb-charcoal/70">{p.when}</h3>
            <div className="mt-2 grid grid-cols-[3rem_1fr_9.5rem] items-center gap-2">
              <span className="text-xs text-iwb-charcoal/70">{p.from}</span>
              <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} aria-label={`${p.from} ${p.date}`} className="rounded-full border border-iwb-sand px-3 py-1.5" />
              <input
                type="time"
                value={departure}
                onChange={(e) => {
                  setDeparture(e.target.value)
                  checkTime('from')(e)
                }}
                onBlur={checkTime('from')}
                onKeyUp={checkTime('from')}
                aria-label={`${p.from} ${p.time}`}
                aria-invalid={unfinishedTime.from}
                className={`w-full rounded-full border px-3 py-1.5 ${unfinishedTime.from ? 'border-red-500' : 'border-iwb-sand'}`}
              />
              <span className="text-xs text-iwb-charcoal/70">{p.to}</span>
              <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} aria-label={`${p.to} ${p.date}`} className="rounded-full border border-iwb-sand px-3 py-1.5" />
              <input
                type="time"
                value={toTime}
                onChange={(e) => {
                  setToTime(e.target.value)
                  checkTime('to')(e)
                }}
                onBlur={checkTime('to')}
                onKeyUp={checkTime('to')}
                aria-label={`${p.to} ${p.time}`}
                aria-invalid={unfinishedTime.to}
                className={`w-full rounded-full border px-3 py-1.5 ${unfinishedTime.to ? 'border-red-500' : 'border-iwb-sand'}`}
              />
            </div>
            {timeUnfinished ? (
              <p role="alert" className="mt-2 text-xs text-red-700">{p.timeUnfinished}</p>
            ) : whenProblem ? (
              <p role="alert" className="mt-2 text-xs text-red-700">{p.whenErrors[whenProblem]}</p>
            ) : (
              <p className="mt-2 text-xs text-iwb-charcoal/60">{p.whenHint}</p>
            )}
          </section>
        )}

        {row && row.lines.length > 0 && (
          <section>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-iwb-charcoal/70">
              <span aria-hidden>🔒 </span>
              {p.notes}
            </h3>
            {row.lines.length > 1 && (
              // A row can hold many lines (a day's places, a stay's options): pick the line, one box.
              <select
                value={noteLine}
                onChange={(e) => setNoteLine(e.target.value)}
                aria-label={p.notesFor}
                className="mt-2 w-full rounded-full border border-iwb-sand px-3 py-1.5 text-xs"
              >
                {row.lines.map((line) => (
                  <option key={line.id} value={line.id}>
                    {(notes[line.id] ?? '').trim() ? '● ' : ''}
                    {lineLabel(line)}
                  </option>
                ))}
              </select>
            )}
            <textarea
              key={noteLine}
              value={notes[noteLine] ?? ''}
              onChange={(e) => setNotes({ ...notes, [noteLine]: e.target.value })}
              rows={3}
              aria-label={p.notes}
              className="mt-2 w-full rounded-2xl border border-dashed border-iwb-sand bg-iwb-canvas/40 px-4 py-2"
            />
            <p className="mt-1 text-xs text-iwb-charcoal/60">{p.notesHint}</p>
          </section>
        )}

        {priced && (
          <section>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-iwb-charcoal/70">{p.choices}</h3>
            <ul className="mt-2 space-y-1">
              {(row?.lines ?? []).map((line, index) => (
                <li key={line.id} className="flex items-center gap-2 rounded-xl bg-iwb-canvas px-3 py-2">
                  <span className="text-xs text-iwb-charcoal/60">{index === 0 ? p.includedOption : p.option(index + 1)}</span>
                  <span className="min-w-0 flex-1 truncate">{lineLabel(line)}</span>
                  {line.id === first?.id ? (
                    <span className="text-xs font-semibold text-iwb-green">{p.showingOption}</span>
                  ) : (
                    <button
                      type="button"
                      className="text-xs text-iwb-green hover:underline disabled:opacity-40"
                      disabled={busy}
                      onClick={() => onShowOption(line.id)}
                    >
                      {p.showOption}
                    </button>
                  )}
                  <button
                    type="button"
                    className="text-xs text-red-700 hover:underline disabled:opacity-40"
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm(t.confirmRemove(1))) run(() => removeRow(tripId, [line.id]), () => index === 0 && row!.lines.length === 1 && onClose())
                    }}
                  >
                    {t.remove}
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-iwb-charcoal/60">{p.includedHint}</p>
          </section>
        )}

        {(priced || placeKind || sightKind) && (
          <section>
            <div className="flex items-center gap-2">
              <h3 className="flex-1 text-xs font-semibold uppercase tracking-wide text-iwb-charcoal/70">
                {placeKind ? p.places : p.library}
              </h3>
              <select
                value={cityId}
                onChange={(event) => setCityId(event.target.value)}
                aria-label={p.city}
                className="max-w-[10rem] rounded-full border border-iwb-sand px-3 py-1 text-xs"
              >
                <option value="">{p.city}…</option>
                {cities.map((city) => (
                  <option key={city.id} value={city.id}>
                    {city.name}
                  </option>
                ))}
              </select>
            </div>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={p.search}
              className="mt-2 w-full rounded-full border border-iwb-sand px-4 py-1.5"
            />
            <div className="mt-2 flex flex-wrap gap-1">
              {[...(callText ? ['call'] : []), ...chips].map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setChip(chip === value ? null : value)}
                  className={`rounded-full border px-2 py-0.5 text-xs ${
                    chip === value ? 'border-iwb-green bg-iwb-green text-iwb-canvas' : 'border-iwb-sand hover:border-iwb-apricot'
                  }`}
                >
                  {value === 'call' ? p.fromCall : value}
                </button>
              ))}
              {stopBefore && (
                <button
                  type="button"
                  onClick={() => setNearest(!nearest)}
                  title={p.nearestHint(stopBefore.name)}
                  className={`rounded-full border px-2 py-0.5 text-xs ${
                    nearest ? 'border-iwb-green bg-iwb-green text-iwb-canvas' : 'border-iwb-sand hover:border-iwb-apricot'
                  }`}
                >
                  {p.nearest}
                </button>
              )}
              {placeKind && ticked.size > 0 && (
                <button type="button" onClick={() => setTicked(new Map())} className="ml-auto text-xs text-iwb-charcoal/70 underline">
                  {p.clear}
                </button>
              )}
            </div>
            {gfMissing && <p className="mt-2 rounded-xl bg-iwb-apricot/20 px-3 py-2 text-xs text-iwb-green">{p.glutenWarning}</p>}

            {library === null && cityId && <p className="mt-3 text-iwb-charcoal/60">{p.loading}</p>}
            {library !== null && visible.length === 0 && <p className="mt-3 text-iwb-charcoal/60">{p.noPlaces}</p>}
            <ul className="mt-2 divide-y divide-iwb-sand">
              {placeKind &&
                existingPlaces
                  .filter((line) => !(library ?? []).some((place) => place.id === line.activityId))
                  .map((line) => (
                    <PlaceTick key={line.id} id={line.activityId!} name={line.activityName ?? lineLabel(line)} detail={line.whereToGoName} ticked={ticked} setTicked={setTicked} />
                  ))}
              {visible.map((place) =>
                placeKind ? (
                  <PlaceTick
                    key={place.id}
                    id={place.id}
                    name={place.name}
                    detail={[awayFromStop(place.mapQuery), place.detail, ...place.tags.slice(0, 2)].filter(Boolean).join(' · ')}
                    pick={place.iwbPick ?? null}
                    mapUrl={place.mapUrl ?? null}
                    onShowMap={place.mapQuery ? () => setPreview({ name: place.name, query: place.mapQuery! }) : undefined}
                    ticked={ticked}
                    setTicked={setTicked}
                  />
                ) : (
                  <li key={place.id} className="flex items-center gap-2 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate">{place.name}</span>
                        {place.iwbPick && <IwbPick rank={place.iwbPick} />}
                      </span>
                      <span className="block truncate text-xs text-iwb-charcoal/60">
                        {[awayFromStop(place.mapQuery), place.rating && `${place.rating}★`, place.detail, ...place.tags.slice(0, 2), fromCall(place) && p.fromCall].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    {place.mapQuery ? (
                      <ShowOnMap name={place.name} onClick={() => setPreview({ name: place.name, query: place.mapQuery! })} />
                    ) : (
                      place.mapUrl && <MapPin href={place.mapUrl} name={place.name} />
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      className="iwb-button-secondary shrink-0 !px-3 !py-1 text-xs"
                      onClick={() => putOnLine(place)}
                    >
                      {sightKind ? (first ? p.usePlace : p.include) : includedIsTbd ? p.include : p.addOption}
                    </button>
                  </li>
                ),
              )}
            </ul>
            {NEW_ITEM_KINDS.includes(kind) &&
              (addingItem ? (
                <NewLibraryItem
                  kind={kind}
                  cityId={cityId}
                  cities={cities}
                  initialName={query}
                  // What the panel already has (Derek, Dec 18 2026: no typing it all again).
                  initial={{
                    name: query.trim() || (/\bTBD\b/i.test(title) ? '' : title.trim()),
                    description: text.trim() || undefined,
                    address: first?.placeAddress ?? undefined,
                    meetingPoint: pickupPoint.trim() || first?.placeMeetingPoint || undefined,
                    phone: contactPhone.trim() || undefined,
                  }}
                  busy={busy}
                  onPick={pickNewItem}
                  onClose={() => setAddingItem(false)}
                />
              ) : (
                <button
                  type="button"
                  className={includedIsTbd || !first?.activityId ? 'iwb-button-secondary mt-2 !px-3 !py-1 text-xs' : 'mt-2 text-xs text-iwb-green underline underline-offset-2'}
                  onClick={() => setAddingItem(true)}
                >
                  {p.newItem.open}
                </button>
              ))}
          </section>
        )}

        {kind === 'rail' && first && (
          <section className="space-y-3">
            <div>
              <span className="text-xs text-iwb-charcoal/70">{p.departure}</span>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                {(
                  [
                    [p.morning, '09:00'],
                    [p.midday, '12:00'],
                    [p.afternoon, '15:00'],
                  ] as const
                ).map(([label, time]) => (
                  <button
                    key={time}
                    type="button"
                    onClick={() => setDeparture(time)}
                    className={`rounded-full border px-3 py-1 text-xs ${
                      departure === time ? 'border-iwb-green bg-iwb-green text-iwb-canvas' : 'border-iwb-sand hover:border-iwb-apricot'
                    }`}
                  >
                    {label} · {time}
                  </button>
                ))}
              </div>
              <p className="mt-1 text-xs text-iwb-charcoal/60">{p.departureHint}</p>
            </div>
            <label className="block">
              <span className="text-xs text-iwb-charcoal/70">{p.travelClass}</span>
              <select value={travelClass} onChange={(e) => setTravelClass(e.target.value)} className="mt-1 w-full rounded-full border border-iwb-sand px-3 py-1.5">
                <option value="" />
                <option value="Standard">{p.standard}</option>
                <option value="Business">{p.business}</option>
                <option value="First">{p.first}</option>
              </select>
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={queue} onChange={(e) => setQueue(e.target.checked)} />
              {p.queue}
            </label>
          </section>
        )}

        {editsText && !priced && (
          <section className="space-y-3">
            {placeKind && textLine && row && row.lines.length > 1 && (
              <p className="text-xs text-iwb-charcoal/60">{p.slotTextHint(textLine.activityName ?? lineLabel(textLine))}</p>
            )}
            <label className="block">
              <span className="text-xs text-iwb-charcoal/70">{p.title}</span>
              <input value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 w-full rounded-full border border-iwb-sand px-4 py-1.5" />
            </label>
            <label className="block">
              <span className="text-xs text-iwb-charcoal/70">{p.text}</span>
              <textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} className="mt-1 w-full rounded-2xl border border-iwb-sand px-4 py-2" />
            </label>
            <PlaceholderWarning text={text} />
            <TimeMismatch text={text} time={textLine?.fromTime ?? null} />
            {descriptionChanged && canSaveToLibrary && (
              <TextScope toLibrary={textToLibrary} onChange={setTextToLibrary} rich={hasRichFormatting(textLine?.description)} />
            )}
            <RefreshTextButton label={p.refreshText} disabled={busy} onClick={refreshText} />
          </section>
        )}


        {row && glanceLine && (
          <section>
            <label className="block">
              <span className="text-xs font-semibold uppercase tracking-wide text-iwb-charcoal/70">{p.atAGlance}</span>
              {/* More than one line where the item needs it (Derek, Dec 18 2026: a hotel). Each line
                  is its own paragraph in the itinerary's At a glance. */}
              <textarea
                value={glance}
                onChange={(e) => setGlance(e.target.value)}
                maxLength={1000}
                rows={kind === 'stay' ? 3 : Math.min(4, Math.max(2, glance.split('\n').length))}
                placeholder={kind === 'stay' ? p.atAGlanceStay : p.atAGlanceEmpty}
                className="mt-1 w-full rounded-2xl border border-iwb-sand px-4 py-2"
              />
            </label>
            <p className="mt-1 text-xs text-iwb-charcoal/60">{p.atAGlanceHint}</p>
          </section>
        )}

        {row && first && transport && (
          <section className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-iwb-charcoal/70">{p.transport}</h3>
            <PlacePicker
              label={p.from}
              shown={fromHotel ?? fromStation?.name ?? first.whereToGoName}
              shownIsFallback={!fromHotel && !fromStation}
              hotel={fromHotel}
              withCities={false}
              disabled={busy}
              onPick={(place) => {
                setFromStation(place)
                setFromHotel(null)
              }}
              onClear={fromStation ? () => setFromStation(null) : null}
            />
            <PlacePicker
              label={p.to}
              shown={toHotel ?? toStation?.name ?? toCity?.name ?? null}
              shownIsFallback={false}
              hotel={toHotel}
              withCities
              disabled={busy}
              onPick={(place) => {
                if (place.kind === 'city') {
                  setToCity(place)
                  setToStation(null)
                } else {
                  setToStation(place)
                }
                setToHotel(null)
              }}
              onClear={
                toStation || toCity
                  ? () => {
                      setToStation(null)
                      setToCity(null)
                    }
                  : null
              }
            />
            <div className="grid grid-cols-2 gap-2">
              {flight && (
                <>
                  <label className="block">
                    <span className="text-xs text-iwb-charcoal/70">{p.carrier}</span>
                    <input
                      list="iwb-carriers"
                      value={travel.carrier}
                      onChange={(e) => setTravel({ ...travel, carrier: e.target.value })}
                      className="mt-1 w-full rounded-full border border-iwb-sand px-3 py-1.5"
                    />
                    <datalist id="iwb-carriers">
                      {carrierList.map((name) => (
                        <option key={name} value={name} />
                      ))}
                    </datalist>
                  </label>
                  <label className="block">
                    <span className="text-xs text-iwb-charcoal/70">{p.flightNo}</span>
                    <input
                      value={travel.flightNo}
                      maxLength={10}
                      onChange={(e) => setTravel({ ...travel, flightNo: e.target.value })}
                      className="mt-1 w-full rounded-full border border-iwb-sand px-3 py-1.5"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs text-iwb-charcoal/70">{p.departureTerminal}</span>
                    <input
                      value={travel.departureTerminal}
                      onChange={(e) => setTravel({ ...travel, departureTerminal: e.target.value })}
                      className="mt-1 w-full rounded-full border border-iwb-sand px-3 py-1.5"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs text-iwb-charcoal/70">{p.arrivalTerminal}</span>
                    <input
                      value={travel.arrivalTerminal}
                      onChange={(e) => setTravel({ ...travel, arrivalTerminal: e.target.value })}
                      className="mt-1 w-full rounded-full border border-iwb-sand px-3 py-1.5"
                    />
                  </label>
                </>
              )}
              <label className="block">
                <span className="text-xs text-iwb-charcoal/70">{flight ? p.checkInTime : p.meetingTime}</span>
                <input
                  type="time"
                  value={travel.checkIn}
                  onChange={(e) => setTravel({ ...travel, checkIn: e.target.value })}
                  className="mt-1 w-full rounded-full border border-iwb-sand px-3 py-1.5"
                />
              </label>
              {!flight && (
                <label className="block">
                  <span className="text-xs text-iwb-charcoal/70">{p.bookingRef}</span>
                  <input
                    value={travel.bookingRef}
                    maxLength={100}
                    onChange={(e) => setTravel({ ...travel, bookingRef: e.target.value })}
                    className="mt-1 w-full rounded-full border border-iwb-sand px-3 py-1.5"
                  />
                </label>
              )}
            </div>
            {stillMissing && (
              <p role="note" className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
                ⚠ {t.missingEnds[stillMissing]} · {p.missingEndsHint}
              </p>
            )}
            {transportProblem ? (
              <p role="alert" className="text-xs text-red-700">{p.transportErrors[transportProblem]}</p>
            ) : (
              <p className="text-xs text-iwb-charcoal/60">{p.transportHint}</p>
            )}
          </section>
        )}


        {row && (
          <section>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-iwb-charcoal/70">{p.position}</h3>
            <div className="mt-2 flex items-center gap-2">
              <select
                value={dayChoice}
                disabled={busy}
                aria-label={p.day}
                onChange={(event) => setDayChoice(Number(event.target.value))}
                className="rounded-full border border-iwb-sand px-3 py-1.5"
              >
                {Array.from({ length: maxDay }, (_, i) => i + 1).map((day) => (
                  <option key={day} value={day}>
                    {p.day} {day}
                  </option>
                ))}
              </select>
              <button type="button" className="iwb-button-secondary !px-3 !py-1 text-xs" disabled={busy || rowIndex <= 0} onClick={() => moveWithinDay(-1)}>
                {p.moveUp}
              </button>
              <button type="button" className="iwb-button-secondary !px-3 !py-1 text-xs" disabled={busy || rowIndex < 0 || rowIndex >= rows.length - 1} onClick={() => moveWithinDay(1)}>
                {p.moveDown}
              </button>
            </div>
            <button
              type="button"
              className="mt-3 text-xs text-red-700 hover:underline disabled:opacity-40"
              disabled={busy}
              onClick={() => {
                if (window.confirm(t.confirmRemove(row.lineIds.length))) run(() => removeRow(tripId, row.lineIds), onClose)
              }}
            >
              {t.removeRow}
            </button>
          </section>
        )}
      </div>

      <footer className="flex items-center gap-2 border-t border-iwb-sand px-5 py-3">
        <span className="flex-1 text-xs text-iwb-charcoal/70">{p.thisLine(lineCount, delta)}</span>
        <button type="button" className="iwb-button-secondary" onClick={onClose} disabled={busy}>
          {p.cancel}
        </button>
        <button type="button" className="iwb-button" onClick={apply} disabled={busy || Boolean(whenProblem) || Boolean(transportProblem) || timeUnfinished}>
          {busy ? p.saving : p.apply}
        </button>
      </footer>
    </aside>
  )
}

/**
 * One side of a transport line: what Sugati shows now, and a search over stations and airports
 * (and cities, for To). Picking replaces a hotel set on that side in Sugati.
 */
function PlacePicker({
  label,
  shown,
  shownIsFallback,
  hotel,
  withCities,
  disabled,
  onPick,
  onClear,
}: {
  label: string
  shown: string | null
  shownIsFallback: boolean
  hotel: string | null
  withCities: boolean
  disabled: boolean
  onPick: (place: TransportPlace) => void
  onClear: (() => void) | null
}) {
  const p = useStrings().dayView.panel
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<TransportPlace[]>([])
  useEffect(() => {
    if (query.trim().length < 2) {
      setResults([])
      return
    }
    let live = true
    const timer = setTimeout(() => {
      transportPlaces(query, withCities)
        .then((found) => live && setResults(found))
        .catch(() => undefined)
    }, 250)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [query, withCities])
  const placeholder = withCities ? p.searchStationOrCity : p.searchStation

  return (
    <div>
      <div className="flex items-center gap-2">
        <span className="w-10 shrink-0 text-xs text-iwb-charcoal/70">{label}</span>
        <span className={`min-w-0 flex-1 truncate ${shownIsFallback ? 'text-iwb-charcoal/60' : 'font-semibold text-iwb-green'}`}>
          {shown ? (shownIsFallback ? `${shown} (${p.lineCity})` : shown) : '—'}
        </span>
        {onClear && (
          <button type="button" className="text-xs text-iwb-charcoal/70 underline" disabled={disabled} onClick={onClear}>
            {p.clearPlace}
          </button>
        )}
      </div>
      {hotel && <p className="ml-12 text-xs text-iwb-charcoal/60">{p.hotelSide(hotel)}</p>}
      <input
        type="search"
        value={query}
        disabled={disabled}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={placeholder}
        aria-label={`${label}: ${placeholder}`}
        className="ml-12 mt-1 w-[calc(100%-3rem)] rounded-full border border-iwb-sand px-3 py-1"
      />
      {results.length > 0 && (
        <ul className="ml-12 mt-1 max-h-48 divide-y divide-iwb-sand overflow-y-auto rounded-xl border border-iwb-sand">
          {results.map((place) => (
            <li key={place.id}>
              <button
                type="button"
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-iwb-canvas"
                onClick={() => {
                  onPick(place)
                  setQuery('')
                  setResults([])
                }}
              >
                <span className="min-w-0 flex-1 truncate">{place.name}</span>
                <span className="shrink-0 text-xs text-iwb-charcoal/60">{place.kind === 'city' ? p.city : place.detail}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** "IWB pick" badge: the place is on IWB's curated city list, at this position. */
function IwbPick({ rank }: { rank: number }) {
  const t = useStrings().dayView.picks
  return (
    <span title={t.iwbPickHint(rank)} className="shrink-0 rounded-full bg-iwb-apricot/30 px-1.5 text-[10px] font-semibold text-iwb-green">
      {t.iwbPick}
    </span>
  )
}

/** Exact (the place's own Maps link or coordinates) or Approximate (a name search). */
function MapPrecision({ url }: { url: string }) {
  const t = useStrings().dayView.panel
  const exact = mapPrecision(url) === 'exact'
  return (
    <span
      title={exact ? t.mapExactHint : t.mapApproximateHint}
      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${exact ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}
    >
      {exact ? t.mapExact : t.mapApproximate}
    </span>
  )
}

/** A small Google Maps link beside a place; "≈" when it is only a name search. */
function MapPin({ href, name }: { href: string; name: string }) {
  const t = useStrings().dayView
  const exact = mapPrecision(href) === 'exact'
  const label = `${t.picks.mapOf(name)} (${exact ? t.panel.mapExact : t.panel.mapApproximate})`
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      draggable={false}
      onClick={(event) => event.stopPropagation()}
      aria-label={label}
      title={label}
      className="shrink-0 text-xs hover:opacity-70"
    >
      📍{!exact && <span className="text-amber-700">≈</span>}
    </a>
  )
}

/** Row kinds that sit at a real place, so a map can show them (not trains, transfers or notes). */
const MAPPED_KINDS: readonly RowKind[] = ['stay', 'tour', 'lunch', 'drinks', 'gelato', 'dinner']

/** The nearest row before `index` on the day that has a place on the map. */
function previousStop(rows: readonly Row[], index: number): { name: string; query: string } | null {
  for (let i = Math.min(index, rows.length) - 1; i >= 0; i--) {
    const row = rows[i]
    if (!MAPPED_KINDS.includes(row.kind)) continue
    const line = row.included ?? row.lines.find((l) => l.mapQuery) ?? null
    if (line?.mapQuery) return { name: line.activityName ?? lineLabel(line), query: line.mapQuery }
  }
  return null
}

/**
 * A small Google map inside the panel (keyless embed, lib/line-media.ts): the place, with a
 * switch to the walking route from the day's previous stop.
 */
function InlineMap({
  place,
  from,
  mapUrl,
  onClearPreview,
  dayStopOnly,
}: {
  dayStopOnly: boolean
  place: { name: string; query: string }
  from: { name: string; query: string } | null
  mapUrl: string | null
  onClearPreview: (() => void) | null
}) {
  const t = useStrings().dayView.panel
  const [route, setRoute] = useState(false)
  const km = from ? distanceKm(from.query, place.query) : null
  const showRoute = route && from !== null
  const open = mapUrl ?? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place.query)}`
  return (
    <section className="space-y-2" aria-label={t.mapOfPlace(place.name)}>
      <iframe
        title={t.mapOfPlace(place.name)}
        src={showRoute ? mapEmbedUrl(place.query, from!.query) : mapEmbedUrl(place.query)}
        loading="lazy"
        referrerPolicy="no-referrer-when-downgrade"
        className="h-48 w-full rounded-2xl border border-iwb-sand"
      />
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="min-w-0 flex-1 truncate font-semibold text-iwb-green">{place.name}</span>
        {mapUrl && <MapPrecision url={mapUrl} />}
        <a href={open} target="_blank" rel="noopener noreferrer" className="text-iwb-green underline underline-offset-2 hover:text-iwb-apricot">
          {t.openMap}
        </a>
        {onClearPreview && (
          <button type="button" onClick={onClearPreview} className="text-iwb-charcoal/70 underline">
            {t.mapBack}
          </button>
        )}
      </div>
      {from && from.query !== place.query && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {km !== null && <span className="text-iwb-charcoal/70">{t.mapFromStop(formatDistance(km), from.name)}</span>}
          <button type="button" onClick={() => setRoute(!route)} className="ml-auto text-iwb-green underline underline-offset-2">
            {route ? t.mapPlaceOnly : t.mapWalkFrom(from.name)}
          </button>
        </div>
      )}
      {dayStopOnly && <p className="text-xs text-iwb-charcoal/60">{t.mapDayStopHint}</p>}
    </section>
  )
}

/** In Build's panel: show this place on the inline map. */
function ShowOnMap({ name, onClick }: { name: string; onClick: () => void }) {
  const t = useStrings().dayView.panel
  return (
    <button
      type="button"
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
        onClick()
      }}
      aria-label={t.showOnMap(name)}
      title={t.showOnMap(name)}
      className="shrink-0 text-xs hover:opacity-70"
    >
      📍
    </button>
  )
}

function PlaceTick({
  id,
  name,
  detail,
  pick = null,
  mapUrl = null,
  onShowMap,
  ticked,
  setTicked,
}: {
  id: string
  name: string
  detail: string | null
  pick?: number | null
  mapUrl?: string | null
  /** Build's panel: the pin shows the place on the inline map instead of opening a tab. */
  onShowMap?: () => void
  ticked: Map<string, string>
  setTicked: (next: Map<string, string>) => void
}) {
  return (
    <li className="py-2">
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={ticked.has(id)}
          onChange={(event) => {
            const next = new Map(ticked)
            if (event.target.checked) next.set(id, name)
            else next.delete(id)
            setTicked(next)
          }}
        />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate">{name}</span>
            {pick && <IwbPick rank={pick} />}
          </span>
          {detail && <span className="block truncate text-xs text-iwb-charcoal/60">{detail}</span>}
        </span>
        {onShowMap ? <ShowOnMap name={name} onClick={onShowMap} /> : mapUrl && <MapPin href={mapUrl} name={name} />}
      </label>
    </li>
  )
}

const PICK_KINDS: RowKind[] = ['lunch', 'drinks', 'gelato', 'dinner', 'sight', 'tour', 'stay', 'car']

/**
 * City picks rail (step 3): always open beside the day. Browse a city's places by component,
 * see which are already on the trip ("On Day n") or came up on the call, and add one to the
 * selected day in a click. Other cities are allowed (decision 13).
 */
function CityPicks({
  lines,
  day,
  dayRows,
  defaultCity,
  cities,
  callNotes,
  busy,
  dragType,
  onAdd,
  onAddBundle,
}: {
  lines: DayLine[]
  day: number
  dayRows: Row[]
  defaultCity: string | null
  cities: Array<{ id: string; name: string }>
  callNotes: string
  busy: boolean
  dragType: string
  onAdd: (kind: RowKind, place: LibraryPlace, cityId: string) => void
  /** Add the city's whole recommendation bundle (Salesforce: IWBCityRecommendations). */
  onAddBundle: (cityId: string) => void
}) {
  const t = useStrings().dayView
  const [cityId, setCityId] = useState(defaultCity ?? '')
  const [kind, setKind] = useState<RowKind>('lunch')
  const [query, setQuery] = useState('')
  const [library, setLibrary] = useState<LibraryPlace[] | null>(null)
  // Read a place before adding it (Derek, Dec 17 2026): its full name and client text.
  const [openId, setOpenId] = useState<string | null>(null)
  const [previews, setPreviews] = useState<Record<string, string | null | undefined>>({})
  function togglePreview(place: LibraryPlace) {
    if (openId === place.id) return setOpenId(null)
    setOpenId(place.id)
    if (previews[place.id] !== undefined) return
    placePreview(kind, { id: place.id, field: place.field, supplierId: place.supplierId })
      .then((text) => setPreviews((all) => ({ ...all, [place.id]: text })))
      .catch(() => setPreviews((all) => ({ ...all, [place.id]: null })))
  }

  useEffect(() => {
    if (!cityId) return
    let live = true
    setLibrary(null)
    libraryFor(cityId, kind).then((places) => live && setLibrary(places))
    return () => {
      live = false
    }
  }, [cityId, kind])

  const callText = callNotes.toLowerCase()
  const visible = (library ?? [])
    .filter((place) => !query || place.name.toLowerCase().includes(query.toLowerCase()))
    .slice(0, 60)
  const kindOnDay = dayRows.some((row) => row.kind === kind)

  return (
    <aside className="iwb-card self-start lg:col-span-2 xl:col-span-1 xl:sticky xl:top-4">
      <h2 className="font-display text-base text-iwb-green">{t.picks.title}</h2>
      <select
        value={cityId}
        onChange={(event) => setCityId(event.target.value)}
        aria-label={t.panel.city}
        className="mt-3 w-full rounded-full border border-iwb-sand px-3 py-1.5 text-sm"
      >
        <option value="">{t.panel.city}…</option>
        {cities.map((city) => (
          <option key={city.id} value={city.id}>
            {city.name}
          </option>
        ))}
      </select>
      {cityId && (
        <button
          type="button"
          disabled={busy}
          onClick={() => onAddBundle(cityId)}
          className="mt-2 w-full rounded-full border border-iwb-green px-3 py-1.5 font-bold text-sm text-iwb-green hover:bg-iwb-green hover:text-iwb-canvas disabled:opacity-50"
        >
          {t.picks.addBundle(cities.find((c) => c.id === cityId)?.name ?? '')}
        </button>
      )}
      {cityId && <p className="mt-1 text-xs text-iwb-charcoal/60">{t.picks.addBundleHint}</p>}
      <div className="mt-3 flex flex-wrap gap-1">
        {PICK_KINDS.map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setKind(value)}
            className={`rounded-full border px-2.5 py-0.5 text-xs ${
              kind === value ? 'border-iwb-green bg-iwb-green text-iwb-canvas' : 'border-iwb-sand hover:border-iwb-apricot'
            }`}
          >
            {t.picks.kinds[value as keyof typeof t.picks.kinds]}
          </button>
        ))}
      </div>
      <input
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={t.panel.search}
        className="mt-3 w-full rounded-full border border-iwb-sand px-4 py-1.5 text-sm"
      />

      {!cityId && <p className="mt-3 text-sm text-iwb-charcoal/60">{t.picks.pickCity}</p>}
      {cityId && library === null && <p className="mt-3 text-sm text-iwb-charcoal/60">{t.panel.loading}</p>}
      {library !== null && visible.length === 0 && <p className="mt-3 text-sm text-iwb-charcoal/60">{t.panel.noPlaces}</p>}

      <ul className="mt-2 max-h-[60vh] divide-y divide-iwb-sand overflow-y-auto text-sm">
        {visible.map((place) => {
          const onDays = daysWithPlace(lines, place.id)
          const here = onDays.includes(day)
          const fromCall = callText.length > 0 && callText.includes(place.name.toLowerCase())
          return (
            <li
              key={place.id}
              className="cursor-grab py-2"
              draggable={!busy && !here}
              title={t.dragHint}
              onDragStart={(event) => {
                event.dataTransfer.setData(dragType, JSON.stringify({ type: 'place', kind, place, cityId }))
                event.dataTransfer.effectAllowed = 'copy'
              }}
            >
              <div className="flex items-start gap-2">
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => togglePreview(place)}
                      aria-expanded={openId === place.id}
                      title={t.picks.readMore}
                      className={`min-w-0 text-left font-semibold text-iwb-green hover:underline ${openId === place.id ? '' : 'truncate'}`}
                    >
                      {place.name}
                    </button>
                    {place.iwbPick && <IwbPick rank={place.iwbPick} />}
                    {place.mapUrl && <MapPin href={place.mapUrl} name={place.name} />}
                  </span>
                  <span className={`block text-xs text-iwb-charcoal/60 ${openId === place.id ? '' : 'truncate'}`}>
                    {[place.rating && `${place.rating}★`, place.detail, ...(openId === place.id ? place.tags : place.tags.slice(0, 2))].filter(Boolean).join(' · ')}
                  </span>
                  {openId === place.id && (
                    <span className="mt-1 block whitespace-pre-line rounded-xl bg-iwb-canvas px-2 py-1.5 text-xs text-iwb-charcoal">
                      {previews[place.id] === undefined ? t.panel.loading : previews[place.id] ? stripHtml(previews[place.id]!) : t.picks.noText}
                    </span>
                  )}
                  <span className="mt-1 flex flex-wrap gap-1">
                    {fromCall && <span className="rounded-full bg-iwb-apricot/30 px-2 text-[11px] text-iwb-green">{t.panel.fromCall}</span>}
                    {onDays.length > 0 && (
                      <span className="rounded-full bg-iwb-sand px-2 text-[11px] text-iwb-charcoal">{t.picks.onDay(onDays)}</span>
                    )}
                  </span>
                </span>
                <button
                  type="button"
                  disabled={busy || here}
                  title={here ? t.picks.alreadyHere : undefined}
                  onClick={() => onAdd(kind, place, cityId)}
                  className="iwb-button-secondary shrink-0 !px-3 !py-1 text-xs"
                >
                  {here ? t.picks.added : t.picks.addTo(day)}
                </button>
              </div>
            </li>
          )
        })}
      </ul>
      {!kindOnDay && library !== null && visible.length > 0 && (
        <p className="mt-2 text-xs text-iwb-charcoal/60">{t.picks.newRowHint}</p>
      )}
    </aside>
  )
}

/**
 * The line's supplier on the details card (meeting notes, Dec 10): a link to its Salesforce
 * record, and "Change supplier" for services several suppliers can run (a Venice water taxi).
 * Blocked while the line has a Supplier Cost, which was agreed with the current supplier.
 */
function SupplierRow({
  tripId,
  kind,
  line,
  salesforceUrl,
  busy,
  run,
}: {
  tripId: string
  kind: RowKind
  line: DayLine
  salesforceUrl: string
  busy: boolean
  run: (action: () => Promise<EditResult>, after?: (result: EditResult & { ok: true }) => void) => void
}) {
  const t = useStrings().dayView.panel.supplier
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  // "+ New supplier" (Derek, Dec 18 2026) and the supplier's contact details, both saved in the library.
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState({ name: '', phone: '', email: '', website: '' })
  const [editingContact, setEditingContact] = useState(false)
  const [contact, setContact] = useState({ phone: line.supplierPhone ?? '', email: line.supplierEmail ?? '', website: line.supplierWebsite ?? '' })
  const [problem, setProblem] = useState<string | null>(null)
  const realSupplier = Boolean(line.supplierId) && !/\bTBD\b/i.test(line.supplierName ?? '')
  const problemText = (error: string) => t.problems[error.replace(/^INVALID_/, '')] ?? error
  const small = 'mt-1 w-full rounded-full border border-iwb-sand bg-white px-3 py-1'
  const [allCities, setAllCities] = useState(false)
  const [options, setOptions] = useState<Array<{ id: string; name: string; type: string | null; city: string | null }> | null>(null)

  useEffect(() => {
    if (!open) return
    let live = true
    setOptions(null)
    const timer = setTimeout(() => {
      suppliersFor(kind, allCities ? null : line.whereToGoId, query).then((found) => live && setOptions(found))
    }, 250)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [open, query, allCities, kind, line.whereToGoId])

  return (
    <div className="mt-2 rounded-xl border border-iwb-sand px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-iwb-charcoal/70">{t.label}:</span>
        <span className="font-semibold text-iwb-green">{line.supplierName ?? t.none}</span>
        {line.supplierId && salesforceUrl && (
          <a href={`${salesforceUrl}/${line.supplierId}`} target="_blank" rel="noopener noreferrer" className="text-iwb-green underline">
            {t.open} ↗
          </a>
        )}
        <button
          type="button"
          disabled={busy || Boolean(line.hasCost)}
          title={line.hasCost ? t.blocked : undefined}
          onClick={() => setOpen((value) => !value)}
          className="ml-auto rounded-full border border-iwb-sand px-2 py-0.5 hover:border-iwb-apricot disabled:opacity-50"
        >
          {open ? t.close : t.change}
        </button>
        {realSupplier && (
          <button
            type="button"
            disabled={busy}
            onClick={() => setEditingContact((value) => !value)}
            className="rounded-full border border-iwb-sand px-2 py-0.5 hover:border-iwb-apricot disabled:opacity-50"
          >
            {editingContact ? t.close : t.editContact}
          </button>
        )}
      </div>
      {editingContact && realSupplier && (
        <div className="mt-2 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-iwb-charcoal/70">{t.newPhone}</span>
              <input value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} maxLength={40} type="tel" className={small} />
            </label>
            <label className="block">
              <span className="text-iwb-charcoal/70">{t.newEmail}</span>
              <input value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} maxLength={80} type="email" className={small} />
            </label>
          </div>
          <label className="block">
            <span className="text-iwb-charcoal/70">{t.newWebsite}</span>
            <input value={contact.website} onChange={(e) => setContact({ ...contact, website: e.target.value })} maxLength={255} className={small} />
          </label>
          <p className="text-iwb-charcoal/60">{t.contactHint}</p>
          <button
            type="button"
            disabled={busy}
            className="rounded-full border border-iwb-green px-3 py-1 font-bold text-iwb-green disabled:opacity-40"
            onClick={() => run(() => saveSupplierContact(tripId, line.id, contact), () => setEditingContact(false))}
          >
            {t.contactSave}
          </button>
        </div>
      )}
      {line.hasCost && <p className="mt-1 text-amber-800">{t.blocked}</p>}
      {open && !line.hasCost && (
        <div className="mt-2 space-y-2">
          <div className="flex items-center gap-2">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.search}
              className="min-w-0 flex-1 rounded-full border border-iwb-sand px-3 py-1"
            />
            <label className="flex items-center gap-1 whitespace-nowrap">
              <input type="checkbox" checked={allCities} onChange={(e) => setAllCities(e.target.checked)} />
              {t.allCities}
            </label>
          </div>
          {options === null ? (
            <p className="text-iwb-charcoal/60">{t.loading}</p>
          ) : options.length === 0 ? (
            <p className="text-iwb-charcoal/60">{t.noneFound}</p>
          ) : (
            <ul className="max-h-48 divide-y divide-iwb-sand overflow-y-auto">
              {options.map((option) => (
                <li key={option.id} className="flex items-center gap-2 py-1">
                  <span className="min-w-0 flex-1 truncate">
                    {option.name}
                    <span className="text-iwb-charcoal/60"> · {[option.type, option.city].filter(Boolean).join(' · ')}</span>
                  </span>
                  <button
                    type="button"
                    disabled={busy || option.id === line.supplierId}
                    className="rounded-full border border-iwb-green px-2 py-0.5 font-bold text-iwb-green disabled:opacity-40"
                    onClick={() => run(() => changeSupplier(tripId, line.id, option.id), () => setOpen(false))}
                  >
                    {option.id === line.supplierId ? t.current : t.use}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {/* No supplier (Derek, Dec 17 2026): a note-like line, or one still to decide. */}
          {line.supplierId && (
            <button
              type="button"
              disabled={busy}
              className="rounded-full border border-iwb-sand px-2 py-0.5 hover:border-iwb-apricot disabled:opacity-40"
              onClick={() => run(() => changeSupplier(tripId, line.id, ''), () => setOpen(false))}
            >
              {t.noSupplier}
            </button>
          )}
          {adding ? (
            <div className="space-y-2 rounded-xl bg-iwb-canvas px-3 py-2">
              <label className="block">
                <span className="text-iwb-charcoal/70">{t.newName}</span>
                <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} maxLength={80} autoFocus className={small} />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="text-iwb-charcoal/70">{t.newPhone}</span>
                  <input value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} maxLength={40} type="tel" className={small} />
                </label>
                <label className="block">
                  <span className="text-iwb-charcoal/70">{t.newEmail}</span>
                  <input value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} maxLength={80} type="email" className={small} />
                </label>
              </div>
              <label className="block">
                <span className="text-iwb-charcoal/70">{t.newWebsite}</span>
                <input value={draft.website} onChange={(e) => setDraft({ ...draft, website: e.target.value })} maxLength={255} className={small} />
              </label>
              {problem && <p role="alert" className="text-red-700">{problem}</p>}
              <p className="text-iwb-charcoal/60">{t.newHint}</p>
              <button
                type="button"
                disabled={busy || draft.name.trim().length < 2}
                className="rounded-full border border-iwb-green px-3 py-1 font-bold text-iwb-green disabled:opacity-40"
                onClick={() => {
                  setProblem(null)
                  run(
                    async () => {
                      const result = await addSupplierToLine(tripId, line.id, kind, draft)
                      if (!result.ok) setProblem(problemText(result.error))
                      return result
                    },
                    () => {
                      setAdding(false)
                      setOpen(false)
                    },
                  )
                }}
              >
                {t.newSave}
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={busy}
              className="rounded-full border border-iwb-green px-2 py-0.5 font-bold text-iwb-green disabled:opacity-40"
              onClick={() => setAdding(true)}
            >
              {t.newOpen}
            </button>
          )}
          <p className="text-iwb-charcoal/60">{t.hint}</p>
          <p className="text-iwb-charcoal/60">{t.notListed}</p>
          <a href={SUPPLIER_DIRECTORY_URL} target="_blank" rel="noopener noreferrer" className="text-iwb-green underline underline-offset-2 hover:text-iwb-apricot">
            {t.directory} ↗
          </a>
        </div>
      )}
    </div>
  )
}


/**
 * "Not in the library? Add it" (meeting notes, Dec 11 2026). Searches every city for a similar
 * name while the builder types (Derek: no duplicates) and offers each match first; the server
 * refuses an exact name in the same city unless the builder says "Add anyway".
 */
function NewLibraryItem({
  kind,
  cityId,
  cities,
  initialName,
  initial,
  busy,
  onPick,
  onClose,
}: {
  kind: RowKind
  cityId: string
  cities: Array<{ id: string; name: string }>
  initialName: string
  initial?: Partial<NewItemInput>
  busy: boolean
  onPick: (place: LibraryPlace) => void
  onClose: () => void
}) {
  const p = useStrings().dayView.panel
  const n = p.newItem
  const [form, setForm] = useState<NewItemInput>({ ...initial, name: initial?.name || initialName, whereToGoId: cityId })
  const set = (patch: Partial<NewItemInput>) => setForm((current) => ({ ...current, ...patch }))
  const [similar, setSimilar] = useState<RankedSimilar[] | null>(null)
  const [checking, setChecking] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [duplicate, setDuplicate] = useState(false)
  // Tours: who runs it. An existing supplier (searched in every city) or a new one.
  const [supplierQuery, setSupplierQuery] = useState('')
  const [supplierOptions, setSupplierOptions] = useState<SupplierOption[]>([])
  const [newSupplier, setNewSupplier] = useState(false)

  useEffect(() => {
    const name = form.name.trim()
    if (name.length < 3) {
      setSimilar(null)
      return
    }
    let live = true
    setChecking(true)
    const timer = setTimeout(() => {
      similarLibraryItems(kind, name, form.whereToGoId || null)
        .then((items) => live && setSimilar(items))
        .catch(() => live && setSimilar(null))
        .finally(() => live && setChecking(false))
    }, 400)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [kind, form.name, form.whereToGoId])

  useEffect(() => {
    if (kind !== 'tour' || newSupplier || supplierQuery.trim().length < 2) {
      setSupplierOptions([])
      return
    }
    let live = true
    const timer = setTimeout(() => {
      suppliersFor('tour', null, supplierQuery)
        .then((options) => live && setSupplierOptions(options))
        .catch(() => undefined)
    }, 300)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [kind, supplierQuery, newSupplier])

  const problem = checkNewItem(kind, form)
  const supplierObject = objectFor(kind) === 'supplier'

  function useMatch(match: RankedSimilar) {
    onPick(
      supplierObject
        ? { id: match.id, name: match.name, detail: match.cityName, rating: null, tags: [], field: 'supplier', supplierId: null }
        : { id: match.id, name: match.name, detail: match.cityName, rating: null, tags: [], field: 'activity', supplierId: match.supplierId ?? null },
    )
  }

  async function add(confirmDuplicate: boolean) {
    if (problem) {
      setError(n.problems[problem])
      return
    }
    setSaving(true)
    setError(null)
    try {
      const result = await addLibraryItem(kind, { ...form, newSupplier: kind === 'tour' && newSupplier ? form.newSupplier : undefined, supplierId: kind === 'tour' && !newSupplier ? form.supplierId : undefined }, confirmDuplicate)
      if (result.ok) onPick(result.place)
      else if (result.error === 'duplicate' && 'matches' in result) {
        setSimilar(result.matches)
        setDuplicate(true)
      } else {
        const code = result.error.replace(/^INVALID_/, '').toLowerCase().replace(/_(\w)/g, (_m, c: string) => c.toUpperCase())
        setError(n.problems[code] ?? result.error)
      }
    } finally {
      setSaving(false)
    }
  }

  const input = 'mt-1 w-full rounded-full border border-iwb-sand bg-white px-3 py-1.5'
  const field = (label: string, value: string | undefined, onChange: (value: string) => void, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block">
      <span className="text-xs text-iwb-charcoal/70">{label}</span>
      <input value={value ?? ''} onChange={(e) => onChange(e.target.value)} className={input} {...extra} />
    </label>
  )

  return (
    <div className="mt-3 space-y-3 rounded-2xl border border-iwb-apricot/60 bg-iwb-canvas/60 p-3 text-sm">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-iwb-charcoal/70">{n.title(n.kinds[kind] ?? kind)}</h4>
      {field(n.name, form.name, (name) => {
        set({ name })
        setDuplicate(false)
      }, { maxLength: 80, autoFocus: true })}
      <div aria-live="polite" className="text-xs">
        {checking && <p className="text-iwb-charcoal/60">{n.checking}</p>}
        {!checking && similar !== null && similar.length === 0 && <p className="text-iwb-charcoal/60">{n.noSimilar}</p>}
        {similar !== null && similar.length > 0 && (
          <div className={`rounded-xl px-3 py-2 ${duplicate ? 'bg-amber-50 text-amber-900' : 'bg-white'}`}>
            <p className="mb-1">{duplicate ? n.duplicate : n.similar}</p>
            <ul className="space-y-1">
              {similar.map((match) => (
                <li key={match.id} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">
                    <span className={match.exact ? 'font-semibold' : ''}>{match.name}</span>
                    <span className="text-iwb-charcoal/60"> · {match.sameCity ? n.sameCity : match.cityName ?? '—'}{match.type ? ` · ${match.type}` : ''}</span>
                  </span>
                  <button type="button" disabled={busy || saving} className="iwb-button-secondary shrink-0 !px-2 !py-0.5 text-xs" onClick={() => useMatch(match)}>
                    {n.use}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <label className="block">
        <span className="text-xs text-iwb-charcoal/70">{n.city}</span>
        <select value={form.whereToGoId} onChange={(e) => set({ whereToGoId: e.target.value })} className={input}>
          <option value="">{n.city}…</option>
          {cities.map((city) => (
            <option key={city.id} value={city.id}>
              {city.name}
            </option>
          ))}
        </select>
      </label>
      {kind === 'stay' && (
        <label className="block">
          <span className="text-xs text-iwb-charcoal/70">{n.rating}</span>
          <select value={form.rating ?? ''} onChange={(e) => set({ rating: e.target.value })} className={input}>
            <option value="" />
            {['5', '4', '3', '2', '1'].map((stars) => (
              <option key={stars} value={stars}>
                {stars}★
              </option>
            ))}
          </select>
        </label>
      )}
      {!supplierObject && field(n.neighborhood, form.neighborhood, (neighborhood) => set({ neighborhood }), { maxLength: 255 })}
      {field(n.address, form.address, (address) => set({ address }), { maxLength: 255 })}
      {kind === 'tour' && field(n.meetingPoint, form.meetingPoint, (meetingPoint) => set({ meetingPoint }), { maxLength: 255 })}
      {field(n.mapUrl, form.mapUrl, (mapUrl) => set({ mapUrl }), { maxLength: 255, placeholder: 'https://maps.app.goo.gl/…' })}
      <div className="grid grid-cols-2 gap-2">
        {field(n.phone, form.phone, (phone) => set({ phone }), { maxLength: 40, type: 'tel' })}
        {supplierObject && field(n.email, form.email, (email) => set({ email }), { maxLength: 80, type: 'email' })}
        {field(n.website, form.website, (website) => set({ website }), { maxLength: 255 })}
      </div>
      {PLACE_CATEGORY[kind] && (
        <div>
          <span className="text-xs text-iwb-charcoal/70">{n.categories}</span>
          <div className="mt-1 flex flex-wrap gap-1">
            {EXTRA_CATEGORIES.map((category) => {
              const on = (form.extraCategories ?? []).includes(category)
              return (
                <button
                  key={category}
                  type="button"
                  onClick={() => set({ extraCategories: on ? (form.extraCategories ?? []).filter((c) => c !== category) : [...(form.extraCategories ?? []), category] })}
                  className={`rounded-full border px-2 py-0.5 text-xs ${on ? 'border-iwb-green bg-iwb-green text-iwb-canvas' : 'border-iwb-sand bg-white hover:border-iwb-apricot'}`}
                >
                  {category}
                </button>
              )
            })}
          </div>
        </div>
      )}
      {kind === 'tour' && (
        <div className="space-y-2 rounded-xl bg-white px-3 py-2">
          <div className="flex items-center gap-2">
            <span className="flex-1 text-xs text-iwb-charcoal/70">{n.supplier}</span>
            <label className="flex items-center gap-1 text-xs">
              <input type="checkbox" checked={newSupplier} onChange={(e) => setNewSupplier(e.target.checked)} />
              {n.newSupplier}
            </label>
          </div>
          {newSupplier ? (
            <>
              {field(n.newSupplierName, form.newSupplier?.name, (name) => set({ newSupplier: { ...form.newSupplier, name } }), { maxLength: 80 })}
              <div className="grid grid-cols-2 gap-2">
                {field(n.phone, form.newSupplier?.phone, (phone) => set({ newSupplier: { name: '', ...form.newSupplier, phone } }), { maxLength: 40, type: 'tel' })}
                {field(n.email, form.newSupplier?.email, (email) => set({ newSupplier: { name: '', ...form.newSupplier, email } }), { maxLength: 80, type: 'email' })}
              </div>
              {field(n.website, form.newSupplier?.website, (website) => set({ newSupplier: { name: '', ...form.newSupplier, website } }), { maxLength: 255 })}
            </>
          ) : (
            <>
              <input type="search" value={supplierQuery} onChange={(e) => setSupplierQuery(e.target.value)} placeholder={n.supplierSearch} className={input} />
              <ul className="max-h-32 overflow-y-auto">
                {supplierOptions.map((option) => (
                  <li key={option.id}>
                    <label className="flex items-center gap-2 py-0.5 text-xs">
                      <input type="radio" name="new-item-supplier" checked={form.supplierId === option.id} onChange={() => set({ supplierId: option.id })} />
                      <span className="truncate">
                        {option.name}
                        <span className="text-iwb-charcoal/60">{[option.city, option.type].filter(Boolean).map((v) => ` · ${v}`).join('')}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      <label className="block">
        <span className="text-xs text-iwb-charcoal/70">{n.description}</span>
        <textarea value={form.description ?? ''} onChange={(e) => set({ description: e.target.value })} rows={4} className="mt-1 w-full rounded-2xl border border-iwb-sand bg-white px-3 py-2" />
      </label>
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
      <p className="text-xs text-iwb-charcoal/60">{n.hint}</p>
      <div className="flex items-center gap-2">
        <button type="button" className="iwb-button !px-3 !py-1 text-xs" disabled={busy || saving || Boolean(problem)} onClick={() => void add(false)}>
          {saving ? n.adding : n.add}
        </button>
        {duplicate && (
          <button type="button" className="iwb-button-secondary !px-3 !py-1 text-xs" disabled={busy || saving} onClick={() => void add(true)}>
            {n.addAnyway}
          </button>
        )}
        <button type="button" className="ml-auto text-xs text-iwb-charcoal/70 underline" onClick={onClose}>
          {n.cancel}
        </button>
      </div>
    </div>
  )
}


/**
 * The day's title, editable in place (meeting notes, Dec 11 2026). Without one of its own, a day
 * shows its first City Info title or its city, marked as automatic.
 */
function DayTitle({ shown, custom, busy, onSave }: { shown: string; custom: string | null; busy: boolean; onSave: (title: string) => void }) {
  const t = useStrings().dayView.dayTitle
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(custom ?? '')
  if (editing) {
    return (
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          setEditing(false)
          if (value.trim() !== (custom ?? '')) onSave(value.trim())
        }}
      >
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          maxLength={255}
          autoFocus
          placeholder={shown}
          aria-label={t.label}
          className="min-w-0 flex-1 rounded-full border border-iwb-sand px-4 py-1.5 font-display text-lg text-iwb-green"
        />
        <button type="submit" className="iwb-button !px-3 !py-1 text-xs" disabled={busy}>
          {t.save}
        </button>
        <button type="button" className="text-xs text-iwb-charcoal/70 underline" onClick={() => setEditing(false)}>
          {t.cancel}
        </button>
        <p className="w-full text-xs text-iwb-charcoal/60">{t.hint}</p>
      </form>
    )
  }
  return (
    <h2 className="flex items-center gap-2 font-display text-xl text-iwb-green">
      <span className="min-w-0 truncate">{shown}</span>
      {!custom && <span className="shrink-0 rounded-full bg-iwb-sand px-2 py-0.5 font-sans text-[10px] uppercase tracking-wide text-iwb-charcoal/70">{t.auto}</span>}
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setValue(custom ?? '')
          setEditing(true)
        }}
        className="shrink-0 font-sans text-xs text-iwb-charcoal/70 underline underline-offset-2 disabled:opacity-40"
      >
        {custom ? t.edit : t.add}
      </button>
    </h2>
  )
}

/** Where an edited client text goes: this trip's line only (default), or the place's library text too. */
function TextScope({ toLibrary, onChange, rich }: { toLibrary: boolean; onChange: (value: boolean) => void; rich: boolean }) {
  const p = useStrings().dayView.panel
  return (
    <fieldset className="space-y-1 rounded-xl bg-iwb-canvas px-3 py-2 text-xs">
      <legend className="sr-only">{p.textScope}</legend>
      <p className="text-iwb-charcoal/70">{p.textScope}</p>
      <label className="flex items-center gap-2">
        <input type="radio" name="text-scope" checked={!toLibrary} onChange={() => onChange(false)} />
        {p.textScopeTrip}
      </label>
      <label className="flex items-center gap-2">
        <input type="radio" name="text-scope" checked={toLibrary} onChange={() => onChange(true)} />
        {p.textScopeLibrary}
      </label>
      <p className="text-iwb-charcoal/60">{p.textScopeHint}</p>
      {toLibrary && rich && <p className="rounded-lg bg-amber-50 px-2 py-1 text-amber-900">{p.textScopeRich}</p>}
    </fieldset>
  )
}


/**
 * "Add photo" (Peter's Dec 11 review): the photo goes into the library place, so later trips get
 * it too (asks first), and onto this line at once. lib/library-photo.ts.
 */
/**
 * A line's photos (Derek, Dec 17 2026): every photo the client sees for this item, to check and
 * remove; add one by upload or by pasting a copied image. Removing takes the photo off this trip's
 * line only; adding saves it on the library place for future trips too.
 */
function LinePhotos({
  tripId,
  line,
  busy,
  run,
}: {
  tripId: string
  line: DayLine
  busy: boolean
  run: (action: () => Promise<EditResult>, after?: (result: EditResult & { ok: true }) => void) => void
}) {
  const p = useStrings().dayView.panel
  const [photos, setPhotos] = useState<LinePhoto[] | null>(null)
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let live = true
    linePhotos(tripId, line.id).then((found) => live && setPhotos(found))
    return () => {
      live = false
    }
  }, [tripId, line.id, version])
  const parent = photoParent(line)
  const shown = photos ?? (line.imageUrl ? [{ id: 'first', url: line.imageUrl }] : [])
  return (
    <section aria-label={p.photo.title} className="space-y-2">
      {shown.length > 0 && (
        <ul className="grid grid-cols-3 gap-2">
          {shown.map((photo, index) => (
            <li key={photo.id} className={`relative ${index === 0 ? 'col-span-3' : ''}`}>
              {photo.url ? (
                // eslint-disable-next-line @next/next/no-img-element -- proxied Salesforce File
                <img src={photo.url} alt="" className={`w-full rounded-2xl object-cover ${index === 0 ? 'h-40' : 'h-20'}`} />
              ) : (
                <div className={`w-full rounded-2xl bg-iwb-sand ${index === 0 ? 'h-40' : 'h-20'}`} />
              )}
              {photo.id !== 'first' && (
                <button
                  type="button"
                  disabled={busy}
                  title={p.photo.remove}
                  aria-label={p.photo.remove}
                  onClick={() => {
                    if (!window.confirm(p.photo.removeConfirm)) return
                    run(() => removeLinePhoto(tripId, line.id, photo.id), () => setVersion((v) => v + 1))
                  }}
                  className="absolute right-1 top-1 rounded-full bg-white/90 px-2 text-xs font-bold text-red-700 shadow disabled:opacity-40"
                >
                  ✕
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {photos !== null && photos.length === 0 && <p className="text-xs text-amber-800">{p.photo.none}</p>}
      {/* Any line takes a photo (Derek, Dec 18 2026). With no library place yet it stays on this
          line, and moves to the library item once the line is saved there. */}
      <AddPhoto tripId={tripId} lineId={line.id} place={parent?.name ?? null} onAdded={() => setVersion((v) => v + 1)} />
      {!parent && <p className="text-xs text-iwb-charcoal/60">{p.photo.noPlace}</p>}
    </section>
  )
}

function AddPhoto({ tripId, lineId, place, onAdded }: { tripId: string; lineId: string; place: string | null; onAdded: () => void }) {
  const p = useStrings().dayView.panel
  const router = useRouter()
  const [state, setState] = useState<{ busy: boolean; message: string | null; error: boolean }>({ busy: false, message: null, error: false })
  async function upload(file: File) {
    if (place !== null && !window.confirm(p.photo.confirm(place))) return
    setState({ busy: true, message: p.photo.uploading, error: false })
    try {
      const form = new FormData()
      // A pasted image has no useful name: give it one with the right extension.
      const named = file.name && /\.[a-z0-9]+$/i.test(file.name) && file.name !== 'image.png' ? file : new File([file], `${(place ?? 'photo').slice(0, 40)}.${(file.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, { type: file.type })
      form.set('file', named)
      form.set('tripId', tripId)
      const response = await fetch(`/api/library-photo/${lineId}`, { method: 'POST', body: form })
      const result = (await response.json()) as { ok: boolean; problem?: string }
      if (result.ok) {
        setState({ busy: false, message: p.photo.added, error: false })
        onAdded()
        router.refresh()
      } else {
        setState({ busy: false, message: p.photo.problem(result.problem ?? 'failed'), error: true })
      }
    } catch {
      setState({ busy: false, message: p.photo.problem('failed'), error: true })
    }
  }
  return (
    <div className="space-y-1 text-xs">
      <div className="flex items-center gap-2">
        <label className={`cursor-pointer text-iwb-green underline underline-offset-2 ${state.busy ? 'pointer-events-none opacity-40' : ''}`}>
          {p.photo.add}
          <input
            type="file"
            accept={PHOTO_ACCEPT}
            className="sr-only"
            disabled={state.busy}
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) void upload(file)
            }}
          />
        </label>
        {state.message && <span className={state.error ? 'text-red-700' : 'text-iwb-charcoal/70'}>{state.message}</span>}
      </div>
      {/* Paste a copied image (Derek, Dec 17 2026): click the box, then Ctrl+V. */}
      <div
        role="textbox"
        tabIndex={0}
        aria-label={p.photo.paste}
        onPaste={(event) => {
          const file = [...event.clipboardData.files].find((f) => f.type.startsWith('image/'))
          if (file) {
            event.preventDefault()
            void upload(file)
          }
        }}
        className="rounded-xl border border-dashed border-iwb-sand px-3 py-2 text-iwb-charcoal/60 focus:border-iwb-apricot focus:outline-none"
      >
        {p.photo.paste}
      </div>
    </div>
  )
}

/**
 * The place's address and Google Maps pin (Derek, Dec 17 2026): corrected here, saved on the
 * library place so this trip and every later one point at the right spot.
 */
function PlaceLocation({
  tripId,
  line,
  kind,
  busy,
  run,
}: {
  tripId: string
  line: DayLine
  kind: RowKind
  busy: boolean
  run: (action: () => Promise<EditResult>, after?: (result: EditResult & { ok: true }) => void) => void
}) {
  const p = useStrings().dayView.panel.location
  const [open, setOpen] = useState(false)
  const [address, setAddress] = useState(line.placeAddress ?? '')
  const [mapUrl, setMapUrl] = useState('')
  // A tour or place keeps its Google Maps link; a hotel or supplier its street and the link's pin;
  // a note or city line with no library item becomes a City Info item with them.
  const onActivity = Boolean(line.activityId) && kind !== 'stay'
  const newCityItem = !line.activityId && (kind === 'note' || kind === 'sight')
  const canPin = true
  return (
    <div className="rounded-xl border border-iwb-sand px-3 py-2 text-xs">
      <div className="flex items-center gap-2">
        <span className="text-iwb-charcoal/70">{p.label}:</span>
        <span className="min-w-0 flex-1 truncate">{line.placeAddress ?? p.none}</span>
        <button type="button" disabled={busy} onClick={() => setOpen((v) => !v)} className="rounded-full border border-iwb-sand px-2 py-0.5 hover:border-iwb-apricot disabled:opacity-50">
          {open ? p.close : p.edit}
        </button>
      </div>
      {open && (
        <div className="mt-2 space-y-2">
          <label className="block">
            <span className="text-iwb-charcoal/70">{p.address}</span>
            <input value={address} onChange={(e) => setAddress(e.target.value)} maxLength={255} className="mt-1 w-full rounded-full border border-iwb-sand px-3 py-1" />
          </label>
          {canPin && (
            <label className="block">
              <span className="text-iwb-charcoal/70">{p.mapUrl}</span>
              <input value={mapUrl} onChange={(e) => setMapUrl(e.target.value)} placeholder="https://maps.app.goo.gl/…" className="mt-1 w-full rounded-full border border-iwb-sand px-3 py-1" />
            </label>
          )}
          <p className="text-iwb-charcoal/60">{newCityItem ? p.hintNewCity : onActivity ? p.hint : p.hintSupplier}</p>
          <button
            type="button"
            disabled={busy || (!address.trim() && !mapUrl.trim())}
            onClick={() => {
              if (!window.confirm(newCityItem ? p.confirmNewCity : p.confirm)) return
              run(() => saveLocation(tripId, line.id, { address, mapUrl }), () => setOpen(false))
            }}
            className="rounded-full border border-iwb-green px-3 py-1 font-bold text-iwb-green disabled:opacity-40"
          >
            {p.save}
          </button>
        </div>
      )}
    </div>
  )
}

function RefreshTextButton({ label, disabled, onClick }: { label: string; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="text-xs text-iwb-green underline-offset-2 hover:underline disabled:opacity-40"
    >
      ↻ {label}
    </button>
  )
}
