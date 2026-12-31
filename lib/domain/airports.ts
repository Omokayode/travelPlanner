// lib/domain/airports.ts — airports with scheduled passenger flights (OurAirports, public domain; built
// by the homelab tools from airports.csv: US/PR large+medium+small, elsewhere large+medium, IATA code).
// Used to put a flight's ends at real airports: a photo taken in Taft, Florida is Orlando International
// (MCO); one at the edge of Paris-Orly is Paris (ORY).
import type { Coordinates } from '@/lib/types'
import { haversineMiles } from './geo'
import { GridIndex } from './gridIndex'
import data from '@/lib/data/airports.json'

export interface Airport {
  iata: string
  name: string
  /** OurAirports "municipality", e.g. "Orlando", "Fayetteville/Springdale/Rogers" */
  city: string
  /** US state, or the region elsewhere (may be empty) */
  state: string
  /** "United States", "France", … */
  country: string
  lat: number
  lng: number
  /** 3 large, 2 medium, 1 small (with scheduled flights) */
  size: number
}

export const AIRPORTS = data as Airport[]
const index = new GridIndex(AIRPORTS)

/** The nearest airport within `maxMiles` (of at least `minSize`), or null. */
export function nearestAirport(at: Coordinates, maxMiles: number, minSize = 1): { airport: Airport; miles: number } | null {
  let best: { airport: Airport; miles: number } | null = null
  for (const a of index.near(at, maxMiles)) {
    if (a.size < minSize) continue
    const miles = haversineMiles(at, a)
    if (miles <= maxMiles && (!best || miles < best.miles)) best = { airport: a, miles }
  }
  return best
}

/** The `n` nearest airports within `maxMiles` (of at least `minSize`), nearest first. */
export function nearestAirports(at: Coordinates, maxMiles: number, n = 3, minSize = 2): { airport: Airport; miles: number }[] {
  const out: { airport: Airport; miles: number }[] = []
  for (const a of index.near(at, maxMiles)) {
    if (a.size < minSize) continue
    const miles = haversineMiles(at, a)
    if (miles <= maxMiles) out.push({ airport: a, miles })
  }
  return out.sort((x, y) => x.miles - y.miles).slice(0, n)
}

/** "Orlando (MCO)" — the airport's city (first of several) and code, as a place name. */
export const airportPlaceName = (a: Airport) => `${a.city.split('/')[0].trim() || a.name} (${a.iata})`
