'use client'

// components/planner/FromPhotos.tsx — New trip → "From my photos": pick the dates, see the route your own
// photos show (places per day, where it started and ended, flights between airports), name it, Create.
// Same engine as Find trips in photos and Check with photos (lib/domain/photoTrips routeForDates).
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Check, Images, Loader2, Search } from 'lucide-react'
import { api, reportError, streamApi, toast } from '@/lib/client'
import { addDays, todayLocal } from '@/lib/domain/dates'

interface City {
  city: string
  state?: string
  country?: string
  label: string
  lat: number
  lng: number
  photos: number
  transit?: boolean
  airport?: { iata: string; name: string }
  attraction?: { name: string; category: string; pageId: number }
}
interface End {
  label: string
  home: boolean
  assumed: boolean
  viaHome: boolean
}
interface Route {
  start: string
  end: string
  from: End
  to: End
  days: { date: string; cities: City[] }[]
  photos: number
  sampleAssetId: string
  main?: string
}

const fmt = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })

export default function FromPhotos({ onCancel }: { onCancel: () => void }) {
  const router = useRouter()
  const [from, setFrom] = useState(() => addDays(todayLocal(), -7))
  const [to, setTo] = useState(() => todayLocal())
  const [busy, setBusy] = useState<'' | 'read' | 'create'>('')
  const [progress, setProgress] = useState('')
  const [route, setRoute] = useState<Route | null | undefined>(undefined)
  const [name, setName] = useState('')
  const valid = !!from && !!to && to >= from && Date.parse(to) - Date.parse(from) <= 90 * 86_400_000

  async function read() {
    setBusy('read')
    setRoute(undefined)
    try {
      const r = await streamApi<{ route: Route | null }>('/api/photo-trips/route', { from, to }, 'route', setProgress)
      setRoute(r.route)
      if (r.route) setName(r.route.main ? `${r.route.main} trip` : 'My trip')
    } catch (e) {
      reportError(e, 'Could not read the photos')
    } finally {
      setBusy('')
      setProgress('')
    }
  }

  async function create() {
    if (!route) return
    setBusy('create')
    try {
      const r = await api<{ created: { id: string }[] }>('/api/photo-trips', 'POST', {
        trips: [
          {
            name: name.trim() || 'My trip',
            sampleAssetId: route.sampleAssetId,
            days: route.days.map((d) => ({ date: d.date, cities: d.cities.map(({ city, state, country, lat, lng, transit, airport, attraction }) => ({ city, state, country, lat, lng, transit, airport, attraction })) })),
          },
        ],
      })
      toast.info('Trip created from your photos')
      router.push(`/trips/${r.created[0].id}`)
    } catch (e) {
      reportError(e, 'Could not create the trip')
      setBusy('')
    }
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-10 space-y-5">
      <button type="button" onClick={onCancel} className="text-sm text-ink-3 hover:text-ink inline-flex items-center gap-1"><ArrowLeft className="w-4 h-4" /> Other ways to start</button>
      <div>
        <h1 className="text-2xl font-bold text-ink flex items-center gap-2"><Images className="w-6 h-6 text-accent" /> From my photos</h1>
        <p className="text-sm text-ink-3 mt-1">Pick the dates of the trip. Your own photos from those days show where you went; you see it before anything is saved.</p>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-[1fr_1fr_auto] gap-2 items-end">
        <div className="min-w-0">
          <label className="tp-label" htmlFor="fp-from">First day</label>
          <input id="fp-from" type="date" className="tp-input w-full min-w-0" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div className="min-w-0">
          <label className="tp-label" htmlFor="fp-to">Last day</label>
          <input id="fp-to" type="date" className="tp-input w-full min-w-0" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        </div>
        <button type="button" className="tp-btn-primary col-span-2 sm:col-span-1 justify-center" disabled={!valid || busy !== ''} onClick={read}>
          {busy === 'read' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />} Read photos
        </button>
      </div>
      {!valid && <p className="text-xs text-danger">Pick at most 3 months, with the last day after the first.</p>}
      {busy === 'read' && <p className="text-sm text-ink-3">{progress || 'Reading photos…'}</p>}
      {route === null && (
        <div className="tp-card p-4 text-sm text-ink-2">
          None of your photos from these days were taken away from home. Try other dates, or start a blank trip.
        </div>
      )}
      {route && (
        <div className="space-y-3">
          <div>
            <label className="tp-label" htmlFor="fp-name">Trip name</label>
            <input id="fp-name" className="tp-input w-full" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} />
          </div>
          <p className="text-xs text-ink-3">
            {route.photos} photos · from {route.from.viaHome ? `home, via ${route.from.label}` : route.from.label}
            {route.from.assumed ? ' (assumed)' : ''} · back to {route.to.label}
            {route.to.viaHome ? ', then home' : ''}
            {route.to.assumed ? ' (assumed)' : ''}
          </p>
          <ol className="space-y-1.5">
            {route.days.map((d, i) => (
              <li key={d.date} className="tp-card p-3 text-sm">
                <span className="text-ink-3 mr-2">Day {i + 1} · {fmt(d.date)}</span>
                <span className="text-ink-2">{d.cities.map((c) => c.city).join(' → ') || 'No photos away from home'}</span>
              </li>
            ))}
          </ol>
          <div className="flex justify-end">
            <button type="button" className="tp-btn-primary" onClick={create} disabled={busy !== ''}>
              {busy === 'create' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Create trip
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
