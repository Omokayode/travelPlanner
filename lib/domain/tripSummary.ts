// lib/domain/tripSummary.ts — a finished trip as a short story: its days in order, each as the route
// of the day (cities with how you got there) and the sights; days with nothing new — no travel, no
// sights, only the place you were already at — wrapped into one stay ("Jun 20–24 · Austin").
import type { Day, Place, TransportMode } from '@/lib/types'
import { cityLabel, cityName } from './cities'

/** Places that are something you saw (chips under the route). */
export const SUMMARY_SIGHTS = new Set(['attraction', 'museum', 'historical', 'park', 'national_park', 'scenic', 'viewpoint', 'love_lock'])
const ROUTE_PLACES = new Set(['city', 'airport', 'station'])

export interface RouteStop {
  name: string
  /** how you got here from the stop before (or overnight from the day before); drives/walks are plain */
  mode?: TransportMode
}

export type SummaryRow<D> = { kind: 'day'; day: D; route: RouteStop[]; sights: string[] } | { kind: 'stay'; days: D[]; base: string | null }

type SDay = Pick<Day, 'dayNumber' | 'date' | 'places' | 'title' | 'notes'>

/** A route stop's name: the city ("Orlando" for "Orlando (MCO)" or a city place "Orlando, Florida"). */
export function stopName(p: Pick<Place, 'category' | 'name' | 'location'>): string {
  if (p.category === 'airport' || p.category === 'station') return p.location.city?.trim() || p.name.replace(/\s*\([A-Z]{3}\)\s*$/, '').replace(/\s*\(airport\)\s*$/i, '').trim()
  const label = cityLabel(p)
  return label ? cityName(label) : p.name.split(',')[0].trim()
}

const RANK: Record<TransportMode, number> = { flight: 5, train: 4, ferry: 3, bus: 2, drive: 1, walk: 0 }

/** The day's cities in order with the strongest way of getting to each (a flight beats the drive to the airport). */
export function dayRoute(day: Pick<Day, 'places'>): RouteStop[] {
  const out: RouteStop[] = []
  let pending: TransportMode | undefined
  for (const p of day.places) {
    const m = p.travel?.mode
    if (m && (!pending || RANK[m] > RANK[pending])) pending = m
    if (!ROUTE_PLACES.has(p.category)) continue
    const name = stopName(p)
    const last = out[out.length - 1]
    // an airport in the city you're in: one stop (the way you left carries on to the next city)
    if (last && last.name.toLowerCase() === name.toLowerCase()) continue
    out.push({ name, ...(pending && pending !== 'drive' && pending !== 'walk' ? { mode: pending } : {}) })
    pending = undefined
  }
  return out
}

/** Sights of the day (names, once each). */
export const daySights = (day: Pick<Day, 'places'>) => Array.from(new Set(day.places.filter((p) => SUMMARY_SIGHTS.has(p.category)).map((p) => p.name)))

/**
 * The rows of the summary. A day is quiet when it has no sights, no title, and its cities are only
 * the base (where the day before ended, or its one city); quiet days in a row at the same base are one
 * stay row. Everything else is a day row.
 */
export function summaryRows<D extends SDay>(days: D[]): SummaryRow<D>[] {
  const out: SummaryRow<D>[] = []
  let base: string | null = null
  for (const d of [...days].sort((a, b) => a.dayNumber - b.dayNumber)) {
    const route = dayRoute(d)
    const sights = daySights(d)
    const names = Array.from(new Set(route.map((r) => r.name.toLowerCase())))
    const travelled = route.some((r) => r.mode) || names.length > 1 || (names.length === 1 && base !== null && names[0] !== base.toLowerCase())
    const quiet = !sights.length && !d.title?.trim() && !travelled
    if (quiet) {
      const here: string | null = route[0]?.name ?? base
      const last = out[out.length - 1]
      if (last && last.kind === 'stay' && (last.base ?? '').toLowerCase() === (here ?? '').toLowerCase()) last.days.push(d)
      else out.push({ kind: 'stay', days: [d], base: here })
      base = here
      continue
    }
    out.push({ kind: 'day', day: d, route, sights })
    if (route.length) base = route[route.length - 1].name
  }
  return out
}

/** The day numbers a row covers (to focus the map). */
export const rowDays = <D extends SDay>(r: SummaryRow<D>): number[] => (r.kind === 'day' ? [r.day.dayNumber] : r.days.map((d) => d.dayNumber))
