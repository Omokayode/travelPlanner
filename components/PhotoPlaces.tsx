'use client'

// components/PhotoPlaces.tsx — "Suggest places from photos" on a trip's Photos view: cities found in
// the trip's photos that its days don't have yet, each with a photo and a tick box; "Add selected"
// puts them at the end of their days (GET/POST /api/trips/:id/photo-places).
import { useState } from 'react'
import { Loader2, MapPin, Sparkles } from 'lucide-react'
import { api, reportError, toast } from '@/lib/client'

interface Suggestion {
  dayNumber: number
  date: string
  city: string
  state?: string
  country?: string
  label: string
  lat: number
  lng: number
  photos: number
  sampleAssetId: string
}

const keyOf = (s: Suggestion) => `${s.dayNumber}|${s.label}`

export default function PhotoPlaces({ tripId, onAdded }: { tripId: string; onAdded?: () => void }) {
  const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'saving'>('idle')
  const [list, setList] = useState<Suggestion[]>([])
  const [photos, setPhotos] = useState(0)
  const [picked, setPicked] = useState<Set<string>>(new Set())

  async function look() {
    setState('loading')
    try {
      const r = await api<{ photos: number; suggestions: Suggestion[] }>(`/api/trips/${tripId}/photo-places`)
      setList(r.suggestions)
      setPhotos(r.photos)
      setPicked(new Set(r.suggestions.map(keyOf)))
      setState('ready')
    } catch (e) {
      reportError(e, 'Could not read the photos')
      setState('idle')
    }
  }

  async function add() {
    const items = list.filter((s) => picked.has(keyOf(s)))
    if (!items.length) return
    setState('saving')
    try {
      const r = await api<{ added: number }>(`/api/trips/${tripId}/photo-places`, 'POST', {
        items: items.map(({ dayNumber, city, state: st, country, lat, lng }) => ({ dayNumber, city, state: st, country, lat, lng })),
      })
      toast.info(`${r.added} place${r.added === 1 ? '' : 's'} added from photos`)
      setList([])
      setState('idle')
      onAdded?.()
    } catch (e) {
      reportError(e, 'Could not add the places')
      setState('ready')
    }
  }

  const toggle = (k: string) =>
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(k)) next.delete(k)
      else next.add(k)
      return next
    })

  if (state === 'idle' || state === 'loading')
    return (
      <button type="button" onClick={look} disabled={state === 'loading'} className="tp-btn-ghost w-full justify-center">
        {state === 'loading' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
        {state === 'loading' ? 'Reading the trip’s photos…' : 'Suggest places from photos'}
      </button>
    )

  return (
    <div className="tp-card p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="text-sm font-semibold text-ink">Places in your photos</div>
        <div className="text-xs text-ink-4">{photos} photos with a location</div>
      </div>
      {list.length === 0 ? (
        <p className="text-sm text-ink-3">Nothing new: every city in these photos is already in the trip.</p>
      ) : (
        <ul className="divide-y divide-line">
          {list.map((s) => {
            const k = keyOf(s)
            return (
              <li key={k}>
                <label className="flex items-center gap-3 py-2 cursor-pointer">
                  <input type="checkbox" checked={picked.has(k)} onChange={() => toggle(k)} className="accent-emerald-500 w-4 h-4" />
                  {/* eslint-disable-next-line @next/next/no-img-element -- served by our own Immich proxy */}
                  <img src={`/api/immich/assets/${s.sampleAssetId}/thumbnail`} alt="" loading="lazy" className="w-11 h-11 rounded-lg object-cover bg-ink/5" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-ink truncate">{s.label}</span>
                    <span className="block text-xs text-ink-4">
                      Day {s.dayNumber} · {s.photos} photo{s.photos === 1 ? '' : 's'}
                    </span>
                  </span>
                </label>
              </li>
            )
          })}
        </ul>
      )}
      <div className="flex gap-2 justify-end">
        <button type="button" onClick={() => setState('idle')} className="tp-btn-ghost">
          Close
        </button>
        {list.length > 0 && (
          <button type="button" onClick={add} disabled={!picked.size || state === 'saving'} className="tp-btn-primary">
            {state === 'saving' ? <Loader2 className="w-4 h-4 animate-spin" /> : <MapPin className="w-4 h-4" />}
            Add selected ({picked.size})
          </button>
        )}
      </div>
    </div>
  )
}
