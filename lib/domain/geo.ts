// lib/domain/geo.ts — distance helpers.
import type { Coordinates } from '@/lib/types'

const EARTH_RADIUS_MILES = 3958.8
const rad = (deg: number) => (deg * Math.PI) / 180

/** Great-circle distance in miles. */
export function haversineMiles(a: Coordinates, b: Coordinates): number {
  const dLat = rad(b.lat - a.lat)
  const dLng = rad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return EARTH_RADIUS_MILES * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h))
}

/** Shortest distance (miles) from a point to any vertex of a route given as [lat, lng] pairs. */
export function minDistanceToRoute(point: Coordinates, route: [number, number][]): number {
  let min = Infinity
  for (const [lat, lng] of route) {
    const d = haversineMiles(point, { lat, lng })
    if (d < min) min = d
  }
  return min
}

const deg = (r: number) => (r * 180) / Math.PI

/**
 * Points along the great circle from a to b (the path a plane flies), as [lat, lng] pairs.
 * Longitudes are unwrapped so a path over the ±180° line stays continuous (no jump across the map).
 */
export function greatCircle(a: Coordinates, b: Coordinates, steps = 64): [number, number][] {
  const lat1 = rad(a.lat), lon1 = rad(a.lng), lat2 = rad(b.lat), lon2 = rad(b.lng)
  const d = 2 * Math.asin(Math.sqrt(Math.sin((lat2 - lat1) / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin((lon2 - lon1) / 2) ** 2))
  if (!d) return [[a.lat, a.lng], [b.lat, b.lng]]
  const out: [number, number][] = []
  let prevLng = a.lng
  for (let i = 0; i <= steps; i++) {
    const f = i / steps
    const A = Math.sin((1 - f) * d) / Math.sin(d)
    const B = Math.sin(f * d) / Math.sin(d)
    const x = A * Math.cos(lat1) * Math.cos(lon1) + B * Math.cos(lat2) * Math.cos(lon2)
    const y = A * Math.cos(lat1) * Math.sin(lon1) + B * Math.cos(lat2) * Math.sin(lon2)
    const z = A * Math.sin(lat1) + B * Math.sin(lat2)
    let lng = deg(Math.atan2(y, x))
    while (lng - prevLng > 180) lng -= 360
    while (lng - prevLng < -180) lng += 360
    prevLng = lng
    out.push([deg(Math.atan2(z, Math.sqrt(x * x + y * y))), lng])
  }
  return out
}

/** Compass bearing in degrees (0 = north, 90 = east) from a to b. */
export function bearing(a: Coordinates, b: Coordinates): number {
  const φ1 = rad(a.lat), φ2 = rad(b.lat), Δλ = rad(b.lng - a.lng)
  const y = Math.sin(Δλ) * Math.cos(φ2)
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ)
  return (deg(Math.atan2(y, x)) + 360) % 360
}

/** A 3-letter airport code written in a place name, e.g. "Dallas/Fort Worth (DFW)" or "DFW Airport". */
export function airportCode(name: string): string | null {
  const m = name.match(/\(([A-Z]{3})\)/) || name.match(/\b([A-Z]{3})\b(?=\s+(?:International\s+)?Airport)/) || name.match(/^([A-Z]{3})$/)
  return m ? m[1] : null
}

/** Label for an airport end of a flight, Flightradar-style: "DALLAS (DFW)", or the city / place name alone. */
export function airportLabel(name: string, city?: string | null): string {
  const code = airportCode(name)
  const where = (city?.trim() || name.replace(/\s*\([A-Z]{3}\)\s*/, '').replace(/\s+(International\s+)?Airport.*$/i, '').trim() || name).toUpperCase()
  return code ? `${where} (${code})` : where
}
