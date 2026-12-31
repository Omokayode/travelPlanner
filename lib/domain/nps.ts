// lib/domain/nps.ts — National Park Service sites (NPS Land Resources Division boundaries, public domain;
// built by the homelab tools parks-json.py, simplified to ~400 m). kind "park" = the 63 National Parks;
// "monument" = the other sites you visit (monuments, memorials, historic sites, seashores, recreation
// areas…). A place or photo inside a site's outline — or within half a mile of it — is at that site.
import type { Coordinates } from '@/lib/types'
import data from '@/lib/data/nps.json'

export interface NpsSite {
  code: string
  name: string
  /** "TN-NC" — the states it lies in */
  state: string
  kind: 'park' | 'monument'
  lat: number
  lng: number
  /** [west, south, east, north] */
  bbox: [number, number, number, number]
  /** outer rings, [lng, lat] points */
  rings: [number, number][][]
}

export const NPS_SITES = data as NpsSite[]
export const NATIONAL_PARKS = NPS_SITES.filter((s) => s.kind === 'park')
const NEAR_MILES = 0.5

// sites bucketed by the 1° cells their box covers (a big park sits in many cells)
const cells = new Map<string, NpsSite[]>()
for (const s of NPS_SITES) {
  const [w, so, e, n] = s.bbox
  for (let r = Math.floor(so); r <= Math.floor(n); r++)
    for (let c = Math.floor(w); c <= Math.floor(e); c++) {
      const k = `${r}:${c}`
      const list = cells.get(k)
      if (list) list.push(s)
      else cells.set(k, [s])
    }
}

function inRing(x: number, y: number, ring: [number, number][]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** Distance in miles from a point to a ring's edge (flat-earth, fine at this scale). */
function milesToRing(x: number, y: number, ring: [number, number][]): number {
  const kx = 69 * Math.cos((y * Math.PI) / 180)
  let best = Infinity
  for (let i = 1; i < ring.length; i++) {
    const ax = ring[i - 1][0] * kx, ay = ring[i - 1][1] * 69
    const bx = ring[i][0] * kx, by = ring[i][1] * 69
    const px = x * kx, py = y * 69
    const dx = bx - ax, dy = by - ay
    const t = dx || dy ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))) : 0
    best = Math.min(best, Math.hypot(px - (ax + t * dx), py - (ay + t * dy)))
  }
  return best
}

/** The NPS site at `at` (inside it, or within half a mile of its edge); National Parks win over others. */
export function npsSiteAt(at: Coordinates): NpsSite | null {
  const pad = NEAR_MILES / 69
  let found: NpsSite | null = null
  for (const s of cells.get(`${Math.floor(at.lat)}:${Math.floor(at.lng)}`) ?? []) {
    const [w, so, e, n] = s.bbox
    if (at.lng < w - pad * 2 || at.lng > e + pad * 2 || at.lat < so - pad || at.lat > n + pad) continue
    const hit = s.rings.some((r) => inRing(at.lng, at.lat, r) || milesToRing(at.lng, at.lat, r) <= NEAR_MILES)
    if (hit && (!found || (s.kind === 'park' && found.kind !== 'park'))) found = s
  }
  return found
}
