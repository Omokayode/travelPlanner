// lib/domain/majorPlaces.ts — photos name places by Immich's reverse geocoding, which is often a
// neighbourhood or village (Campbell, Tangelo Park, Greeley Hill). Trips should list real cities:
// each photo place becomes the city that dominates its area — among cities within 15 miles (US: 25,000+
// people, elsewhere 15,000+), the one with the most people for its distance (population ÷ (miles + 3)²),
// so suburbs go to the big city (Campbell → San Jose, Tangelo Park → Orlando) while a sizeable city you
// were in stays (Palo Alto, Fayetteville). Nothing nearby → not a city (an attraction may still name it,
// see lib/server/attractions.ts). Cities: GeoNames (CC BY 4.0), built by homelab tools cities-json.py
// as compact rows [name, region, country, lat, lng, pop].
import type { Coordinates } from '@/lib/types'
import { haversineMiles } from './geo'
import { GridIndex } from './gridIndex'
import data from '@/lib/data/cities.json'

export interface City {
  name: string
  /** US state, or the region elsewhere ("Bavaria", "Greater Accra") */
  state: string
  country: string
  lat: number
  lng: number
  pop: number
}

export const CITIES: City[] = (data as [string, string, string, number, number, number][]).map(([name, state, country, lat, lng, pop]) => ({
  name,
  state,
  country,
  lat,
  lng,
  pop,
}))
export const CITY_MILES = 15
export const MIN_CITY_POP = 25_000

const index = new GridIndex(CITIES)

/** The city that dominates the area around `at`, or null when no listed city is within 15 miles. */
export function majorCity(at: Coordinates, maxMiles = CITY_MILES): City | null {
  let best: { c: City; score: number } | null = null
  for (const c of index.near(at, maxMiles)) {
    const d = haversineMiles(at, c)
    if (d > maxMiles) continue
    const score = c.pop / (d + 3) ** 2
    if (!best || score > best.score) best = { c, score }
  }
  return best?.c ?? null
}
