// GET /api/map — everything Where I've been (and the dashboard counts) need in one go:
//   trips     every trip's routes (thinned out; flights as great-circle arcs), stops and lodgings
//   places    cities you have been (visits = separate stays, plus days spent there; never the home
//             city of that day — Settings → Where you've lived)
//   states    per state/region: its cities, sights and National Park Service sites, most visited first
//   parks     NPS sites you've been to (lib/domain/nps.ts: a place inside one; kind park / monument)
//   totals    trips, miles, cities, states, countries, parks, monuments, sights
// "Been" counts only days marked as visited. ?summary=1 → totals only (the dashboard).
import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/db'
import { handler } from '@/lib/http'
import { toTrip, tripInclude } from '@/lib/server/store'
import { cityLabel, cityName, countStays } from '@/lib/domain/cities'
import { airportLabel, flightArc } from '@/lib/domain/geo'
import { homeLabelAt, homesFrom } from '@/lib/domain/homes'
import { npsSiteAt } from '@/lib/domain/nps'
import { region } from '@/lib/domain/regions'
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
}

const addTrip = (list: TripRef[], t: TripRef) => {
  if (!list.some((x) => x.id === t.id)) list.push(t)
}

export const GET = handler(async (req: NextRequest) => {
  const summary = req.nextUrl.searchParams.get('summary') === '1'
  const [trips, settings] = await Promise.all([
    prisma.trip.findMany({ orderBy: { startDate: 'asc' }, include: tripInclude }),
    prisma.appSettings.findUnique({ where: { id: 'singleton' }, select: { homeCity: true, homes: true } }),
  ])
  const homeOn = homeLabelAt(homesFrom(settings?.homes, settings?.homeCity))

  const cities = new Map<string, CityAcc>()
  const sights = new Map<string, SightAcc>()
  const parks = new Map<string, ParkAcc>()
  const states = new Set<string>()
  const countries = new Set<string>()
  let milesBeen = 0

  const regionKey = (p: Pick<Place, 'location'>) => {
    const r = region(p.location)
    return r.state ? `${r.country || ''}|${r.state}` : null
  }

  const out = trips.map(toTrip).map((t, i) => {
    const ref = { id: t.id, name: t.name }
    let miles = 0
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
          if (d.visited) milesBeen += p.travel.distance || 0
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
        const atHome = !!label && label.toLowerCase() === home
        if (!atHome) {
          const rk = regionKey(p)
          if (rk) states.add(rk)
          if (country) countries.add(country)
        }
        if (SIGHTS.has(p.category)) {
          const key = `${p.name.toLowerCase()}|${p.location.state ?? ''}`
          const s = sights.get(key) ?? { name: p.name, state, country, category: p.category, lat: c.lat, lng: c.lng, first: d.date, trips: [] }
          addTrip(s.trips, ref)
          sights.set(key, s)
        }
        if (!NOT_A_VISIT.has(p.category)) {
          const site = npsSiteAt(c)
          if (site) {
            const park = parks.get(site.code) ?? { code: site.code, name: site.name, kind: site.kind, state, country, lat: site.lat, lng: site.lng, first: d.date, trips: [] }
            addTrip(park.trips, ref)
            parks.set(site.code, park)
          }
        }
        if (!label || atHome) return
        const key = label.toLowerCase()
        const entry = cities.get(key) ?? { name: cityName(label), state, country, lat: c.lat, lng: c.lng, trips: [], dayNumbers: new Map<string, Set<number>>() }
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
      daysVisited: t.days.filter((d) => d.visited).length,
      days: t.days.length,
      legs,
      stops,
      lodgings: summary ? [] : t.lodgings.map((l) => ({ id: l.id, name: l.name, city: l.location.city ?? null, lat: l.location.coords.lat, lng: l.location.coords.lng, checkIn: l.checkIn })),
    }
  })

  const places = Array.from(cities.values())
    .map(({ dayNumbers, ...p }) => {
      const runs = Array.from(dayNumbers.values(), (n) => Array.from(n))
      return { ...p, visits: runs.reduce((sum, n) => sum + countStays(n), 0), days: runs.reduce((sum, n) => sum + n.length, 0) }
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
    places: places.length,
    cities: places.length,
    states: states.size,
    countries: countries.size,
    parks: parkList.filter((p) => p.kind === 'park').length,
    monuments: parkList.filter((p) => p.kind === 'monument').length,
    sights: sightList.length,
  }
  if (summary) return NextResponse.json({ totals })

  // per state/region: cities, sights, parks — most visited first
  type StateRow = { name: string; country: string; days: number; visits: number; cities: typeof places; sights: typeof sightList; parks: typeof parkList }
  const byState = new Map<string, StateRow>()
  const bucket = (state?: string, country?: string) => {
    if (!state?.trim()) return null
    const k = `${country?.trim() || ''}|${state.trim()}`
    if (!states.has(k)) return null
    let b = byState.get(k)
    if (!b) byState.set(k, (b = { name: state.trim(), country: country?.trim() || '', days: 0, visits: 0, cities: [], sights: [], parks: [] }))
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

  return NextResponse.json({
    trips: out,
    places,
    sights: sightList,
    parks: parkList,
    states: Array.from(byState.values()).sort((a, b) => b.days - a.days || b.cities.length - a.cities.length || a.name.localeCompare(b.name)),
    totals,
  })
})
