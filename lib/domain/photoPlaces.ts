// lib/domain/photoPlaces.ts — places you've been from your photo library (Where I've been → Places from
// my photos). Pure: the scan (lib/server/photoPlaces.ts) reads your own photos a year at a time and
// keeps only these aggregates — never photo ids.
//
// - a city counts on a day with MIN_PLACE_PHOTOS or more of your photos there (named after the real
//   city around it, lib/domain/photoTrips toMajorCities; a town you stayed in keeps its name where
//   towns are small); photos at an airport don't count (a layover isn't a visit)
// - a National Park Service site counts on a day with MIN_PLACE_PHOTOS or more photos inside it
import { haversineMiles } from './geo'
import { npsSiteAt } from './nps'
import { region } from './regions'
import { addDays, atAirports, citiesOfDay, stayTowns, toMajorCities, type PhotoCity, type PhotoPoint } from './photoTrips'

export const MIN_PLACE_PHOTOS = 3

export interface PlaceAgg {
  key: string
  kind: 'city' | 'park'
  name: string
  state?: string
  country?: string
  lat: number
  lng: number
  parkKind?: 'park' | 'monument'
  /** days with MIN_PLACE_PHOTOS+ photos there */
  days: number
  /** separate visits: a new one after more than VISIT_GAP_DAYS without a day there */
  visits: number
  photos: number
  firstDate: string
  lastDate: string
}

type DayPlace = Omit<PlaceAgg, 'days' | 'visits' | 'firstDate' | 'lastDate'>

/** More days than this without a day at a place = the next day there is a new visit. */
export const VISIT_GAP_DAYS = 31
const gapDays = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)

export const cityKey = (name: string, state?: string, country?: string) => `city:${[name, state ?? '', region({ state, country }).country ?? ''].join('|').toLowerCase()}`
export const parkKey = (code: string) => `park:${code}`

/**
 * The places of each day in these photos (photos already your own). `compact(date)` = the home
 * that day is in a country with small towns (then towns you stayed in keep their names).
 */
export function placesOfDays(points: PhotoPoint[], compact: (date: string) => boolean = () => false): { date: string; places: DayPlace[] }[] {
  const byDay = new Map<string, PhotoPoint[]>()
  for (const p of atAirports(points)) byDay.set(p.date, [...(byDay.get(p.date) ?? []), p])
  const dates = Array.from(byDay.keys()).sort()
  const raw = dates.map((d) => ({ date: d, cities: citiesOfDay(byDay.get(d)!.filter((p) => !p.airport)) }))
  const keep = stayTowns(raw.filter((r) => compact(r.date)).map((r) => r.cities))
  return raw.map(({ date, cities }) => {
    const places: DayPlace[] = toMajorCities(cities, compact(date) ? keep : undefined)
      .filter((c: PhotoCity) => !c.airport && !c.attraction && c.photos >= MIN_PLACE_PHOTOS)
      .map((c) => {
        const r = region({ state: c.state, country: c.country })
        return { key: cityKey(c.city, r.state, r.country), kind: 'city' as const, name: c.city, state: r.state, country: r.country, lat: c.lat, lng: c.lng, photos: c.photos }
      })
    const sites = new Map<string, { n: number; site: NonNullable<ReturnType<typeof npsSiteAt>>; at: PhotoPoint }>()
    for (const p of byDay.get(date)!) {
      const site = npsSiteAt(p)
      if (site) sites.set(site.code, { n: (sites.get(site.code)?.n ?? 0) + 1, site, at: sites.get(site.code)?.at ?? p })
    }
    sites.forEach(({ n, site, at }) => {
      if (n < MIN_PLACE_PHOTOS) return
      const r = region({ state: at.state, country: at.country ?? 'United States' })
      places.push({ key: parkKey(site.code), kind: 'park', name: site.name, state: r.state, country: r.country ?? 'United States', lat: site.lat, lng: site.lng, parkKind: site.kind, photos: n })
    })
    return { date, places }
  })
}

/** Add days of places to the stored aggregates (each day once per place: scans never overlap, see scanRange). */
export function mergePlaces(into: Map<string, PlaceAgg>, days: { date: string; places: DayPlace[] }[]): Map<string, PlaceAgg> {
  for (const { date, places } of days) {
    for (const p of places) {
      const was = into.get(p.key)
      if (!was) {
        into.set(p.key, { ...p, days: 1, visits: 1, firstDate: date, lastDate: date })
        continue
      }
      // scans read days oldest first, so lastDate is the day before this one at that place
      if (gapDays(was.lastDate, date) > VISIT_GAP_DAYS || was.visits < 1) was.visits += 1
      was.days += 1
      was.photos += p.photos
      if (date < was.firstDate) was.firstDate = date
      if (date > was.lastDate) was.lastDate = date
    }
  }
  return into
}

/** The dates the next scan reads: from the day after the last scan (or the first year) to yesterday. */
export function scanRange(scannedTo: string | null, oldestYear: number, today: string): { from: string; to: string } | null {
  const to = addDays(today, -1)
  const from = scannedTo ? addDays(scannedTo, 1) : `${oldestYear}-01-01`
  return from <= to ? { from, to } : null
}

/** Same city when the names match and they're within this distance (miles). */
export const SAME_CITY_MILES = 15

/** A photo city that is the same as a city from your trips or homes (name and place). */
export function sameCity(a: { name: string; lat: number; lng: number }, b: { name: string; lat: number; lng: number }): boolean {
  return a.name.trim().toLowerCase() === b.name.trim().toLowerCase() && haversineMiles(a, b) <= SAME_CITY_MILES
}
