'use client'

// Settings → Where you've lived: a short timeline of homes. The newest is where trips start from today;
// older ones are used for trips found in photos from those years and for "where I've been" (a home city
// never counts as visited while you lived there). "Suggest from my photos" proposes homes from where your
// evening photos were taken; nothing is saved until you press Use these.
import { useState } from 'react'
import { Home, Plus, Trash2, Sparkles, Loader2 } from 'lucide-react'
import LocationSearch from '@/components/LocationSearch'
import { streamApi, reportError } from '@/lib/client'
import type { GeoLocation } from '@/lib/types'
import { NEW_HOME_LABEL, type HomeEntry } from '@/lib/domain/homes'

interface Props {
  homes: HomeEntry[]
  immich: boolean
  onSave: (homes: HomeEntry[]) => Promise<void> | void
}

const labelOf = (loc: GeoLocation) => {
  const city = loc.city?.trim() || loc.name.split(',')[0].trim()
  return loc.state?.trim() ? `${city}, ${loc.state.trim()}` : city
}

/** "2021-06-15" → "2021-06" for a month input */
const monthOf = (since: string | null) => (since ? since.slice(0, 7) : '')

export default function HomesSettings({ homes, immich, onSave }: Props) {
  const [suggesting, setSuggesting] = useState<string | null>(null)
  const [suggested, setSuggested] = useState<HomeEntry[] | null>(null)
  // newest first on screen: the current home on top
  const list = [...homes].reverse()

  const save = (next: HomeEntry[]) => onSave(next.filter((h) => h.label.trim()))
  const update = (i: number, patch: Partial<HomeEntry>) => {
    const next = [...list]
    next[i] = { ...next[i], ...patch }
    save([...next].reverse())
  }
  const remove = (i: number) => save([...list.slice(0, i), ...list.slice(i + 1)].reverse())
  const addEarlier = () => {
    // the new one becomes the earliest (no date); the one that was earliest gets a "moved here" month to fill in
    const oldest = homes[0]
    const today = new Date().toISOString().slice(0, 7)
    save([{ label: NEW_HOME_LABEL, coords: null, since: null }, ...(oldest ? [{ ...oldest, since: oldest.since ?? `${today}-01` }] : []), ...homes.slice(1)])
  }

  const suggest = async () => {
    setSuggesting('Reading your photos…')
    setSuggested(null)
    try {
      setSuggested(await streamApi<HomeEntry[]>('/api/settings/homes/suggest', {}, 'homes', setSuggesting))
    } catch (err) {
      reportError(err, 'Could not read your photos')
    } finally {
      setSuggesting(null)
    }
  }

  return (
    <section className="tp-card p-5 space-y-3">
      <h2 className="text-sm font-semibold text-ink flex items-center gap-2">
        <Home className="w-4 h-4 text-accent" /> Where you&apos;ve lived
      </h2>
      <p className="text-ink-3 text-xs">
        Your trips start from your current home. Earlier homes are used for trips found in your photos from those years, and a home city
        never counts as a city visited while you lived there.
      </p>

      <ol className="space-y-2">
        {list.map((h, i) => {
          const current = i === 0
          const earliest = i === list.length - 1
          return (
            <li key={`${h.label}-${h.since}-${i}`} className="rounded-xl border border-line p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-ink-2">{current ? 'Now' : earliest && !h.since ? 'Before that' : 'Earlier'}</span>
                {list.length > 1 && (
                  <button type="button" onClick={() => remove(i)} className="tp-btn-ghost p-1" aria-label={`Remove ${h.label}`}>
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <LocationSearch
                value={h.label && h.label !== NEW_HOME_LABEL ? { id: h.label, name: h.label, coords: h.coords ?? { lat: 0, lng: 0 } } : null}
                placeholder="City — e.g. Denver, Colorado"
                onChange={(loc) => loc && update(i, { label: labelOf(loc), coords: loc.coords })}
              />
              {h.label === NEW_HOME_LABEL && <p className="text-xs text-warn">Pick the city, or remove this line — it isn’t used until then.</p>}
              {!(earliest && !h.since) && (
                <label className="flex items-center gap-2 text-xs text-ink-2">
                  Moved here in
                  <input
                    type="month"
                    className="tp-input py-1 w-auto"
                    value={monthOf(h.since)}
                    onChange={(e) => e.target.value && update(i, { since: `${e.target.value}-${h.since?.slice(8, 10) || '01'}` })}
                    aria-label={`Month you moved to ${h.label}`}
                  />
                  <input
                    type="number"
                    min={1}
                    max={31}
                    placeholder="day"
                    className="tp-input py-1 w-16"
                    value={h.since ? Number(h.since.slice(8, 10)) : ''}
                    onChange={(e) => {
                      const d = Math.min(31, Math.max(1, Number(e.target.value) || 1))
                      if (h.since) update(i, { since: `${h.since.slice(0, 7)}-${String(d).padStart(2, '0')}` })
                    }}
                    aria-label="Day (optional)"
                  />
                </label>
              )}
            </li>
          )
        })}
      </ol>
      {!list.length && <p className="text-xs text-ink-3">No home yet — pick the city you travel from.</p>}

      <div className="flex flex-wrap gap-2">
        {!list.length ? (
          <button type="button" className="tp-btn-ghost border border-line text-sm" onClick={() => save([{ label: NEW_HOME_LABEL, coords: null, since: null }])}>
            <Plus className="w-4 h-4" /> Add your home
          </button>
        ) : (
          <button type="button" className="tp-btn-ghost border border-line text-sm" onClick={addEarlier}>
            <Plus className="w-4 h-4" /> Add an earlier home
          </button>
        )}
        {immich && (
          <button type="button" className="tp-btn-ghost border border-line text-sm" onClick={suggest} disabled={!!suggesting}>
            {suggesting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            {suggesting ?? 'Suggest from my photos'}
          </button>
        )}
      </div>

      {suggested && (
        <div className="rounded-xl bg-emerald-500/5 border border-emerald-500/20 p-3 space-y-2">
          {suggested.length ? (
            <>
              <p className="text-xs text-ink-2">From where your evening photos were taken:</p>
              <ol className="text-sm text-ink space-y-0.5">
                {[...suggested].reverse().map((h) => (
                  <li key={`${h.label}-${h.since}`}>
                    {h.label} <span className="text-ink-3 text-xs">{h.since ? `from ${h.since.slice(0, 7)}` : 'earliest'}</span>
                  </li>
                ))}
              </ol>
              <div className="flex gap-2">
                <button type="button" className="tp-btn-primary text-sm" onClick={() => { save(suggested); setSuggested(null) }}>
                  Use these
                </button>
                <button type="button" className="tp-btn-ghost text-sm" onClick={() => setSuggested(null)}>
                  Not now
                </button>
              </div>
              <p className="text-[11px] text-ink-3">Moves are rounded to the month; adjust the dates after.</p>
            </>
          ) : (
            <p className="text-xs text-ink-2">Your photos don&apos;t show a clear home. Add it by hand.</p>
          )}
        </div>
      )}
    </section>
  )
}
