// lib/server/covers.ts — cover suggestions for a trip: its days' photos from Immich (images, your own
// photos only — lib/server/photoTrips ownPhotos), Immich's smart search for scenery when it answers, and
// the ranking in lib/domain/covers.ts. The automatic cover (a trip without one) is the top suggestion.
import 'server-only'
import { immichFetch, type ImmichConfig } from '@/lib/immich'
import { cameraName, photoDay } from '@/lib/domain/photoTrips'
import { rankCovers, type CoverPhoto } from '@/lib/domain/covers'
import { addDays } from '@/lib/domain/dates'
import { homeTimeline, ownPhotos } from '@/lib/server/photoTrips'

interface Asset {
  id: string
  type?: string
  localDateTime?: string
  fileCreatedAt?: string
  isTrashed?: boolean
  isFavorite?: boolean
  width?: number | null
  height?: number | null
  exifInfo?: { latitude?: number | null; longitude?: number | null; make?: string | null; model?: string | null; exifImageWidth?: number | null; exifImageHeight?: number | null; orientation?: string | null }
}

const PAGE = 500
const SMART_QUERY = 'beautiful scenery, landmark, city skyline, landscape view'

function toPhoto(a: Asset): CoverPhoto | null {
  const time = (a.localDateTime || a.fileCreatedAt || '').slice(0, 19)
  if (!time || a.isTrashed || (a.type && a.type !== 'IMAGE')) return null
  const e = a.exifInfo ?? {}
  let w = a.width ?? e.exifImageWidth ?? undefined
  let h = a.height ?? e.exifImageHeight ?? undefined
  // EXIF orientation 5–8 = rotated a quarter turn: width and height swap
  if (w && h && e.orientation && ['5', '6', '7', '8'].includes(String(e.orientation))) [w, h] = [h, w]
  return {
    assetId: a.id,
    time,
    date: photoDay(time),
    lat: e.latitude ?? NaN,
    lng: e.longitude ?? NaN,
    camera: cameraName(e.make, e.model),
    favorite: !!a.isFavorite,
    width: w ?? undefined,
    height: h ?? undefined,
  }
}

/** The trip's photos (images, a day wider each side for local time), at most a few thousand. */
async function tripPhotos(cfg: ImmichConfig, from: string, to: string): Promise<CoverPhoto[]> {
  const out: CoverPhoto[] = []
  let page: number | null = 1
  for (let i = 0; i < 10 && page; i++) {
    const res = await immichFetch(cfg, '/search/metadata', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ takenAfter: `${addDays(from, -1)}T00:00:00.000Z`, takenBefore: `${addDays(to, 2)}T00:00:00.000Z`, type: 'IMAGE', withExif: true, size: PAGE, page }),
    })
    const data = (await res.json()) as { assets?: { items?: Asset[]; nextPage?: string | null } }
    for (const a of data.assets?.items ?? []) {
      const p = toPhoto(a)
      if (p && p.date >= from && p.date <= to) out.push(p)
    }
    page = data.assets?.nextPage ? Number(data.assets.nextPage) : null
  }
  return out
}

/** Immich's smart search (its own machine learning) for scenery in those dates: asset id → rank. Empty if it can't. */
async function smartRanks(cfg: ImmichConfig, from: string, to: string): Promise<Map<string, number>> {
  try {
    const res = await immichFetch(cfg, '/search/smart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: SMART_QUERY, takenAfter: `${addDays(from, -1)}T00:00:00.000Z`, takenBefore: `${addDays(to, 2)}T00:00:00.000Z`, type: 'IMAGE', size: 100 }),
    })
    const data = (await res.json()) as { assets?: { items?: { id: string }[] } }
    return new Map((data.assets?.items ?? []).map((a, i) => [a.id, i]))
  } catch {
    return new Map() // smart search off, not allowed for the key, or slow — rank without it
  }
}

export interface CoverChoices {
  suggestions: { assetId: string; date: string; favorite: boolean }[]
  /** all your photos from the trip's days, in time order (for "See all photos") */
  all: { assetId: string; date: string }[]
}

export async function coverChoices(cfg: ImmichConfig, from: string, to: string, n = 6): Promise<CoverChoices> {
  const [photos, smart, home] = await Promise.all([tripPhotos(cfg, from, to), smartRanks(cfg, from, to), homeTimeline().then((h) => h?.(from) ?? null)])
  const own = (await ownPhotos(cfg, photos, from, to)).points as CoverPhoto[]
  for (const p of own) {
    const r = smart.get(p.assetId)
    if (r != null) p.smartRank = r
  }
  const top = rankCovers(own, home?.coords ?? null, n)
  return {
    suggestions: top.map((p) => ({ assetId: p.assetId, date: p.date, favorite: !!p.favorite })),
    all: [...own].sort((a, b) => a.time.localeCompare(b.time)).slice(0, 300).map((p) => ({ assetId: p.assetId, date: p.date })),
  }
}
