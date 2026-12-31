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
  return (
    <div ref={ref} className={clsx('flex gap-1.5', photos && !photos.length && 'hidden')}>
      {photos === null && [0, 1, 2].map((i) => <span key={i} className="skeleton w-14 h-14 rounded-lg" />)}
      {shown.map((p) => (
        <button key={p.id} type="button" onClick={() => onOpen(photos!, photos!.indexOf(p))} className="w-14 h-14 rounded-lg overflow-hidden border border-line shrink-0" aria-label={`Open ${p.originalFileName}`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- served by our Immich proxy */}
          <img src={p.smallUrl} alt="" loading="lazy" className="w-full h-full object-cover" />
        </button>
      ))}
      {photos && photos.length > 4 && <span className="self-end text-[11px] text-ink-4">+{photos.length - 4}</span>}
    </div>
  )
}

export default function TripSummary({ days, photos, colorOf, focus, onFocus, onOpenDay, onShowOnMap }: Props) {
  const rows = summaryRows(days)
  const [box, setBox] = useState<{ photos: Photo[]; index: number } | null>(null)
  const focusKey = focus?.join(',')

  return (
    <div className="space-y-2">
      {rows.map((r) => {
        const nums = rowDays(r)
        const first = r.kind === 'day' ? r.day : r.days[0]
        const last = r.kind === 'day' ? r.day : r.days[r.days.length - 1]
        const label = rowLabel(r)
        const active = focusKey === nums.join(',')
        const note = r.kind === 'day' ? (r.day.title?.trim() || r.day.notes?.trim().split('\n')[0]) : undefined
        return (
          <section
            key={first.id}
            id={`row-${first.dayNumber}`}
            data-row={nums.join(',')}
            onMouseEnter={() => onFocus(nums, label)}
            className={clsx('tp-card p-3 space-y-2 border-l-4 transition-colors scroll-mt-20', active && 'ring-1 ring-emerald-500/40')}
            style={{ borderLeftColor: colorOf(first.dayNumber) }}
          >
            <button type="button" onClick={() => onFocus(active ? null : nums, label)} className="w-full text-left">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-semibold text-ink">
                  {r.kind === 'day' ? short(r.day.date) : range(first.date, last.date)}
                  {r.kind === 'stay' && <span className="ml-1.5 text-xs font-normal text-ink-3">{r.days.length} {r.days.length === 1 ? 'day' : 'days'}</span>}
                </span>
                {note && <span className="text-xs text-ink-3 truncate max-w-[50%]">{note}</span>}
              </div>
              {r.kind === 'day' ? (
                r.route.length > 0 && (
                  <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm text-ink-2">
                    {r.route.map((s, i) => {
                      const Icon = s.mode ? MODE_ICON[s.mode] : null
                      return (
                        <span key={`${s.name}-${i}`} className="inline-flex items-center gap-1.5">
                          {i > 0 && <span className="text-ink-4">→</span>}
                          {Icon && <Icon className="w-3.5 h-3.5 text-ink-3" aria-label={MODE_LABEL[s.mode!]} />}
                          {s.name}
                        </span>
                      )
                    })}
                  </div>
                )
              ) : (
                <div className="mt-1 text-sm text-ink-2 inline-flex items-center gap-1.5">
                  {r.base ? <MapPin className="w-3.5 h-3.5 text-ink-3" /> : <Moon className="w-3.5 h-3.5 text-ink-3" />}
                  {r.base ?? 'No plans'}
                </div>
              )}
            </button>
            {r.kind === 'day' && r.sights.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {r.sights.map((s) => <span key={s} className="px-2 py-0.5 rounded-full bg-ink/5 text-[11px] text-ink-2">{s}</span>)}
              </div>
            )}
            {photos && <PhotoStrip from={first.date} to={last.date} onOpen={(p, i) => setBox({ photos: p, index: i })} />}
            <div className="flex items-center gap-3 text-[11px] text-ink-4">
              {onShowOnMap && (
                <button type="button" className="hover:text-ink" onClick={() => onShowOnMap(nums, label)}>On map</button>
              )}
              <button type="button" className="hover:text-ink inline-flex items-center" onClick={() => onOpenDay(first.dayNumber)}>
                Open {r.kind === 'stay' && r.days.length > 1 ? 'days' : 'day'} <ChevronRight className="w-3 h-3" />
              </button>
            </div>
          </section>
        )
      })}
      <Lightbox
        items={(box?.photos ?? []).map((p) => ({ src: p.thumbUrl, alt: p.originalFileName, href: p.fullUrl }))}
        index={box?.index ?? null}
        onIndex={(i) => setBox((b) => (b && i !== null ? { ...b, index: i } : null))}
      />
    </div>
  )
}
