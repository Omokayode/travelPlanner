// lib/server/confirmations.ts — a pasted confirmation email into the trip.
//   readConfirmation: the built-in rules (lib/domain/confirmations), else your own AI server.
//   saveConfirmation: a stay → a lodging (an earlier one with the same confirmation number is
//   replaced); flights → the trip's flight on that date gets the airline, number, times and price
//   (its airports corrected to the ones on the ticket); a car rental → an expense.
// The email itself is never stored — only the details you approved.
import 'server-only'
import { randomUUID } from 'node:crypto'
import prisma from '@/lib/db'
import { HttpError, notFound } from '@/lib/http'
import { guessKind, parseByRules, stripCards, yearHint, type ParsedConfirmation, type ParsedCar, type ParsedFlight, type ParsedLodging } from '@/lib/domain/confirmations'
import { AIRPORTS, airportPlaceName } from '@/lib/domain/airports'
import { airportCode } from '@/lib/domain/geo'
import { readConfirmationWithAi } from '@/lib/server/ai'
import { dayInclude, isoDate, recomputeVisitedCities, replaceDayPlaces, replaceLodgings, toDay, toLodging } from '@/lib/server/store'
import { previousDayEnd } from './overnight'
import { addDays } from '@/lib/domain/dates'
import { planTravel } from '@/lib/server/travel'
import { searchPlaces } from '@/lib/osm'
import { placeSchema, type LodgingInput, type PlaceInput } from '@/lib/schemas'
import type { Vehicle } from '@/lib/types'

export async function readConfirmation(text: string, tripStart?: string): Promise<ParsedConfirmation> {
  const byRules = parseByRules(text, tripStart)
  if (byRules) return byRules
  const clean = stripCards(text)
  const ai = await readConfirmationWithAi(clean, yearHint(clean, tripStart)?.year, guessKind(clean))
  // only the part that matches what it is
  return {
    kind: ai.kind,
    ...(ai.kind === 'lodging' ? { lodging: ai.lodging } : {}),
    ...(ai.kind === 'flight' ? { flights: ai.flights, flightBookingRef: ai.flightBookingRef, flightTotal: ai.flightTotal } : {}),
    ...(ai.kind === 'car' ? { car: ai.car } : {}),
    source: 'ai',
  }
}

const money2 = (n: number) => Math.round(n * 100) / 100

async function locate(l: ParsedLodging) {
  for (const q of [l.address && `${l.name}, ${l.address}`, l.name, l.address].filter((x): x is string => !!x)) {
    const [hit] = await searchPlaces(q, 1).catch(() => [])
    if (hit) return hit
  }
  return null
}

async function saveLodging(tripId: string, l: ParsedLodging) {
  const trip = await prisma.trip.findUnique({ where: { id: tripId }, include: { lodgings: true } })
  if (!trip) throw notFound()
  const where = await locate(l)
  if (!where) throw new HttpError(400, `Couldn't find where “${l.name}” is — add the address and try again`)
  const notes = [
    l.checkInTime && `Check-in ${l.checkInTime}`,
    l.checkOutTime && `check-out ${l.checkOutTime}`,
    l.phone,
    l.nightly && l.nights ? `$${l.nightly.toFixed(2)} × ${l.nights} nights${l.taxes ? ` + $${l.taxes.toFixed(2)} taxes` : ''}` : undefined,
  ]
    .filter(Boolean)
    .join(' · ')
  const existing = trip.lodgings.map(toLodging)
  const same = l.bookingRef ? existing.find((x) => x.bookingRef === l.bookingRef) : undefined
  const lodging: LodgingInput = {
    id: same?.id ?? randomUUID(),
    name: l.name,
    location: { ...where, name: l.name, address: l.address || where.address },
    checkIn: l.checkIn,
    checkOut: l.checkOut,
    cost: l.total,
    bookingRef: l.bookingRef,
    notes: notes || undefined,
  }
  const list = [...existing.filter((x) => x.id !== lodging.id), lodging] as LodgingInput[]
  await prisma.$transaction((tx) => replaceLodgings(tx, tripId, list))
  return { lodging: lodging.name, replaced: !!same }
}

/** An airport place for a 3-letter code (keeps the place id). */
function airportPlace(code: string, keep: PlaceInput): PlaceInput | null {
  const a = AIRPORTS.find((x) => x.iata === code)
  if (!a) return null
  const name = airportPlaceName(a)
  return placeSchema.parse({ ...keep, name, category: 'airport', location: { name: `${a.name} (${a.iata})`, state: a.state || undefined, country: a.country, coords: { lat: a.lat, lng: a.lng } } })
}

const codeOf = (p: PlaceInput | undefined) => (p ? (airportCode(p.name) ?? airportCode(p.location.name)) : undefined)

async function saveFlights(tripId: string, flights: ParsedFlight[], bookingRef?: string, total?: number) {
  const trip = await prisma.trip.findUnique({ where: { id: tripId }, include: { days: { include: dayInclude } } })
  if (!trip) throw notFound()
  const settings = await prisma.appSettings.findUnique({ where: { id: 'singleton' }, select: { gasPriceRegular: true, gasPricePremium: true, gasPriceDiesel: true } })
  const share = total != null && flights.length ? money2(total / flights.length) : undefined
  const changed = new Map<string, PlaceInput[]>() // dayId → places
  const matched: string[] = []
  const missing: string[] = []
  const placesOf = (row: (typeof trip.days)[number]) => changed.get(row.id) ?? toDay(row).places.map((p) => placeSchema.parse(p))
  const byDate = (d: string) => trip.days.find((x) => isoDate(x.date) === d)
  for (const f of flights) {
    const date = f.departure?.slice(0, 10)
    const row = date ? byDate(date) : undefined
    if (!row || !date) {
      missing.push([f.carrier, f.flightNumber, date].filter(Boolean).join(' '))
      continue
    }
    const places = placesOf(row)
    // flights on the day it leaves, and an overnight flight: the next day's first place, from this day's end
    type Hop = { dayId: string; list: PlaceInput[]; i: number; from: PlaceInput | undefined }
    const hops: Hop[] = places.map((p, i) => ({ dayId: row.id, list: places, i, from: places[i - 1] })).filter((h) => h.i > 0 && h.list[h.i].travel?.mode === 'flight')
    const nextRow = byDate(addDays(date, 1))
    if (nextRow) {
      const nextPlaces = placesOf(nextRow)
      if (nextPlaces[0]?.travel?.mode === 'flight') hops.push({ dayId: nextRow.id, list: nextPlaces, i: 0, from: places[places.length - 1] })
    }
    const best =
      hops.find((h) => codeOf(h.from) === f.from && codeOf(h.list[h.i]) === f.to) ??
      hops.find((h) => codeOf(h.from) === f.from || codeOf(h.list[h.i]) === f.to) ??
      hops[0]
    if (!best) {
      missing.push([f.carrier, f.flightNumber, date].filter(Boolean).join(' '))
      continue
    }
    // the ticket's airports win over a guessed one
    if (f.from && best.from && best.i > 0 && best.from.category === 'airport' && codeOf(best.from) !== f.from) best.list[best.i - 1] = airportPlace(f.from, best.from) ?? best.from
    const p = best.list[best.i]
    const to = f.to && p.category === 'airport' && codeOf(p) !== f.to ? (airportPlace(f.to, p) ?? p) : p
    best.list[best.i] = {
      ...to,
      travel: {
        ...p.travel!,
        carrier: f.carrier ?? p.travel!.carrier,
        flightNumber: f.flightNumber ?? p.travel!.flightNumber,
        bookingRef: bookingRef ?? p.travel!.bookingRef,
        departureTime: f.departure ?? p.travel!.departureTime,
        arrivalTime: f.arrival ?? p.travel!.arrivalTime,
        ...(share != null ? { cost: share, costSource: undefined } : {}),
      },
    }
    changed.set(best.dayId, best.list)
    matched.push([f.carrier, f.flightNumber, date].filter(Boolean).join(' '))
  }
  if (!changed.size) throw new HttpError(400, `No flight on ${missing.join(', ') || 'those dates'} in this trip — add the flight to the day first`)
  const planned: { dayId: string; places: Awaited<ReturnType<typeof planTravel>> }[] = []
  for (const [dayId, places] of Array.from(changed.entries())) {
    const row = trip.days.find((d) => d.id === dayId)!
    const stored = new Map(row.places.map((p) => [p.id, { key: p.travelKey, mode: p.travelMode }]))
    planned.push({ dayId, places: await planTravel(places, { vehicle: trip.vehicle as Vehicle | null, gas: settings, stored, before: await previousDayEnd(tripId, row.dayNumber) }) })
  }
  await prisma.$transaction(async (tx) => {
    for (const p of planned) await replaceDayPlaces(tx, p.dayId, p.places)
    await recomputeVisitedCities(tx, tripId)
  })
  return { flights: matched, notFound: missing }
}

async function saveCar(tripId: string, c: ParsedCar) {
  const trip = await prisma.trip.findUnique({ where: { id: tripId }, include: { days: true } })
  if (!trip) throw notFound()
  const date = c.pickup ?? isoDate(trip.startDate)
  const day = trip.days.find((d) => isoDate(d.date) === date)
  const notes = [
    c.pickup && `Pick-up ${c.pickup}${c.pickupTime ? ` ${c.pickupTime}` : ''}`,
    c.dropoff && `return ${c.dropoff}${c.dropoffTime ? ` ${c.dropoffTime}` : ''}`,
    c.location,
    c.bookingRef && `confirmation ${c.bookingRef}`,
  ]
    .filter(Boolean)
    .join(' · ')
  const e = await prisma.expense.create({
    data: {
      tripId,
      dayId: day?.id ?? null,
      name: `Car rental${c.company ? ` — ${c.company}` : ''}`,
      amount: c.total ?? 0,
      category: 'transport',
      date: new Date(`${date}T00:00:00Z`),
      notes: notes || null,
    },
  })
  return { expense: e.name }
}

export async function saveConfirmation(tripId: string, c: Omit<ParsedConfirmation, 'source'>) {
  if (c.kind === 'lodging' && c.lodging) return saveLodging(tripId, c.lodging)
  if (c.kind === 'flight' && c.flights?.length) return saveFlights(tripId, c.flights, c.flightBookingRef, c.flightTotal)
  if (c.kind === 'car' && c.car) return saveCar(tripId, c.car)
  throw new HttpError(400, 'Nothing to save')
}
