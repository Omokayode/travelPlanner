// 1.13.0: homes over time, world cities/airports, NPS sites, day labels, regions, photo sizes, flights
// from photo evidence, trip distances by home country. (Made-up homes: Kumasi → Accra → Denver.)
import { describe, expect, it } from 'vitest'
import { currentHome, homeLabelAt, homeLine, homeOn, homesBetween, homesFrom, normalizeSince, type HomeEntry } from './homes'
import { suggestHomes } from './homeSuggest'
import { findRuns, isFlightHop, photoDay, routeForDates, type PhotoPoint } from './photoTrips'
import { majorCity } from './majorPlaces'
import { nearestAirport } from './airports'
import { npsSiteAt, NATIONAL_PARKS, NPS_SITES } from './nps'
import { dayCities, dayHeading } from './dayLabel'
import { region, stateShort, tripStates } from './regions'
import { visitedCities } from './cities'
import { GridIndex } from './gridIndex'
import { photoSize } from '@/lib/photoUrl'
import type { Day, Place } from '@/lib/types'

const KUMASI = { lat: 6.6885, lng: -1.6244 }
const ACCRA = { lat: 5.556, lng: -0.1969 }
const DENVER = { lat: 39.7392, lng: -104.9903 }
const HOMES: HomeEntry[] = [
  { label: 'Denver, Colorado', coords: DENVER, since: '2021-06-15', country: 'United States' },
  { label: 'Kumasi, Ashanti', coords: KUMASI, since: null, country: 'Ghana' },
  { label: 'Accra, Greater Accra', coords: ACCRA, since: '2012-05-01', country: 'Ghana' },
]

let n = 0
const at = (time: string, lat: number, lng: number, city = ''): PhotoPoint => ({ assetId: `p${++n}`, date: photoDay(time), time, lat, lng, city })

describe('homes over time', () => {
  it('the home on a date, at the move boundaries', () => {
    expect(homeOn('2010-05-01', HOMES)?.label).toBe('Kumasi, Ashanti')
    expect(homeOn('2012-04-30', HOMES)?.label).toBe('Kumasi, Ashanti')
    expect(homeOn('2012-05-01', HOMES)?.label).toBe('Accra, Greater Accra')
    expect(homeOn('2021-06-14', HOMES)?.label).toBe('Accra, Greater Accra')
    expect(homeOn('2021-06-15', HOMES)?.label).toBe('Denver, Colorado')
    expect(currentHome(HOMES)?.label).toBe('Denver, Colorado')
  })
  it('homes during a stretch of dates', () => {
    expect(homesBetween('2021-06-01', '2021-06-30', HOMES).map((h) => h.label)).toEqual(['Accra, Greater Accra', 'Denver, Colorado'])
    expect(homesBetween('2018-01-01', '2018-02-01', HOMES).map((h) => h.label)).toEqual(['Accra, Greater Accra'])
  })
  it('one home city (never used the timeline) behaves as before', () => {
    const one = homesFrom(null, 'Denver, Colorado')
    expect(one).toEqual([{ label: 'Denver, Colorado', coords: null, since: null }])
    expect(homeOn('2001-01-01', one)?.label).toBe('Denver, Colorado')
    expect(homesFrom(null, null)).toEqual([])
    expect(homesFrom(HOMES, 'ignored').map((h) => h.label)).toEqual(['Kumasi, Ashanti', 'Accra, Greater Accra', 'Denver, Colorado'])
  })
  it('month-only dates mean the 1st', () => {
    expect(normalizeSince('2012-05')).toBe('2012-05-01')
    expect(normalizeSince('2021-06-15')).toBe('2021-06-15')
    expect(normalizeSince('May 2012')).toBeNull()
  })
  it('the home city never counts as visited while you lived there', () => {
    const p = (name: string, state: string) => ({ id: name, name, category: 'city', location: { name, city: name, state, coords: { lat: 0, lng: 0 } }, visited: true }) as Place
    const days = [
      { dayNumber: 1, date: '2019-03-01', visited: true, places: [p('Accra', 'Greater Accra'), p('Tamale', 'Northern')] },
      { dayNumber: 2, date: '2023-03-01', visited: true, places: [p('Accra', 'Greater Accra')] },
    ] as Pick<Day, 'dayNumber' | 'date' | 'visited' | 'places'>[]
    // a 2023 visit to Accra (after moving away) counts; 2019 (living there) doesn't
    expect(visitedCities(days, homeLabelAt(HOMES))).toEqual(['Tamale, Northern', 'Accra, Greater Accra'])
    expect(visitedCities(days, 'Accra, Greater Accra')).toEqual(['Tamale, Northern'])
  })
})

describe('photo trips from an earlier home (world cities and airports)', () => {
  const line = homeLine(HOMES)!
  // 2019: Accra → Tamale for two days → Accra
  const PHOTOS = [
    at('2019-03-01T08:00:00', 5.57, -0.2, 'Accra'), // home
    at('2019-03-01T15:00:00', 9.4, -0.84, 'Tamale'),
    at('2019-03-02T12:00:00', 9.41, -0.85, 'Tamale'),
    at('2019-03-03T18:00:00', 5.56, -0.19, 'Accra'), // home again
  ]
  it('names world cities and airports', () => {
    expect(majorCity({ lat: 5.57, lng: -0.2 })?.name).toBe('Accra')
    expect(majorCity({ lat: 5.57, lng: -0.2 })?.country).toBe('Ghana')
    expect(nearestAirport({ lat: 5.6, lng: -0.17 }, 5)?.airport.iata).toBe('ACC')
    expect(nearestAirport({ lat: 48.73, lng: 2.37 }, 5)?.airport.country).toBe('France')
  })
  it('a trip found in 2019 photos starts and ends at Accra, not today’s home', () => {
    const runs = findRuns(PHOTOS, line, [], { minMiles: 100 })
    expect(runs).toHaveLength(1)
    const r = runs[0]
    expect(r.from.label).toBe('Accra, Greater Accra')
    expect(r.to.label).toBe('Accra, Greater Accra')
    expect(r.days.flatMap((d) => d.cities.map((c) => c.city))).toContain('Tamale')
  })
  it('with only today’s home the same photos look like a trip from Denver (why the timeline matters)', () => {
    const r = routeForDates(PHOTOS, { label: 'Denver, Colorado', coords: DENVER }, '2019-03-01', '2019-03-03')!
    expect(r.days[0].cities.some((c) => c.city === 'Accra')).toBe(true)
  })
  it('a scan across a move uses the home of each date', () => {
    const move = [
      at('2021-06-05T12:00:00', 9.4, -0.84, 'Tamale'), // from Accra → a trip
      at('2021-06-20T12:00:00', 39.74, -104.99, 'Denver'), // home now → nothing
      at('2021-07-02T12:00:00', 38.83, -104.82, 'Colorado Springs'), // under 100 mi from Denver → nothing
      at('2021-07-10T12:00:00', 40.76, -111.89, 'Salt Lake City'), // a trip from Denver
    ]
    const runs = findRuns(move, line, [], { minMiles: 100 })
    expect(runs.map((r) => r.start)).toEqual(['2021-06-05', '2021-07-10'])
    expect(runs[0].from.label).toBe('Accra, Greater Accra')
    expect(runs[1].from.label).toBe('Denver, Colorado')
  })
  it('the world city index stays fast', () => {
    const t = Date.now()
    for (let i = 0; i < 10_000; i++) majorCity({ lat: -60 + (i % 120), lng: -170 + ((i * 7) % 340) })
    expect(Date.now() - t).toBeLessThan(1000)
  })
})

describe('trip distances scale with the home country', () => {
  it('from a home in Ghana an 80-mile trip counts; from a large country it does not', () => {
    const capeCoast = [at('2020-05-02T12:00:00', 5.106, -1.246, 'Cape Coast'), at('2020-05-02T16:00:00', 5.11, -1.25, 'Cape Coast')]
    const accra = { label: 'Accra, Greater Accra', coords: ACCRA, compact: true }
    expect(findRuns(capeCoast, accra, []).map((r) => r.days.flatMap((d) => d.cities.map((c) => c.city)))).toEqual([['Accra', 'Cape Coast', 'Accra']])
    expect(findRuns(capeCoast, { ...accra, compact: false }, [])).toEqual([])
    expect(homeLine([{ label: 'Accra, Greater Accra', coords: ACCRA, since: null, country: 'Ghana' }])!('2020-05-02').compact).toBe(true)
    expect(homeLine([{ label: 'Denver, Colorado', coords: DENVER, since: null, country: 'United States' }])!('2020-05-02').compact).toBeUndefined()
  })
})

describe('homes suggested from night photos', () => {
  it('a move shows as a new home from its first month', () => {
    const photos: { time: string; lat: number; lng: number }[] = []
    const month = (y: number, m: number, p: { lat: number; lng: number }) => {
      for (let i = 1; i <= 10; i++) photos.push({ time: `${y}-${String(m).padStart(2, '0')}-${String(i).padStart(2, '0')}T22:00:00`, ...p })
    }
    for (let m = 1; m <= 5; m++) month(2021, m, ACCRA)
    month(2021, 6, { lat: 9.4, lng: -0.84 }) // a month away — not a home
    for (let m = 7; m <= 12; m++) month(2021, m, DENVER)
    photos.push({ time: '2021-10-05T13:00:00', ...ACCRA }) // daytime photos don't count
    expect(suggestHomes(photos).map((h) => [h.label, h.since])).toEqual([
      ['Accra, Greater Accra', null],
      ['Denver, Colorado', '2021-07-01'],
    ])
  })
})

describe('National Park Service sites', () => {
  it('the data has the 63 National Parks', () => {
    expect(NATIONAL_PARKS).toHaveLength(63)
    expect(NPS_SITES.length).toBeGreaterThan(400)
  })
  it('a point inside a site is at it; a city centre is not', () => {
    expect(npsSiteAt({ lat: 44.46, lng: -110.83 })?.code).toBe('YELL') // Old Faithful
    expect(npsSiteAt({ lat: 35.6, lng: -83.5 })?.kind).toBe('park') // Great Smoky Mountains
    expect(npsSiteAt({ lat: 40.6892, lng: -74.0445 })?.code).toBe('STLI') // Liberty Island
    expect(npsSiteAt({ lat: 38.6247, lng: -90.1848 })?.code).toBe('JEFF') // Gateway Arch
    expect(npsSiteAt({ lat: 39.7392, lng: -104.9903 })).toBeNull() // downtown Denver
  })
})

describe('day labels', () => {
  const p = (name: string, category: Place['category'] = 'city', city?: string) =>
    ({ id: name, name, category, location: { name, city: city ?? (category === 'city' ? name : undefined), state: 'California', coords: { lat: 0, lng: 0 } } }) as Place
  it('date and cities, not "Day 3"', () => {
    const d = { date: '2026-06-08', title: undefined, places: [p('San Francisco (SFO)', 'airport', 'San Francisco'), p('San Jose'), p('Winchester House', 'attraction'), p('Palo Alto'), p('San Jose')] }
    expect(dayCities(d)).toEqual(['San Francisco', 'San Jose', 'Palo Alto'])
    expect(dayHeading(d)).toBe('Mon, Jun 8 · San Francisco, San Jose, Palo Alto')
    expect(dayHeading({ ...d, title: 'Bay day' })).toBe('Mon, Jun 8 · Bay day')
    expect(dayHeading({ date: '2026-06-09', places: [] })).toBe('Tue, Jun 9')
  })
})

describe('regions and photo sizes', () => {
  it('one spelling of the US', () => {
    expect(region({ state: 'Colorado' })).toEqual({ state: 'Colorado', country: 'United States' })
    expect(region({ state: 'Texas', country: 'USA' })).toEqual({ state: 'Texas', country: 'United States' })
    expect(region({ state: 'Bavaria', country: 'Germany' })).toEqual({ state: 'Bavaria', country: 'Germany' })
    expect(stateShort('Texas')).toBe('TX')
    expect(stateShort('Bavaria')).toBe('Bavaria')
    expect(tripStates(['Houston, Texas', 'Austin, Texas', 'Little Rock, Arkansas', 'Somewhere'])).toEqual(['Texas', 'Arkansas'])
  })
  it('cards and lists ask for smaller copies of a cover', () => {
    const u = '/api/immich/assets/d099d294-ab8a-4eed-8420-91e808815ebb/thumbnail'
    expect(photoSize(u, 'card')).toBe('/api/immich/assets/d099d294-ab8a-4eed-8420-91e808815ebb/card')
    expect(photoSize(u, 'small')).toBe('/api/immich/assets/d099d294-ab8a-4eed-8420-91e808815ebb/small')
    expect(photoSize('https://example.com/x.jpg', 'card')).toBe('https://example.com/x.jpg')
    expect(photoSize('', 'card')).toBeNull()
  })
  it('the grid index finds points across the date line', () => {
    const idx = new GridIndex([{ lat: 0, lng: 179.9 }, { lat: 0, lng: -179.9 }, { lat: 10, lng: 0 }])
    expect(idx.near({ lat: 0, lng: 179.95 }, 20)).toHaveLength(2)
  })
})

describe('flights come from the photos, not a flat distance', () => {
  it('airports and speed decide', () => {
    const DEN = { lat: 39.86, lng: -104.67, airport: { iata: 'DEN', name: 'Denver' }, last: '2025-11-21T09:00:00' }
    const ORLANDO = { lat: 28.54, lng: -81.38, first: '2025-11-21T14:00:00' }
    expect(isFlightHop(DEN, ORLANDO)).toBe(true) // airport photo, 1,550 mi in 5 h
    expect(isFlightHop({ ...DEN, airport: undefined }, ORLANDO)).toBe(true) // no airport photo, but 300 mph
    expect(isFlightHop({ ...DEN, airport: undefined }, { ...ORLANDO, first: '2025-11-25T14:00:00' })).toBe(false) // 4 days later: could be a drive
    const CHICAGO = { lat: 41.88, lng: -87.63, last: '2025-05-01T09:00:00' }
    expect(isFlightHop(CHICAGO, { lat: 38.63, lng: -90.2, first: '2025-05-01T14:30:00' })).toBe(false) // 260 mi in 5.5 h: driving
    expect(isFlightHop({ ...CHICAGO, airport: { iata: 'ORD', name: "O'Hare" } }, { lat: 38.75, lng: -90.37, airport: { iata: 'STL', name: 'St. Louis' } })).toBe(true) // airport to airport
    // no photo time (a home assumed at the start): only very long hops
    expect(isFlightHop({ lat: 39.74, lng: -104.99 }, { lat: 28.54, lng: -81.38 })).toBe(true)
    expect(isFlightHop({ lat: 39.74, lng: -104.99 }, { lat: 35.08, lng: -106.65 })).toBe(false)
  })
})
