'use client'

// Settings → Immich Photos → Your photos: which photos count as yours for Find trips in photos, Check
// with photos, cover photos and the "Your photos" filter on a trip's photos. Each line is an album
// or a phone (camera), optionally limited to dates — e.g. "Captured by Me" from the day it really
// fills up, and your old phone before that. Days no line covers use the phone that took the most
// photos that month. Nothing saved = automatic: "Captured by Me" from the day it really begins.
import { useCallback, useEffect, useState } from 'react'
import { Images, Plus, Trash2, Smartphone, Loader2, RotateCcw } from 'lucide-react'
import { dayBefore, type PhotoRule } from '@/lib/domain/photoRules'

interface Current {
  rules: PhotoRule[]
  auto: boolean
  missingAlbums: string[]
  albums: string[]
  cameras?: { camera: string; first: string | null; last: string | null }[]
}

interface Props {
  /** saved rules; null = automatic */
  value?: PhotoRule[] | null
  enabled: boolean
  onSave: (rules: PhotoRule[] | null) => Promise<void> | void
}

const month = (d: string | null) =>
  d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : '?'

export default function PhotoRulesField({ value, enabled, onSave }: Props) {
  const [current, setCurrent] = useState<Current | null>(null)
  const [draft, setDraft] = useState<PhotoRule[]>([])
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState('')
  const [loadingCameras, setLoadingCameras] = useState(false)

  const load = useCallback(async (cameras = false) => {
    try {
      const res = await fetch(`/api/settings/photo-rules${cameras ? '?cameras=1' : ''}`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Could not read your albums')
      setCurrent((c) => ({ ...data, cameras: data.cameras ?? c?.cameras }))
      setError('')
      return data as Current
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read your albums')
      return null
    }
  }, [])

  // reload after every save (the automatic album date comes from the server)
  useEffect(() => {
    if (!enabled) return
    load().then((d) => {
      if (d) {
        setDraft(d.rules)
        setDirty(false)
      }
    })
  }, [enabled, value, load])

  const change = (next: PhotoRule[]) => {
    setDraft(next)
    setDirty(true)
  }
  const update = (i: number, patch: Partial<PhotoRule>) => change(draft.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const remove = (i: number) => change(draft.filter((_, j) => j !== i))

  /** a phone covers the days before the first album line starts (when there is one) */
  const albumStart = draft.filter((r) => r.kind === 'album' && r.from).map((r) => r.from as string).sort()[0]
  const addCamera = (camera: string) => change([...draft, { kind: 'camera', name: camera, from: null, to: albumStart ? dayBefore(albumStart) : null }])

  const showCameras = async () => {
    setLoadingCameras(true)
    await load(true)
    setLoadingCameras(false)
  }

  const save = async () => {
    const clean = draft.filter((r) => r.name.trim())
    await onSave(clean)
    setDirty(false)
  }

  if (!enabled) return null
  const listed = new Set(draft.filter((r) => r.kind === 'camera').map((r) => r.name.toLowerCase()))

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="tp-label flex items-center gap-1.5">
          <Images className="w-3.5 h-3.5" /> Your photos
        </span>
        {current?.auto === false && !dirty && (
          <button type="button" className="tp-btn-ghost text-xs" onClick={() => onSave(null)}>
            <RotateCcw className="w-3.5 h-3.5" /> Back to automatic
          </button>
        )}
      </div>
      <p className="text-xs text-ink-3">
        Which photos are yours when finding trips and places in your photos, and for “Your photos” on a trip. A photo counts when it is in one of these
        albums, or was taken with one of these phones, on that date. Days no line covers use the phone that took the most photos that month.
        {current?.auto && ' Now automatic: the “Captured by Me” album from the day it really begins.'}
      </p>

      <ul className="space-y-2">
        {draft.map((r, i) => (
          <li key={i} className="rounded-xl border border-line p-2.5 space-y-2">
            <div className="flex items-center gap-2">
              <span className="text-[11px] uppercase tracking-wide text-ink-3 w-12 shrink-0">{r.kind === 'album' ? 'Album' : 'Phone'}</span>
              <input
                className="tp-input py-1 flex-1 min-w-0"
                list={r.kind === 'album' ? 'photo-rule-albums' : 'photo-rule-cameras'}
                value={r.name}
                aria-label={r.kind === 'album' ? 'Album name' : 'Phone or camera'}
                placeholder={r.kind === 'album' ? 'Captured by Me' : 'Apple iPhone 15'}
                onChange={(e) => update(i, { name: e.target.value })}
              />
              <button type="button" onClick={() => remove(i)} className="tp-btn-ghost p-1" aria-label={`Remove ${r.name || 'line'}`}>
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-2">
              <label className="flex items-center gap-1.5">
                From
                <input type="date" className="tp-input py-1 w-auto" value={r.from ?? ''} onChange={(e) => update(i, { from: e.target.value || null })} />
              </label>
              <label className="flex items-center gap-1.5">
                until
                <input type="date" className="tp-input py-1 w-auto" value={r.to ?? ''} onChange={(e) => update(i, { to: e.target.value || null })} />
              </label>
              <span className="text-ink-4">(empty = no limit)</span>
            </div>
            {r.kind === 'album' && current?.missingAlbums.includes(r.name) && <p className="text-xs text-danger">No album with this name in Immich.</p>}
          </li>
        ))}
      </ul>
      {!draft.length && <p className="text-xs text-ink-3">No lines: the phone that took the most photos each month is used.</p>}

      <datalist id="photo-rule-albums">
        {current?.albums.map((n) => <option key={n} value={n} />)}
      </datalist>
      <datalist id="photo-rule-cameras">
        {current?.cameras?.map((c) => <option key={c.camera} value={c.camera} />)}
      </datalist>

      <div className="flex flex-wrap gap-2">
        <button type="button" className="tp-btn-ghost border border-line text-sm" onClick={() => change([...draft, { kind: 'album', name: '', from: null, to: null }])}>
          <Plus className="w-4 h-4" /> Album
        </button>
        <button type="button" className="tp-btn-ghost border border-line text-sm" onClick={showCameras} disabled={loadingCameras}>
          {loadingCameras ? <Loader2 className="w-4 h-4 animate-spin" /> : <Smartphone className="w-4 h-4" />} Phones in your photos
        </button>
        {dirty && (
          <button type="button" className="tp-btn-primary text-sm" onClick={save}>
            Save
          </button>
        )}
      </div>

      {current?.cameras && (
        <div className="rounded-xl border border-line p-2.5 space-y-1 max-h-56 overflow-y-auto">
          <p className="text-xs text-ink-3">
            Cameras in your library, newest first. Add yours{albumStart ? ` (it will cover the days before ${month(albumStart)}; change the dates after)` : ''}.
          </p>
          {current.cameras.length === 0 && <p className="text-xs text-ink-3">No photos with a camera name.</p>}
          {current.cameras.map((c) => (
            <div key={c.camera} className="flex items-center justify-between gap-2 text-sm">
              <span className="min-w-0">
                {c.camera} <span className="text-xs text-ink-3">{month(c.first)} – {month(c.last)}</span>
              </span>
              <button type="button" className="tp-btn-ghost text-xs shrink-0" disabled={listed.has(c.camera.toLowerCase())} onClick={() => addCamera(c.camera)}>
                <Plus className="w-3.5 h-3.5" /> {listed.has(c.camera.toLowerCase()) ? 'Added' : 'Add'}
              </button>
            </div>
          ))}
        </div>
      )}
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  )
}
