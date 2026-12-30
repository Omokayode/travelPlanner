// lib/server/photoTrips.ts — photo locations from Immich for a date range (never the whole library),
// and the home city's position. Photo locations stay on the server; the browser only gets the
// suggestions built from them (lib/domain/photoTrips.ts).
import 'server-only'
import prisma from '@/lib/db'
import { immichFetch, type ImmichConfig } from '@/lib/immich'
import { searchPlaces } from '@/lib/osm'
import { addDays, type PhotoPoint } from '@/lib/domain/photoTrips'
import type { Coordinates } from '@/lib/types'

const PAGE_SIZE = 1000
const MAX_PAGES = 60 // 60,000 photos per scan at most

interface SearchAsset {
  id: string
  localDateTime?: string
  fileCreatedAt?: string
  isTrashed?: boolean
  exifInfo?: { latitude?: number | null; longitude?: number | null; city?: string | null; state?: string | null; country?: string | null }
}

/**
 * Photos (images and videos) taken from `from` to `to` (local dates, inclusive) that have GPS.
 * Searches a day wider on each side (UTC vs local time) and keeps the local dates in range.
 */
export async function photoPoints(cfg: ImmichConfig, from: string, to: string, onPage?: (photos: number) => void): Promise<PhotoPoint[]> {
  const out: PhotoPoint[] = []
  let page: number | null = 1
  for (let i = 0; i < MAX_PAGES && page; i++) {
    const res = await immichFetch(cfg, '/search/metadata', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        takenAfter: `${addDays(from, -1)}T00:00:00.000Z`,
        takenBefore: `${addDays(to, 2)}T00:00:00.000Z`,
        withExif: true,
        order: 'asc',
        size: PAGE_SIZE,
        page,
      }),
    })
    const data = (await res.json()) as { assets?: { items?: SearchAsset[]; nextPage?: string | null } }
    for (const a of data.assets?.items ?? []) {
      const lat = a.exifInfo?.latitude
      const lng = a.exifInfo?.longitude
      const time = (a.localDateTime || a.fileCreatedAt || '').slice(0, 19)
      const date = time.slice(0, 10)
      if (a.isTrashed || lat == null || lng == null || !date || date < from || date > to) continue
      if (Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6) continue // 0,0 = no real fix
      out.push({
        assetId: a.id,
        date,
        time,
        lat,
        lng,
        city: a.exifInfo?.city || undefined,
        state: a.exifInfo?.state || undefined,
        country: a.exifInfo?.country || undefined,
      })
    }
    onPage?.(out.length)
    const next = data.assets?.nextPage
    page = next ? Number(next) : null
  }
  return out
}

/** Position of the home city (Settings), looked up through the cached place search; null when not set. */
export async function homePosition(): Promise<{ label: string; coords: Coordinates } | null> {
  const s = await prisma.appSettings.findUnique({ where: { id: 'singleton' }, select: { homeCity: true } })
  const label = s?.homeCity?.trim()
  if (!label) return null
  try {
    const [r] = await searchPlaces(label, 1)
    return r ? { label, coords: r.coords } : null
  } catch {
    return null
  }
}
