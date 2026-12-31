import { describe, expect, it } from 'vitest'
import { findRuns, photoDay, routeForDates, type PhotoPoint } from './photoTrips'
import { airportVisits, checkTrip, extendDates } from './photoCheck'
import { nearestAirports } from './airports'
import { rankCovers, type CoverPhoto } from './covers'
import type { Day, Place } from '@/lib/types'

const HOME = { label: 'Homeville, Wisconsin', coords: { lat: 43.04, lng: -87.91 } } // a Midwest city
let n = 0
const at = (time: string, lat: number, lng: number, city: string, state = ''): PhotoPoint => ({ assetId: `p${++n}`, date: photoDay(time), time, lat, lng, city, state })
const place = (id: string, name: string, lat: number, lng: number, mode?: 'drive' | 'flight', category: Place['category'] = 'city'): Place =>
  ({ id, name, category, location: { name, city: category === 'city' ? name : undefined, coords: { lat, lng } }, travel: mode ? { mode, auto: true } : undefined, visited: true }) as Place
const day = (dayNumber: number, date: string, places: Place[]) => ({ dayNumber, date, places }) as Pick<Day, 'dayNumber' | 'date' | 'places'>

// a hand-made trip: home → San Francisco (a flight between cities), a day in San Francisco
const TRIP = [
  day(1, '2026-06-08', [place('a', 'Homeville', 43.0389, -87.9065), place('b', 'San Francisco', 37.7749, -122.4194, 'flight')]),
  day(2, '2026-06-09', [place('c', 'San Francisco', 37.7749, -122.4194)]),
]
const PHOTOS = [
  at('2026-06-08T13:56:00', 41.99, -87.87, 'Rosemont', 'Illinois'), // at O'Hare
  at('2026-06-08T18:10:00', 37.6, -122.39, 'Millbrae', 'California'), // at SFO
  at('2026-06-08T20:00:00', 37.78, -122.42, 'San Francisco', 'California'),
  ...[0, 1, 2, 3, 4].map((i) => at(`2026-06-09T1${i}:00:00`, 37.44, -122.14, 'Palo Alto', 'California')), // 4 hours there
  at('2026-06-09T15:00:00', 37.78, -122.42, 'San Francisco', 'California'),
]

describe('routeForDates', () => {
  it('is the same route Find trips builds for a run', () => {
    const run = findRuns(PHOTOS, HOME, [])[0]
    const r = routeForDates(PHOTOS, HOME, run.start, run.end, 200)!
    expect(r.days).toEqual(run.days)
    expect(r.from).toEqual(run.from)
  })
  it('a fixed range: photos near home are home, the airports come from the photos', () => {
    const r = routeForDates(PHOTOS, HOME, '2026-06-08', '2026-06-09')!
    expect(r.days[0].cities.map((c) => c.city)).toEqual(['Homeville', 'Chicago (ORD)', 'San Francisco (SFO)', 'San Francisco'])
    // no photo after the trip: home assumed, flown back from the airport nearest the last place
    expect(r.days[1].cities.map((c) => c.city)).toEqual(['Palo Alto', 'San Francisco', 'San Francisco (SFO)', 'Milwaukee (MKE)', 'Homeville'])
    expect(routeForDates(PHOTOS, HOME, '2026-07-01', '2026-07-02')).toBeNull()
  })
})

describe('checkTrip', () => {
  const route = routeForDates(PHOTOS, HOME, '2026-06-08', '2026-06-09')
  const s = checkTrip(TRIP, route, { home: HOME.coords, visits: airportVisits(PHOTOS) })
  it('airports from the photos: O’Hare (not the nearest, MKE) and SFO (not Oakland)', () => {
    const from = s.find((x) => x.id === 'airport:b:from')
    const to = s.find((x) => x.id === 'airport:b:to')
    expect(from && 'choice' in from && from.choice).toBe('ORD')
    expect(from && 'choices' in from && from.choices.map((c) => c.iata)).toContain('MKE')
    expect(to && 'choice' in to && to.choice).toBe('SFO')
  })
  it('a missing town, after the place it follows', () => {
    const add = s.filter((x) => x.kind === 'add-place')
    expect(add.map((x) => x.text)).toEqual(['Add Palo Alto, California — 5 photos there'])
    expect(add[0].kind === 'add-place' && add[0].afterPlaceId).toBe(null)
  })
  it('no start/end from an assumed home, nothing about towns already there', () => {
    expect(s.some((x) => x.kind === 'start' || x.kind === 'end')).toBe(false)
    expect(s.some((x) => x.kind === 'add-place' && /Rosemont|San Francisco/.test(x.text))).toBe(false)
  })
  it('a long drive becomes a flight; without photos only flights and airports', () => {
    const drive = [day(1, '2026-06-08', [place('a', 'Homeville', 43.0389, -87.9065), place('b', 'San Francisco', 37.7749, -122.4194, 'drive')])]
    const t = checkTrip(drive, null)
    expect(t.map((x) => x.kind).sort()).toEqual(['airport', 'airport', 'flight'])
    expect(checkTrip([day(1, '2026-06-08', [place('a', 'Homeville', 43.0389, -87.9065), place('d', 'Madison', 43.07, -89.4, 'drive')])], null)).toEqual([])
  })
  it('the start the photos show (a photo before the trip)', () => {
    // at O'Hare late the evening before, landed at SFO next morning
    const photos = [at('2026-06-07T23:30:00', 41.99, -87.87, 'Rosemont', 'Illinois'), at('2026-06-08T08:00:00', 37.6, -122.39, 'Millbrae', 'California'), ...PHOTOS.slice(2)]
    const r = routeForDates(photos, HOME, '2026-06-08', '2026-06-09')
    const t = checkTrip([day(1, '2026-06-08', [place('b', 'San Francisco', 37.7749, -122.4194)]), TRIP[1]], r, { home: HOME.coords })
    expect(checkTrip(TRIP, r, { home: HOME.coords }).some((x) => x.kind === 'start')).toBe(false) // already starts at home
    const start = t.find((x) => x.kind === 'start')
    expect(start?.text).toMatch(/^Start from home, via Chicago \(ORD\)/)
  })
})

describe('extendDates', () => {
  it('far-from-home photos just before the start: start earlier (never later)', () => {
    const photos = [at('2026-06-07T12:00:00', 37.78, -122.42, 'San Francisco'), ...PHOTOS]
    expect(extendDates(photos, HOME, '2026-06-08', '2026-06-09')).toEqual({ start: '2026-06-07' })
    expect(extendDates(PHOTOS, HOME, '2026-06-08', '2026-06-09')).toEqual({})
  })
})

describe('nearestAirports', () => {
  it('nearest first, medium/large only', () => {
    const a = nearestAirports({ lat: 37.7749, lng: -122.4194 }, 60)
    expect(a.map((x) => x.airport.iata)).toEqual(expect.arrayContaining(['SFO', 'OAK']))
    expect(a.length).toBeLessThanOrEqual(3)
  })
})

describe('rankCovers', () => {
  const ph = (id: string, date: string, extra: Partial<CoverPhoto>, lat = 37.8, lng = -122.47): CoverPhoto =>
    ({ assetId: id, date, time: `${date}T12:00:00`, lat, lng, ...extra }) as CoverPhoto
  it('favourites and scenic shots first, landscape over portrait, never home or an airport, two a day', () => {
    const photos = [
      ph('portrait', '2026-06-09', { width: 3000, height: 4000 }),
      ph('wide', '2026-06-09', { width: 4000, height: 3000 }),
      ph('fav', '2026-06-10', { favorite: true, width: 3000, height: 4000 }),
      ph('smart', '2026-06-09', { smartRank: 0, width: 4000, height: 3000 }),
      ph('home', '2026-06-09', { favorite: true }, 43.05, -87.9),
      ph('airport', '2026-06-09', { favorite: true }, 37.6189, -122.3749),
    ]
    expect(rankCovers(photos, HOME.coords).map((p) => p.assetId)).toEqual(['fav', 'smart', 'wide'])
  })
})

describe('only places you spent time in', () => {
  it('a town passed with a photo or two is not suggested; nearby neighbourhoods are one area', () => {
    const photos = [
      at('2026-06-09T09:00:00', 37.34, -121.89, 'San Jose', 'California'),
      at('2026-06-09T09:20:00', 37.29, -121.95, 'Campbell', 'California'),
      at('2026-06-09T09:40:00', 37.29, -121.95, 'Campbell', 'California'),
      at('2026-06-09T10:00:00', 37.32, -122.03, 'Cupertino', 'California'),
      at('2026-06-09T10:30:00', 37.32, -122.03, 'Cupertino', 'California'),
      at('2026-06-09T13:00:00', 37.64, -121.0, 'Escalon', 'California'), // a photo on the way
      ...PHOTOS.slice(0, 3),
    ]
    const r = routeForDates(photos, HOME, '2026-06-08', '2026-06-09')
    const add = checkTrip(TRIP, r, { home: HOME.coords }).filter((x) => x.kind === 'add-place')
    expect(add.map((x) => x.text)).toEqual(['Add San Jose, California — 5 photos there']) // Campbell, Cupertino → San Jose
  })
})

describe('real cities, not neighbourhoods', () => {
  it('suburbs become the big city, a sizeable city stays, villages are dropped, downtown stays next to its airport', async () => {
    const { toMajorCities } = await import('./photoTrips')
    const c = (city: string, lat: number, lng: number) => ({ city, label: city, lat, lng, photos: 3, sampleAssetId: 'x' })
    const out = toMajorCities([c('Tangelo Park', 28.45, -81.45), c('Doctor Phillips', 28.45, -81.49), c('Palo Alto', 37.44, -122.14), c('Greeley Hill', 37.75, -120.11), c('Dallas', 32.78, -96.8)])
    expect(out.map((x) => [x.city, x.photos])).toEqual([['Orlando', 6], ['Palo Alto', 3], ['Dallas', 3]])
  })
})
