// components/TripCard.tsx — dashboard trips. TripCard: the cover (a 640 px copy), name, dates and where
// you went (states, number of cities); progress only while you're on the road. TripRow: the short form
// for older trips — small photo, name, month and the states.
'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { format } from 'date-fns'
import { Car, Plane, Train, Layers, Calendar, Trash2, Lock } from 'lucide-react'
import clsx from 'clsx'
import { confirmDialog } from '@/components/ui/Confirm'
import { Trip, TripStats } from '@/lib/types'
import { daysInclusive, toLocalDate } from '@/lib/domain/dates'
import type { TripStatus } from '@/lib/domain/trip'
import { stateShort, tripStates } from '@/lib/domain/regions'
import { photoSize } from '@/lib/photoUrl'

/** Stable small number from the trip id, to pick a background. */
function idHash(id: string): number {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return h
}

const TYPE_ICON = { road_trip: Car, flight: Plane, train: Train, mixed: Layers }

const GRADIENTS = [
  'from-emerald-600 to-teal-800',
  'from-sky-600 to-indigo-800',
  'from-amber-500 to-rose-700',
  'from-violet-600 to-fuchsia-800',
  'from-cyan-600 to-blue-800',
]

function StatusBadge({ status }: { status: TripStatus }) {
  if (status.kind === 'ongoing')
    return (
      <span className="badge bg-emerald-500 text-white shadow">
        <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" /> On the road · day {status.day} of {status.of}
      </span>
    )
  if (status.kind === 'upcoming')
    return (
      <span className="badge bg-sky-500 text-white shadow">
        {status.inDays === 0 ? 'Starts today' : status.inDays === 1 ? 'Tomorrow' : `In ${status.inDays} days`}
      </span>
    )
  return null
}

/** The cover once; asks Immich for one when the trip has none yet ("" = looked, nothing found). */
function useCover(trip: Trip, autoCover?: boolean) {
  const [cover, setCover] = useState(trip.coverPhotoUrl)
  useEffect(() => {
    if (!autoCover || (cover !== null && cover !== undefined)) return
    let alive = true
    fetch(`/api/trips/${trip.id}/cover`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"auto":true}' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => alive && d && d.coverPhotoUrl !== null && setCover(d.coverPhotoUrl))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [autoCover, cover, trip.id])
  return cover
}

interface TripCardProps {
  trip: Trip
  stats: TripStats
  status: TripStatus
  /** try to pick a cover photo from Immich when the trip has none yet */
  autoCover?: boolean
  onDelete: (id: string) => void
}

export default function TripCard({ trip, stats, status, autoCover, onDelete }: TripCardProps) {
  const TypeIcon = TYPE_ICON[trip.type]
  const duration = daysInclusive(trip.startDate, trip.endDate)
  const progress = stats.totalDays > 0 ? (stats.daysCompleted / stats.totalDays) * 100 : 0
  const cover = useCover(trip, autoCover)
  const [imgFailed, setImgFailed] = useState(false)
  const states = tripStates(trip.visitedCities)

  const handleDelete = async (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const ok = await confirmDialog({
      title: `Delete “${trip.name}”?`,
      message: 'All its days, legs, lodging, packing list and expenses are deleted too. This cannot be undone.',
      confirmLabel: 'Delete trip',
      danger: true,
    })
    if (ok) onDelete(trip.id)
  }

  const src = photoSize(cover, 'card')
  const showPhoto = !!src && !imgFailed

  return (
    <Link href={`/trips/${trip.id}`} className="block group rounded-2xl">
      <article className="relative bg-card border border-line rounded-2xl overflow-hidden h-full hover:border-emerald-500/30 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-xl">
        <div className={clsx('relative aspect-[16/9] bg-gradient-to-br', GRADIENTS[idHash(trip.id) % GRADIENTS.length])}>
          {showPhoto ? (
            // eslint-disable-next-line @next/next/no-img-element -- streamed through our Immich proxy
            <img src={src!} alt="" loading="lazy" onError={() => setImgFailed(true)}
              className="absolute inset-0 w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-500" />
          ) : (
            <TypeIcon aria-hidden className="absolute right-4 bottom-3 w-16 h-16 text-white/20" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
          <div className="absolute top-3 left-3 flex flex-wrap gap-1.5">
            <StatusBadge status={status} />
          </div>
          {!trip.locked && (
            <button type="button" onClick={handleDelete} aria-label={`Delete ${trip.name}`}
              className="absolute top-2.5 right-2.5 p-1.5 rounded-lg bg-black/40 text-white/80 hover:text-white hover:bg-red-600 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 transition-all">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <div className="absolute left-4 right-4 bottom-3 text-white">
            <h3 className="font-display text-2xl font-bold leading-tight drop-shadow flex items-center gap-2">
              {trip.name}
              {trip.locked && <Lock aria-label="Locked" className="w-4 h-4 text-white/80 shrink-0" />}
            </h3>
            <div className="flex items-center gap-1.5 text-xs text-white/85 mt-0.5">
              <Calendar className="w-3 h-3" />
              {format(toLocalDate(trip.startDate), 'MMM d')} – {format(toLocalDate(trip.endDate), 'MMM d, yyyy')} · {duration} day{duration === 1 ? '' : 's'}
            </div>
          </div>
        </div>

        <div className="p-3 space-y-2">
          <div className="flex flex-wrap items-center gap-1">
            {states.slice(0, 6).map((s) => (
              <span key={s} title={s} className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-[11px] font-semibold text-accent">
                {stateShort(s)}
              </span>
            ))}
            {states.length > 6 && <span className="text-[11px] text-ink-3">+{states.length - 6}</span>}
            <span className="text-xs text-ink-3 ml-1">
              {stats.citiesCount > 0 ? `${stats.citiesCount} ${stats.citiesCount === 1 ? 'city' : 'cities'}` : 'No cities yet'}
              {stats.drivenMiles > 0 ? ` · ${stats.drivenMiles.toLocaleString()} mi driven` : ''}
            </span>
          </div>
          {status.kind === 'ongoing' && stats.totalDays > 0 && (
            <div className="h-1.5 bg-ink/5 rounded-full overflow-hidden" aria-label={`${stats.daysCompleted} of ${stats.totalDays} days done`}>
              <div className="h-full bg-emerald-500 rounded-full transition-all duration-700" style={{ width: `${progress}%` }} />
            </div>
          )}
        </div>
      </article>
    </Link>
  )
}

/** The short form of an older trip: small photo, name, month, states. */
export function TripRow({ trip, autoCover }: { trip: Trip; autoCover?: boolean }) {
  const cover = useCover(trip, autoCover)
  const [imgFailed, setImgFailed] = useState(false)
  const src = photoSize(cover, 'small')
  const states = tripStates(trip.visitedCities)
  const TypeIcon = TYPE_ICON[trip.type]
  return (
    <Link href={`/trips/${trip.id}`} className="flex items-center gap-3 p-2 rounded-xl hover:bg-ink/[0.04] transition-colors">
      <div className={clsx('relative w-14 h-14 rounded-lg overflow-hidden shrink-0 bg-gradient-to-br', GRADIENTS[idHash(trip.id) % GRADIENTS.length])}>
        {src && !imgFailed ? (
          // eslint-disable-next-line @next/next/no-img-element -- streamed through our Immich proxy
          <img src={src} alt="" loading="lazy" onError={() => setImgFailed(true)} className="absolute inset-0 w-full h-full object-cover" />
        ) : (
          <TypeIcon aria-hidden className="absolute inset-0 m-auto w-6 h-6 text-white/40" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-ink truncate flex items-center gap-1.5">
          {trip.name}
          {trip.locked && <Lock aria-label="Locked" className="w-3 h-3 text-ink-4 shrink-0" />}
        </div>
        <div className="text-xs text-ink-3 truncate">
          {format(toLocalDate(trip.startDate), 'MMM yyyy')}
          {states.length > 0 && <span className="text-ink-4"> · {states.map(stateShort).join(', ')}</span>}
        </div>
      </div>
    </Link>
  )
}

/** Same shape as a card, for loading. */
export function TripCardSkeleton() {
  return (
    <div className="bg-card border border-line rounded-2xl overflow-hidden">
      <div className="aspect-[16/9] skeleton rounded-none" />
      <div className="p-3 space-y-2">
        <div className="skeleton h-4 w-2/3" />
      </div>
    </div>
  )
}
