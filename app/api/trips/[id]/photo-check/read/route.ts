// POST /api/trips/:id/photo-check/read — "Check with photos": what to change so the trip matches the
// route its photos show (lib/server/photoCheck). Reads only the trip's dates (±3 days) and your own
// photos; without Immich, airport/flight suggestions only. Streams JSON lines: progress, then
// {"check": {source, photos, suggestions}}. Changes nothing — POST /api/trips/:id/photo-check applies.
import { NextRequest } from 'next/server'
import { handler } from '@/lib/http'
import { ImmichError, immichErrorMessage } from '@/lib/immich'
import { ndjsonResponse } from '@/lib/server/ndjson'
import { photoCheck } from '@/lib/server/photoCheck'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

export const POST = handler(async (_req: NextRequest, { params }: { params: { id: string } }) =>
  ndjsonResponse(
    'check',
    async (progress) => {
      try {
        return await photoCheck(params.id, progress)
      } catch (err) {
        if (err instanceof ImmichError) throw new Error(immichErrorMessage(err))
        throw err
      }
    },
    'Checking the trip against your photos…',
  ),
)
