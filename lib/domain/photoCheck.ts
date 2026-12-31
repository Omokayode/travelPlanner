// lib/domain/photoCheck.ts — "Check with photos": compare a trip with the route its photos show
// (lib/domain/photoTrips routeForDates) and list changes to tick. Pure. Never suggests deleting.
//
//   dates     far-from-home photos on the days just before/after the trip → start earlier / end later
//   start/end the trip doesn't begin/end where the photos say (only when a photo says it)
//   add-place an area you spent time in that the day doesn't have: towns within 12 miles grouped
//             (Immich names neighbourhoods), 30+ minutes there with 5+ photos (or 20+ photos), not mostly at an airport,
//             nothing of the trip within 15 miles; the most-photographed first, at most 12
//   flight    a hop over 600 miles that isn't a flight
//   airport   a flight end that isn't an airport → one to add, from the nearest three; the default is
//             the airport you took photos at on the flight's day (or the day before/after) — closest in
//             time to the flight — else the nearest large one.
//             Needs no photos, so it works on any trip.
import type { Coordinates, Day, Place } from '@/lib/types'
import { haversineMiles } from './geo'
import { cityLabel } from './cities'
import { AIRPORTS, nearestAirport, nearestAirports, airportPlaceName, type Airport } from './airports'

const AIRPORTS_BY_IATA = new Map(AIRPORTS.map((a) => [a.iata, a]))
import { addDays, dropInFlight, type Home, type PhotoCity, type PhotoPoint, type PhotoRoute } from './photoTrips'

export const SAME_PLACE_MILES = 15
/** towns this close together are one area (Immich's city names are often neighbourhoods) */
export const AREA_MILES = 12
/** an area counts when you spent this long there (minutes, first to last photo) with at least AREA_MIN_PHOTOS … */
export const AREA_MIN_MINUTES = 30
export const AREA_MIN_PHOTOS = 5
/** … or took this many photos there (a quick but busy stop) */
export const AREA_MANY_PHOTOS = 20
/** A trip town is where the photos were when one is within this distance of it (miles). */
export const REPLACE_SAME_MILES = 3
export const MAX_ADD_PLACES = 12
export const FLIGHT_MILES = 600
/** how far from a flight end an airport may be (choices and photo evidence) */
export const AIRPORT_CHOICE_MILES = 100

export interface AirportChoice {
  iata: string
  name: string
  label: string // "Orlando (MCO)"
  miles: number
  /** a photo was taken at it */
  fromPhotos?: boolean
}

export type Suggestion =
  | { id: string; kind: 'dates'; text: string; start?: string; end?: string }
  | { id: string; kind: 'start' | 'end'; text: string; dayNumber: number; cities: PhotoCity[] }
  | { id: string; kind: 'add-place'; text: string; dayNumber: number; afterPlaceId: string | null; city: PhotoCity }
  | { id: string; kind: 'replace-place'; text: string; dayNumber: number; placeId: string; city: PhotoCity }
  | { id: string; kind: 'flight'; text: string; dayNumber: number; placeId: string }
  | { id: string; kind: 'airport'; text: string; dayNumber: number; placeId: string; side: 'from' | 'to'; choices: AirportChoice[]; choice: string }

type TripDay = Pick<Day, 'dayNumber' | 'date' | 'places'>

/** A photo taken at an airport (within 2 miles of one). */
export interface AirportVisit {
  iata: string
  date: string
  time: string
}

/** Your photos taken at airports (from all your photos of those days, before grouping into towns). */
export function airportVisits(points: PhotoPoint[]): AirportVisit[] {
  const out: AirportVisit[] = []
  for (const p of points) {
    const a = nearestAirport(p, 2)
    if (a) out.push({ iata: a.airport.iata, date: p.date, time: p.time })
  }
  return out
}

/** Towns of one day grouped into areas (within AREA_MILES of the area's busiest town). */
function areasOf(cities: PhotoCity[]): PhotoCity[] {
  const areas: PhotoCity[] = []
  for (const c of [...cities].sort((a, b) => b.photos - a.photos)) {
    const a = areas.find((x) => haversineMiles(x, c) <= AREA_MILES)
    if (!a) areas.push({ ...c })
    else {
      a.photos += c.photos
      if (c.first && (!a.first || c.first < a.first)) a.first = c.first
      if (c.last && (!a.last || c.last > a.last)) a.last = c.last
    }
  }
  return areas
}
const minutes = (c: PhotoCity) => (c.first && c.last ? (Date.parse(`${c.last}Z`) - Date.parse(`${c.first}Z`)) / 60_000 : 0)

const coordsOf = (p: Pick<Place, 'location'>): Coordinates => p.location.coords
const labelOf = (p: Pick<Place, 'category' | 'location' | 'name'>) => (cityLabel(p) ?? p.name).toLowerCase()
const near = (a: Coordinates, b: Coordinates, miles = SAME_PLACE_MILES) => haversineMiles(a, b) <= miles
const isAirport = (p: Pick<Place, 'category'>) => p.category === 'airport'
const choiceOf = (a: Airport, miles: number, fromPhotos = false): AirportChoice => ({ iata: a.iata, name: a.name, label: airportPlaceName(a), miles: Math.round(miles), fromPhotos })

/**
 * Days the photos say the trip really covered: a run of far-from-home photo days (> `minMiles`)
 * right before the start (or after the end), a quiet day allowed. Only ever extends.
 */
export function extendDates(points: PhotoPoint[], home: Home, start: string, end: string, minMiles = 200): { start?: string; end?: string } {
  const farDays = new Set(dropInFlight(points).filter((p) => haversineMiles(home.coords, p) > minMiles).map((p) => p.date))
  const out: { start?: string; end?: string } = {}
  let s = start
  for (let d = addDays(start, -1), quiet = 0; d >= addDays(start, -3); d = addDays(d, -1)) {
    if (farDays.has(d)) {
      s = d
      quiet = 0
    } else if (++quiet > 1) break
  }
  if (s < start) out.start = s
  let e = end
  for (let d = addDays(end, 1), quiet = 0; d <= addDays(end, 3); d = addDays(d, 1)) {
    if (farDays.has(d)) {
      e = d
      quiet = 0
    } else if (++quiet > 1) break
  }
  if (e > end) out.end = e
  return out
}

/**
 * Airport choices for a flight end on `date`: the airport you took photos at that day (or the day
 * before/after) — the last one before leaving / the first one after landing — then the nearest.
 */
function airportChoices(at: Coordinates, visits: AirportVisit[], date: string, side: 'from' | 'to'): { choices: AirportChoice[]; choice: string } | null {
  const days = [date, addDays(date, side === 'from' ? -1 : 1), addDays(date, side === 'from' ? 1 : -1)]
  const near = visits.filter((v) => {
    const ap = AIRPORTS_BY_IATA.get(v.iata)
    return ap && days.includes(v.date) && haversineMiles(at, ap) <= AIRPORT_CHOICE_MILES
  })
  const best = near.sort((x, y) => days.indexOf(x.date) - days.indexOf(y.date) || (side === 'from' ? y.time.localeCompare(x.time) : x.time.localeCompare(y.time)))[0]
  const nearest = nearestAirports(at, AIRPORT_CHOICE_MILES, 3, 2)
  const choices: AirportChoice[] = []
  const ev = best ? AIRPORTS_BY_IATA.get(best.iata) : undefined
  if (ev) choices.push(choiceOf(ev, haversineMiles(at, ev), true))
  for (const n of nearest) if (!choices.some((c) => c.iata === n.airport.iata)) choices.push(choiceOf(n.airport, n.miles))
  if (!choices.length) return null
  const large = nearest.find((n) => n.airport.size === 3)
  return { choices: choices.slice(0, 4), choice: ev ? ev.iata : (large ?? nearest[0]).airport.iata }
}

export interface CheckOptions {
  extend?: { start?: string; end?: string }
  /** home position: a trip already starting/ending at home gets no start/end suggestion */
  home?: Coordinates | null
  /** photos taken at airports (airportVisits) — the evidence for which airport you flew from/to */
  visits?: AirportVisit[]
}

/** What to change so the trip matches its photos (`route` null: no photos — airports and flights only). */
export function checkTrip(days: TripDay[], route: PhotoRoute | null, opts: CheckOptions = {}): Suggestion[] {
  const out: Suggestion[] = []
  const extend = opts.extend ?? {}
  const visits = opts.visits ?? []
  const atHome = (p: Place | undefined) => !!p && !!opts.home && haversineMiles(opts.home, coordsOf(p)) <= 50
  const sorted = [...days].sort((a, b) => a.dayNumber - b.dayNumber)
  const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

  if (extend.start || extend.end) {
    out.push({
      id: `dates:${extend.start ?? ''}:${extend.end ?? ''}`,
      kind: 'dates',
      text: [extend.start && `Photos far from home from ${fmt(extend.start)}: start the trip then`, extend.end && `photos until ${fmt(extend.end)}: end the trip then`]
        .filter(Boolean)
        .join('; '),
      ...extend,
    })
  }

  if (route && sorted.length) {
    const firstDay = sorted[0]
    const lastDay = sorted[sorted.length - 1]
    const f = route.from
    const first = firstDay.places[0]
    if (!f.assumed && !atHome(first) && (!first || !near(coordsOf(first), f))) {
      const startCities = route.days.find((d) => d.cities.length)?.cities ?? []
      const lead = startCities.slice(0, f.viaHome ? 2 : 1)
      out.push({
        id: `start:${f.label}`,
        kind: 'start',
        text: `Start from ${f.viaHome ? `home, via ${f.label}` : f.label}${f.photoTime ? ` (last photo before: ${f.photoCity ?? 'no town'}, ${fmt(f.photoTime.slice(0, 10))} ${f.photoTime.slice(11, 16)})` : ''}`,
        dayNumber: firstDay.dayNumber,
        cities: lead,
      })
    }
    const t = route.to
    const last = lastDay.places[lastDay.places.length - 1]
    if (!t.assumed && !atHome(last) && (!last || !near(coordsOf(last), t))) {
      const endCities = [...route.days].reverse().find((d) => d.cities.length)?.cities ?? []
      out.push({
        id: `end:${t.label}`,
        kind: 'end',
        text: `End at ${t.label}${t.viaHome ? ', then home' : ''}${t.photoTime ? ` (next photo: ${t.photoCity ?? 'no town'}, ${fmt(t.photoTime.slice(0, 10))} ${t.photoTime.slice(11, 16)})` : ''}`,
        dayNumber: lastDay.dayNumber,
        cities: endCities.slice(t.viaHome ? -2 : -1),
      })
    }

    // areas you spent time in that the trip doesn't have (airports are handled below)
    const allPlaces = sorted.flatMap((d) => d.places)
    const adds: Extract<Suggestion, { kind: 'add-place' }>[] = []
    for (const rd of route.days) {
      const day = sorted.find((d) => d.date === rd.date)
      if (!day) continue
      // well-known places your photos were taken at (lib/server/attractions)
      for (const c of rd.cities.filter((x) => x.attraction)) {
        if (allPlaces.some((p) => p.name.toLowerCase() === c.label.toLowerCase() || near(coordsOf(p), c, 0.5))) continue
        const before = rd.cities.filter((x) => x.first && c.first && x.first < c.first).reverse()
        const after = before.map((x) => day.places.find((p) => labelOf(p) === x.label.toLowerCase() || near(coordsOf(p), x))).find(Boolean)
        adds.push({ id: `add:${day.dayNumber}:${c.label}`, kind: 'add-place', text: `Add ${c.label} (${c.attraction?.category === 'national_park' ? 'park' : c.attraction && c.attraction.pageId < 0 ? 'monument' : 'sight'}) — ${c.photos} photos there`, dayNumber: day.dayNumber, afterPlaceId: after?.id ?? null, city: c })
      }
      for (const c of areasOf(rd.cities.filter((x) => !x.airport && !x.attraction && x.photos > 0))) {
        const stayed = (minutes(c) >= AREA_MIN_MINUTES && c.photos >= AREA_MIN_PHOTOS) || c.photos >= AREA_MANY_PHOTOS
        if (!stayed) continue // passing through: a rest stop, photos from the road
        // mostly photos at an airport: travel, not a destination
        const atAirport = visits.filter((v) => v.date === rd.date && c.first && c.last && v.time >= c.first && v.time <= c.last).length
        if (atAirport >= c.photos * 0.6) continue
        if (opts.home && haversineMiles(opts.home, c) <= 50) continue
        if (allPlaces.some((p) => labelOf(p) === c.label.toLowerCase() || near(coordsOf(p), c))) continue
        // after the place of the day it comes after in the photos (else at the end)
        const before = rd.cities.filter((x) => x.first && c.first && x.first < c.first).reverse()
        const after = before.map((x) => day.places.find((p) => labelOf(p) === x.label.toLowerCase() || near(coordsOf(p), x))).find(Boolean)
        adds.push({ id: `add:${day.dayNumber}:${c.label}`, kind: 'add-place', text: `Add ${c.label} — ${c.photos} photo${c.photos === 1 ? '' : 's'} there`, dayNumber: day.dayNumber, afterPlaceId: after?.id ?? null, city: c })
      }
    }
    out.push(...adds.sort((x, y) => y.city.photos - x.city.photos).slice(0, MAX_ADD_PLACES))

    // a town on the trip that the photos put somewhere nearby instead (a trip made before the photo
    // engine knew small towns: the state capital where you really stayed in a small town nearby)
    for (const rd of route.days) {
      const day = sorted.find((d) => d.date === rd.date)
      if (!day) continue
      const towns = rd.cities.filter((c) => !c.airport && !c.attraction && c.photos >= AREA_MIN_PHOTOS)
      for (const p of day.places) {
        if (p.category !== 'city' || atHome(p)) continue
        const here = rd.cities.some((c) => c.label.toLowerCase() === labelOf(p) || near(coordsOf(p), c, REPLACE_SAME_MILES))
        if (here) continue // the photos were at it
        const instead = towns
          .filter((c) => near(coordsOf(p), c) && !day.places.some((q) => labelOf(q) === c.label.toLowerCase() || near(coordsOf(q), c, REPLACE_SAME_MILES)))
          .sort((a, b) => b.photos - a.photos)[0]
        if (!instead) continue
        out.push({ id: `replace:${day.dayNumber}:${p.id}`, kind: 'replace-place', text: `Replace ${p.name} with ${instead.label} — ${instead.photos} photos there, none in ${p.name}`, dayNumber: day.dayNumber, placeId: p.id, city: instead })
      }
    }
  }

  // flights: long hops that aren't flights, and flight ends that aren't airports
  for (const day of sorted) {
    day.places.forEach((p, i) => {
      if (i === 0) return
      const prev = day.places[i - 1]
      const miles = haversineMiles(coordsOf(prev), coordsOf(p))
      const isFlight = p.travel?.mode === 'flight'
      if (!isFlight && miles > FLIGHT_MILES && p.travel?.mode !== 'train') {
        out.push({ id: `flight:${p.id}`, kind: 'flight', text: `${prev.name} → ${p.name} is ${Math.round(miles).toLocaleString()} miles: make it a flight`, dayNumber: day.dayNumber, placeId: p.id })
      }
      if (!isFlight && miles <= FLIGHT_MILES) return
      if (!isAirport(prev)) {
        const c = airportChoices(coordsOf(prev), visits, day.date, 'from')
        if (c) out.push({ id: `airport:${p.id}:from`, kind: 'airport', text: `Fly from an airport near ${prev.name}`, dayNumber: day.dayNumber, placeId: p.id, side: 'from', ...c })
      }
      if (!isAirport(p)) {
        const c = airportChoices(coordsOf(p), visits, day.date, 'to')
        if (c) out.push({ id: `airport:${p.id}:to`, kind: 'airport', text: `Land at an airport near ${p.name}`, dayNumber: day.dayNumber, placeId: p.id, side: 'to', ...c })
      }
    })
  }
  return out
}

