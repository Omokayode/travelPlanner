// lib/server/attractions.ts — well-known places your photos were taken at (Yosemite Valley, Golden Gate
// Bridge, Johnson Space Center…), added to a photo route as attractions — places on the day that are not
// cities visited. Photos are grouped into small clusters (about half a mile; 8+ photos on one day, not at
// home or an airport); for the biggest clusters Wikipedia's geosearch (lib/wiki.ts — only the point is
// sent) lists places to visit within a mile, and the most-read one names it if it's well known: 3,000+
// readers over the last month (article length isn't a good sign — an old Broadway theatre can have a long
// article that few read). Places that no longer exist are skipped (a closed date range in the description,
// or a "demolished / dissolved" date on Wikidata — the old Civic Arena next to Pittsburgh's new one).
// National Park Service sites come first and need no lookup: 3+ photos inside one on a day (lib/domain/nps.ts).
import 'server-only'
import { wikiNearby } from '@/lib/wiki'
import { USER_AGENT } from '@/lib/config'
import { haversineMiles } from '@/lib/domain/geo'
import { nearestAirport } from '@/lib/domain/airports'
import { npsSiteAt } from '@/lib/domain/nps'
import { dropInFlight, HOME_RADIUS_MILES, scaleFor, type Home, type PhotoCity, type PhotoPoint, type PhotoRoute } from '@/lib/domain/photoTrips'

/** photos in one cluster before it's worth asking */
export const ATTRACTION_MIN_PHOTOS = 8
/** read this many times in the last 30 days (≈ 100 a day) = well known */
export const WELL_KNOWN_VIEWS = 3_000
const API = process.env.WIKIPEDIA_API || 'https://en.wikipedia.org/w/api.php'
const WIKIDATA = process.env.WIKIDATA_API || 'https://www.wikidata.org/w/api.php'
const infoCache = new Map<number, { views: number; item?: string }>()
const goneCache = new Map<string, boolean>()

/** Page views over the last 30 days and the Wikidata item of these articles. */
async function pageInfo(ids: number[]): Promise<Map<number, { views: number; item?: string }>> {
  const need = ids.filter((id) => !infoCache.has(id))
  if (need.length) {
    const q = new URLSearchParams({ action: 'query', format: 'json', prop: 'pageviews|pageprops', ppprop: 'wikibase_item', pvipdays: '30', pageids: need.slice(0, 20).join('|') })
    const res = await fetch(`${API}?${q}`, { headers: { 'User-Agent': USER_AGENT }, cache: 'no-store', signal: AbortSignal.timeout(10_000) })
    if (res.ok) {
      const data = (await res.json()) as { query?: { pages?: Record<string, { pageid: number; pageviews?: Record<string, number | null>; pageprops?: { wikibase_item?: string } }> } }
      for (const p of Object.values(data.query?.pages ?? {})) {
        infoCache.set(p.pageid, { views: Object.values(p.pageviews ?? {}).reduce<number>((s, v) => s + (v ?? 0), 0), item: p.pageprops?.wikibase_item })
      }
      if (infoCache.size > 2000) infoCache.clear()
    }
  }
  return new Map(ids.map((id) => [id, infoCache.get(id) ?? { views: 0 }]))
}

/** Wikidata says it was demolished, dissolved or closed (P576 / P3999). Unknown → not gone. */
async function isGone(item: string | undefined): Promise<boolean> {
  if (!item) return false
  if (goneCache.has(item)) return goneCache.get(item)!
  let gone = false
  try {
    for (const prop of ['P576', 'P3999']) {
      const q = new URLSearchParams({ action: 'wbgetclaims', format: 'json', entity: item, property: prop })
      const res = await fetch(`${WIKIDATA}?${q}`, { headers: { 'User-Agent': USER_AGENT }, cache: 'no-store', signal: AbortSignal.timeout(8_000) })
      const data = res.ok ? ((await res.json()) as { claims?: Record<string, unknown[]> }) : {}
      if ((data.claims?.[prop] ?? []).length) gone = true
      if (gone) break
    }
  } catch {
    // Wikidata not answering: keep it
  }
  goneCache.set(item, gone)
  return gone
}
const ALLOWED = new Set(['national_park', 'museum', 'park', 'viewpoint', 'historical', 'scenic', 'attraction'])
/** a place that no longer exists: "Arena in Pittsburgh (1961–2010)", "former …", "site of …" */
export const GONE = /1[5-9]\d\d\s*[–-]\s*(1[5-9]\d\d|20[01]\d|202[0-4])|(former|demolished|destroyed|defunct|closed|site of)/i
const CELL = 0.008 // degrees latitude ≈ 0.55 mile
/** photos inside a National Park Service site on one day that make it a visit */
export const NPS_MIN_PHOTOS = 3
/** NPS sites carry a negative id where Wikipedia places carry their page id (only used to tell places apart) */
const npsPageId = (code: string) => -Array.from(code).reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7)

interface Cluster {
  date: string
  pts: PhotoPoint[]
}

function clusters(points: PhotoPoint[], home: Home, start: string, end: string): Cluster[] {
  const by = new Map<string, Cluster>()
  for (const p of dropInFlight(points)) {
    if (p.date < start || p.date > end || p.airport) continue
    if (haversineMiles(home.coords, p) <= HOME_RADIUS_MILES * scaleFor(home) || nearestAirport(p, 2, 2)) continue
    const k = Math.cos((p.lat * Math.PI) / 180) || 1
    const key = `${p.date}|${Math.round(p.lat / CELL)}|${Math.round((p.lng * k) / CELL)}`
    const c = by.get(key) ?? { date: p.date, pts: [] }
    c.pts.push(p)
    by.set(key, c)
  }
  return Array.from(by.values()).filter((c) => c.pts.length >= ATTRACTION_MIN_PHOTOS).sort((a, b) => b.pts.length - a.pts.length)
}

/**
 * The route with well-known places added to their days, in photo order (at most `maxLookups`
 * Wikipedia lookups; a lookup that fails is skipped). The same place twice on a day is one.
 */
export async function addAttractions(route: PhotoRoute, points: PhotoPoint[], home: Home, maxLookups = 8): Promise<PhotoRoute> {
  const found: { date: string; city: PhotoCity }[] = []
  // National Park Service sites first (no lookup needed): a few photos inside one on a day
  const npsDay = new Map<string, { site: NonNullable<ReturnType<typeof npsSiteAt>>; date: string; pts: PhotoPoint[] }>()
  for (const p of dropInFlight(points)) {
    if (p.date < route.start || p.date > route.end || p.airport) continue
    if (haversineMiles(home.coords, p) <= HOME_RADIUS_MILES * scaleFor(home)) continue
    const site = npsSiteAt(p)
    if (!site) continue
    const k = `${p.date}|${site.code}`
    const e = npsDay.get(k) ?? { site, date: p.date, pts: [] }
    e.pts.push(p)
    npsDay.set(k, e)
  }
  for (const { site, date, pts } of Array.from(npsDay.values())) {
    if (pts.length < NPS_MIN_PHOTOS) continue
    const times = pts.map((p) => p.time).sort()
    found.push({
      date,
      city: {
        city: site.name,
        label: site.name,
        lat: site.lat,
        lng: site.lng,
        photos: pts.length,
        sampleAssetId: pts[Math.floor(pts.length / 2)].assetId,
        first: times[0],
        last: times[times.length - 1],
        attraction: { name: site.name, category: site.kind === 'park' ? 'national_park' : 'historical', pageId: npsPageId(site.code) },
      },
    })
  }
  for (const c of clusters(points, home, route.start, route.end).slice(0, maxLookups)) {
    const at = { lat: c.pts.reduce((s, p) => s + p.lat, 0) / c.pts.length, lng: c.pts.reduce((s, p) => s + p.lng, 0) / c.pts.length }
    // inside an NPS site already added that day → that's the place
    const site = npsSiteAt(at)
    if (site && found.some((f) => f.date === c.date && f.city.attraction?.pageId === npsPageId(site.code))) continue
    let places: Awaited<ReturnType<typeof wikiNearby>> = []
    try {
      places = await wikiNearby(at, 1500, [], { campus: true })
    } catch {
      continue
    }
    const candidates = places.filter((w) => ALLOWED.has(w.category) && haversineMiles(at, w.coords) <= 1 && !GONE.test(`${w.name} ${w.description}`)).slice(0, 20)
    if (!candidates.length) continue
    let info: Map<number, { views: number; item?: string }>
    try {
      info = await pageInfo(candidates.map((w) => w.pageId))
    } catch {
      continue
    }
    const ranked = candidates
      .map((w) => ({ w, ...(info.get(w.pageId) ?? { views: 0 }) }))
      .filter((x) => x.views >= WELL_KNOWN_VIEWS)
      .sort((a, b) => b.views - a.views)
    let best: (typeof ranked)[number]['w'] | undefined
    for (const r of ranked.slice(0, 3)) {
      if (await isGone(r.item)) continue
      best = r.w
      break
    }
    if (!best) continue
    const times = c.pts.map((p) => p.time).sort()
    const same = found.find((f) => f.date === c.date && f.city.attraction?.pageId === best.pageId)
    if (same) {
      same.city.photos += c.pts.length
      if (times[0] < (same.city.first ?? times[0])) same.city.first = times[0]
      continue
    }
    found.push({
      date: c.date,
      city: {
        city: best.name,
        label: best.name,
        lat: best.coords.lat,
        lng: best.coords.lng,
        photos: c.pts.length,
        sampleAssetId: c.pts[Math.floor(c.pts.length / 2)].assetId,
        first: times[0],
        last: times[times.length - 1],
        attraction: { name: best.name, category: best.category, pageId: best.pageId },
      },
    })
  }
  if (!found.length) return route
  const days = route.days.map((d) => {
    const add = found.filter((f) => f.date === d.date).map((f) => f.city)
    if (!add.length) return d
    const cities = [...d.cities]
    for (const a of add.sort((x, y) => (x.first ?? '').localeCompare(y.first ?? ''))) {
      // after the last place you reached before it (by first photo); else before the first place with
      // photos (a start/home without photos stays first)
      let i = -1
      cities.forEach((c, j) => {
        if (c.first && a.first && c.first <= a.first) i = j
      })
      if (i < 0) {
        const firstWithPhotos = cities.findIndex((c) => !!c.first)
        cities.splice(firstWithPhotos < 0 ? cities.length : firstWithPhotos, 0, a)
      } else cities.splice(i + 1, 0, a)
    }
    return { ...d, cities }
  })
  return { ...route, days }
}
