// POST /api/photo-trips/scan {"from": "YYYY-MM-DD", "to": "YYYY-MM-DD"} — trips hiding in your photos:
// stretches of days with photos more than 200 miles from home, or nights spent more than 50 miles away
// (1.15.1), that don't overlap a trip you have,
// each with where it started and ended. Only your own photos count: those in your album ("Captured
// by Me", Settings → Immich Photos); before the album begins, the phone that took the most photos
// each month. Reads only that range (at most 12 months) plus 2 days each side (to see where a trip
// started). Streams JSON lines (lib/server/ndjson.ts): progress, then {"runs": {photos, source, runs}}.
// Creates nothing — POST /api/photo-trips does that.
import { NextRequest } from 'next/server'
import { z } from 'zod'
import prisma from '@/lib/db'
import { HttpError, handler, parseBody } from '@/lib/http'
import { dateSchema } from '@/lib/schemas'
import { getImmichConfig, immichErrorMessage } from '@/lib/immich'
import { ndjsonResponse } from '@/lib/server/ndjson'
import { homeTimeline, ownPhotos, photoPoints } from '@/lib/server/photoTrips'
import { addAttractions } from '@/lib/server/attractions'
import { isoDate } from '@/lib/server/store'
import { addDays, findRuns } from '@/lib/domain/photoTrips'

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
  const homes = await homeTimeline()
  if (!homes) throw new HttpError(400, 'Set your home city first (Settings) — trips are days far from home')

  return ndjsonResponse(
    'runs',
    async (progress) => {
      let points
      try {
        points = await photoPoints(cfg, addDays(from, -2), addDays(to, 2), (n) => progress(`Reading photos… ${n.toLocaleString()} with a location so far`))
      } catch (err) {
        console.error('Immich scan failed', err)
        throw new Error(immichErrorMessage(err))
      }
      progress('Keeping your own photos…')
      let own
      try {
        own = await ownPhotos(cfg, points, addDays(from, -2), addDays(to, 2))
      } catch (err) {
        console.error('Immich album read failed', err)
        throw new Error(immichErrorMessage(err))
      }
      progress('Looking for trips…')
      const trips = await prisma.trip.findMany({ select: { startDate: true, endDate: true } })
      const runs = findRuns(own.points, homes, trips.map((t) => ({ start: isoDate(t.startDate), end: isoDate(t.endDate) })), { minMiles: minMiles ?? 200 })
        // the 2 extra days each side are only for where a trip started/ended
        .filter((r) => r.end >= from && r.start <= to)
      progress('Looking for well-known places in your photos…')
      for (const r of runs) {
        const withSights = await addAttractions({ start: r.start, end: r.end, from: r.from, to: r.to, days: r.days, photos: r.photos, sampleAssetId: r.sampleAssetId, maxMiles: r.maxMiles }, own.points, homes(r.start), 4)
        r.days = withSights.days
      }
      const inRange = (d: string) => d >= from && d <= to
      return { photos: own.points.filter((p) => inRange(p.date)).length, source: own.source, runs }
    },
    'Reading photos…',
  )
})
