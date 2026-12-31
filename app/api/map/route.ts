// GET /api/map — everything Where I've been (and the dashboard counts) need in one go:
//   trips     every trip's routes (thinned out; flights as great-circle arcs), stops and lodgings
//   places    cities you have been (visits = separate stays, plus days spent there); the places you've
//             lived count too (home: true — Settings → Where you've lived), and cities from your photo
//             library (source: 'photos', Where I've been → Places from my photos) unless ?photos=0
//   states    per state/region: its cities, sights and National Park Service sites, most visited first
//   parks     NPS sites you've been to (lib/domain/nps.ts: a place inside one; kind park / monument)
//   countries per country: its states/regions, cities and parks
//   totals    trips, miles (all), milesDriven, milesFlown, cities, states (every country), countries,
//             parks, monuments, sights; byCountry: the same counts per country (the dashboard's filter)
// "Been" counts only days marked as visited. ?summary=1 → totals only (the dashboard).
import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/db'
import { handler } from '@/lib/http'
import { toTrip, tripInclude } from '@/lib/server/store'
import { cityLabel, cityName, countStays } from '@/lib/domain/cities'
import { airportLabel, flightArc } from '@/lib/domain/geo'
import { homeLabelAt, homesFrom } from '@/lib/domain/homes'
import { NPS_SITES, npsSiteAt } from '@/lib/domain/nps'

const npsSite = (code: string) => NPS_SITES.find((s) => s.code === code)
import { region, stateFromCode } from '@/lib/domain/regions'
import { majorCity } from '@/lib/domain/majorPlaces'
import { sameCity } from '@/lib/domain/photoPlaces'
import { savedHomes } from '@/lib/server/photoTrips'
import { isoDate } from '@/lib/server/store'
import type { Place } from '@/lib/types'

export const dynamic = 'force-dynamic'

const PALETTE = ['#10b981', '#3b82f6', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4', '#ef4444', '#84cc16']
const MAX_POINTS_PER_LEG = 200
/** places that are sights (shown under their state) */
const SIGHTS = new Set(['attraction', 'museum', 'historical', 'park', 'national_park', 'scenic', 'viewpoint', 'love_lock'])
/** places that never make you "at" a park (passing a city or filling up isn't visiting) */
const NOT_A_VISIT = new Set(['city', 'airport', 'station', 'gas_station', 'bucees', 'rest_area', 'state_line', 'food', 'coffee'])

function thin(coords: [number, number][]): [number, number][] {
  if (coords.length <= MAX_POINTS_PER_LEG) return coords
  const step = Math.ceil(coords.length / MAX_POINTS_PER_LEG)
  const out = coords.filter((_, i) => i % step === 0)
  out.push(coords[coords.length - 1])
  return out.map(([a, b]) => [Math.round(a * 1e5) / 1e5, Math.round(b * 1e5) / 1e5])
}

interface TripRef {
  id: string
  name: string
}

interface CityAcc {
  name: string
  state?: string
  country?: string
  lat: number
  lng: number
  trips: TripRef[]
  /** trip id → visited day numbers in this city */
  dayNumbers: Map<string, Set<number>>
  /** a place you've lived (Settings → Where you've lived) */
  home?: boolean
  /** only from the photo library: its days there and first/last day */
  source?: 'photos'
  photoDays?: number
  photoVisits?: number
  first?: string
  last?: string
}

interface SightAcc {
  name: string
  state?: string
  country?: string
  category: string
  lat: number
  lng: number
  first: string
  trips: TripRef[]
}

interface ParkAcc {
  code: string
  name: string
  kind: 'park' | 'monument'
  state?: string
  country?: string
  lat: number
  lng: number
  first: string
  trips: TripRef[]
  source?: 'photos'
  last?: string
}

const addTrip = (list: TripRef[], t: TripRef) => {
  if (!list.some((x) => x.id === t.id)) list.push(t)
}

export const GET = handler(async (req: NextRequest) => {
  const summary = req.nextUrl.searchParams.get('summary') === '1'
  const withPhotos = req.nextUrl.searchParams.get('photos') !== '0'
  const [trips, settings, photoPlaces, homes] = await Promise.all([
    prisma.trip.findMany({ orderBy: { startDate: 'asc' }, include: tripInclude }),
    prisma.appSettings.findUnique({ where: { id: 'singleton' }, select: { homeCity: true, homes: true } }),
    withPhotos ? prisma.photoPlace.findMany() : Promise.resolve([]),
    savedHomes().catch(() => []),
  ])
  const homeOn = homeLabelAt(homesFrom(settings?.homes, settings?.homeCity))

  const cities = new Map<string, CityAcc>()
  const sights = new Map<string, SightAcc>()
  const parks = new Map<string, ParkAcc>()
  const states = new Set<string>()
  const countries = new Set<string>()
  let milesBeen = 0
  let milesDriven = 0
  let milesFlown = 0

  const regionKey = (p: Pick<Place, 'location'>) => {
    const r = region(p.location)
    return r.state ? `${r.country || ''}|${r.state}` : null
  }

  const out = trips.map(toTrip).map((t, i) => {
    const ref = { id: t.id, name: t.name }
    let miles = 0
    let driven = 0
    const legs: { id: string; dayId: string; dayNumber: number; date: string; mode: string; label: string; coords: [number, number][]; from?: string; to?: string }[] = []
    const stops: { id: string; dayId: string; date: string; name: string; type: string; lat: number; lng: number }[] = []
    let dayEnd: (typeof t.days)[number]['places'][number] | undefined // the day before's last place (overnight legs)
    for (const d of [...t.days].sort((a, b) => a.dayNumber - b.dayNumber)) {
      const home = homeOn(d.date)
      const before = dayEnd
      if (d.places.length) dayEnd = d.places[d.places.length - 1]
      d.places.forEach((p, j) => {
        const prev = j > 0 ? d.places[j - 1] : before
        const c = p.location.coords
        if (prev && p.travel) {
          miles += p.travel.distance || 0
          if (p.travel.mode === 'drive') driven += p.travel.distance || 0
          if (d.visited) {
            milesBeen += p.travel.distance || 0
            if (p.travel.mode === 'drive') milesDriven += p.travel.distance || 0
            if (p.travel.mode === 'flight') milesFlown += p.travel.distance || 0
          }
          if (!summary) {
            const route = p.travel.routeCoords && p.travel.routeCoords.length > 1 ? p.travel.routeCoords : null
            const flight = p.travel.mode === 'flight'
            legs.push({
              id: p.id,
              dayId: d.id,
              dayNumber: d.dayNumber,
              date: d.date,
              mode: p.travel.mode,
              label: `${prev.name} → ${p.name}`,
              coords: flight
                ? flightArc(prev.location.coords, c, 48)
                : route
                  ? thin(route)
                  : [
                      [prev.location.coords.lat, prev.location.coords.lng],
                      [c.lat, c.lng],
                    ],
              ...(flight ? { from: airportLabel(prev.name, prev.location.city), to: airportLabel(p.name, p.location.city) } : {}),
            })
          }
        }
        if (!summary && p.category !== 'city' && p.category !== 'airport' && p.category !== 'station') {
          stops.push({ id: p.id, dayId: d.id, date: d.date, name: p.name, type: p.category, lat: c.lat, lng: c.lng })
        }
        if (!d.visited) return
        const { state, country } = region(p.location)
        const label = cityLabel(p)
        // a place you lived counts too (1.16), marked home
        const atHome = !!label && label.toLowerCase() === home
        const rk = regionKey(p)
        if (rk) states.add(rk)
        if (country) countries.add(country)
        if (SIGHTS.has(p.category)) {
          const key = `${p.name.toLowerCase()}|${p.location.state ?? ''}`
          const s = sights.get(key) ?? { name: p.name, state, country, category: p.category, lat: c.lat, lng: c.lng, first: d.date, trips: [] }
          addTrip(s.trips, ref)
          sights.set(key, s)
        }
        if (!NOT_A_VISIT.has(p.category)) {
          const site = npsSiteAt(c)
          if (site) {
            // every National Park Service site is in the United States (1.17: places without a state still count there)
            const park = parks.get(site.code) ?? { code: site.code, name: site.name, kind: site.kind, state: (country === 'United States' && state) || stateFromCode(site.state), country: 'United States', lat: site.lat, lng: site.lng, first: d.date, trips: [] }
            addTrip(park.trips, ref)
            parks.set(site.code, park)
            if (park.state) states.add(`United States|${park.state}`)
            countries.add('United States')
          }
        }
        if (!label) return
        const key = label.toLowerCase()
        const entry = cities.get(key) ?? { name: cityName(label), state, country, lat: c.lat, lng: c.lng, trips: [], dayNumbers: new Map<string, Set<number>>() }
        if (atHome) entry.home = true
        const nums = entry.dayNumbers.get(t.id) ?? new Set<number>()
        nums.add(d.dayNumber)
        entry.dayNumbers.set(t.id, nums)
        addTrip(entry.trips, ref)
        cities.set(key, entry)
      })
    }
    return {
      id: t.id,
      name: t.name,
      type: t.type,
      startDate: t.startDate,
      endDate: t.endDate,
      color: PALETTE[i % PALETTE.length],
      miles: Math.round(miles),
      milesDriven: Math.round(driven),
      daysVisited: t.days.filter((d) => d.visited).length,
      days: t.days.length,
      legs,
      stops,
      lodgings: summary ? [] : t.lodgings.map((l) => ({ id: l.id, name: l.name, city: l.location.city ?? null, lat: l.location.coords.lat, lng: l.location.coords.lng, checkIn: l.checkIn })),
    }
  })

  // every place you've lived counts, with its state and country (named after the real city around it)
  for (const h of homes) {
    if (!h.coords) continue
    const m = majorCity(h.coords, 15)
    const name = m?.name ?? h.label.split(',')[0].trim()
    const r = region({ state: m?.state ?? h.label.split(',')[1]?.trim(), country: m?.country ?? h.country ?? undefined })
    const at = { name, lat: m?.lat ?? h.coords.lat, lng: m?.lng ?? h.coords.lng }
    const have = Array.from(cities.values()).find((c) => sameCity(c, at))
    if (have) have.home = true
    else cities.set(`home:${name.toLowerCase()}|${r.country ?? ''}`, { name, state: r.state, country: r.country, lat: at.lat, lng: at.lng, trips: [], dayNumbers: new Map(), home: true })
    if (r.state) states.add(`${r.country || ''}|${r.state}`)
    if (r.country) countries.add(r.country)
  }
  // places from the photo library (outside your trips)
  for (const r of photoPlaces) {
    const reg = region({ state: r.state, country: r.country })
    if (r.kind === 'park') {
      if (!r.key.startsWith('park:')) continue
      const code = r.key.slice(5)
      const st = (reg.country === 'United States' && reg.state) || stateFromCode(npsSite(code)?.state)
      if (st) states.add(`United States|${st}`)
      countries.add('United States')
      if (!parks.has(code)) parks.set(code, { code, name: r.name, kind: r.parkKind === 'monument' ? 'monument' : 'park', state: st, country: 'United States', lat: r.lat, lng: r.lng, first: isoDate(r.firstDate), last: isoDate(r.lastDate), trips: [], source: 'photos' })
    } else {
      if (Array.from(cities.values()).some((c) => sameCity(c, r))) continue
      cities.set(r.key, { name: r.name, state: reg.state, country: reg.country, lat: r.lat, lng: r.lng, trips: [], dayNumbers: new Map(), source: 'photos', photoDays: r.days, photoVisits: Math.max(r.visits, 1), first: isoDate(r.firstDate), last: isoDate(r.lastDate) })
    }
    if (r.kind !== 'park' && reg.state) states.add(`${reg.country || ''}|${reg.state}`)
    if (r.kind !== 'park' && reg.country) countries.add(reg.country)
  }

  const places = Array.from(cities.values())
    .map(({ dayNumbers, photoDays, photoVisits, ...p }) => {
      const runs = Array.from(dayNumbers.values(), (n) => Array.from(n))
      return { ...p, visits: runs.reduce((sum, n) => sum + countStays(n), 0) || photoVisits || 0, days: runs.reduce((sum, n) => sum + n.length, 0) || photoDays || 0 }
    })
    .sort((a, b) => b.visits - a.visits || b.days - a.days)
  const parkList = Array.from(parks.values()).sort((a, b) => a.first.localeCompare(b.first))
  const sightList = Array.from(sights.values())
    // a sight that is itself an NPS site is listed as the park, not twice
    .filter((s) => !parkList.some((p) => p.name.toLowerCase() === s.name.toLowerCase()))
    .sort((a, b) => a.first.localeCompare(b.first))

  const totals = {
    trips: trips.length,
    miles: Math.round(milesBeen),
    milesDriven: Math.round(milesDriven),
    milesFlown: Math.round(milesFlown),
    places: places.length,
    cities: places.length,
    states: states.size,
    countries: countries.size,
    parks: parkList.filter((p) => p.kind === 'park').length,
    monuments: parkList.filter((p) => p.kind === 'monument').length,
    sights: sightList.length,
  }
  // the same counts per country (dashboard: United States / all / any country)
  const perCountry = new Map<string, { name: string; states: number; cities: number; parks: number; monuments: number }>()
  const pc = (name?: string) => {
    const k = name?.trim()
    if (!k) return null
    let c = perCountry.get(k)
    if (!c) perCountry.set(k, (c = { name: k, states: 0, cities: 0, parks: 0, monuments: 0 }))
    return c
  }
  for (const k of Array.from(states)) {
    const c = pc(k.split('|')[0])
    if (c) c.states++
  }
  for (const pl of places) {
    const c = pc(pl.country)
    if (c) c.cities++
  }
  for (const pk of parkList) {
    const c = pc(pk.country)
    if (c) c[pk.kind === 'park' ? 'parks' : 'monuments']++
  }
  const countryTotals = Array.from(perCountry.values()).sort((a, b) => (a.name === 'United States' ? -1 : b.name === 'United States' ? 1 : b.cities - a.cities || a.name.localeCompare(b.name)))
  if (summary) return NextResponse.json({ totals, byCountry: countryTotals })

  // per state/region: cities, sights, parks — most visited first
  type StateRow = { name: string; country: string; days: number; visits: number; first: string | null; cities: typeof places; sights: typeof sightList; parks: typeof parkList }
  const byState = new Map<string, StateRow>()
  const bucket = (state?: string, country?: string) => {
    if (!state?.trim()) return null
    const k = `${country?.trim() || ''}|${state.trim()}`
    if (!states.has(k)) return null
    let b = byState.get(k)
    if (!b) byState.set(k, (b = { name: state.trim(), country: country?.trim() || '', days: 0, visits: 0, first: null, cities: [], sights: [], parks: [] }))
    return b
  }
  for (const c of places) {
    const b = bucket(c.state, c.country)
    if (b) {
      b.cities.push(c)
      b.days += c.days
      b.visits += c.visits
    }
  }
  for (const s of sightList) bucket(s.state, s.country)?.sights.push(s)
  for (const p of parkList) bucket(p.state, p.country)?.parks.push(p)
  // states with no city (only a sight or a drive-through stop) still appear
  for (const k of Array.from(states)) {
    const [country, state] = k.split('|')
    bucket(state, country)
  }

  // first visit per state: its earliest trip day / park / photo day
  const tripStart = new Map(out.map((t) => [t.id, t.startDate]))
  const earliest = (xs: (string | null | undefined)[]) => xs.filter((x): x is string => !!x).sort()[0] ?? null
  const stateRows = Array.from(byState.values()).map((b) => ({
    ...b,
    first: earliest([...b.cities.flatMap((c) => [...c.trips.map((tr) => tripStart.get(tr.id)), c.first]), ...b.parks.map((p) => p.first), ...b.sights.map((x) => x.first)]),
  }))

  // per country: its states/regions, cities and parks
  const byCountry = new Map<string, { name: string; days: number; first: string | null; states: string[]; cities: typeof places; parks: typeof parkList }>()
  const countryOf = (name?: string) => {
    const k = name?.trim()
    if (!k) return null
    let c = byCountry.get(k)
    if (!c) byCountry.set(k, (c = { name: k, days: 0, first: null, states: [], cities: [], parks: [] }))
    return c
  }
  for (const s of stateRows) {
    const c = countryOf(s.country)
    if (!c) continue
    c.states.push(s.name)
    c.days += s.days
    c.first = earliest([c.first, s.first])
  }
  for (const pl of places) countryOf(pl.country)?.cities.push(pl)
  for (const pk of parkList) countryOf(pk.country)?.parks.push(pk)

  return NextResponse.json({
    trips: out,
    places,
    sights: sightList,
    parks: parkList,
    states: stateRows.sort((a, b) => b.days - a.days || b.cities.length - a.cities.length || a.name.localeCompare(b.name)),
    countries: Array.from(byCountry.values()).sort((a, b) => b.days - a.days || b.cities.length - a.cities.length || a.name.localeCompare(b.name)),
    byCountry: countryTotals,
    totals,
  })
})
