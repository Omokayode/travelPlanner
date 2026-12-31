// lib/server/overnight.ts — travel that crosses midnight (an overnight flight, a night bus): the leg
// is the travel of the first place of the day you arrive, from where the day before ended. Planned by
// planTravel (ctx.before); here: finding where the day before ended, and keeping the next day's leg
// right when a day's last place changes.
import 'server-only'
import prisma from '@/lib/db'
import { placeSchema } from '@/lib/schemas'
import type { Coordinates, Vehicle } from '@/lib/types'
import { dayInclude, replaceDayPlaces, toDay } from './store'
import { planTravel } from './travel'

type Db = Pick<typeof prisma, 'day'>

/** Where the day before `dayNumber` ended: the last place of the closest earlier day that has places. */
export async function previousDayEnd(tripId: string, dayNumber: number, db: Db = prisma): Promise<Coordinates | null> {
  const days = await db.day.findMany({
    where: { tripId, dayNumber: { lt: dayNumber }, places: { some: {} } },
    orderBy: { dayNumber: 'desc' },
    take: 1,
    include: { places: { orderBy: { position: 'desc' }, take: 1, select: { placeLat: true, placeLng: true } } },
  })
  const p = days[0]?.places[0]
  return p ? { lat: p.placeLat, lng: p.placeLng } : null
}

/** The last place of a list of places (a day being saved), as coordinates. */
export const endOf = (places: { location: { coords: Coordinates } }[]): Coordinates | null => places[places.length - 1]?.location.coords ?? null

/**
 * After a day changed: if the next day with places starts with an overnight leg, work that leg out
 * again from the new end of the day (only the leg is routed again; nothing else changes).
 */
export async function refreshOvernight(tripId: string, afterDayNumber: number): Promise<void> {
  const next = await prisma.day.findFirst({
    where: { tripId, dayNumber: { gt: afterDayNumber }, places: { some: {} } },
    orderBy: { dayNumber: 'asc' },
    include: dayInclude,
  })
  if (!next || !next.places[0]?.travelMode) return
  const [trip, settings, before] = await Promise.all([
    prisma.trip.findUnique({ where: { id: tripId }, select: { vehicle: true } }),
    prisma.appSettings.findUnique({ where: { id: 'singleton' }, select: { gasPriceRegular: true, gasPricePremium: true, gasPriceDiesel: true } }),
    previousDayEnd(tripId, next.dayNumber),
  ])
  const places = toDay(next).places.map((p) => placeSchema.parse(p))
  const stored = new Map(next.places.map((p) => [p.id, { key: p.travelKey, mode: p.travelMode }]))
  const planned = await planTravel(places, { vehicle: (trip?.vehicle as Vehicle | null) ?? null, gas: settings, stored, before })
  if (planned[0]?.travelKey === next.places[0].travelKey && planned[0]?.travel) return
  await prisma.$transaction(async (tx) => replaceDayPlaces(tx, next.id, planned))
}
