'use client'

// components/trip/PhotoCheck.tsx — "Check with photos": compares the trip with the route your own
// photos show (dates ±3 days) and lists changes to tick — dates, where it started/ended, missing towns,
// flights and the airports they used (choose from the nearest). Works on any trip; nothing is deleted
// and nothing changes until Apply. Without Immich: airports and flights only.
import { useState } from 'react'
import { Camera, Check, Loader2, ScanSearch } from 'lucide-react'
import Dialog from '@/components/ui/Dialog'
import { api, reportError, streamApi, toast } from '@/lib/client'
import { dayDate } from '@/lib/domain/dayLabel'

interface Choice {
  iata: string
  label: string
  name: string
  miles: number
  fromPhotos?: boolean
}
interface Suggestion {
  id: string
  kind: 'dates' | 'start' | 'end' | 'add-place' | 'flight' | 'airport'
  text: string
  dayNumber?: number
  choices?: Choice[]
  choice?: string
}
interface Source {
  album: string | null
  albumFrom: string | null
  missingAlbum?: string
  phoneRule: boolean
}
interface Check {
  source: Source | null
  photos: number
  suggestions: Suggestion[]
  dates?: Record<number, string>
}

export default function PhotoCheck({ tripId, onApplied, variant = 'icon' }: { tripId: string; onApplied: () => void; variant?: 'icon' | 'card' }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<'' | 'read' | 'apply'>('')
  const [progress, setProgress] = useState('')
  const [check, setCheck] = useState<Check | null>(null)
  const [ticked, setTicked] = useState<Set<string>>(new Set())
  const [airports, setAirports] = useState<Record<string, string>>({})

  async function read() {
    setOpen(true)
    setBusy('read')
    setCheck(null)
    try {
      const c = await streamApi<Check>(`/api/trips/${tripId}/photo-check/read`, {}, 'check', setProgress)
      setCheck(c)
      // everything ticked except changing the dates
      setTicked(new Set(c.suggestions.filter((s) => s.kind !== 'dates').map((s) => s.id)))
      setAirports(Object.fromEntries(c.suggestions.filter((s) => s.kind === 'airport' && s.choice).map((s) => [s.id, s.choice!])))
    } catch (e) {
      reportError(e, 'Could not check the photos')
      setOpen(false)
    } finally {
      setBusy('')
      setProgress('')
    }
  }

  async function apply() {
    if (!ticked.size) return
    setBusy('apply')
    try {
      const r = await api<{ applied: number; placesAdded: number; datesChanged: boolean }>(`/api/trips/${tripId}/photo-check`, 'POST', {
        apply: Array.from(ticked),
        airports: Object.fromEntries(Object.entries(airports).filter(([id]) => ticked.has(id))),
      })
      toast.info(`${r.applied} change${r.applied === 1 ? '' : 's'} made${r.placesAdded ? ` · ${r.placesAdded} place${r.placesAdded === 1 ? '' : 's'} added` : ''}${r.datesChanged ? ' · dates changed' : ''}`)
      setOpen(false)
      setCheck(null)
      onApplied()
    } catch (e) {
      reportError(e, 'Could not make the changes')
    } finally {
      setBusy('')
    }
  }

  const toggle = (id: string) =>
    setTicked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const groups = check
    ? [
        { title: 'The whole trip', items: check.suggestions.filter((s) => s.kind === 'dates') },
        ...Array.from(new Set(check.suggestions.filter((s) => s.dayNumber != null).map((s) => s.dayNumber!)))
          .sort((a, b) => a - b)
          .map((n) => ({ title: check.dates?.[n] ? dayDate(check.dates[n]) : `Day ${n}`, items: check.suggestions.filter((s) => s.dayNumber === n) })),
      ].filter((g) => g.items.length)
    : []

  return (
    <>
      {variant === 'icon' ? (
        <button type="button" onClick={read} aria-label="Check with photos" title="Check the trip against your photos"
          className="p-2 rounded-lg text-ink-3 hover:text-accent hover:bg-accent/10">
          <ScanSearch className="w-4 h-4" />
        </button>
      ) : (
        <div className="tp-card p-4 flex items-center gap-3">
          <ScanSearch className="w-5 h-5 text-accent shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="text-sm font-medium text-ink">Check with photos</div>
            <div className="text-xs text-ink-3">Missing towns, flights and airports, where the trip started and ended — from your own photos.</div>
          </div>
          <button type="button" className="tp-btn text-sm" onClick={read}>Check</button>
        </div>
      )}
      <Dialog open={open} onClose={() => busy !== 'apply' && setOpen(false)} title="Check with photos" size="lg" icon={<ScanSearch className="w-5 h-5 text-accent" />}>
        <div className="space-y-4">
          {busy === 'read' && (
            <p className="text-sm text-ink-3 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> {progress || 'Checking…'}</p>
          )}
          {check && (
            <>
              <p className="text-xs text-ink-3" role="note">
                <Camera className="w-3.5 h-3.5 inline -mt-0.5 mr-1" />
                {check.source
                  ? `${check.photos.toLocaleString()} of your photos from these days (${check.source.album ? `“${check.source.album}” album` : 'the phone that took the most photos each month'}). Nothing is deleted; untick anything you don’t want.`
                  : 'Immich isn’t set up, so only flights and airports are checked.'}
              </p>
              {groups.length === 0 && <p className="text-sm text-ink-2">Nothing to change — the trip matches your photos.</p>}
              <div className="space-y-3 max-h-[55vh] overflow-y-auto">
                {groups.map((g) => (
                  <div key={g.title} className="space-y-1.5">
                    <div className="tp-label">{g.title}</div>
                    {g.items.map((s) => (
                      <div key={s.id} className="tp-card p-3 space-y-2">
                        <label className="flex items-start gap-2 text-sm text-ink-2">
                          <input type="checkbox" className="accent-emerald-500 w-4 h-4 mt-0.5" checked={ticked.has(s.id)} onChange={() => toggle(s.id)} />
                          <span>{s.text}</span>
                        </label>
                        {s.kind === 'airport' && s.choices && (
                          <select aria-label={`Airport for: ${s.text}`} className="tp-input text-sm w-full" value={airports[s.id] ?? s.choice}
                            onChange={(e) => setAirports((a) => ({ ...a, [s.id]: e.target.value }))} disabled={!ticked.has(s.id)}>
                            {s.choices.map((c) => (
                              <option key={c.iata} value={c.iata}>
                                {c.label} — {c.name}, {c.miles} mi{c.fromPhotos ? ' · your photos were taken here' : ''}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
              {groups.length > 0 && (
                <div className="flex justify-end gap-2">
                  <button type="button" className="tp-btn-ghost" onClick={() => setOpen(false)} disabled={busy !== ''}>Cancel</button>
                  <button type="button" className="tp-btn-primary" onClick={apply} disabled={!ticked.size || busy !== ''}>
                    {busy === 'apply' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Apply {ticked.size || ''}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </Dialog>
    </>
  )
}
