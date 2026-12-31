// POST /api/photo-places/scan {"full"?: true} — Where I've been → Places from my photos: read your own
// photos (Settings → Your photos) a year at a time and keep the cities and National Park Service sites
// you've been to (3+ photos on a day; lib/domain/photoPlaces). Without "full": only photos since the
// last scan. Streams JSON lines (lib/server/ndjson.ts): progress, then {"places": {scannedTo, cities, parks, read}}.
import { NextRequest } from 'next/server'
import { z } from 'zod'
import { HttpError, handler, parseBody } from '@/lib/http'
import { getImmichConfig, immichErrorMessage } from '@/lib/immich'
import { ndjsonResponse } from '@/lib/server/ndjson'
import { scanPhotoPlaces } from '@/lib/server/photoPlaces'

export const dynamic = 'force-dynamic'
export const maxDuration = 1800

const body = z.object({ full: z.boolean().optional() })

export const POST = handler(async (req: NextRequest) => {
  const { full } = await parseBody(req, body)
  const cfg = await getImmichConfig()
  if (!cfg) throw new HttpError(503, 'Immich is not set up (Settings → Photos)')
  return ndjsonResponse(
    'places',
    async (progress) => {
      try {
        return await scanPhotoPlaces(cfg, !!full, progress)
      } catch (err) {
        console.error('Photo places scan failed', err)
        throw new Error(immichErrorMessage(err))
      }
    },
    'Starting the scan…',
  )
})
