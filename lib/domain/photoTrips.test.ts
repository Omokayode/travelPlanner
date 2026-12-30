import { describe, expect, it } from 'vitest'
import { citiesOfDay, findRuns, hopMode, suggestForTrip, type PhotoPoint } from './photoTrips'

const HOME = { lat: 43.04, lng: -87.91 } // a Midwest city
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
  it('nothing near home, and nothing without a home', () => {
    expect(findRuns([pt('2026-05-01', '10:00', NEAR)], HOME, [])).toEqual([])
    expect(findRuns(pts, null, [])).toEqual([])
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
