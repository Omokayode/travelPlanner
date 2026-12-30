'use client'

// Settings → Maps & Google: default map style, Google keys (real tolls, hotels with ratings,
// Google map tiles), toll pass, and how many OpenStreetMap places are cached.
import { useEffect, useState } from 'react'
import { Map as MapIcon, RefreshCw } from 'lucide-react'
import { MAP_STYLES } from '@/lib/mapStyles'
import { TOLL_PASSES } from '@/lib/domain/google'
import { DEFAULT_TOLL_RATES, TOLL_REGIONS, type TollRates } from '@/lib/domain/tolls'
import { streamApi, toast } from '@/lib/client'

export interface MapsSettingsValue {
  mapStyle?: string | null
  tollPass?: string | null
  hotelPreference?: string | null
  googleServerKeySet?: boolean
  googleMapsKeySet?: boolean
  poiCache?: { areas: number; pois: number } | null
  tollRates?: TollRates | null
  tollRatesCustom?: boolean
}

export type MapsPatch = {
  mapStyle?: string | null
  tollPass?: string | null
  hotelPreference?: string | null
  googleServerKey?: string
  clearGoogleServerKey?: boolean
  googleMapsKey?: string
  clearGoogleMapsKey?: boolean
  /** null = back to the built-in rates */
  tollRates?: TollRates | null
}

function KeyField({ label, help, isSet, onSave, onClear, id }: { label: string; help: string; isSet?: boolean; onSave: (k: string) => void; onClear: () => void; id: string }) {
  const [v, setV] = useState('')
  return (
    <div className="space-y-1">
      <label className="tp-label" htmlFor={id}>{label}</label>
      <div className="flex gap-2">
        <input id={id} type="password" autoComplete="off" className="tp-input flex-1" value={v} onChange={(e) => setV(e.target.value)}
          placeholder={isSet ? '•••••••• saved — type to replace' : 'Paste the key'} />
        <button type="button" className="tp-btn text-xs" disabled={!v.trim()}
          onClick={() => {
            onSave(v.trim())
            setV('')
          }}>
          Save
        </button>
        {isSet && (
          <button type="button" className="tp-btn-ghost text-xs" onClick={onClear}>
            Remove
          </button>
        )}
      </div>
      <p className="text-xs text-ink-3">{help}</p>
    </div>
  )
}

const cents = (dollars: number) => String(Math.round(dollars * 1000) / 10)

/** Regional toll rates (¢ per mile, tag and cash) for drives Google can't price. */
function TollRatesEditor({ rates, custom, onSave }: { rates: TollRates; custom?: boolean; onSave: (r: TollRates | null) => void }) {
  const toForm = (r: TollRates) => Object.fromEntries(TOLL_REGIONS.map(({ id }) => [id, { tag: cents(r[id].tag), cash: cents(r[id].cash) }])) as Record<string, { tag: string; cash: string }>
  const [form, setForm] = useState(() => toForm(rates))
  useEffect(() => setForm(toForm(rates)), [rates])
  const parsed = (): TollRates | null => {
    const out = JSON.parse(JSON.stringify(DEFAULT_TOLL_RATES)) as TollRates
    for (const { id } of TOLL_REGIONS) {
      for (const k of ['tag', 'cash'] as const) {
        const v = Number(form[id][k])
        if (!Number.isFinite(v) || v < 0 || v > 100) return null
        out[id][k] = Math.round(v * 10) / 1000
      }
    }
    return out
  }
  const valid = parsed()
  return (
    <div className="space-y-2">
      <p className="tp-label">Toll estimate when Google has no price (¢ per mile)</p>
      <div className="grid grid-cols-[1fr_4.5rem_4.5rem] gap-x-2 gap-y-1 items-center text-sm">
        <span className="text-xs text-ink-3">Region</span>
        <span className="text-xs text-ink-3">With pass</span>
        <span className="text-xs text-ink-3">Cash</span>
        {TOLL_REGIONS.map((r) => (
          <div key={r.id} className="contents">
            <span title={r.hint} className="text-ink-2 truncate">{r.label}</span>
            {(['tag', 'cash'] as const).map((k) => (
              <input key={k} aria-label={`${r.label} ${k === 'tag' ? 'with pass' : 'cash'} cents per mile`} inputMode="decimal" className="tp-input py-1 px-2 text-sm"
                value={form[r.id][k]} onChange={(e) => setForm((f) => ({ ...f, [r.id]: { ...f[r.id], [k]: e.target.value } }))} />
            ))}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="tp-btn text-xs" disabled={!valid} onClick={() => valid && onSave(valid)}>Save rates</button>
        {custom && <button type="button" className="tp-btn-ghost text-xs" onClick={() => onSave(null)}>Use built-in rates</button>}
      </div>
      <p className="text-xs text-ink-3">Split along each drive&apos;s route, so a drive through two regions pays each region&apos;s rate for its miles. Used only when Google has no price — when Google says a route has no tolls, it stays $0.</p>
    </div>
  )
}

interface Recheck { drives: number; google: number; estimate: number; changed: number; kept: number; quota: boolean; before: number; after: number }

/** Re-price the tolls of every saved drive. */
function RecheckTolls() {
  const [busy, setBusy] = useState<string | null>(null)
  const [result, setResult] = useState<Recheck | null>(null)
  const run = async () => {
    setBusy('Starting…')
    setResult(null)
    try {
      const r = await streamApi<Recheck>('/api/tolls/recheck', {}, 'result', setBusy)
      setResult(r)
      toast.info(`Tolls re-checked on ${r.drives} drives`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not re-check tolls')
    } finally {
      setBusy(null)
    }
  }
  return (
    <div className="space-y-1">
      <button type="button" className="tp-btn-ghost text-xs inline-flex items-center gap-1.5" disabled={!!busy} onClick={run}>
        <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} /> {busy || 'Re-check tolls on all trips'}
      </button>
      {result && (
        <p className="text-xs text-ink-3" role="status">
          {result.drives} drives: {result.google} priced by Google, {result.estimate} estimated; {result.changed} changed. Tolls in all trips ${result.before.toFixed(2)} → ${result.after.toFixed(2)}.
          {result.quota && ` Google's daily request limit was reached — ${result.kept} drive${result.kept === 1 ? '' : 's'} kept their earlier Google price; try again tomorrow for the rest.`}
        </p>
      )}
    </div>
  )
}

export default function MapsSettings({ value, onSave }: { value: MapsSettingsValue; onSave: (patch: MapsPatch) => void }) {
  const googleOn = !!value.googleServerKeySet && !!value.googleMapsKeySet
  return (
    <section className="tp-card p-5 space-y-4">
      <h2 className="text-sm font-semibold text-ink flex items-center gap-2">
        <MapIcon className="w-4 h-4 text-accent" /> Maps &amp; Google
      </h2>

      <div className="space-y-1">
        <label className="tp-label" htmlFor="map-style">Default map style</label>
        <select id="map-style" className="tp-input" value={value.mapStyle || 'auto'} onChange={(e) => onSave({ mapStyle: e.target.value })}>
          <option value="auto">Auto (light by day, dark at night)</option>
          {MAP_STYLES.filter((s) => googleOn || !s.google).map((s) => (
            <option key={s.id} value={s.id}>{s.label}</option>
          ))}
        </select>
        <p className="text-xs text-ink-3">Each map also has a “Map style” button; that choice is remembered on each device.</p>
      </div>

      <KeyField id="g-server" label="Google server key" isSet={value.googleServerKeySet}
        help="Real toll prices (Routes API), hotels and ratings (Places API (New)), and Google map tiles (Map Tiles API). Stays on the server."
        onSave={(k) => onSave({ googleServerKey: k })} onClear={() => onSave({ clearGoogleServerKey: true })} />
      <KeyField id="g-maps" label="Google maps key (browser)" isSet={value.googleMapsKeySet}
        help="Only for Google map tiles. Restrict it in Google Cloud to this site's address and the Map Tiles API — browsers can see it."
        onSave={(k) => onSave({ googleMapsKey: k })} onClear={() => onSave({ clearGoogleMapsKey: true })} />

      <div className="space-y-1">
        <label className="tp-label" htmlFor="toll-pass">Toll pass</label>
        <select id="toll-pass" className="tp-input" value={value.tollPass || ''} onChange={(e) => onSave({ tollPass: e.target.value || null })}>
          <option value="">None (cash / pay-by-plate prices)</option>
          {TOLL_PASSES.map((t) => (
            <option key={t.id} value={t.id}>{t.label}</option>
          ))}
        </select>
        <p className="text-xs text-ink-3">
          {value.googleServerKeySet
            ? 'Drives over 10 miles get their toll price from Google (pass price with a pass, else cash / pay-by-plate).'
            : 'Without a Google key, tolls are estimated from the regional rates below.'}
        </p>
      </div>

      <TollRatesEditor rates={value.tollRates ?? DEFAULT_TOLL_RATES} custom={value.tollRatesCustom} onSave={(r) => onSave({ tollRates: r })} />
      <RecheckTolls />

      <div className="space-y-1">
        <label className="tp-label" htmlFor="hotel-pref">Hotel suggestions</label>
        <select id="hotel-pref" className="tp-input" value={value.hotelPreference || 'budget'} onChange={(e) => onSave({ hotelPreference: e.target.value })}>
          <option value="budget">Budget first (Days Inn, Holiday Inn Express, Hampton…)</option>
          <option value="rated">Best rated first</option>
        </select>
      </div>

      {value.poiCache && (
        <p className="text-xs text-ink-3">
          Places cache: {value.poiCache.pois.toLocaleString()} OpenStreetMap places in {value.poiCache.areas} area{value.poiCache.areas === 1 ? '' : 's'}{' '}
          (each area is fetched once and kept 30 days).
        </p>
      )}
    </section>
  )
}
