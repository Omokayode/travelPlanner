import { describe, expect, it } from 'vitest'
import { DEFAULT_TOLL_RATES, milesByRegion, parseTollRates, regionalToll, tollRegion } from './tolls'
import { tollPassId } from './google'

const chicago = { lat: 41.88, lng: -87.63 }
const pittsburgh = { lat: 40.44, lng: -80.0 }
const dallas = { lat: 32.78, lng: -96.8 }
const sanDiego = { lat: 32.72, lng: -117.16 }

describe('tollRegion', () => {
  it('puts points in rough regions', () => {
    expect(tollRegion(chicago.lat, chicago.lng)).toBe('midwest')
    expect(tollRegion(pittsburgh.lat, pittsburgh.lng)).toBe('east')
    expect(tollRegion(dallas.lat, dallas.lng)).toBe('south')
    expect(tollRegion(sanDiego.lat, sanDiego.lng)).toBe('west')
  })
})

describe('milesByRegion', () => {
  it('splits a line between regions', () => {
    const m = milesByRegion([[41.88, -87.63], [41.5, -85.5], [41.2, -83.0], [40.44, -80.0]])
    expect(m.midwest).toBeGreaterThan(50)
    expect(m.east).toBeGreaterThan(100)
    expect(m.south + m.west).toBe(0)
  })
})

describe('regionalToll', () => {
  it('uses the tag rate with a pass and the cash rate without', () => {
    const r = { ...DEFAULT_TOLL_RATES, east: { tag: 0.1, cash: 0.2 } }
    const route: [number, number][] = [[40.5, -80], [40.5, -76]]
    expect(regionalToll(200, { lat: 40.5, lng: -80 }, { lat: 40.5, lng: -76 }, route, r, true)).toBe(20)
    expect(regionalToll(200, { lat: 40.5, lng: -80 }, { lat: 40.5, lng: -76 }, route, r, false)).toBe(40)
  })
  it('scales the split to the real miles and mixes regions', () => {
    const r = { east: { tag: 0.1, cash: 0.1 }, midwest: { tag: 0, cash: 0 }, south: { tag: 0, cash: 0 }, west: { tag: 0, cash: 0 } }
    const toll = regionalToll(500, chicago, pittsburgh, null, r, true) // straight line: part Midwest, part East
    expect(toll).toBeGreaterThan(10)
    expect(toll).toBeLessThan(50)
  })
  it('no miles, no toll', () => expect(regionalToll(0, chicago, pittsburgh, null, DEFAULT_TOLL_RATES, true)).toBe(0))
})

describe('parseTollRates', () => {
  it('falls back to the defaults for missing or odd values', () => {
    expect(parseTollRates(null)).toEqual(DEFAULT_TOLL_RATES)
    const r = parseTollRates({ east: { tag: 0.2, cash: 'x' }, west: { tag: -1, cash: 0.05 } })
    expect(r.east).toEqual({ tag: 0.2, cash: DEFAULT_TOLL_RATES.east.cash })
    expect(r.west).toEqual({ tag: DEFAULT_TOLL_RATES.west.tag, cash: 0.05 })
  })
})

describe('tollPassId', () => {
  it('maps ids saved before 1.11.1 to Google ids', () => {
    expect(tollPassId('US_IL_I_PASS')).toBe('US_IL_IPASS')
    expect(tollPassId('US_TX_TXTAG_TAG')).toBe('US_TX_TXTAG')
  })
  it('keeps valid ids and drops unknown ones', () => {
    expect(tollPassId('US_KS_KTAG')).toBe('US_KS_KTAG')
    expect(tollPassId('US_XX_NOPE')).toBeNull()
    expect(tollPassId(null)).toBeNull()
  })
})
