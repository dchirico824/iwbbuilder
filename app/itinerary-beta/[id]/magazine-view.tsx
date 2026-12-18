'use client'

import { useEffect, useRef, useState } from 'react'
import type { MagChapter, MagDay, MagItem, Magazine } from '@/lib/magazine'
import { en } from '@/lib/i18n'
import './beta.css'

// Client-facing words, so English whatever the staff member's locale (as Sugati's itinerary is).
const T = en.betaItinerary

type Mode = 'scroll' | 'magazine'
const MODE_KEY = 'iwb-beta-itinerary-mode'

export type BetaStrings = typeof en.betaItinerary

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

function cityTitle(mag: Magazine): string {
  const cities = mag.chapters.map((c) => c.city).filter((c, i, all) => all.indexOf(c) === i)
  if (cities.length === 0) return mag.title
  if (cities.length === 1) return cities[0]
  return `${cities.slice(0, -1).join(', ')} & ${cities[cities.length - 1]}`
}

function dateParts(iso: string | null) {
  if (!iso) return null
  const d = new Date(`${iso}T00:00:00Z`)
  return {
    num: d.getUTCDate(),
    dow: d.toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' }),
    month: d.toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' }),
    short: d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }),
    year: d.getUTCFullYear(),
  }
}

function dateRange(mag: Magazine): string {
  const a = dateParts(mag.departureDate)
  const b = dateParts(mag.returnDate)
  if (!a) return ''
  if (!b) return `${a.short} ${a.year}`
  return a.month === b.month ? `${a.num}–${b.num} ${b.month} ${b.year}` : `${a.short} – ${b.short} ${b.year}`
}

/** Black-book places with no tag go last, under "More favourites". */
const untaggedLast = (a: { topic: string | null }, b: { topic: string | null }) => Number(a.topic == null) - Number(b.topic == null)

export function MagazineView({ mag, backHref }: { mag: Magazine; backHref: string }) {
  const t = T
  const [mode, setMode] = useState<Mode | null>(null)

  useEffect(() => {
    let saved: string | null = null
    try {
      saved = localStorage.getItem(MODE_KEY)
    } catch {}
    // Phones read best scrolling; tablets and computers open as the magazine.
    setMode(saved === 'scroll' || saved === 'magazine' ? saved : window.innerWidth >= 900 ? 'magazine' : 'scroll')
  }, [])

  const choose = (m: Mode) => {
    setMode(m)
    try {
      localStorage.setItem(MODE_KEY, m)
    } catch {}
  }

  // Full screen (where the browser allows it: not on iPhone, where Safari only does it for video).
  const rootRef = useRef<HTMLDivElement>(null)
  const [canFull, setCanFull] = useState(false)
  const [isFull, setIsFull] = useState(false)
  useEffect(() => {
    const d = document as Document & { webkitFullscreenEnabled?: boolean; webkitFullscreenElement?: Element | null }
    setCanFull(Boolean(d.fullscreenEnabled || d.webkitFullscreenEnabled))
    const sync = () => setIsFull(Boolean(d.fullscreenElement || d.webkitFullscreenElement))
    document.addEventListener('fullscreenchange', sync)
    document.addEventListener('webkitfullscreenchange', sync)
    return () => {
      document.removeEventListener('fullscreenchange', sync)
      document.removeEventListener('webkitfullscreenchange', sync)
    }
  }, [])
  const toggleFull = () => {
    const d = document as Document & { webkitExitFullscreen?: () => void }
    const el = rootRef.current as (HTMLDivElement & { webkitRequestFullscreen?: () => void }) | null
    if (isFull) (d.exitFullscreen ? d.exitFullscreen() : d.webkitExitFullscreen?.())?.catch?.(() => {})
    else if (el) (el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen?.())?.catch?.(() => {})
  }

  return (
    <div ref={rootRef} className={`ib ${mode === 'magazine' ? 'ib-dark' : ''}`}>
      <header className="ib-bar">
        <a className="ib-logo" href={backHref}>
          ← {t.back}
        </a>
        <span className="ib-beta">{t.beta}</span>
        <div className="ib-toggle" role="group" aria-label={`${t.scroll} / ${t.magazine}`}>
          <button type="button" aria-pressed={mode === 'scroll'} onClick={() => choose('scroll')}>
            {t.scroll}
          </button>
          <button type="button" aria-pressed={mode === 'magazine'} onClick={() => choose('magazine')}>
            {t.magazine}
          </button>
        </div>
        {canFull && (
          <button type="button" className="ib-fs" aria-label={isFull ? t.exitFullscreen : t.fullscreen} title={isFull ? t.exitFullscreen : t.fullscreen} onClick={toggleFull}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {isFull ? (
                <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
              ) : (
                <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
              )}
            </svg>
          </button>
        )}
      </header>
      {mode === 'scroll' && <ScrollView mag={mag} t={t} />}
      {mode === 'magazine' && <BookView mag={mag} t={t} />}
    </div>
  )
}

/* ---------------------------------------------------------------- scroll ---- */

function Facts({ mag, t }: { mag: Magazine; t: BetaStrings }) {
  return (
    <div className="s-facts">
      {dateRange(mag) && (
        <div>
          <b>{dateRange(mag)}</b>
        </div>
      )}
      {mag.nights ? (
        <div>
          <b>{t.nights(mag.nights)}</b>
        </div>
      ) : null}
      {mag.pax ? (
        <div>
          <b>{t.travellers(mag.pax)}</b>
        </div>
      ) : null}
    </div>
  )
}

function ItemRow({ item, t }: { item: MagItem; t: BetaStrings }) {
  return (
    <li className={`s-it${item.lead ? ' lead' : ''}${item.quiet ? ' quiet' : ''}`}>
      <div className="s-t">{item.time}</div>
      <div>
        <h4>
          {item.title}
          {item.tag && <small>{item.tag}</small>}
        </h4>
        {item.text &&
          item.text.split(/\n{2,}/).map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        {item.places.length > 0 && <p>{item.places.join(' · ')}</p>}
        {item.alternatives.length > 0 && (
          <p className="s-alt">
            {t.alternatives}: {item.alternatives.join(' · ')}
          </p>
        )}
      </div>
    </li>
  )
}

function DayBlock({ day, t }: { day: MagDay; t: BetaStrings }) {
  const d = dateParts(day.date)
  return (
    <article className="s-day" id={`day-${day.day}`}>
      <div className="s-date">
        <div className="num">{d?.num ?? day.day}</div>
        <div>
          {d && <div className="dow">{`${d.dow} · ${d.month}`}</div>}
          <div className="dn">{t.day(day.day)}</div>
        </div>
      </div>
      <div>
        <h3 className="disp">{day.title}</h3>
        {day.image && (
          <figure className={`s-hero${day.image2 ? ' two' : ''}`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- proxied Salesforce Files */}
            <img src={day.image} alt="" loading="lazy" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {day.image2 && <img src={day.image2} alt="" loading="lazy" />}
          </figure>
        )}
        <ul className="s-items">
          {day.items.map((item, i) => (
            <ItemRow key={i} item={item} t={t} />
          ))}
        </ul>
      </div>
    </article>
  )
}

function ChapterBlock({ chapter, n, t }: { chapter: MagChapter; n: number; t: BetaStrings }) {
  const slug = `city-${n}`
  return (
    <section id={slug}>
      <div className="s-opener">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {chapter.image && <img src={chapter.image} alt="" />}
        <div className="wrap">
          <div className="ch">
            {t.chapter(n)}
            {chapter.nights ? ` · ${t.nights(chapter.nights)}` : ''}
          </div>
          <h2 className="disp">{chapter.city}</h2>
        </div>
      </div>
      {chapter.stays.map((stay, i) => (
        <section className={`s-stay${i % 2 ? ' flip' : ''}`} key={i}>
          <div className="wrap">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <figure>{stay.image && <img src={stay.image} alt="" loading="lazy" />}</figure>
            <div>
              <p className="kick">
                {t.whereYouStay}
                {stay.nights ? ` · ${t.nights(stay.nights)}` : ''}
              </p>
              <h3 className="disp">{stay.name}</h3>
              {stay.text.split(/\n{2,}/).map((p, j) => (
                <p key={j}>{p}</p>
              ))}
            </div>
          </div>
        </section>
      ))}
      <div className="s-days wrap">
        {chapter.days.map((d) => (
          <DayBlock key={d.day} day={d} t={t} />
        ))}
      </div>
    </section>
  )
}

function ScrollView({ mag, t }: { mag: Magazine; t: BetaStrings }) {
  const [city, setCity] = useState<string | null>(null)
  const cities = [...new Set(mag.recommendations.map((g) => g.city ?? ''))]
  const shownCity = city ?? cities[0] ?? ''
  return (
    <div className="ib-scroll">
      <section className="s-cover">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {mag.cover && <img src={mag.cover} alt="" />}
        <div className="wrap">
          {mag.names.length > 0 && <p className="issue">{t.preparedFor(mag.names.join(', '))}</p>}
          <h1 className="disp">{cityTitle(mag)}</h1>
          <Facts mag={mag} t={t} />
        </div>
      </section>

      {mag.intro.length > 0 && (
        <section className="s-letter">
          <div className="wrap">
            <h2 className="disp">{t.letterTitle}</h2>
            <div>
              {mag.intro.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
              {mag.consultant && (
                <div className="s-sig">
                  <b>{mag.consultant}</b>
                  {t.consultantRole}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {mag.chapters.length > 1 && (
        <section className="s-contents">
          <div className="wrap">
            <h2 className="disp">{t.inThisJourney}</h2>
            <div className="s-toc">
              {mag.chapters.map((c, i) => (
                <a href={`#city-${i + 1}`} key={i}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <figure>{c.image && <img src={c.image} alt="" loading="lazy" />}</figure>
                  <div className="n">
                    {t.chapter(i + 1)}
                    {c.nights ? ` · ${t.nights(c.nights)}` : ''}
                  </div>
                  <h3 className="disp">{c.city}</h3>
                </a>
              ))}
            </div>
          </div>
        </section>
      )}

      {mag.prelude.length > 0 && (
        <div className="s-days wrap">
          {mag.prelude.map((d) => (
            <DayBlock key={d.day} day={d} t={t} />
          ))}
        </div>
      )}
      {mag.chapters.map((c, i) => (
        <ChapterBlock key={i} chapter={c} n={i + 1} t={t} />
      ))}
      {mag.chapters.length === 0 && mag.prelude.length === 0 && <p className="wrap s-empty">{t.empty}</p>}

      {mag.recommendations.length > 0 && (
        <section className="s-book">
          <div className="wrap">
            <h2 className="disp">{t.blackBook}</h2>
            <p className="dek2">{t.blackBookHint}</p>
            {cities.length > 1 && (
              <div className="s-tabs" role="group">
                {cities.map((c) => (
                  <button type="button" key={c} aria-pressed={c === shownCity} onClick={() => setCity(c)}>
                    {c || '—'}
                  </button>
                ))}
              </div>
            )}
            <div className="s-cols">
              {mag.recommendations
                .filter((g) => (g.city ?? '') === shownCity)
                .sort(untaggedLast)
                .map((g, i) => (
                  <div className="grp" key={i}>
                    <h3>{g.topic ?? t.blackBookOther}</h3>
                    {g.places.map((p, j) => (
                      <p key={j}>
                        <b>{p.name}</b>
                        {p.neighborhood ? ` · ${p.neighborhood}` : ''}
                      </p>
                    ))}
                  </div>
                ))}
            </div>
          </div>
        </section>
      )}

      <section className="s-ess">
        <div className="wrap">
          <h2 className="disp">{t.included}</h2>
          <ul>
            {t.includedItems.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </div>
      </section>
      <footer className="s-foot">
        <div className="wrap">
          <div className="ib-mark">
            Italy <i>with</i> Bella
          </div>
          <small>{t.footer}</small>
        </div>
      </footer>
    </div>
  )
}

/* -------------------------------------------------------------- magazine ---- */

/**
 * The magazine's pages as HTML. page-flip moves these nodes around, so React must not own them.
 * Pages whose text can run long mark their parts so paginate() can carry the overflow onto a
 * continuation page: data-flow (the list that may continue), data-once (photo and titles, first
 * page only), data-head (a group's heading, repeated on the next page), data-cont (running head).
 */
function pagesHtml(mag: Magazine, t: BetaStrings): string {
  const pages: string[] = []
  const add = (html: string, id?: string) => pages.push(`<div class="m-page"${id ? ` data-id="${esc(id)}"` : ''}>${html}</div>`)
  const folio = (left: string) => `<div class="m-folio"><span>${esc(left)}</span><span class="pn"></span></div>`
  const img = (src: string | null, cls = 'm-photo') => (src ? `<img class="${cls}" src="${esc(src)}" alt="">` : `<div class="${cls} m-nophoto"></div>`)
  const once = (html: string) => html.replace(/^<(\w+)/, '<$1 data-once')

  add(
    `<div class="pg full cover">${img(mag.cover)}<div class="shade"></div><div class="mast">Italy <i>with</i> Bella</div><div class="txt">${
      mag.names.length ? `<p class="issue">${esc(t.preparedFor(mag.names.join(', ')))}</p>` : ''
    }<h1 class="disp">${esc(cityTitle(mag))}</h1><div class="facts">${dateRange(mag) ? `<div><b>${esc(dateRange(mag))}</b></div>` : ''}${
      mag.nights ? `<div><b>${esc(t.nights(mag.nights))}</b></div>` : ''
    }${mag.pax ? `<div><b>${esc(t.travellers(mag.pax))}</b></div>` : ''}</div></div></div>`,
  )
  if (mag.intro.length)
    add(
      `<div class="pg letter" data-cont="${esc(t.letterTitle)}"><div class="pad"><h2 class="disp" data-once>${esc(t.letterTitle)}</h2><div class="flow" data-flow>${mag.intro
        .map((p) => `<p>${esc(p)}</p>`)
        .join('')}${mag.consultant ? `<div class="sig"><b>${esc(mag.consultant)}</b>${esc(t.consultantRole)}</div>` : ''}</div></div>${folio('Italy with Bella')}</div>`,
    )
  if (mag.chapters.length > 1)
    add(
      `<div class="pg toc"><div class="pad"><p class="kick">${esc(t.contents)}</p><h2 class="disp">${esc(t.inThisJourney)}</h2>${mag.chapters
        .map(
          (c, i) =>
            `<a data-go="city-${i + 1}">${c.image ? `<img src="${esc(c.image)}" alt="">` : '<span></span>'}<div><div class="n">${esc(t.chapter(i + 1))}${
              c.nights ? ` · ${esc(t.nights(c.nights))}` : ''
            }</div><h3 class="disp">${esc(c.city)}</h3></div></a>`,
        )
        .join('')}</div>${folio(t.contents)}</div>`,
      'contents',
    )

  const item = (i: MagItem) =>
    `<li class="it${i.lead ? ' lead' : ''}${i.quiet ? ' quiet' : ''}"><div class="t">${esc(i.time)}</div><div><h4>${esc(i.title)}${
      i.tag ? `<small>${esc(i.tag)}</small>` : ''
    }</h4>${i.text ? `<p>${esc(i.text.replace(/\n+/g, ' '))}</p>` : ''}${i.places.length ? `<p>${esc(i.places.join(' · '))}</p>` : ''}</div></li>`
  const dayPage = (d: MagDay, city: string) => {
    const p = dateParts(d.date)
    const hero = d.image ? once(d.image2 ? `<div class="hero2">${img(d.image, '')}${img(d.image2, '')}</div>` : img(d.image, 'hero')) : ''
    add(
      `<div class="pg day" data-cont="${esc(t.day(d.day))}${city ? ` · ${esc(city)}` : ''}">${hero}<div class="pad"><div class="dh" data-once><div class="num">${p?.num ?? d.day}</div><div class="dow">${
        p ? `${esc(p.dow)} · ${esc(p.month)}<br>` : ''
      }${esc(t.day(d.day))}</div></div><h3 class="disp" data-once>${esc(d.title)}</h3><ul class="items" data-flow>${d.items.map(item).join('')}</ul></div>${folio(city)}</div>`,
    )
  }
  for (const d of mag.prelude) dayPage(d, '')
  mag.chapters.forEach((c, n) => {
    add(
      `<div class="pg full opener">${img(c.image)}<div class="shade"></div><div class="txt"><div class="ch">${esc(t.chapter(n + 1))}${
        c.nights ? ` · ${esc(t.nights(c.nights))}` : ''
      }</div><h2 class="disp">${esc(c.city)}</h2></div></div>`,
      `city-${n + 1}`,
    )
    for (const s of c.stays)
      add(
        `<div class="pg stay" data-cont="${esc(s.name)}">${once(img(s.image))}<div class="pad"><p class="kick" data-once>${esc(t.whereYouStay)}${
          s.nights ? ` · ${esc(t.nights(s.nights))}` : ''
        }</p><h3 class="disp" data-once>${esc(s.name)}</h3><div class="flow" data-flow>${s.text
          .split(/\n{2,}/)
          .map((p) => `<p>${esc(p)}</p>`)
          .join('')}</div></div>${folio(c.city)}</div>`,
      )
    for (const d of c.days) dayPage(d, c.city)
  })
  const cities = [...new Set(mag.recommendations.map((g) => g.city ?? ''))]
  let groupNo = 0
  cities.forEach((city, i) =>
    add(
      `<div class="pg book" data-cont="${city ? `${esc(city)} · ` : ''}${esc(t.blackBook)}"><div class="pad"><p class="kick" data-once>${esc(city)}</p><h2 class="disp" data-once>${esc(
        t.blackBook,
      )}</h2><p class="dek2" data-once>${esc(t.blackBookHint)}</p><div class="grid" data-flow>${mag.recommendations
        .filter((g) => (g.city ?? '') === city)
        .sort(untaggedLast)
        .map(
          (g) =>
            `<div class="grp" data-flow data-uid="g${groupNo++}"><h3 data-head>${esc(g.topic ?? t.blackBookOther)}</h3>${g.places
              .map((p) => `<p><b>${esc(p.name)}</b>${p.neighborhood ? ` · ${esc(p.neighborhood)}` : ''}</p>`)
              .join('')}</div>`,
        )
        .join('')}</div></div>${folio(t.blackBook)}</div>`,
      i === 0 ? 'book' : undefined,
    ),
  )
  add(
    `<div class="pg ess"><div class="pad"><h2 class="disp">${esc(t.included)}</h2><ul>${t.includedItems.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>${
      mag.consultant ? `<div class="card"><h3>${esc(mag.consultant)}</h3><p>${esc(t.consultantRole)}</p></div>` : ''
    }</div>${folio(t.included)}</div>`,
  )
  add(`<div class="pg back"><div><div class="logo">Italy <i>with</i> Bella</div><p>Real Italy, expert travel.</p></div></div>`)
  return pages.join('')
}

/** Shrink steps for a crowded page: smaller type and photos only. Nothing is ever hidden. */
const LEVELS = ['t1', 't2', 't3', 't4', 't5']
const PAGE_W = 550
const PAGE_H = 760

function overflowing(pg: HTMLElement): boolean {
  const pad = pg.querySelector<HTMLElement>('.pad')
  return !!pad && (pad.scrollHeight > pad.clientHeight + 1 || pad.scrollWidth > pad.clientWidth + 1)
}

/** Adds shrink steps (at most max) until the page fits; false if it still overflows. */
function shrinkToFit(pg: HTMLElement, max = LEVELS.length): boolean {
  pg.classList.remove(...LEVELS)
  for (const k of LEVELS.slice(0, max)) {
    if (!overflowing(pg)) return true
    pg.classList.add(k)
  }
  return !overflowing(pg)
}

/** An empty follow-on page for pg: same layout, no photo or titles, a running head instead. */
function continuation(pg: HTMLElement, word: string): HTMLElement {
  const c = pg.cloneNode(true) as HTMLElement
  c.classList.remove(...LEVELS)
  c.classList.add('cont')
  c.querySelectorAll('[data-once]').forEach((n) => n.remove())
  c.querySelector('[data-flow]')?.replaceChildren()
  const kick = document.createElement('p')
  kick.className = 'kick'
  kick.textContent = `${pg.dataset.cont ?? ''} · ${word}`
  c.querySelector('.pad')?.prepend(kick)
  return c
}

/**
 * Moves content from the end of pg's flow onto cont until pg fits: whole items, or the last
 * lines of a group (its heading is repeated on cont). Never empties pg. False if nothing moved.
 */
function spill(pg: HTMLElement, cont: HTMLElement): boolean {
  const flow = pg.querySelector<HTMLElement>('[data-flow]')
  const into = cont.querySelector<HTMLElement>('[data-flow]')
  if (!flow || !into) return false
  let moved = false
  const groupIn = (g: HTMLElement) => {
    const first = into.firstElementChild as HTMLElement | null
    if (first?.dataset.uid && first.dataset.uid === g.dataset.uid) return first
    const copy = g.cloneNode(false) as HTMLElement
    const head = g.querySelector('[data-head]')
    if (head) copy.append(head.cloneNode(true))
    into.prepend(copy)
    return copy
  }
  const putAfterHead = (target: HTMLElement, n: Element) => {
    const head = target.querySelector(':scope > [data-head]')
    target.insertBefore(n, head ? head.nextSibling : target.firstChild)
  }
  while (overflowing(pg)) {
    const units = [...flow.children] as HTMLElement[]
    const last = units[units.length - 1]
    if (!last) break
    const pieces = last.hasAttribute('data-flow') ? [...last.children].filter((n) => !n.hasAttribute('data-head')) : []
    if (pieces.length > 1) {
      putAfterHead(groupIn(last), pieces[pieces.length - 1])
    } else if (units.length > 1) {
      if (last.hasAttribute('data-flow') && (into.firstElementChild as HTMLElement | null)?.dataset.uid === last.dataset.uid) {
        const target = into.firstElementChild as HTMLElement
        for (const p of pieces.reverse()) putAfterHead(target, p)
        last.remove()
      } else into.prepend(last)
    } else break // one item longer than a page: leave it, the shrink steps do what they can
    moved = true
  }
  return moved
}

/**
 * Lays the pages out at the page size the reader will see, carries overflowing text onto
 * continuation pages, then numbers the pages. Returns the page index of each data-id.
 */
function paginate(el: HTMLElement, w: number, h: number, word: string): { ids: Record<string, number>; count: number } {
  let mp = el.firstElementChild as HTMLElement | null
  while (mp) {
    mp.style.cssText = `width:${w}px;height:${h}px`
    const pg = mp.firstElementChild as HTMLElement | null
    // A page that fits with slightly smaller type keeps it; anything more runs on to a new page.
    if (pg?.querySelector('[data-flow]') && !shrinkToFit(pg, 1)) {
      pg.classList.remove(...LEVELS)
      const cont = continuation(pg, word)
      if (spill(pg, cont)) {
        const next = document.createElement('div')
        next.className = 'm-page'
        next.append(cont)
        mp.after(next) // measured on the next turn of the loop, and split again if need be
      }
      shrinkToFit(pg, 1)
    }
    mp = mp.nextElementSibling as HTMLElement | null
  }
  const all = [...el.children] as HTMLElement[]
  // page-flip wants an even count with a cover: pad with a quiet page before the back cover.
  if (all.length % 2) {
    const blank = document.createElement('div')
    blank.className = 'm-page'
    blank.innerHTML = '<div class="pg back blank"></div>'
    all[all.length - 1].before(blank)
    all.splice(all.length - 1, 0, blank)
  }
  const ids: Record<string, number> = {}
  all.forEach((p, i) => {
    p.style.cssText = ''
    if (p.dataset.id) ids[p.dataset.id] = i
    const pn = p.querySelector('.pn')
    if (pn) pn.textContent = String(i + 1)
  })
  return { ids, count: all.length }
}

/** Waits (briefly) for the magazine's fonts, since they decide how much fits on a page. */
function fontsReady(): Promise<unknown> {
  if (!document.fonts) return Promise.resolve()
  const faces = ["500 40px 'Bodoni Moda'", "400 16px 'Source Serif 4'", "600 16px 'Source Serif 4'", '600 12px Inter', '700 12px Inter']
  return Promise.race([Promise.all(faces.map((f) => document.fonts.load(f))).catch(() => null), new Promise((r) => setTimeout(r, 2500))])
}

function BookView({ mag, t }: { mag: Magazine; t: BetaStrings }) {
  const stage = useRef<HTMLDivElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const [label, setLabel] = useState(t.cover)
  const flipRef = useRef<import('page-flip').PageFlip | null>(null)
  const idsRef = useRef<Record<string, number>>({})
  const html = useRef(pagesHtml(mag, t))

  useEffect(() => {
    const st = stage.current
    const hostEl = host.current
    if (!st || !hostEl) return
    // page-flip rebuilds the DOM under its element. React must never own that element, or any
    // re-render (the page label changes on every flip) can wipe page-flip's wrapper and the book
    // vanishes. So the book's element is made here, outside React, inside an empty React div.
    const el = document.createElement('div')
    el.className = 'm-root'
    el.innerHTML = html.current
    let cancelled = false
    let onResize: (() => void) | null = null
    let onKey: ((e: KeyboardEvent) => void) | null = null
    let count = 0
    const labelFor = (i: number) => (i === 0 ? t.cover : i === count - 1 ? t.backCover : t.pageOf(i + 1, count))

    // Pages are measured off-screen, at the size they will be shown.
    const meas = document.createElement('div')
    meas.className = 'ib ib-measure'
    document.body.appendChild(meas)
    const pageWidth = () => {
      const r = st.getBoundingClientRect()
      const two = r.width > 760
      return Math.min(two ? r.width / 2 : r.width, ((r.height - 8) * PAGE_W) / PAGE_H)
    }

    // After a resize or turn to portrait, re-shrink crowded pages (type and photos only).
    let fitted = 0
    const fit = (force = false) => {
      const pf = flipRef.current
      const portrait = pf?.getOrientation() === 'portrait'
      const w = Math.round(portrait ? el.clientWidth : el.clientWidth / 2)
      if (!w || (w === fitted && !force)) return
      fitted = w
      const box = document.createElement('div')
      box.className = 'm-page'
      box.style.cssText = `width:${w}px;height:${Math.round((w * PAGE_H) / PAGE_W)}px`
      meas.replaceChildren(box)
      for (const pg of el.querySelectorAll<HTMLElement>('.pg.day,.pg.stay,.pg.book,.pg.letter')) {
        const c = pg.cloneNode(true) as HTMLElement
        box.replaceChildren(c)
        shrinkToFit(c)
        pg.classList.remove(...LEVELS)
        pg.classList.add(...LEVELS.filter((k) => c.classList.contains(k)))
      }
    }

    Promise.all([import('page-flip'), fontsReady()]).then(([{ PageFlip }]) => {
      if (cancelled) return
      const w = Math.max(280, Math.round(pageWidth()) || PAGE_W)
      meas.replaceChildren(el)
      const laid = paginate(el, w, Math.round((w * PAGE_H) / PAGE_W), t.continued)
      idsRef.current = laid.ids
      count = laid.count
      setLabel(labelFor(0))
      hostEl.replaceChildren(el)

      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      const pf = new PageFlip(el, {
        width: PAGE_W,
        height: PAGE_H,
        size: 'stretch',
        minWidth: 280,
        maxWidth: 1000,
        minHeight: 390,
        maxHeight: 1380,
        maxShadowOpacity: 0.45,
        showCover: true,
        usePortrait: true,
        mobileScrollSupport: false,
        flippingTime: reduce ? 1 : 900,
        autoSize: true,
      })
      flipRef.current = pf
      pf.loadFromHTML(el.querySelectorAll<HTMLElement>('.m-page'))
      // The library makes the covers stiff boards; Peter wants them to peel like the pages.
      for (const i of [0, pf.getPageCount() - 1]) pf.getPage(i)?.setDensity('soft')
      const size = () => {
        const pw = pageWidth()
        el.style.maxWidth = `${st.getBoundingClientRect().width > 760 ? pw * 2 : pw}px`
        requestAnimationFrame(() => fit())
      }
      size()
      onResize = size
      window.addEventListener('resize', size)
      pf.on('flip', (e) => setLabel(labelFor(Number(e.data))))
      pf.on('changeOrientation', () => requestAnimationFrame(() => fit(true)))
      onKey = (e: KeyboardEvent) => {
        if (e.key === 'ArrowRight') pf.flipNext()
        if (e.key === 'ArrowLeft') pf.flipPrev()
      }
      window.addEventListener('keydown', onKey)
      el.addEventListener('click', (e) => {
        const go = (e.target as HTMLElement).closest<HTMLElement>('[data-go]')
        const n = go ? idsRef.current[go.dataset.go!] : undefined
        if (n != null) pf.flip(n)
      })
      setTimeout(() => fit(true), 300)
    })

    return () => {
      cancelled = true
      if (onResize) window.removeEventListener('resize', onResize)
      if (onKey) window.removeEventListener('keydown', onKey)
      flipRef.current?.destroy()
      flipRef.current = null
      meas.remove()
      el.remove()
    }
  }, [t])

  const jump = (id: string) => {
    const n = idsRef.current[id]
    if (n != null) flipRef.current?.flip(n)
  }

  return (
    <div className="ib-book">
      {mag.chapters.length > 1 && (
        <nav className="m-jump">
          <button type="button" onClick={() => jump('contents')}>
            {t.contents}
          </button>
          {mag.chapters.map((c, i) => (
            <button type="button" key={i} onClick={() => jump(`city-${i + 1}`)}>
              {c.city}
            </button>
          ))}
          {mag.recommendations.length > 0 && (
            <button type="button" onClick={() => jump('book')}>
              {t.blackBook}
            </button>
          )}
        </nav>
      )}
      <div className="m-stage" ref={stage}>
        {/* Empty on purpose: the effect puts page-flip's own element in here (see above). */}
        <div className="m-host" ref={host} />
      </div>
      <div className="m-nav">
        <button type="button" aria-label={t.prev} onClick={() => flipRef.current?.flipPrev()}>
          ←
        </button>
        <span className="m-count">{label}</span>
        <button type="button" aria-label={t.next} onClick={() => flipRef.current?.flipNext()}>
          →
        </button>
        <span className="m-hint">{t.hint}</span>
      </div>
    </div>
  )
}
