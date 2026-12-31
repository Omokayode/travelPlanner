// 1.17.0: the summary of a finished trip — routes, sights, quiet days wrapped into stays. (Made-up trip.)
import { describe, expect, it } from 'vitest'
import type { Day, Place, PlaceCategory, TransportMode } from '@/lib/types'
import { dayRoute, rowDays, summaryRows } from './tripSummary'

let n = 0
const pl = (name: string, category: PlaceCategory = 'city', mode?: TransportMode, city?: string): Place =>
  ({ id: `p${++n}`, name, category, location: { name, city: category === 'city' ? name : city, coords: { lat: 0, lng: 0 } }, travel: mode ? { mode, auto: true } : undefined }) as Place
const day = (dayNumber: number, places: Place[], extra: Partial<Day> = {}) =>
  ({ id: `d${dayNumber}`, dayNumber, date: `2026-06-${String(dayNumber).padStart(2, '0')}`, places, ...extra }) as Day

describe('dayRoute', () => {
  it('cities in order with how you got there; a flight beats the drive to the airport', () => {
    const r = dayRoute(day(1, [pl('Denver'), pl('Denver (DEN)', 'airport', 'drive', 'Denver'), pl('Austin (AUS)', 'airport', 'flight', 'Austin'), pl('Austin', 'city', 'drive'), pl('Capitol', 'historical', 'walk')]))
    expect(r).toEqual([{ name: 'Denver' }, { name: 'Austin', mode: 'flight' }])
  })
  it('an overnight leg into the first place shows its mode', () => {
    expect(dayRoute(day(2, [pl('Austin (AUS)', 'airport', 'flight', 'Austin')]))).toEqual([{ name: 'Austin', mode: 'flight' }])
  })
})

describe('summaryRows', () => {
  const trip = [
    day(1, [pl('Denver'), pl('Santa Fe', 'city', 'drive')]),
    day(2, [pl('Santa Fe')]), // quiet: still in Santa Fe
    day(3, []), // quiet: nothing
    day(4, [pl('Santa Fe'), pl('Cafe', 'food', 'drive')]), // a meal isn't an outing
    day(5, [pl('Santa Fe'), pl('Bandelier National Monument', 'national_park', 'drive')]), // a sight
    day(6, [pl('Santa Fe')]),
    day(7, [pl('Santa Fe'), pl('Denver', 'city', 'drive')]),
    day(8, [pl('Denver')], { title: 'Unpacking' }), // a title keeps the day
  ]
  const rows = summaryRows(trip)
  it('days with travel or sights are rows; quiet days at the same place are one stay', () => {
    expect(rows.map((r) => (r.kind === 'stay' ? `stay ${r.base} ${rowDays(r).join(',')}` : `day ${r.day.dayNumber}`))).toEqual([
      'day 1',
      'stay Santa Fe 2,3,4',
      'day 5',
      'stay Santa Fe 6',
      'day 7',
      'day 8',
    ])
  })
  it('a day row has its route and sights', () => {
    const d5 = rows[2]
    expect(d5.kind === 'day' && [d5.route.map((r) => r.name), d5.sights]).toEqual([['Santa Fe'], ['Bandelier National Monument']])
  })
  it('empty days before anything: a stay with no place', () => {
    const r = summaryRows([day(1, []), day(2, []), day(3, [pl('Denver'), pl('Moab', 'city', 'drive')])])
    expect(r.map((x) => (x.kind === 'stay' ? `stay ${x.base} ${x.days.length}` : 'day'))).toEqual(['stay null 2', 'day'])
  })
})
