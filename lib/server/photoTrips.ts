// lib/server/photoTrips.ts — photo locations from Immich for a date range (never the whole library),
// and the home city's position. Photo locations stay on the server; the browser only gets the
// suggestions built from them (lib/domain/photoTrips.ts).
import 'server-only'
import prisma from '@/lib/db'
import { immichFetch, type ImmichConfig } from '@/lib/immich'
import { searchPlaces } from '@/lib/osm'
import { addDays, cameraName, monthCameraPhotos, photoDay, type PhotoPoint } from '@/lib/domain/photoTrips'
import {
  albumCompleteFrom,
  albumsNeeded,
  defaultRules,
  DEFAULT_PHOTO_ALBUM,
  normalizeRules,
  rulesText,
  splitByRules,
  type OwnablePhoto,
  type PhotoRule,
} from '@/lib/domain/photoRules'
import { currentHome, homeLine, homesFrom, NEW_HOME_LABEL, type HomeAt, type HomeEntry } from '@/lib/domain/homes'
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

const OLDEST_YEAR = 1990

/** Year of the oldest photo in the library (Immich search, oldest first, one result). */
export async function oldestPhotoYear(cfg: ImmichConfig): Promise<number> {
  const res = await immichFetch(cfg, '/search/metadata', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ order: 'asc', size: 1, page: 1, withExif: false }),
  })
  const data = (await res.json()) as { assets?: { items?: { localDateTime?: string; fileCreatedAt?: string }[] } }
  const first = data.assets?.items?.[0]
  const y = Number((first?.localDateTime || first?.fileCreatedAt || '').slice(0, 4))
  return Number.isFinite(y) && y >= OLDEST_YEAR ? y : OLDEST_YEAR
}

/** Every home (Settings → Where you've lived), oldest first, with positions (missing ones looked up through the cached place search). */
export async function savedHomes(): Promise<HomeEntry[]> {
  const s = await prisma.appSettings.findUnique({ where: { id: 'singleton' }, select: { homeCity: true, homes: true } })
  const homes = homesFrom(s?.homes, s?.homeCity)
  const placed = await Promise.all(
    homes.map(async (h) => {
      if (h.coords || h.label === NEW_HOME_LABEL) return h // an unfilled line stays without a position (unused)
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

/** Album name from the older single setting: unset → "Captured by Me"; empty → no album. */
function legacyAlbumName(saved: string | null | undefined): string | null {
  return saved == null ? DEFAULT_PHOTO_ALBUM : saved.trim() || null
}

interface AlbumRow {
  id: string
  albumName: string
}

/** Every album by lower-case name → ids (Immich's phone sync can make several albums with one name). */
async function albumIndex(cfg: ImmichConfig): Promise<Map<string, string[]>> {
  const res = await immichFetch(cfg, '/albums')
  const out = new Map<string, string[]>()
  for (const a of (await res.json()) as AlbumRow[]) {
    const k = a.albumName?.trim().toLowerCase()
    if (k) out.set(k, [...(out.get(k) ?? []), a.id])
  }
  return out
}

interface DatedAsset {
  id: string
  localDateTime?: string
  fileCreatedAt?: string
}

/** Photos in the albums (all of them, or only those taken from `from` to `to`, a day wider each side). */
async function albumAssets(cfg: ImmichConfig, albumIds: string[], from?: string, to?: string): Promise<DatedAsset[]> {
  const out: DatedAsset[] = []
  for (const albumId of albumIds) {
    let page: number | null = 1
    for (let i = 0; i < MAX_PAGES && page; i++) {
      const res = await immichFetch(cfg, '/search/metadata', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          albumIds: [albumId],
          ...(from && to ? { takenAfter: `${addDays(from, -1)}T00:00:00.000Z`, takenBefore: `${addDays(to, 2)}T00:00:00.000Z` } : {}),
          size: PAGE_SIZE,
          page,
        }),
      })
      const data = (await res.json()) as { assets?: { items?: DatedAsset[]; nextPage?: string | null } }
      out.push(...(data.assets?.items ?? []))
      page = data.assets?.nextPage ? Number(data.assets.nextPage) : null
    }
  }
  return out
}

const START_CACHE_MS = 60 * 60 * 1000
const startCache = new Map<string, { from: string | null; at: number }>()

/** The day the album really begins (albumCompleteFrom over all its photos); cached for an hour. */
async function albumStart(cfg: ImmichConfig, albumIds: string[]): Promise<string | null> {
  const k = [...albumIds].sort().join(',')
  const hit = startCache.get(k)
  if (hit && Date.now() - hit.at < START_CACHE_MS) return hit.from
  const dates = (await albumAssets(cfg, albumIds)).map((a) => (a.localDateTime || a.fileCreatedAt || '').slice(0, 10))
  const from = albumCompleteFrom(dates)
  startCache.set(k, { from, at: Date.now() })
  return from
}

/** Which photos are yours, as used now. */
export interface YourPhotoRules {
  rules: PhotoRule[]
  /** true = the default (nothing saved in Settings) */
  auto: boolean
  /** albums named in the rules that Immich doesn't have */
  missingAlbums: string[]
}

/** The saved rules (Settings → Your photos), or the default: the album from the day it really begins. */
export async function yourPhotoRules(cfg: ImmichConfig, index?: Map<string, string[]>): Promise<YourPhotoRules> {
  const s = await prisma.appSettings.findUnique({ where: { id: 'singleton' }, select: { photoAlbum: true, photoRules: true } }).catch(() => null)
  const saved = normalizeRules(s?.photoRules)
  const albums = index ?? (await albumIndex(cfg))
  if (saved) {
    const missing = saved.filter((r) => r.kind === 'album' && !albums.has(r.name.trim().toLowerCase())).map((r) => r.name)
    return { rules: saved, auto: false, missingAlbums: Array.from(new Set(missing)) }
  }
  const name = legacyAlbumName(s?.photoAlbum)
  if (!name) return { rules: [], auto: true, missingAlbums: [] }
  const ids = albums.get(name.trim().toLowerCase())
  if (!ids) return { rules: [], auto: true, missingAlbums: [name] }
  const from = await albumStart(cfg, ids)
  // an empty album says nothing: the phone of the month for every day
  return { rules: from ? defaultRules(name, from) : [], auto: true, missingAlbums: [] }
}

/** Which photos counted, for the scan and check dialogs. */
export interface PhotoSource {
  rules: PhotoRule[]
  auto: boolean
  missingAlbums: string[]
  /** some days had no rule: the phone of the month was used */
  phoneRule: boolean
  /** the rules in words */
  text: string
}

/**
 * Keep only your own photos (taken from `from` to `to`): Settings → Your photos (albums and phones
 * by date; default "Captured by Me" from the day it really begins); days no rule covers use the
 * camera that took the most photos each month (monthCameraPhotos).
 */
export async function ownPhotos<T extends OwnablePhoto>(cfg: ImmichConfig, points: T[], from: string, to: string): Promise<{ points: T[]; source: PhotoSource }> {
  const index = await albumIndex(cfg)
  const { rules, auto, missingAlbums } = await yourPhotoRules(cfg, index)
  // a line naming an album Immich doesn't have is skipped: its days use the phone of the month
  const usable = rules.filter((r) => r.kind !== 'album' || index.has(r.name.trim().toLowerCase()))
  const members = new Map<string, Set<string>>()
  for (const name of albumsNeeded(usable, from, to)) members.set(name, new Set((await albumAssets(cfg, index.get(name) ?? [], from, to)).map((a) => a.id)))
  const { own, uncovered } = splitByRules(points, usable, members)
  const phoneRule = uncovered.length > 0
  return {
    points: [...own, ...monthCameraPhotos(uncovered)],
    source: { rules, auto, missingAlbums, phoneRule, text: rulesText(rules, phoneRule) },
  }
}

export interface CameraSpan {
  camera: string
  /** first and last day it took a photo */
  first: string | null
  last: string | null
}

/** Cameras in the library with the first and last day each took a photo (for Settings → Your photos). */
export async function cameraSpans(cfg: ImmichConfig, limit = 60): Promise<CameraSpan[]> {
  const res = await immichFetch(cfg, '/search/suggestions?type=camera-model')
  const models = ((await res.json()) as unknown[]).filter((m): m is string => typeof m === 'string' && !!m.trim()).slice(0, limit)
  const edge = async (model: string, order: 'asc' | 'desc') => {
    const r = await immichFetch(cfg, '/search/metadata', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, order, size: 1, page: 1, withExif: true }),
    })
    const a = ((await r.json()) as { assets?: { items?: SearchAsset[] } }).assets?.items?.[0]
    return a ? { date: (a.localDateTime || a.fileCreatedAt || '').slice(0, 10) || null, make: a.exifInfo?.make } : null
  }
  const out: CameraSpan[] = []
  const queue = [...models]
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let m = queue.shift(); m !== undefined; m = queue.shift()) {
        const [a, b] = await Promise.all([edge(m, 'asc'), edge(m, 'desc')])
        if (!a && !b) continue
        out.push({ camera: cameraName(a?.make ?? b?.make, m) ?? m, first: a?.date ?? null, last: b?.date ?? null })
      }
    }),
  )
  return out.sort((x, y) => (y.last ?? '').localeCompare(x.last ?? '') || x.camera.localeCompare(y.camera))
}
