// Places from this trip's photos (Immich).
//   GET                         cities in the photos of each trip day that the day doesn't have yet
//   POST {"items": [...]}       add the chosen cities to the end of their days (travel routed as usual)
// Only photos from the trip's own dates are read. Nothing changes until POST.
import { randomUUID } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import prisma from '@/lib/db'
import { HttpError, handler, notFound, parseBody } from '@/lib/http'
import { getImmichConfig, immichErrorMessage } from '@/lib/immich'
import { placeSchema } from '@/lib/schemas'
import { dayInclude, isoDate, recomputeVisitedCities, replaceDayPlaces, toDay } from '@/lib/server/store'
import { planTravel, type PlannedPlace } from '@/lib/server/travel'
import { homePosition, ownPhotos, photoPoints } from '@/lib/server/photoTrips'
import { cityLabel } from '@/lib/domain/cities'
import { hopMode, suggestForTrip } from '@/lib/domain/photoTrips'
import type { Vehicle } from '@/lib/types'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

type Ctx = { params: { id: string } }

export const GET = handler(async (_: NextRequest, { params }: Ctx) => {
  const trip = await prisma.trip.findUnique({ where: { id: params.id }, include: { days: { include: dayInclude } } })
  if (!trip) throw notFound()
  const cfg = await getImmichConfig()
  if (!cfg) throw new HttpError(503, 'Immich is not set up (Settings → Photos)')
  let points
  try {
    points = await photoPoints(cfg, isoDate(trip.startDate), isoDate(trip.endDate))
  } catch (err) {
    console.error('Immich photo places failed', err)
    throw new HttpError(502, immichErrorMessage(err))
  }
  const home = await homePosition()
  const days = trip.days.map(toDay).map((d) => ({
    dayNumber: d.dayNumber,
    date: d.date,
    labels: d.places.map((p) => cityLabel(p)).filter((l): l is string => Boolean(l)),
  }))
  // only your own photos (your "Captured by Me" album; not images shared with you, not screenshots)
  let own
  try {
    own = await ownPhotos(cfg, points, isoDate(trip.startDate), isoDate(trip.endDate))
  } catch (err) {
    console.error('Immich album read failed', err)
    throw new HttpError(502, immichErrorMessage(err))
  }
  const suggestions = suggestForTrip(own.points, days, home?.label)
  return NextResponse.json({ photos: own.points.length, source: own.source, suggestions })
})

const addBody = z.object({
  items: z
    .array(
      z.object({
        dayNumber: z.number().int().min(1).max(1000),
        city: z.string().trim().min(1).max(200),
        state: z.string().max(200).nullish(),
        country: z.string().max(200).nullish(),
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
      }),
    )
    .min(1)
    .max(200),
})

export const POST = handler(async (req: NextRequest, { params }: Ctx) => {
  const { items } = await parseBody(req, addBody)
  const trip = await prisma.trip.findUnique({ where: { id: params.id }, include: { days: { include: dayInclude } } })
  if (!trip) throw notFound()
  const settings = await prisma.appSettings.findUnique({ where: { id: 'singleton' }, select: { gasPriceRegular: true, gasPricePremium: true, gasPriceDiesel: true } })

  const planned: { dayId: string; places: PlannedPlace[] }[] = []
  for (const row of trip.days) {
    const add = items.filter((it) => it.dayNumber === row.dayNumber)
    if (!add.length) continue
    const day = toDay(row)
    const places = day.places.map((p) => placeSchema.parse(p))
    for (const it of add) {
      const prev = places[places.length - 1]
      const coords = { lat: it.lat, lng: it.lng }
      places.push(
        placeSchema.parse({
          id: randomUUID(),
          name: it.city,
          category: 'city',
          location: { name: it.city, city: it.city, state: it.state ?? undefined, country: it.country ?? undefined, coords },
          travel: prev ? { mode: hopMode(prev.location.coords, coords), auto: true } : undefined,
          visited: day.visited,
          notes: 'Added from photos',
        }),
      )
    }
    const stored = new Map(row.places.map((p) => [p.id, { key: p.travelKey, mode: p.travelMode }]))
    planned.push({ dayId: row.id, places: await planTravel(places, { vehicle: trip.vehicle as Vehicle | null, gas: settings, stored }) })
  }
  if (!planned.length) throw new HttpError(400, 'None of those days are in this trip')

  await prisma.$transaction(async (tx) => {
    for (const p of planned) await replaceDayPlaces(tx, p.dayId, p.places)
    await recomputeVisitedCities(tx, params.id)
  })
  return NextResponse.json({ added: items.length, days: planned.length })
})
