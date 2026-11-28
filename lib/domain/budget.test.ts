import { describe, expect, it } from 'vitest'
import { proposedFromTrip } from './budget'
import type { Trip } from '@/lib/types'

const loc = { name: 'x', coords: { lat: 0, lng: 0 } }
const trip = {
  days: [
    {
      id: 'd1', date: '2026-12-18', dayNumber: 1, visited: false,
      places: [
        { id: 'p1', name: 'Chicago', category: 'city', location: loc, travel: { mode: 'drive', fuelCost: 12.5, tollCost: 4.2, tollSource: 'google' } },
        { id: 'p2', name: 'Museum', category: 'museum', location: loc, cost: 30, travel: { mode: 'drive', fuelCost: 1, tollCost: 0.5, tollSource: 'estimate' } },
        { id: 'p3', name: 'Denver', category: 'city', location: loc, travel: { mode: 'flight', cost: 220 } },
      ],
    },
  ],
  lodgings: [
    { id: 'l1', name: 'Hampton Inn', location: loc, checkIn: '2026-12-18', checkOut: '2026-12-20', cost: 310 },
    { id: 'l2', name: 'Days Inn', location: loc, checkIn: '2026-12-20', checkOut: '2026-12-21' },
  ],
} as unknown as Pick<Trip, 'days' | 'lodgings'>

describe('proposedFromTrip', () => {
  it('splits Google toll prices from estimates and adds tickets, places and lodging', () => {
    const items = proposedFromTrip(trip)
    const by = Object.fromEntries(items.map((i) => [i.id, i]))
    expect(by['auto-fuel'].amount).toBe(13.5)
    expect(by['auto-tolls-google'].amount).toBe(4.2)
    expect(by['auto-tolls'].amount).toBe(0.5)
    expect(by['auto-tickets'].amount).toBe(220)
    expect(by['auto-places'].amount).toBe(30)
    expect(by['lodging-l1']).toMatchObject({ amount: 310, label: 'Hampton Inn (2 nights)' })
    expect(by['lodging-l2']).toMatchObject({ amount: 0, label: 'Days Inn (1 night)' })
    expect(by['lodging-l2'].notes).toMatch(/No price yet/)
  })
  it('nothing for an empty trip', () => {
    expect(proposedFromTrip({ days: [], lodgings: [] })).toEqual([])
    expect(proposedFromTrip(undefined)).toEqual([])
  })
})
