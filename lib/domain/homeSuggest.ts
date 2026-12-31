// lib/domain/homeSuggest.ts — "Suggest from my photos" for Settings → Where you've lived. Where you
// sleep is where most of your evening/night photos are: per month, the city (lib/domain/majorPlaces)
// with most photos taken 8 pm – 6 am, when it clearly leads (≥ 8 photos and ≥ 40 % of that month's
// night photos). A new home starts when another city leads for 3 months in a row (months without
// enough photos don't break a run); it starts on the 1st of its first month. Holidays don't count.
import type { Coordinates } from '@/lib/types'
import { majorCity } from './majorPlaces'
import type { HomeEntry } from './homes'

export interface NightPhoto {
  /** local date-time, ISO without zone */
  time: string
  lat: number
  lng: number
}

export const NIGHT_FROM_HOUR = 20
export const NIGHT_TO_HOUR = 6
export const MIN_MONTH_PHOTOS = 8
export const MIN_MONTH_SHARE = 0.4
export const MIN_MONTHS = 3

interface MonthLead {
  month: string // YYYY-MM
  label: string
  coords: Coordinates
}

const isNight = (time: string) => {
  const h = Number(time.slice(11, 13))
  return Number.isFinite(h) && (h >= NIGHT_FROM_HOUR || h < NIGHT_TO_HOUR)
}

/** The leading night-time city of each month that has one, in time order. */
export function monthLeaders(photos: NightPhoto[]): MonthLead[] {
  const byMonth = new Map<string, Map<string, { n: number; coords: Coordinates }>>()
  const total = new Map<string, number>()
  for (const p of photos) {
    if (!isNight(p.time)) continue
    const month = p.time.slice(0, 7)
    const c = majorCity(p)
    if (!c) continue
    const label = c.state ? `${c.name}, ${c.state}` : c.name
    const m = byMonth.get(month) ?? new Map()
    const cur = m.get(label) ?? { n: 0, coords: { lat: c.lat, lng: c.lng } }
    cur.n++
    m.set(label, cur)
    byMonth.set(month, m)
    total.set(month, (total.get(month) ?? 0) + 1)
  }
  const out: MonthLead[] = []
  for (const month of Array.from(byMonth.keys()).sort()) {
    const [label, best] = Array.from(byMonth.get(month)!.entries()).sort((a, b) => b[1].n - a[1].n)[0]
    if (best.n >= MIN_MONTH_PHOTOS && best.n / total.get(month)! >= MIN_MONTH_SHARE) out.push({ month, label, coords: best.coords })
  }
  return out
}

/** Homes the photos suggest, oldest first (the first has no date). Empty when the photos don't say. */
export function suggestHomes(photos: NightPhoto[]): HomeEntry[] {
  const leads = monthLeaders(photos)
  // runs of the same leading city
  const runs: { label: string; coords: Coordinates; first: string; months: number }[] = []
  for (const l of leads) {
    const last = runs[runs.length - 1]
    if (last && last.label === l.label) last.months++
    else runs.push({ label: l.label, coords: l.coords, first: l.month, months: 1 })
  }
  const homes: HomeEntry[] = []
  for (const r of runs) {
    if (r.months < MIN_MONTHS) continue
    const prev = homes[homes.length - 1]
    if (prev && prev.label === r.label) continue // back home after a stay elsewhere
    homes.push({ label: r.label, coords: r.coords, since: homes.length ? `${r.first}-01` : null })
  }
  return homes
}
