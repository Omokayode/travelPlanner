// POST /api/photo-trips {"trips": [...]} — create the trips you ticked after a photo scan
// (/api/photo-trips/scan). Each trip gets one day per date, marked as been; the day's cities become
// city places in the order of the photos, each day starting where the previous one ended, so the
// travel between days shows (a jump over 600 miles is a flight). The cover is one of its photos.
import { randomUUID } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import prisma from '@/lib/db'
import { handler, parseBody } from '@/lib/http'
import { dateSchema, placeSchema, PLACE_CATEGORIES, type PlaceInput } from '@/lib/schemas'
import { UUID_RE } from '@/lib/immich'
import { dayFields, dbDate, recomputeVisitedCities, replaceDayPlaces } from '@/lib/server/store'
import { planTravel, type PlannedPlace } from '@/lib/server/travel'
import { hopMode } from '@/lib/domain/photoTrips'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

const city = z.object({
  city: z.string().trim().min(1).max(200),
  state: z.string().max(200).nullish(),
  country: z.string().max(200).nullish(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  /** on the way to/from home (lib/domain/photoTrips endCity): an airport when flown from/to */
  transit: z.boolean().optional(),
  /** the airport a flight leaves from / lands at (lib/domain/photoTrips snapAirports) */
  airport: z.object({ iata: z.string().regex(/^[A-Z]{3}$/), name: z.string().trim().min(1).max(200) }).nullish(),
  /** a well-known place (lib/server/attractions) */
  attraction: z.object({ name: z.string().trim().min(1).max(200), category: z.enum(PLACE_CATEGORIES), pageId: z.number().int().optional() }).nullish(),
})
const body = z.object({
  trips: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(200),
        days: z.array(z.object({ date: dateSchema, cities: z.array(city).max(50) })).min(1).max(120),
        sampleAssetId: z.string().regex(UUID_RE).nullish(),
      }),
    )
    .min(1)
    .max(30),
})

/**
 * A place on the way to or from home next to a flight (the airport you flew from/to) becomes an
 * airport place without a city, so it isn't counted as a city visited.
 */
function markAirports(places: PlaceInput[], transit: Set<string>) {
  return places.map((p, i) => {
    if (!transit.has(p.id) || !(p.travel?.mode === 'flight' || places[i + 1]?.travel?.mode === 'flight')) return p
    if (p.category === 'airport') return p // already the airport (a photo was taken there)
    return { ...p, name: `${p.name} (airport)`, category: 'airport' as const, location: { ...p.location, name: `${p.name} (airport)`, city: undefined } }
  })
}

const cityPlace = (c: z.infer<typeof city>, prev: PlaceInput | undefined): PlaceInput => {
  const coords = { lat: c.lat, lng: c.lng }
  const prevAt = prev ? { ...prev.location.coords, airport: prev.category === 'airport' ? true : undefined } : null
  return placeSchema.parse({
    id: randomUUID(),
    name: c.city,
    // airports and sights have no city, so they aren't counted as cities visited
    category: c.airport ? 'airport' : c.attraction ? c.attraction.category : 'city',
    location: c.airport
      ? { name: `${c.airport.name} (${c.airport.iata})`, state: c.state ?? undefined, country: c.country ?? undefined, coords }
      : c.attraction
        ? { name: c.attraction.name, coords }
        : { name: c.city, city: c.city, state: c.state ?? undefined, country: c.country ?? undefined, coords },
    travel: prevAt ? { mode: hopMode(prevAt, { ...coords, airport: c.airport ?? undefined }), auto: true } : undefined,
    visited: true,
  })
}

export const POST = handler(async (req: NextRequest) => {
  const { trips } = await parseBody(req, body)
  const settings = await prisma.appSettings.findUnique({ where: { id: 'singleton' }, select: { gasPriceRegular: true, gasPricePremium: true, gasPriceDiesel: true } })
  const created: { id: string; name: string }[] = []

  for (const t of trips) {
    const dates = [...t.days].sort((a, b) => a.date.localeCompare(b.date))
    let last: PlaceInput | undefined
    let flights = 0
    const days: { id: string; date: string; dayNumber: number; places: PlannedPlace[] }[] = []
    for (let i = 0; i < dates.length; i++) {
      let places: PlaceInput[] = []
      const transit = new Set<string>()
      for (const c of dates[i].cities) {
        if (!places.length && last && last.name !== c.city) {
          // a flight between days (left late, landed after midnight): an overnight leg into the first place
          const overnight = cityPlace(c, last)
          if (overnight.travel?.mode === 'flight') {
            flights++
            if (c.transit) transit.add(overnight.id)
            places.push(overnight)
            continue
          }
          // otherwise the day starts where the last one ended, so the hop between days is drawn and counted
          places.push({ ...last, id: randomUUID(), travel: undefined, notes: undefined })
        }
        const prev = places[places.length - 1]
        if (prev && prev.name === c.city) continue
        const p = cityPlace(c, prev)
        if (p.travel?.mode === 'flight') flights++
        if (c.transit) transit.add(p.id)
        places.push(p)
      }
      places = markAirports(places, transit)
      const dayEnd = last
      // a quiet day (no photos far away) between two photo days: still there, so the stay isn't split
      if (!places.length && last && i < dates.length - 1) places.push({ ...last, id: randomUUID(), travel: undefined, notes: undefined })
      if (places.length) last = places[places.length - 1]
      days.push({
        id: randomUUID(),
        date: dates[i].date,
        dayNumber: i + 1,
        places: await planTravel(places, { vehicle: null, gas: settings, stored: new Map(), before: dayEnd?.location.coords ?? null }),
      })
    }
    const id = randomUUID()
    await prisma.$transaction(async (tx) => {
      await tx.trip.create({
        data: {
          id,
          name: t.name,
          description: 'Found in photos',
          startDate: dbDate(dates[0].date),
          endDate: dbDate(dates[dates.length - 1].date),
          type: flights ? 'flight' : 'road_trip',
          visitedCities: [],
          tags: ['from-photos'],
          coverPhotoUrl: t.sampleAssetId ? `/api/immich/assets/${t.sampleAssetId}/thumbnail` : undefined,
        },
      })
      for (const d of days) {
        await tx.day.create({ data: { id: d.id, tripId: id, ...dayFields({ date: d.date, dayNumber: d.dayNumber, visited: true, places: [] }) } })
        await replaceDayPlaces(tx, d.id, d.places)
      }
      await recomputeVisitedCities(tx, id)
    })
    created.push({ id, name: t.name })
  }
  return NextResponse.json({ created })
})
