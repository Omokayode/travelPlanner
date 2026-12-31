// 1.14.0: the trip log (fuel stops, estimated odometer readings, totals, who paid). Made-up numbers.
import { describe, expect, it } from 'vitest'
import type { Expense } from '@/lib/types'
import { completeFuel, fuelLog, fuelStops, logTotals } from './tripLog'

let n = 0
const exp = (p: Partial<Expense>): Expense => ({ id: `e${++n}`, tripId: 't', name: 'x', amount: 0, category: 'misc', date: '2026-05-01', ...p })
const gas = (amount: number, gallons: number | null, odometer: number | null, date = '2026-05-01', price: number | null = null) =>
  exp({ category: 'fuel', amount, gallons, odometer, date, pricePerGallon: price })

describe('completeFuel', () => {
  it('any two give the third', () => {
    expect(completeFuel(3, 10, null)).toEqual({ price: 3, gallons: 10, total: 30 })
    expect(completeFuel(4.39, null, 46)).toEqual({ price: 4.39, gallons: 10.478, total: 46 })
    expect(completeFuel(null, 8, 24)).toEqual({ price: 3, gallons: 8, total: 24 })
    expect(completeFuel(null, null, 24)).toEqual({ price: null, gallons: null, total: 24 })
  })
})

describe('fuelLog', () => {
  it('estimates missing readings by the gallons bought, between known ones', () => {
    const log = fuelLog([gas(30, 10, 1000), gas(30, 10, null), gas(15, 5, 1600), gas(45, 15, null)], 1000, 2000)
    expect(log.stops.map((s) => [s.odometer, s.estimated, s.legMiles])).toEqual([
      [1000, false, 300],
      [1300, true, 300],
      [1600, false, 100],
      [1700, true, 300],
    ])
    expect([log.miles, log.gallons, log.mpg, log.fuelCost, log.pricePerGallon, log.estimates]).toEqual([1000, 40, 25, 120, 3, true])
  })

  it('trip miles from 0 when only trip miles were written down; gallons from price and total', () => {
    const log = fuelLog([gas(46, null, 0, '2026-05-11', 4.39), gas(30, 10, 342, '2026-05-12')], 0, 642)
    expect(log.stops[0].gallons).toBe(10.478)
    expect(log.miles).toBe(642)
    expect(log.mpg).toBe(31.4)
  })

  it('after the last known reading: gallons × MPG', () => {
    const log = fuelLog([gas(30, 10, 0), gas(30, 10, 300), gas(30, 10, null)], null, null)
    expect(log.stops[2]).toMatchObject({ odometer: 600, estimated: true, legMiles: null })
    expect(log.miles).toBe(600)
  })

  it('stops by date, then as entered; nothing known → no miles', () => {
    const a = gas(10, 3, null, '2026-05-03')
    const b = gas(10, 3, null, '2026-05-01')
    expect(fuelStops([a, exp({ amount: 5 }), b]).map((e) => e.id)).toEqual([b.id, a.id])
    const log = fuelLog([a, b], null, null)
    expect([log.miles, log.mpg]).toEqual([null, null])
  })
})

describe('logTotals', () => {
  it('by kind and by who paid, with an even split', () => {
    const t = logTotals([
      gas(60, 20, 0),
      exp({ category: 'tolls', amount: 30 }),
      exp({ category: 'accommodation', amount: 150, paidBy: 'Sam' }),
      exp({ category: 'food', amount: 60, paidBy: ' Ade ' }),
    ])
    expect(t.total).toBe(300)
    expect(t.byKind).toEqual({ fuel: 60, tolls: 30, lodging: 150, other: 60 })
    expect(t.people).toEqual([
      { name: 'Sam', paid: 150, share: 100, balance: 50 },
      { name: 'You', paid: 90, share: 100, balance: -10 },
      { name: 'Ade', paid: 60, share: 100, balance: -40 },
    ])
  })
})
