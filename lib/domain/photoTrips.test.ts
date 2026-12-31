import { describe, expect, it } from 'vitest'
import { cameraCounts, cameraName, citiesOfDay, dropInFlight, findRuns, hopMode, monthCameraPhotos, nightsAway, photoDay, stayTowns, suggestForTrip, toMajorCities, type PhotoPoint } from './photoTrips'

const HOME = { label: 'Homeville, Wisconsin', coords: { lat: 43.04, lng: -87.91 } } // a Midwest city
const FAY = { lat: 36.06, lng: -94.16, city: 'Fayetteville', state: 'Arkansas', country: 'United States' }
const DAL = { lat: 32.78, lng: -96.8, city: 'Dallas', state: 'Texas', country: 'United States' }
const NEAR = { lat: 42.9, lng: -88.0, city: 'Greenfield', state: 'Wisconsin', country: 'United States' }

let n = 0
const pt = (date: string, hhmm: string, at: Omit<PhotoPoint, 'assetId' | 'date' | 'time'>): PhotoPoint => ({
  assetId: `a${++n}`, date, time: `${date}T${hhmm}:00`, ...at,
})

describe('citiesOfDay', () => {
  it('orders cities by the first photo and counts photos', () => {
    const c = citiesOfDay([pt('2026-03-01', '15:00', DAL), pt('2026-03-01', '09:00', FAY), pt('2026-03-01', '10:00', FAY)])
    expect(c.map((x) => x.label)).toEqual(['Fayetteville, Arkansas', 'Dallas, Texas'])
    expect(c[0].photos).toBe(2)
  })
  it('skips photos without a city', () => {
    expect(citiesOfDay([pt('2026-03-01', '09:00', { lat: 1, lng: 1 })])).toEqual([])
  })
})

describe('findRuns', () => {
  const pts = [
    pt('2026-03-01', '08:00', NEAR), // at home: ignored
    pt('2026-03-02', '12:00', FAY),
    pt('2026-03-04', '12:00', DAL), // 1 quiet day (3rd) in between: same trip
    pt('2026-03-07', '12:00', NEAR), // back home in between (1.14.1: without it, a stay away)
    pt('2026-03-10', '12:00', DAL), // 6 days later: a second trip
    pt('2026-04-01', '12:00', FAY), // overlaps an existing trip
  ]
  const runs = findRuns(pts, HOME, [{ start: '2026-03-31', end: '2026-04-03' }])
  it('groups far-away days, allows one quiet day, splits on longer gaps', () => {
    expect(runs.map((r) => [r.start, r.end])).toEqual([['2026-03-02', '2026-03-04'], ['2026-03-10', '2026-03-10']])
    expect(runs[0].days.map((d) => d.date)).toEqual(['2026-03-02', '2026-03-03', '2026-03-04'])
    expect(runs[0].days[1].cities).toEqual([])
  })
  it('drops runs that overlap an existing trip and names runs after the main city', () => {
    expect(runs.some((r) => r.start === '2026-04-01')).toBe(false)
    expect(runs[1].name).toBe('Dallas trip')
  })
  it('starts and ends at home when no photo says otherwise (assumed)', () => {
    expect(runs[1].from).toMatchObject({ label: 'Homeville, Wisconsin', home: true, assumed: true })
    // no photo at an airport and no photo time on the home side: nothing says it was a flight (1.13: flights
    // come from the photos, a flat distance only beyond 900 miles)
    expect(runs[1].days[0].cities.map((c) => c.city)).toEqual(['Homeville', 'Dallas', 'Homeville'])
  })
  it('a long stay with quiet days and no photo at home stays one trip (1.14.1)', () => {
    const stay = [pt('2026-03-02', '12:00', DAL), pt('2026-03-03', '12:00', DAL), pt('2026-03-08', '12:00', DAL)]
    expect(findRuns(stay, HOME, []).map((r) => [r.start, r.end])).toEqual([['2026-03-02', '2026-03-08']])
    // …but not past a week, nor between two different places
    expect(findRuns([pt('2026-03-02', '12:00', DAL), pt('2026-03-12', '12:00', DAL)], HOME, []).length).toBe(2)
    expect(findRuns([pt('2026-03-02', '12:00', FAY), pt('2026-03-06', '12:00', { lat: 29.42, lng: -98.49, city: 'San Antonio', state: 'Texas', country: 'United States' })], HOME, []).length).toBe(2)
  })
  it('a night away 100 miles out is a trip; a day trip is not (1.15.1)', () => {
    const LAKE = { lat: 41.7, lng: -86.9, city: 'Michigan City', state: 'Indiana', country: 'United States' } // ~105 mi
    const night = [pt('2026-08-07', '20:00', LAKE), pt('2026-08-08', '09:00', LAKE), pt('2026-08-08', '15:00', LAKE)]
    expect(Array.from(nightsAway(night, HOME)).sort()).toEqual(['2026-08-07', '2026-08-08'])
    const runs = findRuns(night, HOME, [])
    expect(runs.map((r) => [r.start, r.end, r.name])).toEqual([['2026-08-07', '2026-08-08', 'Michigan City trip']])
    // back home for the night (next morning's photo at home): no trip
    expect(findRuns([pt('2026-08-07', '15:00', LAKE), pt('2026-08-08', '09:00', NEAR)], HOME, [])).toEqual([])
  })
  it('nothing near home, and nothing without a home', () => {
    expect(findRuns([pt('2026-05-01', '10:00', NEAR)], HOME, [])).toEqual([])
    expect(findRuns(pts, null, [])).toEqual([])
  })
})

describe('stayTowns (1.14.1)', () => {
  const town = (n: number) => ({ city: 'Ejisu', state: 'Ashanti', country: 'Ghana', label: 'Ejisu, Ashanti', lat: 6.72, lng: -1.47, photos: n, sampleAssetId: 'a' })
  it('a town with photos on 3+ days keeps its name instead of the big city 10 miles away', () => {
    expect(Array.from(stayTowns([[town(5)], [town(2)], [town(1)]]))).toEqual(['ejisu, ashanti'])
    expect(toMajorCities([town(5)], stayTowns([[town(5)], [town(2)], [town(1)]])).map((c) => c.city)).toEqual(['Ejisu'])
  })
  it('two days are a visit: named after the city as before', () => {
    expect(stayTowns([[town(5)], [town(2)]]).size).toBe(0)
    expect(toMajorCities([town(5)]).map((c) => c.city)).toEqual(['Kumasi'])
  })
})

describe('suggestForTrip', () => {
  it('only cities the day does not have, never home', () => {
    const s = suggestForTrip(
      [pt('2026-06-01', '09:00', FAY), pt('2026-06-01', '18:00', DAL), pt('2026-06-02', '09:00', NEAR)],
      [
        { dayNumber: 1, date: '2026-06-01', labels: ['fayetteville, arkansas'] },
        { dayNumber: 2, date: '2026-06-02', labels: [] },
      ],
      'Greenfield, Wisconsin',
    )
    expect(s.map((x) => [x.dayNumber, x.label])).toEqual([[1, 'Dallas, Texas']])
  })
})

describe('hopMode', () => {
  it('long jumps are flights', () => {
    expect(hopMode(FAY, DAL)).toBe('drive')
    expect(hopMode({ lat: 21.3, lng: -157.9 }, DAL)).toBe('flight')
  })
})

describe('photoDay', () => {
  it('before 4 am counts as the day before', () => {
    expect(photoDay('2026-11-22T00:33:00')).toBe('2026-11-21')
    expect(photoDay('2026-11-22T03:59:00')).toBe('2026-11-21')
    expect(photoDay('2026-11-22T04:00:00')).toBe('2026-11-22')
  })
})

describe('cameras', () => {
  it('names a camera from make and model', () => {
    expect(cameraName('Apple', 'iPhone Air')).toBe('Apple iPhone Air')
    expect(cameraName('Canon', 'Canon EOS R6')).toBe('Canon EOS R6')
    expect(cameraName('Apple', null)).toBeUndefined()
  })
  const mk = (camera: string | undefined, date = '2026-11-22') => ({ ...pt(date, '12:00', DAL), camera })
  it('counts photos per camera, most first, without camera-less ones', () => {
    const counts = cameraCounts([mk('Apple iPhone Air'), mk('Apple iPhone Air'), mk('Apple iPhone 14 Plus'), mk(undefined)])
    expect(counts).toEqual([{ camera: 'Apple iPhone Air', photos: 2 }, { camera: 'Apple iPhone 14 Plus', photos: 1 }])
  })
  it('month by month: the top camera of the month (or the month before/after) is yours', () => {
    const pts = [
      // March: old phone; a friend shares 3 photos
      ...[...Array(10)].map(() => mk('iPhone 12', '2021-03-10')), ...[...Array(3)].map(() => mk('iPhone 16', '2021-03-12')),
      // April: switched phones mid-month — old phone 4, new phone 9
      ...[...Array(4)].map(() => mk('iPhone 12', '2021-04-02')), ...[...Array(9)].map(() => mk('iPhone 13', '2021-04-20')),
      // May: new phone; a screenshot
      ...[...Array(8)].map(() => mk('iPhone 13', '2021-05-05')), mk(undefined, '2021-05-06'),
    ]
    const kept = cameraCounts(monthCameraPhotos(pts))
    expect(kept).toEqual([{ camera: 'iPhone 12', photos: 14 }, { camera: 'iPhone 13', photos: 17 }].sort((a, b) => b.photos - a.photos))
  })
})

describe('where a trip started and ended', () => {
  const NEW_BERLIN = { lat: 42.98, lng: -88.11, city: 'New Berlin', state: 'Wisconsin', country: 'United States' }
  const TAFT = { lat: 28.43, lng: -81.36, city: 'Taft', state: 'Florida', country: 'United States' }
  const ORL = { lat: 28.54, lng: -81.38, city: 'Orlando', state: 'Florida', country: 'United States' }
  const MEM = { lat: 35.15, lng: -90.05, city: 'Memphis', state: 'Tennessee', country: 'United States' }
  const at = (time: string, where: Omit<PhotoPoint, 'assetId' | 'date' | 'time'>): PhotoPoint => ({ assetId: `b${++n}`, date: photoDay(time), time, ...where })
  it('a photo near home before the trip: left from home that day; an overnight arrival is the same day', () => {
    const r = findRuns([at('2026-11-21T13:24:00', NEW_BERLIN), at('2026-11-22T00:33:00', TAFT), at('2026-11-23T10:00:00', ORL)], HOME, [])
    expect(r).toHaveLength(1)
    expect(r[0].start).toBe('2026-11-21')
    expect(r[0].from).toMatchObject({ home: true, assumed: false, photoCity: 'New Berlin, Wisconsin' })
    // the Taft photo (3 miles from the airport, not at it) is Orlando; the flight lands at MCO
    expect(r[0].days[0].cities.map((c) => c.city)).toEqual(['Homeville', 'Milwaukee (MKE)', 'Orlando (MCO)', 'Orlando'])
    expect(r[0].to).toMatchObject({ home: true, assumed: true })
  })
  it('a photo between home and the trip (an airport, a stop): home, then there', () => {
    const r = findRuns([at('2026-07-02T05:00:00', MEM), at('2026-07-02T12:00:00', TAFT)], HOME, [], { minMiles: 700 })
    expect(r[0].from).toMatchObject({ label: 'Memphis, Tennessee', home: false, viaHome: true })
    expect(r[0].days[0].cities.map((c) => c.city)).toEqual(['Homeville', 'Memphis', 'Memphis (MEM)', 'Orlando (MCO)', 'Orlando', 'Orlando (MCO)', 'Milwaukee (MKE)', 'Homeville'])
  })
  it('a photo near home over 12 hours after the trip: you were home in between', () => {
    const r = findRuns([at('2026-11-25T12:00:00', TAFT), at('2026-11-26T15:47:00', { lat: 43.18, lng: -89.45, city: 'Waunakee', state: 'Wisconsin' })], HOME, [])
    expect(r[0].to).toMatchObject({ home: true, assumed: true })
  })
  it('a photo more than 48 hours before does not count', () => {
    const r = findRuns([at('2026-11-18T13:00:00', NEW_BERLIN), at('2026-11-22T12:00:00', TAFT)], HOME, [])
    expect(r[0].from.assumed).toBe(true)
  })
})

describe('flights in the photos', () => {
  const TAFT = { lat: 28.43, lng: -81.36, city: 'Taft', state: 'Florida' }
  const GROVE = { lat: 28.56, lng: -81.85, city: 'Groveland', state: 'Florida' }
  const LACO = { lat: 28.47, lng: -82.06, city: 'Lacoochee', state: 'Florida' }
  const OHARE = { lat: 41.98, lng: -87.88, city: 'Schiller Park', state: 'Illinois' }
  const at = (time: string, where: Omit<PhotoPoint, 'assetId' | 'date' | 'time'>): PhotoPoint => ({ assetId: `c${++n}`, date: photoDay(time), time, ...where })
  const day = [
    at('2026-11-25T16:55:00', TAFT),
    at('2026-11-25T17:49:00', TAFT), // at the airport
    at('2026-11-25T17:58:00', GROVE), // 35 mi in 9 minutes: in the air
    at('2026-11-25T17:59:00', LACO),
    at('2026-11-25T18:41:00', LACO), // stale fix in the air, next photo is 1,000 mi away
    at('2026-11-25T19:09:00', OHARE),
    at('2026-11-25T19:35:00', OHARE),
  ]
  it('drops photos taken in the air', () => {
    expect(dropInFlight(day).map((p) => p.city)).toEqual(['Taft', 'Taft', 'Schiller Park', 'Schiller Park'])
  })
  it('a trip ending at an airport near home: the airport, then home', () => {
    const r = findRuns(day, HOME, [])
    // landed at O'Hare (Schiller Park is the airport), then home
    expect(r[0].to).toMatchObject({ label: 'Chicago (ORD)', home: false, viaHome: true })
    expect(r[0].days.slice(-1)[0].cities.map((c) => c.city)).toEqual(['Homeville', 'Milwaukee (MKE)', 'Orlando (MCO)', 'Orlando', 'Orlando (MCO)', 'Chicago (ORD)', 'Homeville'])
  })
})
