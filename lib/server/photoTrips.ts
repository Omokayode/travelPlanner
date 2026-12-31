// lib/server/photoTrips.ts — photo locations from Immich for a date range (never the whole library),
// and the home city's position. Photo locations stay on the server; the browser only gets the
// suggestions built from them (lib/domain/photoTrips.ts).
import 'server-only'
import prisma from '@/lib/db'
import { immichFetch, type ImmichConfig } from '@/lib/immich'
import { searchPlaces } from '@/lib/osm'
import { addDays, cameraName, monthCameraPhotos, photoDay, type PhotoPoint } from '@/lib/domain/photoTrips'
import { currentHome, homeLine, homesFrom, type HomeAt, type HomeEntry } from '@/lib/domain/homes'
import { majorCity } from '@/lib/domain/majorPlaces'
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

/** Every home (Settings → Where you've lived), oldest first, with positions (missing ones looked up through the cached place search). */
export async function savedHomes(): Promise<HomeEntry[]> {
  const s = await prisma.appSettings.findUnique({ where: { id: 'singleton' }, select: { homeCity: true, homes: true } })
  const homes = homesFrom(s?.homes, s?.homeCity)
  const placed = await Promise.all(
    homes.map(async (h) => {
      if (h.coords) return h
      try {
        const [r] = await searchPlaces(h.label, 1)
        return { ...h, coords: r?.coords ?? null }
      } catch {
        return h
      }
    }),
  )
  // the country decides how far counts as a trip (lib/domain/homes isCompactCountry)
  return placed.map((h) => (h.coords && !h.country ? { ...h, country: majorCity(h.coords, 40)?.country ?? null } : h))
}

/** The home on each date, for the photo engine; null when no home is set. */
export async function homeTimeline(): Promise<HomeAt | null> {
  return homeLine(await savedHomes())
}

/** Position of the current home; null when not set. */
export async function homePosition(): Promise<{ label: string; coords: Coordinates } | null> {
  const h = currentHome(await savedHomes())
  return h?.coords ? { label: h.label, coords: h.coords } : null
}

/** The album whose photos are yours (Settings → Immich Photos); iOS keeps it to photos your own devices took. */
export const DEFAULT_PHOTO_ALBUM = 'Captured by Me'

/** Album name from Settings: unset → "Captured by Me"; empty → no album (phone rule only). */
export async function photoAlbumName(): Promise<string | null> {
  const s = await prisma.appSettings.findUnique({ where: { id: 'singleton' }, select: { photoAlbum: true } }).catch(() => null)
  const v = s?.photoAlbum
  return v == null ? DEFAULT_PHOTO_ALBUM : v.trim() || null
}

interface AlbumRow {
  id: string
  albumName: string
  startDate?: string | null
}

/** Every album with that name (Immich's phone sync can make several copies) and the earliest photo in them. */
async function findAlbum(cfg: ImmichConfig, name: string): Promise<{ ids: string[]; from: string | null } | null> {
  const res = await immichFetch(cfg, '/albums')
  const rows = ((await res.json()) as AlbumRow[]).filter((a) => a.albumName?.trim().toLowerCase() === name.trim().toLowerCase())
  if (!rows.length) return null
  const starts = rows.map((a) => a.startDate?.slice(0, 10)).filter((d): d is string => !!d).sort()
  return { ids: rows.map((a) => a.id), from: starts[0] ?? null }
}

/** Ids of the album's photos taken from `from` to `to` (a day wider each side, like photoPoints). */
async function albumAssetIds(cfg: ImmichConfig, albumIds: string[], from: string, to: string): Promise<Set<string>> {
  const out = new Set<string>()
  for (const albumId of albumIds) {
    let page: number | null = 1
    for (let i = 0; i < MAX_PAGES && page; i++) {
      const res = await immichFetch(cfg, '/search/metadata', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ albumIds: [albumId], takenAfter: `${addDays(from, -1)}T00:00:00.000Z`, takenBefore: `${addDays(to, 2)}T00:00:00.000Z`, size: PAGE_SIZE, page }),
      })
      const data = (await res.json()) as { assets?: { items?: { id: string }[]; nextPage?: string | null } }
      for (const a of data.assets?.items ?? []) out.add(a.id)
      page = data.assets?.nextPage ? Number(data.assets.nextPage) : null
    }
  }
  return out
}

/** Which photos counted, for the scan dialog. */
export interface PhotoSource {
  /** the album used, or null */
  album: string | null
  /** first day the album has photos; before it the phone rule was used */
  albumFrom: string | null
  /** the album set in Settings but not found in Immich */
  missingAlbum?: string
  /** some photos in the range are from before the album (or there's no album): phone rule used */
  phoneRule: boolean
}

/**
 * Keep only your own photos from `points` (taken from `from` to `to`): photos in your album
 * ("Captured by Me" unless Settings says otherwise); for days before the album begins, or without
 * an album, the camera that took the most photos each month (monthCameraPhotos).
 */
export async function ownPhotos(cfg: ImmichConfig, points: PhotoPoint[], from: string, to: string): Promise<{ points: PhotoPoint[]; source: PhotoSource }> {
  const name = await photoAlbumName()
  const album = name ? await findAlbum(cfg, name) : null
  if (!album) {
    return { points: monthCameraPhotos(points), source: { album: null, albumFrom: null, phoneRule: true, ...(name ? { missingAlbum: name } : {}) } }
  }
  const inAlbumTime = (d: string) => !!album.from && d >= album.from
  const ids = points.some((p) => inAlbumTime(p.date)) ? await albumAssetIds(cfg, album.ids, from, to) : new Set<string>()
  const before = points.filter((p) => !inAlbumTime(p.date))
  return {
    points: [...points.filter((p) => inAlbumTime(p.date) && ids.has(p.assetId)), ...monthCameraPhotos(before)],
    source: { album: name, albumFrom: album.from, phoneRule: before.length > 0 },
  }
}
