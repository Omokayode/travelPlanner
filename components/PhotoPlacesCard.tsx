'use client'

// Places from my photos: the app reads your own photos (Settings → Your photos) and keeps the cities
// and National Park Service sites you've been to outside your trips (3+ photos on a day). Only the
// app does this, on your server; it keeps counts per place, never the photos. Used on Where I've been
// and in Settings.
import { useEffect, useState } from 'react'
import { Images, Loader2, RefreshCw } from 'lucide-react'
import { api, reportError, streamApi } from '@/lib/client'
import { PHOTO_PLACES_KEY, photoPlacesOn } from '@/lib/domain/regions'

interface Summary {
  scannedTo: string | null
  cities: number
  parks: number
}

const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

export default function PhotoPlacesCard({ onChanged, compact = false }: { onChanged?: () => void; compact?: boolean }) {
  const [summary, setSummary] = useState<Summary | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [on, setOn] = useState(true)

  useEffect(() => {
    setOn(photoPlacesOn())
    api<Summary>('/api/photo-places').then(setSummary).catch(() => setSummary(null))
  }, [])

  const scan = async (full: boolean) => {
    setBusy('Starting…')
    try {
      const s = await streamApi<Summary & { read: number }>('/api/photo-places/scan', { full }, 'places', setBusy)
      setSummary(s)
      onChanged?.()
    } catch (err) {
      reportError(err, 'Could not scan your photos')
    } finally {
      setBusy(null)
    }
  }

  const toggle = () => {
    const next = !on
    setOn(next)
    try {
      localStorage.setItem(PHOTO_PLACES_KEY, next ? 'on' : 'off')
    } catch {
      /* private mode: this visit only */
    }
    onChanged?.()
  }

  const scanned = !!summary?.scannedTo
  return (
    <div className={compact ? 'space-y-2' : 'tp-card p-3 space-y-2'}>
      <div className="flex items-center gap-2 text-sm font-semibold text-ink">
        <Images className="w-4 h-4 text-accent" /> Places from my photos
      </div>
      <p className="text-xs text-ink-3">
        {scanned
          ? `${summary!.cities.toLocaleString()} ${summary!.cities === 1 ? 'city' : 'cities'} and ${summary!.parks.toLocaleString()} ${summary!.parks === 1 ? 'park or site' : 'parks & sites'} from your photos, up to ${fmt(summary!.scannedTo!)}.`
          : 'Find the cities and parks you’ve been to outside your trips: the app reads your own photos once (3 or more on a day count) and keeps only the places.'}
      </p>
      {busy ? (
        <p className="text-xs text-ink-2 flex items-center gap-1.5">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> {busy}
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="tp-btn text-xs py-1.5" onClick={() => scan(false)}>
            {scanned ? <RefreshCw className="w-3.5 h-3.5" /> : <Images className="w-3.5 h-3.5" />} {scanned ? 'Update' : 'Scan my photo library'}
          </button>
          {scanned && (
            <button type="button" className="tp-btn-ghost text-xs" onClick={() => scan(true)}>
              Scan again from the start
            </button>
          )}
          {scanned && (
            <label className="flex items-center gap-1.5 text-xs text-ink-2 ml-auto">
              <input type="checkbox" checked={on} onChange={toggle} /> Count them
            </label>
          )}
        </div>
      )}
    </div>
  )
}
