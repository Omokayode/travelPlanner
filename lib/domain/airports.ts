// lib/domain/airports.ts — US airports with scheduled passenger flights (OurAirports, public domain;
// built by the homelab tools from airports.csv: US/PR, scheduled service, IATA code). Used to put a
// flight's ends at real airports: a photo taken in Taft, Florida is Orlando International (MCO).
import type { Coordinates } from '@/lib/types'
import { haversineMiles } from './geo'
import data from '@/lib/data/usAirports.json'

export interface Airport {
  iata: string
  name: string
  /** OurAirports "municipality", e.g. "Orlando", "Fayetteville/Springdale/Rogers" */
  city: string
  state: string
  lat: number
  lng: number
  /** 3 large, 2 medium, 1 small (with scheduled flights) */
  size: number
}

export const AIRPORTS = data as Airport[]

/** The nearest airport within `maxMiles` (of at least `minSize`), or null. */
export function nearestAirport(at: Coordinates, maxMiles: number, minSize = 1): { airport: Airport; miles: number } | null {
  let best: { airport: Airport; miles: number } | null = null
  for (const a of AIRPORTS) {
    if (a.size < minSize) continue
    // cheap box first: 1° of latitude ≈ 69 miles
    if (Math.abs(a.lat - at.lat) * 69 > maxMiles) continue
    const miles = haversineMiles(at, a)
    if (miles <= maxMiles && (!best || miles < best.miles)) best = { airport: a, miles }
  }
  return best
}

/** The `n` nearest airports within `maxMiles` (of at least `minSize`), nearest first. */
export function nearestAirports(at: Coordinates, maxMiles: number, n = 3, minSize = 2): { airport: Airport; miles: number }[] {
  const out: { airport: Airport; miles: number }[] = []
  for (const a of AIRPORTS) {
    if (a.size < minSize || Math.abs(a.lat - at.lat) * 69 > maxMiles) continue
    const miles = haversineMiles(at, a)
    if (miles <= maxMiles) out.push({ airport: a, miles })
  }
  return out.sort((x, y) => x.miles - y.miles).slice(0, n)
}

/** "Orlando (MCO)" — the airport's city (first of several) and code, as a place name. */
export const airportPlaceName = (a: Airport) => `${a.city.split('/')[0].trim() || a.name} (${a.iata})`
