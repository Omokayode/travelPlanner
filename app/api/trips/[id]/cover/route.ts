// Trip cover photo (from Immich).
//   POST {"assetId": "<uuid>"}  use that photo
//   POST {"auto": true}         pick one: the top cover suggestion (lib/server/covers — your own photos,
//                               a favourite or a scenic shot, not at home / an airport); remembers
//                               "none found" as "" so the dashboard doesn't ask again
//   POST {"none": true}         no cover (stays without one; the dashboard doesn't pick)
//   DELETE                      forget the cover (the dashboard picks again next time)
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import prisma from '@/lib/db'
import { handler, notFound, parseBody } from '@/lib/http'
import { getImmichConfig, UUID_RE } from '@/lib/immich'
import { isoDate } from '@/lib/server/store'
import { coverChoices } from '@/lib/server/covers'

type Ctx = { params: { id: string } }

const body = z.union([z.object({ assetId: z.string().regex(UUID_RE) }), z.object({ auto: z.literal(true) }), z.object({ none: z.literal(true) })])

const coverUrl = (assetId: string) => `/api/immich/assets/${assetId}/thumbnail`

/** Asset id, null = no suitable photo from those dates, undefined = Immich not set up. */
async function findCover(start: string, end: string): Promise<string | null | undefined> {
  const cfg = await getImmichConfig()
  if (!cfg) return undefined
  const { suggestions } = await coverChoices(cfg, start, end, 1)
  return suggestions[0]?.assetId ?? null
}

export const POST = handler(async (req: NextRequest, { params }: Ctx) => {
  const input = await parseBody(req, body)
  const trip = await prisma.trip.findUnique({ where: { id: params.id }, select: { startDate: true, endDate: true } })
  if (!trip) throw notFound()

  let url: string
  if ('assetId' in input) url = coverUrl(input.assetId)
  else if ('none' in input) url = ''
  else {
    try {
      const id = await findCover(isoDate(trip.startDate), isoDate(trip.endDate))
      if (id === undefined) return NextResponse.json({ coverPhotoUrl: null }) // ask again once Immich is set up
      url = id ? coverUrl(id) : ''
    } catch (err) {
      console.error('Cover search failed', err)
      return NextResponse.json({ coverPhotoUrl: null }) // try again another time
    }
  }
  await prisma.trip.update({ where: { id: params.id }, data: { coverPhotoUrl: url } })
  return NextResponse.json({ coverPhotoUrl: url })
})

export const DELETE = handler(async (_: NextRequest, { params }: Ctx) => {
  await prisma.trip.update({ where: { id: params.id }, data: { coverPhotoUrl: null } })
  return NextResponse.json({ coverPhotoUrl: null })
})
