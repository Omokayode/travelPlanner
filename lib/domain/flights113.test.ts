import { describe, expect, it } from 'vitest'
import { flightArc, greatCircle, haversineMiles } from './geo'
import { airportPlaceName, nearestAirport } from './airports'
import { snapAirports, type PhotoCity } from './photoTrips'
import { estimateFare, parseFlightFare, DEFAULT_FLIGHT_FARE } from './fares'

const MKE_CITY = { lat: 43.0389, lng: -87.9065 } // a Midwest city
const TAFT = { lat: 28.43, lng: -81.36 } // next to Orlando International
const ORLANDO = { lat: 28.45, lng: -81.47 } // the hotel area

describe('flightArc', () => {
  it('starts and ends at the airports and bends visibly', () => {
    const arc = flightArc(MKE_CITY, ORLANDO, 48)
    expect(arc[0]).toEqual([MKE_CITY.lat, MKE_CITY.lng])
    expect(arc[arc.length - 1][0]).toBeCloseTo(ORLANDO.lat, 6)
    const gc = greatCircle(MKE_CITY, ORLANDO, 48)
    const mid = 24
    const off = haversineMiles({ lat: arc[mid][0], lng: arc[mid][1] }, { lat: gc[mid][0], lng: gc[mid][1] })
    expect(off).toBeGreaterThan(80) // ~12 % of ~1,070 miles
  })
  it('the flight back bends to the other side', () => {
    const out = flightArc(MKE_CITY, ORLANDO, 48)[24]
    const back = flightArc(ORLANDO, MKE_CITY, 48)[24]
    expect(Math.sign(out[1] - back[1])).not.toBe(0)
    expect(haversineMiles({ lat: out[0], lng: out[1] }, { lat: back[0], lng: back[1] })).toBeGreaterThan(150)
  })
})

describe('airports', () => {
  it('finds the airport a photo was taken at, and the nearest bigger one', () => {
    expect(nearestAirport(TAFT, 5)?.airport.iata).toBe('MCO')
    expect(nearestAirport(MKE_CITY, 5)).toBeNull()
    expect(nearestAirport(MKE_CITY, 60, 2)?.airport.iata).toBe('MKE')
    expect(airportPlaceName(nearestAirport(TAFT, 5)!.airport)).toBe('Orlando (MCO)')
  })
})

const city = (name: string, at: { lat: number; lng: number }, photos = 3): PhotoCity => ({ city: name, label: name, lat: at.lat, lng: at.lng, photos, sampleAssetId: 'x' })

describe('snapAirports', () => {
  it('a flight from home to a photo at the airport: home airport added, the arrival town becomes the airport', () => {
    const days = snapAirports([{ date: '2026-11-21', cities: [city('Homeville', MKE_CITY, 0), city('Taft', TAFT)] }, { date: '2026-11-22', cities: [city('Orlando', ORLANDO)] }])
    expect(days[0].cities.map((c) => c.city)).toEqual(['Homeville', 'Milwaukee (MKE)', 'Orlando (MCO)'])
    expect(days[0].cities[2].airport).toEqual({ iata: 'MCO', name: 'Orlando International Airport' })
    expect(days[1].cities.map((c) => c.city)).toEqual(['Orlando'])
  })
  it('a drive is left alone', () => {
    const d = [{ date: '2026-11-22', cities: [city('Orlando', ORLANDO), city('Taft', TAFT)] }]
    expect(snapAirports(d)[0].cities.map((c) => c.city)).toEqual(['Orlando', 'Taft'])
  })
})

describe('flight fares', () => {
  it('base + per mile, whole dollars', () => {
    expect(estimateFare(1074)).toBe(178)
    expect(estimateFare(0)).toBe(0)
    expect(estimateFare(1000, { base: 100, perMile: 0.1 })).toBe(200)
  })
  it('odd settings fall back to the default', () => {
    expect(parseFlightFare(null)).toEqual(DEFAULT_FLIGHT_FARE)
    expect(parseFlightFare({ base: -5, perMile: 0.2 })).toEqual({ base: 60, perMile: 0.2 })
  })
})
