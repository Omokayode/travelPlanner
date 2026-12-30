// POST /api/photo-trips/scan {"from": "YYYY-MM-DD", "to": "YYYY-MM-DD"} — trips hiding in your photos:
// stretches of days with photos more than 200 miles from home that don't overlap a trip you have.
// Reads only the photos of that range (at most 12 months). Streams JSON lines (lib/server/ndjson.ts):
// progress, then {"runs": [...]}. Creates nothing — POST /api/photo-trips does that.
import { NextRequest } from 'next/server'
import { z } from 'zod'
import prisma from '@/lib/db'
import { HttpError, handler, parseBody } from '@/lib/http'
import { dateSchema } from '@/lib/schemas'
import { getImmichConfig, immichErrorMessage } from '@/lib/immich'
import { ndjsonResponse } from '@/lib/server/ndjson'
import { homePosition, photoPoints } from '@/lib/server/photoTrips'
import { isoDate } from '@/lib/server/store'
import { findRuns } from '@/lib/domain/photoTrips'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

const body = z
  .object({ from: dateSchema, to: dateSchema, minMiles: z.number().min(25).max(3000).optional() })
  .refine((b) => b.to >= b.from, 'to must be on or after from')
  .refine((b) => Date.parse(b.to) - Date.parse(b.from) <= 366 * 86_400_000, 'pick at most 12 months at a time')

export const POST = handler(async (req: NextRequest) => {
  const { from, to, minMiles } = await parseBody(req, body)
  const cfg = await getImmichConfig()
  if (!cfg) throw new HttpError(503, 'Immich is not set up (Settings → Photos)')
  const home = await homePosition()
  if (!home) throw new HttpError(400, 'Set your home city first (Settings) — trips are days far from home')

  return ndjsonResponse(
    'runs',
    async (progress) => {
      let points
      try {
        points = await photoPoints(cfg, from, to, (n) => progress(`Reading photos… ${n.toLocaleString()} with a location so far`))
      } catch (err) {
        console.error('Immich scan failed', err)
        throw new Error(immichErrorMessage(err))
      }
      progress('Looking for trips…')
      const trips = await prisma.trip.findMany({ select: { startDate: true, endDate: true } })
      const runs = findRuns(points, home.coords, trips.map((t) => ({ start: isoDate(t.startDate), end: isoDate(t.endDate) })), { minMiles: minMiles ?? 200 })
      return { photos: points.length, runs }
    },
    'Reading photos…',
  )
})
