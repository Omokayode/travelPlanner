'use client'

// A finished trip as a summary (trip page → Summary): its days in order, compact — the route of each
// day (cities with how you got there), the sights, the day's title or note — with quiet days wrapped
// into one stay ("Jun 20–24 · Austin"), and up to four of your photos per row (loaded when the row
// comes into view). Picking a row shows its days on the map.
import { useEffect, useRef, useState } from 'react'
import { format, parseISO } from 'date-fns'
import { ChevronRight, MapPin, Moon } from 'lucide-react'
import clsx from 'clsx'
import type { Day } from '@/lib/types'
import Lightbox from '@/components/ui/Lightbox'
import { MODE_ICON, MODE_LABEL } from '@/components/itinerary/TravelRow'
import { rowDays, summaryRows, type SummaryRow } from '@/lib/domain/tripSummary'

interface Photo {
  id: string
  smallUrl: string
  thumbUrl: string
  fullUrl: string
  originalFileName: string
}

interface Props {
  days: Day[]
  /** Immich is set up (photo strips) */
  photos: boolean
  colorOf: (dayNumber: number) => string
  /** the row in focus (its day numbers), for the map */
  focus: number[] | null
  onFocus: (dayNumbers: number[] | null, label: string) => void
  onOpenDay: (dayNumber: number) => void
  /** phones: open the full-screen map on this row */
  onShowOnMap?: (dayNumbers: number[], label: string) => void
}

const short = (d: string) => format(parseISO(d), 'EEE, MMM d')
const range = (a: string, b: string) => (a === b ? short(a) : `${format(parseISO(a), 'MMM d')} – ${format(parseISO(b), a.slice(0, 7) === b.slice(0, 7) ? 'd' : 'MMM d')}`)

export const rowLabel = (r: SummaryRow<Day>) =>
  r.kind === 'day'
    ? `${short(r.day.date)}${r.route.length ? ` · ${r.route.map((s) => s.name).join(' → ')}` : ''}`
    : `${range(r.days[0].date, r.days[r.days.length - 1].date)} · ${r.base ?? 'no plans'}`

/** Up to four of your photos from these dates, fetched once the row is on screen. */
function PhotoStrip({ from, to, onOpen }: { from: string; to: string; onOpen: (photos: Photo[], i: number) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [photos, setPhotos] = useState<Photo[] | null>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return
      io.disconnect()
      fetch(`/api/immich?${new URLSearchParams({ action: 'assets', from, to, mine: '1' })}`)
        .then((r) => (r.ok ? r.json() : []))
        .then((list: Photo[]) => setPhotos(Array.isArray(list) ? list : []))
        .catch(() => setPhotos([]))
    }, { rootMargin: '200px' })
    io.observe(el)
    return () => io.disconnect()
  }, [from, to])
  // four photos spread over the day (or stretch), not just its first four
  const all = photos ?? []
  const shown = all.length <= 4 ? all : [0, 1, 2, 3].map((k) => all[Math.floor((k * all.length) / 4)])
  // nothing shown until photos arrive (no grey boxes on rows without photos); a 1px anchor to observe
  return (
    <div ref={ref} className={clsx(shown.length ? 'grid grid-cols-4 gap-1.5 max-w-xs' : 'h-px')}>
      {shown.map((p, i) => (
        <button key={p.id} type="button" onClick={() => onOpen(photos!, photos!.indexOf(p))} className="relative aspect-square rounded-lg overflow-hidden border border-line" aria-label={`Open ${p.originalFileName}`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- served by our Immich proxy */}
          <img src={p.smallUrl} alt="" loading="lazy" className="w-full h-full object-cover" />
          {i === 3 && all.length > 4 && <span className="absolute inset-0 bg-black/45 text-white text-xs font-semibold flex items-center justify-center">+{all.length - 4}</span>}
        </button>
      ))}
    </div>
  )
}

export default function TripSummary({ days, photos, colorOf, focus, onFocus, onOpenDay, onShowOnMap }: Props) {
  const rows = summaryRows(days)
  const [box, setBox] = useState<{ photos: Photo[]; index: number } | null>(null)
  const focusKey = focus?.join(',')

  return (
    <div className="max-w-2xl">
      <ol className="relative">
        {/* the line down the dates */}
        <span aria-hidden className="absolute left-[3.45rem] top-2 bottom-2 w-px bg-line" />
        {rows.map((r) => {
          const nums = rowDays(r)
          const first = r.kind === 'day' ? r.day : r.days[0]
          const last = r.kind === 'day' ? r.day : r.days[r.days.length - 1]
          const label = rowLabel(r)
          const active = focusKey === nums.join(',')
          const note = r.kind === 'day' ? r.day.title?.trim() || r.day.notes?.trim().split('\n')[0] : undefined
          const d1 = parseISO(first.date)
          const d2 = parseISO(last.date)
          return (
            <li
              key={first.id}
              id={`row-${first.dayNumber}`}
              data-row={nums.join(',')}
              onMouseEnter={() => onFocus(nums, label)}
              className="relative grid grid-cols-[3.75rem_1fr] gap-x-3 scroll-mt-20"
            >
              {/* date column */}
              <div className="text-right pt-2.5 pr-[1.1rem]">
                {r.kind === 'day' || r.days.length === 1 ? (
                  <>
                    <div className="text-[10px] uppercase tracking-wider text-ink-4">{format(d1, 'EEE')}</div>
                    <div className="font-display text-xl leading-none text-ink">{format(d1, 'd')}</div>
                    <div className="text-[10px] uppercase tracking-wider text-ink-4">{format(d1, 'MMM')}</div>
                  </>
                ) : (
                  <>
                    <div className="font-display text-base leading-tight text-ink-2">{format(d1, 'd')}–{format(d2, 'd')}</div>
                    <div className="text-[10px] uppercase tracking-wider text-ink-4">{format(d2, 'MMM')}</div>
                  </>
                )}
              </div>
              {/* the dot on the line */}
              <span aria-hidden className="absolute left-[3.2rem] top-4 w-2.5 h-2.5 rounded-full ring-2 ring-page" style={{ background: r.kind === 'day' ? colorOf(first.dayNumber) : 'rgb(var(--ink-4, 148 163 184))' }} />

              {r.kind === 'day' ? (
                <div className={clsx('tp-card p-3 mb-2.5 space-y-2 transition-shadow', active && 'ring-1 ring-emerald-500/50')}>
                  <div className="flex items-start gap-2">
                    <button type="button" onClick={() => onFocus(active ? null : nums, label)} className="flex-1 min-w-0 text-left">
                      {r.route.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[15px] font-medium text-ink">
                          {r.route.map((st, i) => {
                            const Icon = st.mode ? MODE_ICON[st.mode] : null
                            return (
                              <span key={`${st.name}-${i}`} className="inline-flex items-center gap-1.5">
                                {i > 0 && <span className="text-ink-4 font-normal">→</span>}
                                {Icon && <Icon className="w-3.5 h-3.5 text-accent" aria-label={MODE_LABEL[st.mode!]} />}
                                {st.name}
                              </span>
                            )
                          })}
                        </div>
                      ) : (
                        <div className="text-sm text-ink-3">{r.day.title?.trim() || 'Day'}</div>
                      )}
                      {note && r.route.length > 0 && <div className="mt-0.5 text-xs italic text-ink-3 truncate">{note}</div>}
                    </button>
                    <div className="flex items-center shrink-0 -mr-1 -mt-1">
                      {onShowOnMap && (
                        <button type="button" className="p-1.5 rounded-lg text-ink-4 hover:text-ink hover:bg-ink/5" aria-label="On map" onClick={() => onShowOnMap(nums, label)}>
                          <MapPin className="w-4 h-4" />
                        </button>
                      )}
                      <button type="button" className="p-1.5 rounded-lg text-ink-4 hover:text-ink hover:bg-ink/5" aria-label="Open day" title="Open day" onClick={() => onOpenDay(first.dayNumber)}>
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  {r.sights.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {r.sights.map((x) => <span key={x} className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-[11px] text-accent">{x}</span>)}
                    </div>
                  )}
                  {photos && <PhotoStrip from={first.date} to={last.date} onOpen={(p, i) => setBox({ photos: p, index: i })} />}
                </div>
              ) : (
                <div className="mb-2.5 py-2">
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => onFocus(active ? null : nums, label)} className={clsx('flex-1 min-w-0 text-left text-sm truncate', active ? 'text-ink' : 'text-ink-3')}>
                      {r.base ? <MapPin className="inline w-3.5 h-3.5 -mt-0.5 mr-1" /> : <Moon className="inline w-3.5 h-3.5 -mt-0.5 mr-1" />}
                      {r.base ?? 'No plans'} · {r.days.length} {r.days.length === 1 ? 'day' : 'days'}
                    </button>
                    {onShowOnMap && r.base && (
                      <button type="button" className="p-1 rounded text-ink-4 hover:text-ink" aria-label="On map" onClick={() => onShowOnMap(nums, label)}>
                        <MapPin className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button type="button" className="p-1 rounded text-ink-4 hover:text-ink" aria-label={r.days.length > 1 ? 'Open days' : 'Open day'} onClick={() => onOpenDay(first.dayNumber)}>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {photos && <div className="mt-1.5"><PhotoStrip from={first.date} to={last.date} onOpen={(p, i) => setBox({ photos: p, index: i })} /></div>}
                </div>
              )}
            </li>
          )
        })}
      </ol>
      <Lightbox
        items={(box?.photos ?? []).map((p) => ({ src: p.thumbUrl, alt: p.originalFileName, href: p.fullUrl }))}
        index={box?.index ?? null}
        onIndex={(i) => setBox((b) => (b && i !== null ? { ...b, index: i } : null))}
      />
    </div>
  )
}
