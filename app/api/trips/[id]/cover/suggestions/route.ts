// GET /api/trips/:id/cover/suggestions — good cover photos for the trip (lib/server/covers): ~6 suggestions
// from your own photos, plus all your photos from its days for "See all photos".
import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/db'
import { HttpError, handler, notFound } from '@/lib/http'
import { getImmichConfig, ImmichError, immichErrorMessage } from '@/lib/immich'
import { isoDate } from '@/lib/server/store'
import { coverChoices } from '@/lib/server/covers'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

export const GET = handler(async (_req: NextRequest, { params }: { params: { id: string } }) => {
  const trip = await prisma.trip.findUnique({ where: { id: params.id }, select: { startDate: true, endDate: true } })
  if (!trip) throw notFound()
  const cfg = await getImmichConfig()
  if (!cfg) throw new HttpError(503, 'Immich is not set up (Settings → Photos)')
  try {
    return NextResponse.json(await coverChoices(cfg, isoDate(trip.startDate), isoDate(trip.endDate)))
  } catch (err) {
    if (err instanceof ImmichError) throw new HttpError(502, immichErrorMessage(err))
    throw err
  }
})
