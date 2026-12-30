// lib/server/photoTrips.ts — photo locations from Immich for a date range (never the whole library),
// and the home city's position. Photo locations stay on the server; the browser only gets the
// suggestions built from them (lib/domain/photoTrips.ts).
import 'server-only'
import prisma from '@/lib/db'
import { immichFetch, type ImmichConfig } from '@/lib/immich'
import { searchPlaces } from '@/lib/osm'
import { addDays, cameraCounts, cameraName, onlyCameras, photoDay, pickCameras, type CameraCount, type PhotoPoint } from '@/lib/domain/photoTrips'
import type { Coordinates } from '@/lib/types'

const PAGE_SIZE = 1000
const MAX_PAGES = 60 // 60,000 photos per scan at most

interface SearchAsset {
  id: string
  localDateTime?: string
  fileCreatedAt?: string
  isTrashed?: boolean
  exifInfo?: { latitude?: number | null; longitude?: number | null; city?: string | null; state?: string | null; country?: string | null; make?: string | null; model?: string | null }
}

/**
 * Photos (images and videos) with GPS whose trip day (photoDay: local date, before 4 am = the day
 * before) is from `from` to `to`, inclusive. Searches a day wider on each side (UTC vs local time).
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
      const date = time ? photoDay(time) : ''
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
        camera: cameraName(a.exifInfo?.make, a.exifInfo?.model),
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

/** Cameras you picked before (Settings, remembered from photo scans). */
export async function savedCameras(): Promise<string[]> {
  const s = await prisma.appSettings.findUnique({ where: { id: 'singleton' }, select: { photoCameras: true } }).catch(() => null)
  return Array.isArray(s?.photoCameras) ? (s!.photoCameras as unknown[]).filter((c): c is string => typeof c === 'string') : []
}

/**
 * Keep only photos from your cameras: `chosen` when given (and remembered for next time — cameras
 * in these photos you didn't tick are forgotten, others kept), else the remembered ones plus the
 * camera(s) that took most of these photos.
 */
export async function ownPhotos(points: PhotoPoint[], chosen?: string[] | null): Promise<{ points: PhotoPoint[]; cameras: (CameraCount & { mine: boolean })[] }> {
  const counts = cameraCounts(points)
  const remembered = await savedCameras()
  let mine: string[]
  if (chosen) {
    mine = chosen.filter((c) => counts.some((x) => x.camera === c))
    const present = new Set(counts.map((c) => c.camera))
    const next = Array.from(new Set([...remembered.filter((c) => !present.has(c)), ...mine])).slice(0, 50)
    await prisma.appSettings.upsert({ where: { id: 'singleton' }, create: { id: 'singleton', photoCameras: next }, update: { photoCameras: next } })
  } else {
    mine = pickCameras(counts, remembered)
  }
  const set = new Set(mine)
  return { points: onlyCameras(points, mine), cameras: counts.map((c) => ({ ...c, mine: set.has(c.camera) })) }
}
