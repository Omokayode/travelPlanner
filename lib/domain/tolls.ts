// lib/domain/tolls.ts — toll estimate for a drive when Google has no price.
//
// Order used by lib/server/travel.ts:
//   1. Google Routes API price (with the toll pass from Settings, else cash/plate prices)
//   2. Google says the route has no tolls → $0 (never overruled by an estimate)
//   3. no Google price (no key, call failed, or tolls without a price) → regional rate × miles,
//      split along the drive's route line, so a drive from the Midwest to the East coast pays
//      Midwest rates for its Midwest miles and East rates for the rest.
//
// The default rates were fitted (2026-12) from TollGuru breakdowns of five long US drives
// (2-axle car, Midwest → East coast, Midwest → Gulf/Southeast, Southern California → Bay Area).
// They are rough on purpose; Settings → Maps & Google lets you change them.
import type { Coordinates } from '@/lib/types'
import { haversineMiles } from '@/lib/domain/geo'

export type TollRegion = 'midwest' | 'east' | 'south' | 'west'

/** dollars per mile: with a toll tag (pass) and paying cash / by plate */
export interface TollRate {
  tag: number
  cash: number
}

export type TollRates = Record<TollRegion, TollRate>

export const TOLL_REGIONS: { id: TollRegion; label: string; hint: string }[] = [
  { id: 'east', label: 'East', hint: 'Ohio, Pennsylvania, New York, New Jersey, New England, Maryland, Virginia…' },
  { id: 'midwest', label: 'Midwest', hint: 'Illinois, Indiana, Wisconsin, Minnesota, Iowa, Missouri, Kansas…' },
  { id: 'south', label: 'South', hint: 'Texas, Oklahoma, Arkansas, Louisiana, Tennessee, Georgia, Florida…' },
  { id: 'west', label: 'West', hint: 'Colorado and everything west of it' },
]

export const DEFAULT_TOLL_RATES: TollRates = {
  east: { tag: 0.086, cash: 0.132 },
  midwest: { tag: 0.027, cash: 0.042 },
  south: { tag: 0.005, cash: 0.015 },
  west: { tag: 0.017, cash: 0.017 },
}

/** Rough US toll region of a point (boxes, not state lines — good enough for an estimate). */
export function tollRegion(lat: number, lng: number): TollRegion {
  if (lng < -104) return 'west'
  if (lat < 36.5) return 'south'
  if (lng >= -84.8) return 'east'
  return 'midwest'
}

const round2 = (n: number) => Math.round(n * 100) / 100
const zero = (): Record<TollRegion, number> => ({ midwest: 0, east: 0, south: 0, west: 0 })

/** Miles of a line ([lat, lng] points) in each region, by the midpoint of each step. */
export function milesByRegion(line: [number, number][]): Record<TollRegion, number> {
  const out = zero()
  for (let i = 1; i < line.length; i++) {
    const [la1, lo1] = line[i - 1]
    const [la2, lo2] = line[i]
    out[tollRegion((la1 + la2) / 2, (lo1 + lo2) / 2)] += haversineMiles({ lat: la1, lng: lo1 }, { lat: la2, lng: lo2 })
  }
  return out
}

/** A straight line a → b as n+1 points, for drives without a stored route. */
function straightLine(a: Coordinates, b: Coordinates, n = 24): [number, number][] {
  return Array.from({ length: n + 1 }, (_, i) => [a.lat + ((b.lat - a.lat) * i) / n, a.lng + ((b.lng - a.lng) * i) / n] as [number, number])
}

/**
 * Regional toll estimate for a drive of `miles`, following `route` when there is one (else the
 * straight line a → b). The split is scaled to the drive's real miles (a thinned route line is
 * a little shorter than the road).
 */
export function regionalToll(
  miles: number,
  a: Coordinates,
  b: Coordinates,
  route: [number, number][] | null | undefined,
  rates: TollRates,
  hasPass: boolean,
): number {
  if (!(miles > 0)) return 0
  const split = milesByRegion(route && route.length >= 2 ? route : straightLine(a, b))
  const total = split.midwest + split.east + split.south + split.west
  if (!(total > 0)) {
    const r = rates[tollRegion((a.lat + b.lat) / 2, (a.lng + b.lng) / 2)]
    return round2(miles * (hasPass ? r.tag : r.cash))
  }
  let sum = 0
  for (const k of Object.keys(split) as TollRegion[]) sum += (split[k] / total) * miles * (hasPass ? rates[k].tag : rates[k].cash)
  return round2(sum)
}

/** Saved rates (any shape) → full, valid rates; anything missing or odd uses the default. */
export function parseTollRates(saved: unknown): TollRates {
  const out: TollRates = JSON.parse(JSON.stringify(DEFAULT_TOLL_RATES))
  if (!saved || typeof saved !== 'object') return out
  for (const { id } of TOLL_REGIONS) {
    const r = (saved as Record<string, unknown>)[id]
    if (!r || typeof r !== 'object') continue
    for (const kind of ['tag', 'cash'] as const) {
      const v = (r as Record<string, unknown>)[kind]
      if (typeof v === 'number' && v >= 0 && v <= 1) out[id][kind] = v
    }
  }
  return out
}
