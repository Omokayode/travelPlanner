// lib/server/photoCheck.ts — "Check with photos" on a trip: the route its photos show
// (routeForDates, your own photos only) compared with the trip (lib/domain/photoCheck checkTrip),
// and applying the suggestions you ticked. Adds days, places, airports and flight modes; never
// deletes anything, and keeps every price, note and booking detail you entered.
import 'server-only'
import { randomUUID } from 'node:crypto'
import prisma from '@/lib/db'
import { HttpError, notFound } from '@/lib/http'
import { getImmichConfig } from '@/lib/immich'
import { AIRPORTS, airportPlaceName } from '@/lib/domain/airports'
import { airportVisits, checkTrip, extendDates, type Suggestion } from '@/lib/domain/photoCheck'
import { addDays, routeForDates, type PhotoCity } from '@/lib/domain/photoTrips'
import { homeTimeline, ownPhotos, photoPoints, type PhotoSource } from '@/lib/server/photoTrips'
import { addAttractions } from '@/lib/server/attractions'
import { dayInclude, dbDate, isoDate, recomputeVisitedCities, replaceDayPlaces, toDay } from '@/lib/server/store'
import { previousDayEnd } from './overnight'
import { planTravel } from '@/lib/server/travel'
import { placeSchema, type PlaceInput } from '@/lib/schemas'
import type { Vehicle } from '@/lib/types'

export interface PhotoCheck {
  /** which photos counted; null when Immich isn't set up (airport and flight suggestions only) */
  source: PhotoSource | null
  photos: number
  suggestions: Suggestion[]
  /** day number → date, to name the days ("Sat, Jun 8") */
  dates: Record<number, string>
}

async function loadTrip(tripId: string) {
  const trip = await prisma.trip.findUnique({ where: { id: tripId }, include: { days: { include: dayInclude, orderBy: { dayNumber: 'asc' } } } })
  if (!trip) throw notFound()
  return trip
}

/** Suggestions for a trip from its photos (dates ±3 days read, only that). */
export async function photoCheck(tripId: string, onProgress?: (msg: string) => void): Promise<PhotoCheck> {
  const trip = await loadTrip(tripId)
  const days = trip.days.map(toDay)
  const start = isoDate(trip.startDate)
  const end = isoDate(trip.endDate)
  const cfg = await getImmichConfig()
  const homes = await homeTimeline()
  const home = homes?.(start) ?? null
  const dates = Object.fromEntries(days.map((d) => [d.dayNumber, d.date]))
  if (!cfg || !homes || !home) return { source: null, photos: 0, suggestions: checkTrip(days, null, { home: home?.coords }), dates }
  onProgress?.('Reading the photos from those days…')
  const points = await photoPoints(cfg, addDays(start, -3), addDays(end, 3))
  onProgress?.('Keeping your own photos…')
  const own = await ownPhotos(cfg, points, addDays(start, -3), addDays(end, 3))
  const base = routeForDates(own.points, homes, start, end)
  onProgress?.('Looking for well-known places in your photos…')
  const route = base ? await addAttractions(base, own.points, home) : null
  const extend = extendDates(own.points, home, start, end)
  const suggestions = checkTrip(days, route, { extend, home: home.coords, visits: airportVisits(own.points) })
  return { source: own.source, photos: own.points.filter((p) => p.date >= start && p.date <= end).length, suggestions, dates }
}

/** A photo town or airport as a place on the trip. */
function placeFor(c: PhotoCity, visited: boolean, travel?: PlaceInput['travel']): PlaceInput {
  const coords = { lat: c.lat, lng: c.lng }
  return placeSchema.parse({
    id: randomUUID(),
    name: c.city,
    category: c.airport ? 'airport' : c.attraction ? c.attraction.category : 'city',
    location: c.airport
      ? { name: `${c.airport.name} (${c.airport.iata})`, state: c.state ?? undefined, country: c.country ?? undefined, coords }
      : c.attraction
        ? { name: c.attraction.name, coords }
        : { name: c.city, city: c.city, state: c.state ?? undefined, country: c.country ?? undefined, coords },
    travel,
    visited,
    notes: 'Added from photos',
  })
}

function airportPlace(iata: string, visited: boolean, travel?: PlaceInput['travel']): PlaceInput | null {
  const a = AIRPORTS.find((x) => x.iata === iata)
  if (!a) return null
  const label = airportPlaceName(a)
  return placeFor({ city: label, state: a.state || undefined, country: a.country, label, lat: a.lat, lng: a.lng, photos: 0, sampleAssetId: '', airport: { iata: a.iata, name: a.name } }, visited, travel)
}

/** Empty days before day 1 / after the last day, so the trip covers `start`…`end` (never removes any). */
async function extendTrip(tripId: string, start: string | undefined, end: string | undefined) {
  await prisma.$transaction(async (tx) => {
    const trip = await tx.trip.findUnique({ where: { id: tripId }, include: { days: { orderBy: { dayNumber: 'desc' }, select: { id: true, dayNumber: true, date: true } } } })
    if (!trip) throw notFound()
    const curStart = isoDate(trip.startDate)
    const curEnd = isoDate(trip.endDate)
    const before: string[] = []
    if (start && start < curStart) for (let d = start; d < curStart; d = addDays(d, 1)) before.push(d)
    // renumber from the last day down so day numbers never clash
    if (before.length) for (const d of trip.days) await tx.day.update({ where: { id: d.id }, data: { dayNumber: d.dayNumber + before.length } })
    for (let i = 0; i < before.length; i++) await tx.day.create({ data: { id: randomUUID(), tripId, date: dbDate(before[i]), dayNumber: i + 1, visited: true } })
    let n = trip.days.length + before.length
    if (end && end > curEnd) for (let d = addDays(curEnd, 1); d <= end; d = addDays(d, 1)) await tx.day.create({ data: { id: randomUUID(), tripId, date: dbDate(d), dayNumber: ++n, visited: true } })
    await tx.trip.update({ where: { id: tripId }, data: { startDate: dbDate(start && start < curStart ? start : curStart), endDate: dbDate(end && end > curEnd ? end : curEnd) } })
  })
}

/** Apply the ticked suggestions (worked out again here); `airports` = the airport picked per suggestion id. */
export async function applyPhotoCheck(tripId: string, ids: string[], airports: Record<string, string>) {
  const check = await photoCheck(tripId)
  const chosen = check.suggestions.filter((s) => ids.includes(s.id))
  if (!chosen.length) throw new HttpError(400, 'Those suggestions no longer apply — check again')
  const before = await loadTrip(tripId)
  const dayIdOf = new Map(before.days.map((d) => [d.dayNumber, d.id]))

  const dates = chosen.find((s): s is Extract<Suggestion, { kind: 'dates' }> => s.kind === 'dates')
  if (dates) await extendTrip(tripId, dates.start, dates.end)

  const trip = dates ? await loadTrip(tripId) : before
  const settings = await prisma.appSettings.findUnique({ where: { id: 'singleton' }, select: { gasPriceRegular: true, gasPricePremium: true, gasPriceDiesel: true } })
  const byDay = new Map<string, Suggestion[]>()
  for (const s of chosen) {
    if (s.kind === 'dates') continue
    const id = dayIdOf.get(s.dayNumber)
    if (id) byDay.set(id, [...(byDay.get(id) ?? []), s])
  }
  const planned: { dayId: string; places: Awaited<ReturnType<typeof planTravel>> }[] = []
  let added = 0
  for (const [dayId, list] of Array.from(byDay.entries())) {
    const row = trip.days.find((d) => d.id === dayId)
    if (!row) continue
    const day = toDay(row)
    let places = day.places.map((p) => placeSchema.parse(p))
    const v = day.visited ?? false
    const indexOf = (id: string | null) => (id ? places.findIndex((p) => p.id === id) : -1)
    // flights first (a mode), then airports around them, then towns, then start/end
    for (const s of list) {
      if (s.kind !== 'flight') continue
      const i = indexOf(s.placeId)
      if (i > 0) places[i] = { ...places[i], travel: { mode: 'flight', auto: true } }
    }
    for (const s of list) {
      if (s.kind !== 'airport') continue
      const i = indexOf(s.placeId)
      const iata = airports[s.id] && s.choices.some((c) => c.iata === airports[s.id]) ? airports[s.id] : s.choice
      if (i <= 0) continue
      if (s.side === 'from') {
        const a = airportPlace(iata, v, { mode: 'drive', auto: true })
        if (a) {
          places.splice(i, 0, a)
          added++
        }
      } else {
        // the flight now lands at the airport; the town is a drive from it
        const flight = places[i].travel
        const a = airportPlace(iata, v, flight ? { ...flight, mode: 'flight', distance: undefined, duration: undefined, routeCoords: undefined } : { mode: 'flight', auto: true })
        if (a) {
          places[i] = { ...places[i], travel: { mode: 'drive', auto: true } }
          places.splice(i, 0, a)
          added++
        }
      }
    }
    for (const s of list) {
      if (s.kind !== 'replace-place') continue
      const i = indexOf(s.placeId)
      // the photo town takes the place's spot and keeps how you got there
      if (i >= 0) places[i] = { ...placeFor(s.city, places[i].visited ?? v, places[i].travel), id: places[i].id, arriveTime: places[i].arriveTime, stayMinutes: places[i].stayMinutes }
    }
    for (const s of list) {
      if (s.kind !== 'add-place') continue
      const at = indexOf(s.afterPlaceId)
      const p = placeFor(s.city, v, { mode: 'drive', auto: true })
      places.splice(at >= 0 ? at + 1 : places.length, 0, p)
      added++
    }
    for (const s of list) {
      if (s.kind !== 'start' && s.kind !== 'end') continue
      const fresh = s.cities.filter((c) => !places.some((p) => p.name.toLowerCase() === c.city.toLowerCase())).map((c) => placeFor(c, v, { mode: 'drive', auto: true }))
      places = s.kind === 'start' ? [...fresh, ...places] : [...places, ...fresh]
      added += fresh.length
    }
    // a new first place has no travel to it (an overnight leg into the place that was first stays)
    if (places[0]?.travel && places[0].id !== day.places[0]?.id) places[0] = { ...places[0], travel: undefined }
    const stored = new Map(row.places.map((p) => [p.id, { key: p.travelKey, mode: p.travelMode }]))
    planned.push({ dayId, places: await planTravel(places, { vehicle: trip.vehicle as Vehicle | null, gas: settings, stored, before: await previousDayEnd(tripId, day.dayNumber) }) })
  }
  await prisma.$transaction(async (tx) => {
    for (const p of planned) await replaceDayPlaces(tx, p.dayId, p.places)
    await recomputeVisitedCities(tx, tripId)
  })
  return { applied: chosen.length, placesAdded: added, datesChanged: !!dates }
}
