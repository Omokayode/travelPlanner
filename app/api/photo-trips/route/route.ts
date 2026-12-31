// POST /api/photo-trips/route {"from": "YYYY-MM-DD", "to": "YYYY-MM-DD"} — New trip → From my photos: the
// route your own photos show for those dates (lib/domain/photoTrips routeForDates): days with their
// places, where it started and ended, airports. Streams JSON lines: progress, then {"route": …} (null
// when no photo in those dates counts). Creates nothing — POST /api/photo-trips does.
import { NextRequest } from 'next/server'
import { z } from 'zod'
import { HttpError, handler, parseBody } from '@/lib/http'
import { dateSchema } from '@/lib/schemas'
import { getImmichConfig, immichErrorMessage } from '@/lib/immich'
import { ndjsonResponse } from '@/lib/server/ndjson'
import { homeTimeline, ownPhotos, photoPoints } from '@/lib/server/photoTrips'
import { addAttractions } from '@/lib/server/attractions'
import { addDays, routeForDates } from '@/lib/domain/photoTrips'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

const body = z
  .object({ from: dateSchema, to: dateSchema })
  .refine((b) => b.to >= b.from, 'to must be on or after from')
  .refine((b) => Date.parse(b.to) - Date.parse(b.from) <= 90 * 86_400_000, 'pick at most 3 months for one trip')

export const POST = handler(async (req: NextRequest) => {
  const { from, to } = await parseBody(req, body)
  const cfg = await getImmichConfig()
  if (!cfg) throw new HttpError(503, 'Immich is not set up (Settings → Photos)')
  const homes = await homeTimeline()
  if (!homes) throw new HttpError(400, 'Set your home city first (Settings)')
  return ndjsonResponse(
    'route',
    async (progress) => {
      try {
        const points = await photoPoints(cfg, addDays(from, -2), addDays(to, 2), (n) => progress(`Reading photos… ${n.toLocaleString()} with a location`))
        progress('Keeping your own photos…')
        const own = await ownPhotos(cfg, points, addDays(from, -2), addDays(to, 2))
        const base = routeForDates(own.points, homes, from, to)
        progress('Looking for well-known places in your photos…')
        return { source: own.source, route: base ? await addAttractions(base, own.points, homes(from)) : null }
      } catch (err) {
        throw new Error(immichErrorMessage(err))
      }
    },
    'Reading photos…',
  )
})
