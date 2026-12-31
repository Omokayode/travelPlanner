// lib/domain/covers.ts — which of a trip's photos would make a good cover. Pure ranking; the photos
// (your own only, images only) and Immich's smart-search order come from lib/server/covers.ts.
//
// Better: a favourite; high in Immich's smart search for scenery / landmarks; landscape (wider than
// tall). Never: taken at home, at an airport, or in the air. At most two from the same day, so the
// suggestions spread over the trip.
import type { Coordinates } from '@/lib/types'
import { haversineMiles } from './geo'
import { nearestAirport } from './airports'
import { dropInFlight, HOME_RADIUS_MILES, type PhotoPoint } from './photoTrips'

export interface CoverPhoto extends PhotoPoint {
  favorite?: boolean
  width?: number
  height?: number
  /** position in Immich's smart-search results (0 = best match), when it was asked */
  smartRank?: number
}

const hasGps = (p: CoverPhoto) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && !(Math.abs(p.lat) < 1e-6 && Math.abs(p.lng) < 1e-6)

export function coverScore(p: CoverPhoto): number {
  let s = 0
  if (p.favorite) s += 100
  if (p.smartRank != null) s += Math.max(0, 50 - p.smartRank)
  if (p.width && p.height) s += p.width > p.height ? 10 : -5
  if (!hasGps(p)) s -= 5
  return s
}

/** The best `n` covers among `photos` for a trip away from `home`. */
export function rankCovers(photos: CoverPhoto[], home: Coordinates | null, n = 6, perDay = 2): CoverPhoto[] {
  const withGps = photos.filter(hasGps)
  const kept = new Set(dropInFlight(withGps).map((p) => p.assetId))
  const ok = photos.filter((p) => {
    if (!hasGps(p)) return true
    if (!kept.has(p.assetId)) return false // in the air
    if (home && haversineMiles(home, p) <= HOME_RADIUS_MILES) return false // at home
    if (nearestAirport(p, 2)) return false // at an airport
    return true
  })
  const ranked = [...ok].sort((a, b) => coverScore(b) - coverScore(a) || a.time.localeCompare(b.time))
  const out: CoverPhoto[] = []
  const perDate = new Map<string, number>()
  for (const p of ranked) {
    if ((perDate.get(p.date) ?? 0) >= perDay) continue
    perDate.set(p.date, (perDate.get(p.date) ?? 0) + 1)
    out.push(p)
    if (out.length >= n) break
  }
  return out
}
