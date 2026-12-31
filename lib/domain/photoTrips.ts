// lib/domain/photoTrips.ts — turning photo locations (Immich EXIF: date, GPS, the city Immich found)
// into trip suggestions. Pure functions; the Immich calls live in lib/server/photoTrips.ts.
//
// - photoDay:    the trip day of a photo (before 4 am counts as the night before).
// - whose photos: Settings → Your photos (lib/domain/photoRules: albums and phones by date); days no
//                rule covers use monthCameraPhotos: the camera that took the most photos each month
//                (the month before/after too, for a phone change). No camera → never.
// - citiesOfDay: the cities in one day's photos, in the order you reached them.
// - dropInFlight: photos taken on a plane (> 150 mph to or from the next photo) are left out.
// - findRuns:    stretches of days with photos far from home (default 200 miles) or nights spent
//                away (last photo of a day and first of the next > 50 miles from home), a quiet day
//                in between allowed, that don't overlap a trip you already have; each with where it
//                started (last photo in the 2 days before, else home) and ended (next photo after,
//                else home); a place near home (an airport) gets home before / after it.
// - suggestForTrip: cities in an existing trip's photos that its days don't have yet.
import type { Coordinates } from '@/lib/types'
import { haversineMiles } from './geo'
import { airportPlaceName, nearestAirport, type Airport } from './airports'
import { majorCity } from './majorPlaces'

export interface PhotoPoint {
  assetId: string
  /** local date the photo was taken, YYYY-MM-DD */
  date: string
  /** local date-time, ISO without zone (sorts in time order) */
  time: string
  lat: number
  lng: number
  city?: string
  state?: string
  country?: string
  /** "Apple iPhone Air" from the photo's EXIF make/model; none for screenshots, downloads, most chat images */
  camera?: string
  /** taken at this airport (atAirports) — grouped as the airport, not the town around it */
  airport?: { iata: string; name: string }
}

/** Within this distance of an airport, a photo was taken at the airport. */
export const AT_AIRPORT_PHOTO_MILES = 2

/** Photos taken at an airport become that airport ("Dallas-Fort Worth (DFW)"), so they don't blend into the city. */
export function atAirports(points: PhotoPoint[]): PhotoPoint[] {
  return points.map((p) => {
    const a = nearestAirport(p, AT_AIRPORT_PHOTO_MILES, 2)
    return a ? { ...p, city: airportPlaceName(a.airport), state: a.airport.state, airport: { iata: a.airport.iata, name: a.airport.name } } : p
  })
}

/** Photos before this hour count as the day before (a 00:30 arrival belongs to the travel day). */
export const NIGHT_ENDS_HOUR = 4

/** Trip day of a photo from its local time "YYYY-MM-DDTHH:mm:ss". */
export function photoDay(time: string): string {
  const date = time.slice(0, 10)
  const hour = Number(time.slice(11, 13))
  return Number.isFinite(hour) && hour < NIGHT_ENDS_HOUR ? addDays(date, -1) : date
}

/** Camera name from EXIF make + model ("Apple" + "iPhone Air" → "Apple iPhone Air"); undefined without a model. */
export function cameraName(make?: string | null, model?: string | null): string | undefined {
  const mo = model?.trim()
  if (!mo) return undefined
  const mk = make?.trim()
  return mk && !mo.toLowerCase().startsWith(mk.toLowerCase()) ? `${mk} ${mo}` : mo
}

export interface CameraCount {
  camera: string
  photos: number
}

/** Cameras in the photos, most photos first (photos without a camera are not counted). */
export function cameraCounts(points: { camera?: string }[]): CameraCount[] {
  const n = new Map<string, number>()
  for (const p of points) if (p.camera) n.set(p.camera, (n.get(p.camera) ?? 0) + 1)
  return Array.from(n.entries())
    .map(([camera, photos]) => ({ camera, photos }))
    .sort((a, b) => b.photos - a.photos || a.camera.localeCompare(b.camera))
}

const monthOf = (date: string) => date.slice(0, 7)
const shiftMonth = (ym: string, n: number) => {
  const d = new Date(`${ym}-01T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + n)
  return d.toISOString().slice(0, 7)
}

/**
 * Your phone's photos when there's no album to go by: in each month, the camera that took the most
 * photos is yours; a photo counts when its camera is yours that month, the month before or the
 * month after (the month you change phones has both). Photos without a camera never count. Photos
 * others share with you rarely outnumber your own over a month.
 */
export function monthCameraPhotos<T extends { date: string; camera?: string }>(points: T[]): T[] {
  const byMonth = new Map<string, T[]>()
  for (const p of points) if (p.camera) byMonth.set(monthOf(p.date), [...(byMonth.get(monthOf(p.date)) ?? []), p])
  const top = new Map<string, string>()
  byMonth.forEach((pts, m) => top.set(m, cameraCounts(pts)[0].camera))
  return points.filter((p) => {
    if (!p.camera) return false
    const m = monthOf(p.date)
    return [shiftMonth(m, -1), m, shiftMonth(m, 1)].some((x) => top.get(x) === p.camera)
  })
}

/** Faster than this between two photos (and more than a few miles apart) = taken on a plane. */
export const FLIGHT_MPH = 150

/**
 * Photos taken in the air (from a plane window, or a stale GPS fix during a flight). Photos are
 * grouped into stops (one after another within 5 miles); a stop reached faster than FLIGHT_MPH and
 * left faster than FLIGHT_MPH is in the air and dropped. Taking off (fast only when leaving) and
 * landing (fast only when arriving) stay.
 */
export function dropInFlight(points: PhotoPoint[]): PhotoPoint[] {
  const sorted = [...points].sort((a, b) => a.time.localeCompare(b.time))
  const stops: PhotoPoint[][] = []
  for (const p of sorted) {
    const cur = stops[stops.length - 1]
    if (cur && haversineMiles(cur[0], p) <= 5) cur.push(p)
    else stops.push([p])
  }
  const fast = (a: PhotoPoint, b: PhotoPoint) => {
    const miles = haversineMiles(a, b)
    const hours = Math.max((Date.parse(`${b.time}Z`) - Date.parse(`${a.time}Z`)) / 3_600_000, 1 / 60)
    return miles > 5 && miles / hours > FLIGHT_MPH
  }
  return stops
    .filter((st, i) => {
      const before = stops[i - 1]
      const after = stops[i + 1]
      const inFast = before ? fast(before[before.length - 1], st[0]) : false
      const outFast = after ? fast(st[st.length - 1], after[0]) : false
      return !(inFast && outFast)
    })
    .flat()
}

/** Only photos taken with these cameras (photos without a camera never count). */
export const onlyCameras = (points: PhotoPoint[], cameras: string[]): PhotoPoint[] => {
  const set = new Set(cameras)
  return points.filter((p) => p.camera && set.has(p.camera))
}

export interface PhotoCity {
  city: string
  state?: string
  country?: string
  /** "City, State" as lib/domain/cities.ts cityLabel writes it */
  label: string
  lat: number
  lng: number
  photos: number
  sampleAssetId: string
  /** a place on the way to or from home (an airport): not counted as a city visited when flown from/to */
  transit?: boolean
  /** the airport a flight leaves from / lands at (snapAirports): an airport place, not a city visited */
  airport?: { iata: string; name: string }
  /** local time of the first and last photo there (citiesOfDay) */
  first?: string
  last?: string
  /** a well-known place (lib/server/attractions): a place on the day, not a city visited */
  attraction?: { name: string; category: string; pageId: number }
  /** a real city (toMajorCities): its position is the city centre, so a nearby airport never replaces it */
  major?: boolean
  /** where the photos themselves were (before naming the place after the city around it) */
  photoAt?: { lat: number; lng: number }
}

/**
 * The day's photo places as real cities (lib/domain/majorPlaces majorCity): neighbourhoods and suburbs
 * become the city around them, places with no listed city nearby (US 25,000+, elsewhere 15,000+) are dropped. Airports and
 * attractions stay as they are. One entry per city, where you first were, photos added up.
 */
export function toMajorCities(cities: PhotoCity[], keep?: ReadonlySet<string>): PhotoCity[] {
  const out: PhotoCity[] = []
  for (const c of cities) {
    if (c.airport || c.attraction || keep?.has(c.label.toLowerCase())) {
      // a town you stayed in (stayTowns) keeps its own name
      if (!out.some((x) => x.label === c.label)) out.push(c)
      else out.find((x) => x.label === c.label)!.photos += c.photos
      continue
    }
    const m = majorCity(c)
    if (!m) continue
    const label = cityLabelOf(m.name, m.state)
    const have = out.find((x) => !x.airport && !x.attraction && x.label === label)
    if (have) {
      have.photos += c.photos
      if (c.first && (!have.first || c.first < have.first)) have.first = c.first
      if (c.last && (!have.last || c.last > have.last)) have.last = c.last
    } else {
      out.push({ city: m.name, state: m.state, country: m.country, label, lat: m.lat, lng: m.lng, photos: c.photos, sampleAssetId: c.sampleAssetId, first: c.first, last: c.last, major: true, photoAt: { lat: c.lat, lng: c.lng } })
    }
  }
  return out
}

/** A town with photos on this many days of a trip is where you stayed (stayTowns). */
export const STAY_DAYS = 3
/** …and keeps its own name when the city it would be named after is farther than this (miles). */
export const STAY_OWN_NAME_MILES = 5

/**
 * Towns you stayed in (photos on STAY_DAYS days or more) that toMajorCities would rename after a
 * bigger city more than STAY_OWN_NAME_MILES away — a camp, a small town — as lower-case labels.
 * Only used where towns are small (homes outside the large countries).
 */
export function stayTowns(dayCities: PhotoCity[][]): Set<string> {
  const days = new Map<string, { n: number; c: PhotoCity }>()
  for (const cities of dayCities) for (const c of cities) {
    if (c.airport || c.attraction) continue
    const k = c.label.toLowerCase()
    days.set(k, { n: (days.get(k)?.n ?? 0) + 1, c })
  }
  const out = new Set<string>()
  days.forEach(({ n, c }, k) => {
    if (n < STAY_DAYS) return
    const m = majorCity(c)
    if (m && haversineMiles(m, c) > STAY_OWN_NAME_MILES && m.name.toLowerCase() !== c.city.toLowerCase()) out.add(k)
  })
  return out
}

export interface PhotoRunDay {
  date: string
  cities: PhotoCity[]
}

/** Where a trip started or ended. */
export interface RunEnd {
  city: string
  state?: string
  country?: string
  label: string
  lat: number
  lng: number
  /** it's the home city (Settings) */
  home: boolean
  /** no photo told us — home assumed */
  assumed: boolean
  /** a place near home (an airport, a stop on the way): home comes before it (start) / after it (end) */
  viaHome: boolean
  /** the photo it was worked out from (local time, its city) */
  photoTime?: string
  photoCity?: string
  /** that photo was taken at this airport */
  airport?: { iata: string; name: string }
}

export interface PhotoRun {
  start: string
  end: string
  from: RunEnd
  to: RunEnd
  /** every date from start to end (a quiet day has no cities) */
  days: PhotoRunDay[]
  photos: number
  sampleAssetId: string
  name: string
  /** farthest distance from home in the run, miles */
  maxMiles: number
}

export const cityLabelOf = (city: string, state?: string) => (state?.trim() ? `${city.trim()}, ${state.trim()}` : city.trim())

/** Cities in one day's photos, ordered by the first photo there; position = average of its photos. */
export function citiesOfDay(points: PhotoPoint[]): PhotoCity[] {
  const by = new Map<string, { first: string; pts: PhotoPoint[] }>()
  for (const p of [...points].sort((a, b) => a.time.localeCompare(b.time))) {
    if (!p.city?.trim()) continue
    const key = cityLabelOf(p.city, p.state).toLowerCase()
    const e = by.get(key) ?? { first: p.time, pts: [] }
    e.pts.push(p)
    by.set(key, e)
  }
  return Array.from(by.values())
    .sort((a, b) => a.first.localeCompare(b.first))
    .map(({ pts }) => {
      const p0 = pts[0]
      return {
        city: p0.city!.trim(),
        state: p0.state?.trim() || undefined,
        country: p0.country?.trim() || undefined,
        label: cityLabelOf(p0.city!, p0.state),
        lat: pts.reduce((s: number, p: PhotoPoint) => s + p.lat, 0) / pts.length,
        lng: pts.reduce((s: number, p: PhotoPoint) => s + p.lng, 0) / pts.length,
        photos: pts.length,
        sampleAssetId: pts[Math.floor(pts.length / 2)].assetId,
        first: pts[0].time,
        last: pts[pts.length - 1].time,
        ...(p0.airport ? { airport: p0.airport } : {}),
      }
    })
}

const dayMs = 86_400_000
const toTime = (d: string) => Date.parse(`${d}T00:00:00Z`)
export const addDays = (d: string, n: number) => new Date(toTime(d) + n * dayMs).toISOString().slice(0, 10)
const daysBetween = (a: string, b: string) => Math.round((toTime(b) - toTime(a)) / dayMs)

export interface RunOptions {
  /** photos closer to home than this are ignored (miles) */
  minMiles?: number
  /** days without far-away photos allowed inside one trip */
  maxGapDays?: number
}

/** Photos closer to home than this mean "at home" when working out where a trip started/ended. */
export const HOME_RADIUS_MILES = 50
/** How far before/after a trip to look for the photo that says where it started/ended. */
export const EDGE_HOURS = 48
/** A photo near home this long before/after the trip means you went home in between. */
export const HOME_GAP_HOURS = 12

export interface Home {
  label: string
  coords: Coordinates
  /** a home in a smaller country (most of Europe, Africa, Asia…): trip distances scale down by COMPACT_SCALE */
  compact?: boolean
}

/** Outside the large countries trips are shorter: 200 mi → 70 mi for a trip, 50 → 17.5 for "near home". */
export const COMPACT_SCALE = 0.35
export const scaleFor = (home: Home) => (home.compact ? COMPACT_SCALE : 1)

/** One home, or the home on each date (lib/domain/homes.ts homeLine — for someone who moved). */
export type Homes = Home | ((date: string) => Home)
export const homeAt = (homes: Homes, date: string): Home => (typeof homes === 'function' ? homes(date) : homes)

const hoursBetween = (a: string, b: string) => (Date.parse(`${b}Z`) - Date.parse(`${a}Z`)) / 3_600_000

function homeEnd(home: Home, assumed: boolean, photo?: PhotoPoint): RunEnd {
  const [city, ...rest] = home.label.split(',').map((x) => x.trim())
  return {
    city,
    state: rest[0] || undefined,
    country: rest[1] || undefined,
    label: home.label,
    lat: home.coords.lat,
    lng: home.coords.lng,
    home: true,
    assumed,
    viaHome: false,
    photoTime: photo?.time,
    photoCity: photo?.city ? cityLabelOf(photo.city, photo.state) : undefined,
  }
}

/** Where a trip started (side 'before') or ended ('after'), from the nearest photo outside it. */
function runEnd(edge: PhotoPoint, side: 'before' | 'after', points: PhotoPoint[], home: Home, minMiles: number): RunEnd {
  const cand = points.filter((p) => {
    const h = side === 'before' ? hoursBetween(p.time, edge.time) : hoursBetween(edge.time, p.time)
    return h > 0 && h <= EDGE_HOURS
  })
  const near = cand.sort((a, b) => (side === 'before' ? b.time.localeCompare(a.time) : a.time.localeCompare(b.time)))[0]
  if (!near) return homeEnd(home, true)
  minMiles *= scaleFor(home)
  if (haversineMiles(home.coords, near) <= HOME_RADIUS_MILES * scaleFor(home)) return homeEnd(home, false, near)
  // more than 12 hours away and not far from home: you were home in between (e.g. a day trip the next day)
  const gap = side === 'before' ? hoursBetween(near.time, edge.time) : hoursBetween(edge.time, near.time)
  if (gap > HOME_GAP_HOURS && haversineMiles(home.coords, near) <= minMiles) return homeEnd(home, true)
  const m = near.airport ? null : majorCity(near)
  const city = m?.name ?? near.city?.trim()
  return {
    city: city || 'Start',
    state: (m?.state ?? near.state?.trim()) || undefined,
    country: near.country?.trim() || undefined,
    // an airport is named on its own ("Chicago (ORD)"), a city with its state
    label: near.airport && city ? city : city ? cityLabelOf(city, m?.state ?? near.state) : 'Start',
    lat: m?.lat ?? near.lat,
    lng: m?.lng ?? near.lng,
    home: false,
    assumed: false,
    viaHome: haversineMiles(home.coords, near) <= minMiles,
    photoTime: near.time,
    photoCity: near.city?.trim() ? cityLabelOf(near.city.trim(), near.state) : undefined,
    ...(near.airport ? { airport: near.airport } : {}),
  }
}

/** A photo within this distance of an airport, next to a flight, was taken at the airport. */
export const AT_AIRPORT_MILES = 5
/** Below this a hop is never a flight. */
export const MIN_FLIGHT_MILES = 100
/** Faster than this between an airport photo and the next place (stops included) isn't driving. */
export const DRIVE_MAX_MPH = 65
/** Faster than this between any two photos over FAST_HOP_MILES is a flight even without an airport photo. */
export const NOT_DRIVING_MPH = 80
export const FAST_HOP_MILES = 200
/** Only when no photo can tell (an assumed home end): hops longer than this are flights. */
export const FALLBACK_FLIGHT_MILES = 900

type HopEnd = Coordinates & { airport?: unknown; first?: string; last?: string }

/**
 * Is a hop between two places a flight? Decided by what the photos show, not by distance alone:
 * - photos at an airport on both ends (over 100 mi);
 * - a photo at one airport and the next place reached faster than driving allows (over 65 mph,
 *   last photo at one end → first at the other);
 * - any two photos over 200 mi apart reached at more than 80 mph;
 * - with no photo time to go by at all (a home assumed at the start/end): over 900 mi.
 */
export const isFlightHop = (a: HopEnd, b: HopEnd, fallbackMiles = FALLBACK_FLIGHT_MILES) => {
  const miles = haversineMiles(a, b)
  if (miles <= MIN_FLIGHT_MILES) return false
  if (a.airport && b.airport) return true
  const t0 = a.last ?? a.first
  const t1 = b.first ?? b.last
  if (!t0 || !t1) return miles > fallbackMiles
  const hours = (Date.parse(`${t1}Z`) - Date.parse(`${t0}Z`)) / 3_600_000
  if (hours <= 0) return miles > fallbackMiles
  const mph = miles / hours
  if ((a.airport || b.airport) && mph > DRIVE_MAX_MPH) return true
  return miles > FAST_HOP_MILES && mph > NOT_DRIVING_MPH
}
/** With no photo at the airport, the nearest airport this close (medium or large) is the one flown from/to. */
export const AIRPORT_SEARCH_MILES = 60

function airportCity(near: { airport: Airport }, from?: PhotoCity): PhotoCity {
  const a = near.airport
  const label = airportPlaceName(a)
  return { city: label, state: a.state || undefined, country: a.country, label, lat: a.lat, lng: a.lng, photos: from?.photos ?? 0, sampleAssetId: from?.sampleAssetId ?? '', airport: { iata: a.iata, name: a.name } }
}

/**
 * Put the ends of each flight (isFlightHop: what the photos show; `flightMiles` only when they can't tell) at airports:
 * a place within AT_AIRPORT_MILES of an airport becomes it ("Taft" → "Orlando (MCO)"); otherwise the
 * nearest medium/large airport within AIRPORT_SEARCH_MILES is added between the place and the flight
 * (home → "Milwaukee (MKE)"). Both added airports go on the day of the arrival.
 */
export function snapAirports(days: PhotoRunDay[], flightMiles = FALLBACK_FLIGHT_MILES): PhotoRunDay[] {
  const out = days.map((d) => ({ ...d, cities: [...d.cities] }))
  const seq: { day: number; idx: number }[] = []
  out.forEach((d, day) => d.cities.forEach((_, idx) => seq.push({ day, idx })))
  const replace = new Map<string, PhotoCity>()
  const before = new Map<string, PhotoCity[]>() // insert before this (day:idx)
  const key = (x: { day: number; idx: number }) => `${x.day}:${x.idx}`
  for (let i = 1; i < seq.length; i++) {
    const dep = out[seq[i - 1].day].cities[seq[i - 1].idx]
    const arr = out[seq[i].day].cities[seq[i].idx]
    if (!isFlightHop(dep, arr, flightMiles)) continue
    const ins: PhotoCity[] = []
    // each end that isn't an airport yet (it may already be one from the flight before)
    if (!dep.airport && !replace.has(key(seq[i - 1]))) {
      const depAt = dep.major || dep.attraction ? null : nearestAirport(dep, AT_AIRPORT_MILES)
      if (depAt) replace.set(key(seq[i - 1]), airportCity(depAt, dep))
      else {
        const near = nearestAirport(dep, AIRPORT_SEARCH_MILES, 2)
        if (near) ins.push(airportCity(near))
      }
    }
    if (!arr.airport) {
      const arrAt = arr.major || arr.attraction ? null : nearestAirport(arr, AT_AIRPORT_MILES)
      if (arrAt) replace.set(key(seq[i]), airportCity(arrAt, arr))
      else {
        const near = nearestAirport(arr, AIRPORT_SEARCH_MILES, 2)
        if (near) ins.push(airportCity(near))
      }
    }
    if (ins.length) before.set(key(seq[i]), [...(before.get(key(seq[i])) ?? []), ...ins])
  }
  return out.map((d, day) => {
    const cities: PhotoCity[] = []
    d.cities.forEach((c, idx) => {
      for (const x of before.get(`${day}:${idx}`) ?? []) cities.push(x)
      cities.push(replace.get(`${day}:${idx}`) ?? c)
    })
    // the same place twice in a row (e.g. two photos at the airport) → once; a town right next to the
    // airport just before/after it (Schiller Park after O'Hare) is the airport too
    // judged by where the photos were taken (a town by O'Hare named after a nearby city is still O'Hare);
    // only a few photos within 3 miles — a real visit to a downtown near its airport stays
    const nextTo = (c: PhotoCity, x?: PhotoCity) =>
      !!x?.airport && !c.airport && !c.attraction && c.photos <= 10 && haversineMiles(c.photoAt ?? c, x) <= (c.photoAt ? 3 : AT_AIRPORT_MILES)
    const same = (a: PhotoCity, b: PhotoCity) => a.label.toLowerCase() === b.label.toLowerCase() || (!!a.airport && a.airport.iata === b.airport?.iata)
    let folded = cities
    for (let changed = true; changed; ) {
      const next = folded.filter((c, i) => !nextTo(c, folded[i - 1]) && !nextTo(c, folded[i + 1]))
      changed = next.length < folded.length
      folded = next
    }
    return { ...d, cities: folded.filter((c, i) => i === 0 || !same(c, folded[i - 1])) }
  })
}

/** An end as a city on the trip's first/last day. */
export const endCity = (e: RunEnd): PhotoCity => ({
  city: e.city,
  state: e.state,
  country: e.country,
  label: e.label,
  lat: e.lat,
  lng: e.lng,
  photos: 0,
  sampleAssetId: '',
  ...(e.viaHome ? { transit: true } : {}),
  ...(e.airport ? { airport: e.airport } : {}),
  ...(e.photoTime ? { first: e.photoTime, last: e.photoTime } : {}),
})

/**
 * Trips hiding in the photos: days (photoDay) with photos more than `minMiles` from home, grouped
 * into runs (a gap of up to `maxGapDays` quiet days stays one trip). Runs touching an existing
 * trip's dates are dropped. Each run says where it started — the last photo in the 48 hours before
 * it (home if that's within 50 miles of home), home if there's none — and where it ended (the same,
 * after it). The start is the first place of day 1 and the end the last place of the last day,
 * unless that's already where the day is. Home unknown → nothing.
 */
export interface PhotoRoute {
  start: string
  end: string
  from: RunEnd
  to: RunEnd
  /** every date from start to end (a day without photos has no cities) */
  days: PhotoRunDay[]
  photos: number
  sampleAssetId: string
  /** the city with the most photos (not an airport) */
  main?: string
  /** farthest distance from home, miles */
  maxMiles: number
}

/**
 * The route your photos show for the dates `start`…`end`: per day (photoDay) the places in photo
 * order — only photos more than `dayMiles` from home (closer ones are "at home") and none taken in
 * the air — then where it started and ended (the nearest photo in the 48 hours outside, home if it's
 * near home or there's none; a place near home like an airport gets home beyond it), and the ends of
 * each flight put at airports (snapAirports). Null when no photo in those dates counts.
 * Used by findRuns (dayMiles = the trip distance), the trip check and New trip → From my photos.
 */
export function routeForDates(points: PhotoPoint[], homes: Homes, start: string, end: string, dayMiles = HOME_RADIUS_MILES, minMiles = 200): PhotoRoute | null {
  const all = atAirports(dropInFlight(points))
  const inDays = all
    .filter((p) => p.date >= start && p.date <= end)
    .map((p) => ({ p, home: homeAt(homes, p.date) }))
    .map(({ p, home }) => ({ p, miles: haversineMiles(home.coords, p), limit: dayMiles * scaleFor(home) }))
    .filter((x) => x.miles > x.limit)
  if (!inDays.length) return null
  const raw: { date: string; cities: PhotoCity[] }[] = []
  for (let d = start; d <= end; d = addDays(d, 1)) raw.push({ date: d, cities: citiesOfDay(inDays.filter((x) => x.p.date === d).map((x) => x.p)) })
  // where towns are small, a town you stayed in keeps its name (not the bigger city nearby)
  const keep = homeAt(homes, start).compact ? stayTowns(raw.map((r) => r.cities)) : undefined
  const days: PhotoRunDay[] = raw.map((r) => ({ date: r.date, cities: toMajorCities(r.cities, keep) }))
  const ordered = inDays.map((x) => x.p).sort((a, b) => a.time.localeCompare(b.time))
  // the home when the trip started / ended (they differ when you moved during it)
  const homeStart = homeAt(homes, ordered[0].date)
  const homeEndAt = homeAt(homes, ordered[ordered.length - 1].date)
  const from = runEnd(ordered[0], 'before', all, homeStart, minMiles)
  const to = runEnd(ordered[ordered.length - 1], 'after', all, homeEndAt, minMiles)
  const homeCityStart = endCity(homeEnd(homeStart, true))
  const homeCityEnd = endCity(homeEnd(homeEndAt, true))
  const firstIdx = Math.max(0, days.findIndex((d) => d.cities.length))
  const first = days[firstIdx].cities
  if (!first.length || first[0].label.toLowerCase() !== from.label.toLowerCase()) {
    days[firstIdx] = { ...days[firstIdx], cities: [...(from.viaHome ? [homeCityStart] : []), endCity(from), ...first] }
  }
  const lastIdx = days.length - 1 - [...days].reverse().findIndex((d) => d.cities.length)
  const lastCity = days[lastIdx].cities.slice(-1)[0]
  if (!lastCity || lastCity.label.toLowerCase() !== to.label.toLowerCase()) {
    days[lastIdx] = { ...days[lastIdx], cities: [...days[lastIdx].cities, endCity(to), ...(to.viaHome ? [homeCityEnd] : [])] }
  }
  const snapped = snapAirports(days)
  days.splice(0, days.length, ...snapped)
  // an end photographed at the airport is that airport
  const firstReal = days[firstIdx].cities[from.viaHome ? 1 : 0]
  if (!from.home && firstReal?.airport && haversineMiles(firstReal, from) <= AT_AIRPORT_MILES) Object.assign(from, { label: firstReal.label, city: firstReal.city })
  const lastDayCities = days[lastIdx].cities
  const lastReal = lastDayCities[lastDayCities.length - (to.viaHome ? 2 : 1)]
  if (!to.home && lastReal?.airport && haversineMiles(lastReal, to) <= AT_AIRPORT_MILES) Object.assign(to, { label: lastReal.label, city: lastReal.city })
  const counts = new Map<string, number>()
  for (const day of days) for (const c of day.cities) if (c.photos && !c.airport) counts.set(c.city, (counts.get(c.city) ?? 0) + c.photos)
  return {
    start,
    end,
    from,
    to,
    days,
    photos: inDays.length,
    sampleAssetId: inDays[Math.floor(inDays.length / 2)].p.assetId,
    main: Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0],
    maxMiles: Math.round(Math.max(...inDays.map((x) => x.miles))),
  }
}

/** Quiet days (no far-away photos) inside one trip, at most, when nothing shows you went home. */
export const AWAY_GAP_DAYS = 7
/** …and the photos either side of the gap are this close to each other (miles, before scaling). */
export const AWAY_SAME_AREA_MILES = 100

/**
 * Still away during quiet days from `a` to `b` (a long stay with days without photos): the gap is at
 * most AWAY_GAP_DAYS, no photo in between was taken near home, and the last far photo before and the
 * first after are in the same area.
 */
function stayedAway(points: PhotoPoint[], far: PhotoPoint[], homes: Homes, a: string, b: string, minMiles: number): boolean {
  if (daysBetween(a, b) > AWAY_GAP_DAYS + 1) return false
  const wentHome = points.some((p) => p.date > a && p.date < b && haversineMiles(homeAt(homes, p.date).coords, p) <= minMiles * scaleFor(homeAt(homes, p.date)))
  if (wentHome) return false
  const before = far.filter((p) => p.date === a).sort((x, y) => x.time.localeCompare(y.time)).pop()
  const after = far.filter((p) => p.date === b).sort((x, y) => x.time.localeCompare(y.time))[0]
  return !!before && !!after && haversineMiles(before, after) <= AWAY_SAME_AREA_MILES * scaleFor(homeAt(homes, a))
}

/** Slept away: the last photo of a day and the first of the next both farther from home than this (miles, before scaling). */
export const NIGHT_AWAY_MILES = 50

/**
 * Days around nights spent away from home: the last photo of a day and the first photo of the next
 * day were both taken more than NIGHT_AWAY_MILES from home (a weekend 100 miles away is a trip, a
 * day trip is not). Both days of each such night.
 */
export function nightsAway(points: PhotoPoint[], homes: Homes): Set<string> {
  const byDay = new Map<string, PhotoPoint[]>()
  for (const p of [...points].sort((a, b) => a.time.localeCompare(b.time))) byDay.set(p.date, [...(byDay.get(p.date) ?? []), p])
  const away = (p: PhotoPoint) => {
    const home = homeAt(homes, p.date)
    return haversineMiles(home.coords, p) > NIGHT_AWAY_MILES * scaleFor(home)
  }
  const out = new Set<string>()
  byDay.forEach((pts, d) => {
    const next = byDay.get(addDays(d, 1))
    if (next && away(pts[pts.length - 1]) && away(next[0])) {
      out.add(d)
      out.add(addDays(d, 1))
    }
  })
  return out
}

export function findRuns(points: PhotoPoint[], homes: Homes | null, existing: { start: string; end: string }[], opts: RunOptions = {}): PhotoRun[] {
  if (!homes) return []
  const minMiles = opts.minMiles ?? 200
  const maxGap = opts.maxGapDays ?? 1
  const flown = dropInFlight(points)
  const far = flown.filter((p) => {
    const home = homeAt(homes, p.date)
    return haversineMiles(home.coords, p) > minMiles * scaleFor(home)
  })
  const farDates = new Set(far.map((p) => p.date))
  // nights away count too, however far (1.15.1)
  const nights = nightsAway(flown, homes)
  const dates = Array.from(new Set([...Array.from(farDates), ...Array.from(nights)])).sort()
  const groups: string[][] = []
  for (const d of dates) {
    const g = groups[groups.length - 1]
    if (g && (daysBetween(g[g.length - 1], d) <= maxGap + 1 || stayedAway(points, far, homes, g[g.length - 1], d, minMiles))) g.push(d)
    else groups.push([d])
  }
  const overlaps = (s: string, e: string) => existing.some((t) => s <= t.end && e >= t.start)
  const runs: PhotoRun[] = []
  for (const g of groups) {
    const start = g[0]
    const end = g[g.length - 1]
    if (overlaps(start, end)) continue
    // a trip made only of nights away (nothing past minMiles): its places count from NIGHT_AWAY_MILES
    const miles = g.some((d) => farDates.has(d)) ? minMiles : NIGHT_AWAY_MILES
    const r = routeForDates(points, homes, start, end, miles, miles)
    if (!r) continue
    runs.push({ start, end, from: r.from, to: r.to, days: r.days, photos: r.photos, sampleAssetId: r.sampleAssetId, name: r.main ? `${r.main} trip` : `Trip ${start}`, maxMiles: r.maxMiles })
  }
  return runs
}

export interface TripDayCities {
  dayNumber: number
  date: string
  /** "City, State" labels the day already has (any case) */
  labels: string[]
}

export interface PlaceSuggestion extends PhotoCity {
  dayNumber: number
  date: string
}

/** Cities in an existing trip's photos that its days don't have yet (never the home city). */
export function suggestForTrip(points: PhotoPoint[], days: TripDayCities[], homeLabel?: string | null): PlaceSuggestion[] {
  const home = homeLabel?.trim().toLowerCase()
  points = dropInFlight(points)
  const out: PlaceSuggestion[] = []
  for (const d of [...days].sort((a, b) => a.dayNumber - b.dayNumber)) {
    const have = new Set(d.labels.map((l) => l.toLowerCase()))
    for (const c of citiesOfDay(points.filter((p) => p.date === d.date))) {
      const key = c.label.toLowerCase()
      if (have.has(key) || key === home) continue
      out.push({ ...c, dayNumber: d.dayNumber, date: d.date })
    }
  }
  return out
}

/** How to get from one photo city to the next: a long jump (over `flightMiles`) is a flight. */
export const hopMode = (a: HopEnd, b: HopEnd, flightMiles = FALLBACK_FLIGHT_MILES): 'drive' | 'flight' =>
  isFlightHop(a, b, flightMiles) ? 'flight' : 'drive'
