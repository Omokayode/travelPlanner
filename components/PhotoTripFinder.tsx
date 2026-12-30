'use client'

// components/PhotoTripFinder.tsx — "Find trips in my photos": pick a date range (≤ 12 months), the app
// reads only those photos in Immich and lists stretches of days more than 200 miles from home that
// aren't trips yet. Rename, tick, Create. Nothing is saved before Create.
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
}
interface Run {
  start: string
  end: string
  days: { date: string; cities: City[] }[]
  photos: number
  sampleAssetId: string
  name: string
  maxMiles: number
}

const fmt = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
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
  const [names, setNames] = useState<Record<string, string>>({})
  const [picked, setPicked] = useState<Set<string>>(new Set())

  async function scan() {
    setBusy('scan')
    setRuns(null)
    try {
      const r = await streamApi<{ photos: number; runs: Run[] }>('/api/photo-trips/scan', { from, to }, 'runs', setProgress)
      setRuns(r.runs)
      setPhotos(r.photos)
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
          days: x.days.map((d) => ({ date: d.date, cities: d.cities.map(({ city, state, country, lat, lng }) => ({ city, state, country, lat, lng })) })),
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
            <button type="button" onClick={scan} disabled={!valid || busy !== ''} className="tp-btn-primary col-span-2 sm:col-span-1 justify-center">
              {busy === 'scan' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />} Scan
            </button>
          </div>
          {!valid && <p className="text-xs text-danger">Pick at most 12 months, with the end after the start.</p>}
          {busy === 'scan' && <p className="text-sm text-ink-3">{progress || 'Reading photos…'}</p>}

          {runs && (
            <div className="space-y-2">
              <div className="text-xs text-ink-4">
                {photos.toLocaleString()} photos with a location · {runs.length} possible trip{runs.length === 1 ? '' : 's'}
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
