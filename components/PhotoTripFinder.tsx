'use client'

// components/PhotoTripFinder.tsx — "Find trips in my photos": pick a date range (≤ 12 months), the app
// reads only those photos in Immich and lists stretches of days more than 200 miles from home that
// aren't trips yet, with where each started and ended. Only photos from your cameras count (ticked
// under "Cameras"; images shared from other phones and screenshots are left out). Rename, tick,
// Create. Nothing is saved before Create.
import { useState } from 'react'
import { Check, Images, Loader2, Search } from 'lucide-react'
import Dialog from '@/components/ui/Dialog'
import { api, reportError, streamApi, toast } from '@/lib/client'

interface City {
  city: string
  state?: string
  country?: string
  label: string
  lat: number
  lng: number
  photos: number
  transit?: boolean
}
interface End {
  label: string
  home: boolean
  assumed: boolean
  viaHome: boolean
  photoTime?: string
  photoCity?: string
}
interface Camera {
  camera: string
  photos: number
  mine: boolean
}
interface Run {
  start: string
  end: string
  from: End
  to: End
  days: { date: string; cities: City[] }[]
  photos: number
  sampleAssetId: string
  name: string
  maxMiles: number
}

const fmt = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
const when = (t: string) =>
  new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
/** "From Milwaukee (last photo New Berlin, Nov 21, 1:24 PM)" / "From Milwaukee (home, no photo before — assumed)" */
const endText = (word: string, e: End) => {
  const photo = e.photoTime
    ? ` (${word === 'From' ? 'last photo before' : 'next photo'}: ${e.photoCity && e.photoCity !== e.label ? `${e.photoCity}, ` : ''}${when(e.photoTime)})`
    : ''
  return `${word} ${e.viaHome && word === 'From' ? 'home, via ' : ''}${e.label}${e.assumed ? ' (home — no photo, assumed)' : photo}${e.viaHome && word !== 'From' ? ', then home' : ''}`
}

const yearAgo = () => {
  const d = new Date()
  d.setFullYear(d.getFullYear() - 1)
  return d.toISOString().slice(0, 10)
}

export default function PhotoTripFinder({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false)
  const [from, setFrom] = useState(yearAgo)
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10))
  const [busy, setBusy] = useState<'' | 'scan' | 'create'>('')
  const [progress, setProgress] = useState('')
  const [runs, setRuns] = useState<Run[] | null>(null)
  const [photos, setPhotos] = useState(0)
  const [cameras, setCameras] = useState<Camera[]>([])
  const [mine, setMine] = useState<Set<string>>(new Set())
  const [camerasChanged, setCamerasChanged] = useState(false)
  const [names, setNames] = useState<Record<string, string>>({})
  const [picked, setPicked] = useState<Set<string>>(new Set())

  async function scan(withCameras?: string[]) {
    setBusy('scan')
    setRuns(null)
    try {
      const r = await streamApi<{ photos: number; cameras: Camera[]; runs: Run[] }>(
        '/api/photo-trips/scan',
        { from, to, ...(withCameras ? { cameras: withCameras } : {}) },
        'runs',
        setProgress,
      )
      setRuns(r.runs)
      setPhotos(r.photos)
      setCameras(r.cameras)
      setMine(new Set(r.cameras.filter((c) => c.mine).map((c) => c.camera)))
      setCamerasChanged(false)
      setNames(Object.fromEntries(r.runs.map((x) => [x.start, x.name])))
      setPicked(new Set())
    } catch (e) {
      reportError(e, 'Could not read the photos')
    } finally {
      setBusy('')
      setProgress('')
    }
  }

  async function create() {
    const chosen = (runs ?? []).filter((r) => picked.has(r.start))
    if (!chosen.length) return
    setBusy('create')
    try {
      const r = await api<{ created: { id: string; name: string }[] }>('/api/photo-trips', 'POST', {
        trips: chosen.map((x) => ({
          name: (names[x.start] || x.name).trim() || x.name,
          sampleAssetId: x.sampleAssetId,
          days: x.days.map((d) => ({ date: d.date, cities: d.cities.map(({ city, state, country, lat, lng, transit }) => ({ city, state, country, lat, lng, transit })) })),
        })),
      })
      toast.info(`${r.created.length} trip${r.created.length === 1 ? '' : 's'} created from photos`)
      setOpen(false)
      setRuns(null)
      onCreated()
    } catch (e) {
      reportError(e, 'Could not create the trips')
    } finally {
      setBusy('')
    }
  }

  const toggle = (k: string) =>
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(k)) next.delete(k)
      else next.add(k)
      return next
    })
  const valid = from && to && to >= from && Date.parse(to) - Date.parse(from) <= 366 * 86_400_000

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="tp-btn-ghost rounded-xl" title="Find trips in my photos">
        <Images className="w-4 h-4" />
        <span className="hidden sm:inline">Find trips in photos</span>
      </button>
      <Dialog open={open} onClose={() => busy !== 'create' && setOpen(false)} title="Find trips in my photos" size="lg" icon={<Images className="w-5 h-5 text-accent" />}>
        <div className="space-y-4">
          <p className="text-sm text-ink-3">
            Only photos from these dates are read. Days with photos more than 200 miles from home that aren’t part of a trip yet show up below; nothing is
            saved until you create them.
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-[1fr_1fr_auto] gap-2 items-end">
            <div className="min-w-0">
              <label className="tp-label" htmlFor="pt-from">From</label>
              <input id="pt-from" type="date" className="tp-input min-w-0 w-full" value={from} onChange={(e) => setFrom(e.target.value)} />
            </div>
            <div className="min-w-0">
              <label className="tp-label" htmlFor="pt-to">To</label>
              <input id="pt-to" type="date" className="tp-input min-w-0 w-full" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
            </div>
            <button type="button" onClick={() => scan()} disabled={!valid || busy !== ''} className="tp-btn-primary col-span-2 sm:col-span-1 justify-center">
              {busy === 'scan' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />} Scan
            </button>
          </div>
          {!valid && <p className="text-xs text-danger">Pick at most 12 months, with the end after the start.</p>}
          {busy === 'scan' && <p className="text-sm text-ink-3">{progress || 'Reading photos…'}</p>}

          {runs && (
            <div className="space-y-2">
              {cameras.length > 0 && (
                <fieldset className="tp-card p-3 space-y-2">
                  <legend className="tp-label px-1">Cameras — only photos taken with the ticked ones count</legend>
                  <div className="flex flex-wrap gap-x-4 gap-y-1">
                    {cameras.map((c) => (
                      <label key={c.camera} className="text-sm text-ink-2 inline-flex items-center gap-1.5">
                        <input type="checkbox" className="accent-emerald-500 w-4 h-4" checked={mine.has(c.camera)}
                          onChange={() => {
                            setMine((prev) => {
                              const next = new Set(prev)
                              if (next.has(c.camera)) next.delete(c.camera)
                              else next.add(c.camera)
                              return next
                            })
                            setCamerasChanged(true)
                          }} />
                        {c.camera} <span className="text-ink-4">({c.photos})</span>
                      </label>
                    ))}
                  </div>
                  <p className="text-xs text-ink-4">Photos with no camera (screenshots, saved or shared images) never count. Your choice is remembered.</p>
                  {camerasChanged && (
                    <button type="button" className="tp-btn-ghost text-xs" disabled={!mine.size || busy !== ''} onClick={() => scan(Array.from(mine))}>
                      <Search className="w-3.5 h-3.5" /> Scan again with these cameras
                    </button>
                  )}
                </fieldset>
              )}
              <div className="text-xs text-ink-4">
                {photos.toLocaleString()} photos from your cameras with a location · {runs.length} possible trip{runs.length === 1 ? '' : 's'}
              </div>
              {runs.length === 0 && <p className="text-sm text-ink-3">No new trips in these dates.</p>}
              <ul className="space-y-2 max-h-[50vh] overflow-y-auto">
                {runs.map((r) => {
                  const cities = Array.from(new Set(r.days.flatMap((d) => d.cities.map((c) => c.city))))
                  return (
                    <li key={r.start} className="tp-card p-3 flex gap-3 items-start">
                      <input type="checkbox" aria-label={`Create ${names[r.start] || r.name}`} checked={picked.has(r.start)} onChange={() => toggle(r.start)}
                        className="accent-emerald-500 w-4 h-4 mt-1" />
                      {/* eslint-disable-next-line @next/next/no-img-element -- served by our own Immich proxy */}
                      <img src={`/api/immich/assets/${r.sampleAssetId}/thumbnail`} alt="" loading="lazy" className="w-16 h-16 rounded-lg object-cover bg-ink/5 shrink-0" />
                      <div className="min-w-0 flex-1 space-y-1">
                        <input className="tp-input py-1 text-sm font-medium" value={names[r.start] ?? r.name} aria-label="Trip name"
                          onChange={(e) => setNames((n) => ({ ...n, [r.start]: e.target.value }))} />
                        <div className="text-xs text-ink-3">
                          {fmt(r.start)}{r.end !== r.start ? ` – ${fmt(r.end)}` : ''} · {r.days.length} day{r.days.length === 1 ? '' : 's'} · {r.photos} photos · up to{' '}
                          {r.maxMiles.toLocaleString()} mi from home
                        </div>
                        <div className="text-xs text-ink-2 truncate" title={cities.join(' → ')}>
                          {cities.join(' → ') || 'No city names in these photos'}
                        </div>
                        <div className="text-xs text-ink-4">{endText('From', r.from)}</div>
                        <div className="text-xs text-ink-4">{endText('Back to', r.to)}</div>
                      </div>
                    </li>
                  )
                })}
              </ul>
              {runs.length > 0 && (
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setOpen(false)} className="tp-btn-ghost">Cancel</button>
                  <button type="button" onClick={create} disabled={!picked.size || busy !== ''} className="tp-btn-primary">
                    {busy === 'create' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Create {picked.size || ''} trip
                    {picked.size === 1 ? '' : 's'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </Dialog>
    </>
  )
}
