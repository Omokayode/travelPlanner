// lib/domain/photoTrips.ts — turning photo locations (Immich EXIF: date, GPS, the city Immich found)
// into trip suggestions. Pure functions; the Immich calls live in lib/server/photoTrips.ts.
//
// - citiesOfDay: the cities in one day's photos, in the order you reached them.
// - findRuns:    stretches of days with photos far from home (default 200 miles), a quiet day
//                in between allowed, that don't overlap a trip you already have.
// - suggestForTrip: cities in an existing trip's photos that its days don't have yet.
import type { Coordinates } from '@/lib/types'
import { haversineMiles } from './geo'

export interface PhotoPoint {
  assetId: string
  /** local date the photo was taken, YYYY-MM-DD */
  date: string
  /** local date-time, ISO without zone (sorts in time order) */
  time: string
  lat: number
  lng: number
  city?: string
  state?: string
  country?: string
}

export interface PhotoCity {
  city: string
  state?: string
  country?: string
  /** "City, State" as lib/domain/cities.ts cityLabel writes it */
  label: string
  lat: number
  lng: number
  photos: number
  sampleAssetId: string
}

export interface PhotoRunDay {
  date: string
  cities: PhotoCity[]
}

export interface PhotoRun {
  start: string
  end: string
  /** every date from start to end (a quiet day has no cities) */
  days: PhotoRunDay[]
  photos: number
  sampleAssetId: string
  name: string
  /** farthest distance from home in the run, miles */
  maxMiles: number
}

export const cityLabelOf = (city: string, state?: string) => (state?.trim() ? `${city.trim()}, ${state.trim()}` : city.trim())

/** Cities in one day's photos, ordered by the first photo there; position = average of its photos. */
export function citiesOfDay(points: PhotoPoint[]): PhotoCity[] {
  const by = new Map<string, { first: string; pts: PhotoPoint[] }>()
  for (const p of [...points].sort((a, b) => a.time.localeCompare(b.time))) {
    if (!p.city?.trim()) continue
    const key = cityLabelOf(p.city, p.state).toLowerCase()
    const e = by.get(key) ?? { first: p.time, pts: [] }
    e.pts.push(p)
    by.set(key, e)
  }
  return Array.from(by.values())
    .sort((a, b) => a.first.localeCompare(b.first))
    .map(({ pts }) => {
      const p0 = pts[0]
      return {
        city: p0.city!.trim(),
        state: p0.state?.trim() || undefined,
        country: p0.country?.trim() || undefined,
        label: cityLabelOf(p0.city!, p0.state),
        lat: pts.reduce((s: number, p: PhotoPoint) => s + p.lat, 0) / pts.length,
        lng: pts.reduce((s: number, p: PhotoPoint) => s + p.lng, 0) / pts.length,
        photos: pts.length,
        sampleAssetId: pts[Math.floor(pts.length / 2)].assetId,
      }
    })
}

const dayMs = 86_400_000
const toTime = (d: string) => Date.parse(`${d}T00:00:00Z`)
export const addDays = (d: string, n: number) => new Date(toTime(d) + n * dayMs).toISOString().slice(0, 10)
const daysBetween = (a: string, b: string) => Math.round((toTime(b) - toTime(a)) / dayMs)

export interface RunOptions {
  /** photos closer to home than this are ignored (miles) */
  minMiles?: number
  /** days without far-away photos allowed inside one trip */
  maxGapDays?: number
}

/**
 * Trips hiding in the photos: dates with photos more than `minMiles` from home, grouped into runs
 * (a gap of up to `maxGapDays` quiet days stays one trip). Runs touching an existing trip's dates
 * are dropped. Home unknown → nothing (we can't tell a trip from a normal day).
 */
export function findRuns(points: PhotoPoint[], home: Coordinates | null, existing: { start: string; end: string }[], opts: RunOptions = {}): PhotoRun[] {
  if (!home) return []
  const minMiles = opts.minMiles ?? 200
  const maxGap = opts.maxGapDays ?? 1
  const far = points.map((p) => ({ p, miles: haversineMiles(home, p) })).filter((x) => x.miles > minMiles)
  const byDate = new Map<string, { p: PhotoPoint; miles: number }[]>()
  for (const x of far) byDate.set(x.p.date, [...(byDate.get(x.p.date) ?? []), x])
  const dates = Array.from(byDate.keys()).sort()

  const groups: string[][] = []
  for (const d of dates) {
    const g = groups[groups.length - 1]
    if (g && daysBetween(g[g.length - 1], d) <= maxGap + 1) g.push(d)
    else groups.push([d])
  }

  const overlaps = (s: string, e: string) => existing.some((t) => s <= t.end && e >= t.start)
  const runs: PhotoRun[] = []
  for (const g of groups) {
    const start = g[0]
    const end = g[g.length - 1]
    if (overlaps(start, end)) continue
    const days: PhotoRunDay[] = []
    for (let d = start; d <= end; d = addDays(d, 1)) days.push({ date: d, cities: citiesOfDay((byDate.get(d) ?? []).map((x) => x.p)) })
    const all = g.flatMap((d) => byDate.get(d)!)
    const counts = new Map<string, number>()
    for (const day of days) for (const c of day.cities) counts.set(c.city, (counts.get(c.city) ?? 0) + c.photos)
    const main = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0]
    runs.push({
      start,
      end,
      days,
      photos: all.length,
      sampleAssetId: all[Math.floor(all.length / 2)].p.assetId,
      name: main ? `${main} trip` : `Trip ${start}`,
      maxMiles: Math.round(Math.max(...all.map((x) => x.miles))),
    })
  }
  return runs
}

export interface TripDayCities {
  dayNumber: number
  date: string
  /** "City, State" labels the day already has (any case) */
  labels: string[]
}

export interface PlaceSuggestion extends PhotoCity {
  dayNumber: number
  date: string
}

/** Cities in an existing trip's photos that its days don't have yet (never the home city). */
export function suggestForTrip(points: PhotoPoint[], days: TripDayCities[], homeLabel?: string | null): PlaceSuggestion[] {
  const home = homeLabel?.trim().toLowerCase()
  const out: PlaceSuggestion[] = []
  for (const d of [...days].sort((a, b) => a.dayNumber - b.dayNumber)) {
    const have = new Set(d.labels.map((l) => l.toLowerCase()))
    for (const c of citiesOfDay(points.filter((p) => p.date === d.date))) {
      const key = c.label.toLowerCase()
      if (have.has(key) || key === home) continue
      out.push({ ...c, dayNumber: d.dayNumber, date: d.date })
    }
  }
  return out
}

/** How to get from one photo city to the next: a long jump (over `flightMiles`) is a flight. */
export const hopMode = (a: Coordinates, b: Coordinates, flightMiles = 600): 'drive' | 'flight' =>
  haversineMiles(a, b) > flightMiles ? 'flight' : 'drive'
