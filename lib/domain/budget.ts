// lib/domain/budget.ts — what a trip should cost, worked out from the trip itself (pure).
// Fuel and tolls from the routed drives (Google toll prices kept apart from estimates), tickets
// for flights/trains/buses/ferries, money planned at places, and each lodging's price — or a
// reminder to add it, since hotel prices are never looked up automatically.
import type { ExpenseCategory, Trip } from '@/lib/types'
import { daysInclusive } from './dates'

export interface ProposedItem {
  id: string
  label: string
  category: ExpenseCategory
  amount: number
  source: 'manual' | 'fuel' | 'tolls' | 'lodging' | 'auto'
  notes?: string
}

const round2 = (n: number) => Math.round(n * 100) / 100

export function proposedFromTrip(trip?: Pick<Trip, 'days' | 'lodgings'>): ProposedItem[] {
  if (!trip) return []
  let fuel = 0
  let tollGoogle = 0
  let tollEstimate = 0
  let tickets = 0
  let atPlaces = 0
  for (const day of trip.days || []) {
    for (const p of day.places || []) {
      const t = p.travel
      if (t) {
        fuel += t.fuelCost || 0
        if (t.tollSource === 'google') tollGoogle += t.tollCost || 0
        else tollEstimate += t.tollCost || 0
        if (t.mode !== 'drive' && t.mode !== 'walk') tickets += t.cost || 0
      }
      atPlaces += p.cost || 0
    }
  }
  const items: ProposedItem[] = []
  const add = (id: string, label: string, category: ExpenseCategory, amount: number, source: ProposedItem['source'], notes?: string) => {
    if (amount > 0) items.push({ id, label, category, amount: round2(amount), source, ...(notes ? { notes } : {}) })
  }
  add('auto-fuel', 'Fuel (from route)', 'fuel', fuel, 'fuel')
  add('auto-tolls-google', 'Tolls (Google prices)', 'tolls', tollGoogle, 'tolls')
  add('auto-tolls', 'Tolls (estimated)', 'tolls', tollEstimate, 'tolls')
  add('auto-tickets', 'Tickets (flights, trains, buses)', 'transport', tickets, 'auto')
  add('auto-places', 'Planned at places (tickets, meals…)', 'activities', atPlaces, 'auto')
  for (const l of trip.lodgings || []) {
    const nights = Math.max(1, daysInclusive(l.checkIn, l.checkOut) - 1)
    const n = `${nights} night${nights === 1 ? '' : 's'}`
    if (l.cost) items.push({ id: `lodging-${l.id}`, label: `${l.name} (${n})`, category: 'accommodation', amount: l.cost, source: 'lodging' })
    else items.push({ id: `lodging-${l.id}`, label: `${l.name} (${n})`, category: 'accommodation', amount: 0, source: 'lodging', notes: 'No price yet: add what you booked it for in Lodging' })
  }
  return items
}
