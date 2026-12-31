// 1.15.0: Check with photos offers to replace a trip town the photos put nearby instead (a trip made
// before small towns kept their names). Made-up trip: Accra home, a stay in Ejisu (10 mi from Kumasi).
import { describe, expect, it } from 'vitest'
import { photoDay, routeForDates, type PhotoPoint } from './photoTrips'
import { checkTrip } from './photoCheck'
import type { Day, Place } from '@/lib/types'

const HOME = { label: 'Accra, Greater Accra', coords: { lat: 5.6037, lng: -0.187 }, compact: true }
let n = 0
const at = (time: string, lat: number, lng: number, city: string, state = 'Ashanti'): PhotoPoint => ({ assetId: `q${++n}`, date: photoDay(time), time, lat, lng, city, state, country: 'Ghana' })
const place = (id: string, name: string, lat: number, lng: number): Place =>
  ({ id, name, category: 'city', location: { name, city: name, coords: { lat, lng } }, visited: true }) as Place
const day = (dayNumber: number, date: string, places: Place[]) => ({ dayNumber, date, places }) as Pick<Day, 'dayNumber' | 'date' | 'places'>

const PHOTOS = ['2026-03-02', '2026-03-03', '2026-03-04'].flatMap((d) => [10, 11, 12, 13, 14, 15].map((h) => at(`${d}T${h}:00:00`, 6.72, -1.47, 'Ejisu')))
const KUMASI = { lat: 6.6885, lng: -1.6244 }

describe('replace-place', () => {
  const route = routeForDates(PHOTOS, HOME, '2026-03-02', '2026-03-04')
  it('the route keeps the stay town’s own name', () => {
    expect(route?.days.map((d) => d.cities.filter((c) => !c.airport).map((c) => c.city).filter((c) => c !== 'Accra').join('>'))).toEqual(['Ejisu', 'Ejisu', 'Ejisu'])
  })
  it('a trip day with the big city nearby (no photos there) gets "replace"', () => {
    const trip = [day(1, '2026-03-02', [place('k1', 'Kumasi', KUMASI.lat, KUMASI.lng)]), day(2, '2026-03-03', [place('k2', 'Kumasi', KUMASI.lat, KUMASI.lng)]), day(3, '2026-03-04', [])]
    const s = checkTrip(trip, route, { home: HOME.coords }).filter((x) => x.kind === 'replace-place')
    expect(s.map((x) => [x.dayNumber, x.kind === 'replace-place' && x.placeId, x.kind === 'replace-place' && x.city.city])).toEqual([
      [1, 'k1', 'Ejisu'],
      [2, 'k2', 'Ejisu'],
    ])
    expect(s[0].text).toBe('Replace Kumasi with Ejisu, Ashanti — 6 photos there, none in Kumasi')
  })
  it('not when the photos were at the trip’s town, or the town is already on the day', () => {
    const atTown = [day(1, '2026-03-02', [place('e', 'Ejisu', 6.72, -1.47)])]
    expect(checkTrip(atTown, route, { home: HOME.coords }).some((x) => x.kind === 'replace-place')).toBe(false)
    const both = [day(1, '2026-03-02', [place('k', 'Kumasi', KUMASI.lat, KUMASI.lng), place('e', 'Ejisu', 6.72, -1.47)])]
    expect(checkTrip(both, route, { home: HOME.coords }).some((x) => x.kind === 'replace-place')).toBe(false)
  })
})
