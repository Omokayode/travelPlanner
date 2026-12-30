'use client'

// Settings → Immich Photos: which album's photos are yours for "Find trips in photos" and "Suggest
// places from photos". Default "Captured by Me" (iOS keeps it to photos your own devices took — not
// photos shared with you, not screenshots). Album names come from Immich; any name can be typed.
import { useEffect, useState } from 'react'

const DEFAULT = 'Captured by Me'

export default function PhotoAlbumField({ value, enabled, onSave }: { value?: string | null; enabled: boolean; onSave: (v: string | null) => void }) {
  const [text, setText] = useState(value ?? DEFAULT)
  const [names, setNames] = useState<string[]>([])
  useEffect(() => setText(value ?? DEFAULT), [value])
  useEffect(() => {
    if (!enabled) return
    fetch('/api/immich?action=albums')
      .then((r) => (r.ok ? r.json() : []))
      .then((list: { albumName?: string }[]) => setNames(Array.from(new Set(list.map((a) => a.albumName).filter((n): n is string => !!n))).sort()))
      .catch(() => {})
  }, [enabled])
  const save = () => {
    const v = text.trim()
    onSave(v === DEFAULT ? null : v)
  }
  return (
    <div className="space-y-1">
      <label className="tp-label" htmlFor="photo-album">Trips from photos use album</label>
      <input id="photo-album" className="tp-input w-full" list="photo-album-names" value={text} placeholder={DEFAULT}
        onChange={(e) => setText(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && save()} />
      <datalist id="photo-album-names">
        {names.map((n) => <option key={n} value={n} />)}
      </datalist>
      <p className="text-xs text-ink-3">
        Only photos in this album count when finding trips and places in your photos. “Captured by Me” (made by your iPhone) has only what your own
        devices took — not photos shared with you, not screenshots. Before the album’s first photo, the phone that took the most photos each month is
        used. Leave empty to always use that.
      </p>
    </div>
  )
}
