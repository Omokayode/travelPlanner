// 1.16.0: places from the photo library, quiet days folded. (Made-up photos.)
import { describe, expect, it } from 'vitest'
import { photoDay, type PhotoPoint } from './photoTrips'
import { cityKey, mergePlaces, MIN_PLACE_PHOTOS, placesOfDays, sameCity, scanRange, type PlaceAgg } from './photoPlaces'
import { foldQuietDays, isQuietDay, quietRange } from './dayLabel'
import { statesLabel } from './regions'

let n = 0
const at = (time: string, lat: number, lng: number, city: string, state = 'Colorado'): PhotoPoint => ({ assetId: `r${++n}`, date: photoDay(time), time, lat, lng, city, state, country: 'United States' })
const many = (k: number, day: string, lat: number, lng: number, city: string) => Array.from({ length: k }, (_, i) => at(`${day}T1${i}:00:00`, lat, lng, city))

describe('placesOfDays', () => {
  const pts = [
    ...many(4, '2026-03-01', 39.74, -104.99, 'Denver'),
    ...many(2, '2026-03-01', 40.015, -105.27, 'Boulder'), // 2 photos: not a visit
    ...many(5, '2026-03-02', 39.86, -104.67, 'Denver'), // at the airport: a layover isn't a visit
    ...many(3, '2026-03-03', 40.3428, -105.6836, 'Estes Park'), // inside Rocky Mountain National Park
  ]
  const days = placesOfDays(pts)
  it(`a city needs ${MIN_PLACE_PHOTOS}+ photos on a day; airport photos don't count`, () => {
    expect(days.map((d) => [d.date, d.places.filter((p) => p.kind === 'city').map((p) => p.name).join(',')])).toEqual([
      ['2026-03-01', 'Denver'],
      ['2026-03-02', ''],
      ['2026-03-03', ''],
    ])
  })
  it('a National Park Service site with 3+ photos inside it', () => {
    const park = days[2].places.find((p) => p.kind === 'park')
    expect([park?.name, park?.parkKind, park?.key]).toEqual(['Rocky Mountain National Park', 'park', 'park:ROMO'])
  })
})

describe('mergePlaces', () => {
  it('days and photos add up, first and last day move', () => {
    const m = new Map<string, PlaceAgg>()
    const denver = { key: cityKey('Denver', 'Colorado', 'United States'), kind: 'city' as const, name: 'Denver', state: 'Colorado', country: 'United States', lat: 39.74, lng: -104.99 }
    mergePlaces(m, [{ date: '2026-03-05', places: [{ ...denver, photos: 4 }] }])
    mergePlaces(m, [{ date: '2025-01-02', places: [{ ...denver, photos: 3 }] }, { date: '2026-07-01', places: [{ ...denver, photos: 6 }] }])
    expect(m.get(denver.key)).toMatchObject({ days: 3, photos: 13, firstDate: '2025-01-02', lastDate: '2026-07-01' })
  })
  it('visits: one stay is one visit; back after more than a month is another (1.16.1)', () => {
    const m = new Map<string, PlaceAgg>()
    const p = { key: 'city:x', kind: 'city' as const, name: 'X', lat: 1, lng: 1, photos: 3 }
    const days = ['2025-12-20', '2025-12-22', '2026-01-10', '2026-03-15', '2026-03-16'].map((date) => ({ date, places: [p] }))
    mergePlaces(m, days.slice(0, 3)) // a stay across New Year (gaps of 2 and 19 days): 1 visit
    expect(m.get('city:x')?.visits).toBe(1)
    mergePlaces(m, days.slice(3)) // the next scan (Update): back after 64 days → 2
    expect(m.get('city:x')).toMatchObject({ visits: 2, days: 5 })
  })
})

describe('scanRange', () => {
  it('first scan from the oldest year; then from the day after; nothing new → null', () => {
    expect(scanRange(null, 2015, '2027-01-01')).toEqual({ from: '2015-01-01', to: '2026-12-31' })
    expect(scanRange('2026-12-20', 2015, '2027-01-01')).toEqual({ from: '2026-12-21', to: '2026-12-31' })
    expect(scanRange('2026-12-31', 2015, '2027-01-01')).toBeNull()
  })
  it('sameCity: same name within 15 miles', () => {
    expect(sameCity({ name: 'Denver', lat: 39.74, lng: -104.99 }, { name: 'denver', lat: 39.8, lng: -105 })).toBe(true)
    expect(sameCity({ name: 'Springfield', lat: 39.8, lng: -89.65 }, { name: 'Springfield', lat: 37.2, lng: -93.29 })).toBe(false)
  })
})

describe('quiet days', () => {
  const d = (dayNumber: number, places = 0, extra: { title?: string; notes?: string } = {}) =>
    ({ dayNumber, date: `2026-05-${String(dayNumber).padStart(2, '0')}`, places: Array.from({ length: places }, () => ({})), ...extra }) as never
  it('runs of 2+ empty days fold; a single one stays; a title or notes keep a day', () => {
    const runs = foldQuietDays([d(1, 2), d(2), d(3), d(4), d(5, 1), d(6), d(7, 0, { notes: 'rest' }), d(8), d(9)])
    expect(runs.map((r) => (r.kind === 'quiet' ? `q${r.days.length}` : 'd'))).toEqual(['d', 'q3', 'd', 'd', 'd', 'q2'])
    expect(isQuietDay(d(7, 0, { title: 'Beach' }))).toBe(false)
    const q = runs[1]
    expect(q.kind === 'quiet' && quietRange(q.days)).toBe('May 2 – May 4')
  })
  it('states label', () => {
    expect(statesLabel(12, 'United States')).toBe('US states')
    expect(statesLabel(1, 'United States')).toBe('US state')
    expect(statesLabel(12, '')).toBe('states')
    expect(statesLabel(3, 'Nigeria')).toBe('states')
  })
})
