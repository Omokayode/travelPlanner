import { describe, expect, it } from 'vitest'
import { airportCode, airportLabel, bearing, greatCircle, haversineMiles } from './geo'

const HNL = { lat: 21.32, lng: -157.92 }
const DFW = { lat: 32.9, lng: -97.04 }

describe('greatCircle', () => {
  it('starts and ends at the two points', () => {
    const arc = greatCircle(HNL, DFW, 32)
    expect(arc).toHaveLength(33)
    expect(arc[0][0]).toBeCloseTo(HNL.lat, 5)
    expect(arc[0][1]).toBeCloseTo(HNL.lng, 5)
    expect(arc[32][0]).toBeCloseTo(DFW.lat, 5)
    expect(arc[32][1]).toBeCloseTo(DFW.lng, 5)
  })
  it('bows towards the pole (a flight path, not a straight line on the map)', () => {
    const arc = greatCircle(HNL, DFW, 32)
    const mid = arc[16]
    expect(mid[0]).toBeGreaterThan((HNL.lat + DFW.lat) / 2)
  })
  it('stays continuous across the ±180° line', () => {
    const arc = greatCircle({ lat: 35.55, lng: 139.78 }, { lat: 21.32, lng: -157.92 }, 40) // Tokyo → Honolulu
    for (let i = 1; i < arc.length; i++) expect(Math.abs(arc[i][1] - arc[i - 1][1])).toBeLessThan(10)
    expect(arc[arc.length - 1][1]).toBeCloseTo(-157.92 + 360, 3)
  })
  it('same point: two points, no NaN', () => {
    expect(greatCircle(DFW, DFW)).toEqual([[DFW.lat, DFW.lng], [DFW.lat, DFW.lng]])
  })
  it('the arc is about as long as the distance', () => {
    const arc = greatCircle(HNL, DFW, 64)
    let miles = 0
    for (let i = 1; i < arc.length; i++) miles += haversineMiles({ lat: arc[i - 1][0], lng: arc[i - 1][1] }, { lat: arc[i][0], lng: arc[i][1] })
    expect(miles).toBeCloseTo(haversineMiles(HNL, DFW), -1)
  })
})

describe('bearing', () => {
  it('compass directions', () => {
    expect(bearing({ lat: 0, lng: 0 }, { lat: 10, lng: 0 })).toBeCloseTo(0, 5)
    expect(bearing({ lat: 0, lng: 0 }, { lat: 0, lng: 10 })).toBeCloseTo(90, 5)
    expect(bearing({ lat: 10, lng: 0 }, { lat: 0, lng: 0 })).toBeCloseTo(180, 5)
  })
  it('Honolulu → Dallas heads north-east', () => {
    const b = bearing(HNL, DFW)
    expect(b).toBeGreaterThan(40)
    expect(b).toBeLessThan(70)
  })
})

describe('airportCode', () => {
  it('finds a code in brackets or before "Airport"', () => {
    expect(airportCode('Dallas/Fort Worth International Airport (DFW)')).toBe('DFW')
    expect(airportCode('MKE Airport')).toBe('MKE')
    expect(airportCode('HNL')).toBe('HNL')
  })
  it('no code', () => {
    expect(airportCode('General Mitchell International Airport')).toBeNull()
    expect(airportCode('USA Today')).toBeNull()
  })
})

describe('airportLabel', () => {
  it('city plus code when the name has one', () => {
    expect(airportLabel('Daniel K. Inouye International Airport (HNL)', 'Honolulu')).toBe('HONOLULU (HNL)')
    expect(airportLabel('Dallas Love Field', 'Dallas')).toBe('DALLAS')
    expect(airportLabel('General Mitchell International Airport')).toBe('GENERAL MITCHELL')
  })
})
