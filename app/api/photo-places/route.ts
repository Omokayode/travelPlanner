// GET /api/photo-places — what the photo-library scan has found so far ({scannedTo, cities, parks}).
// DELETE — forget it (the places stop counting; Scan finds them again).
import { NextResponse } from 'next/server'
import { handler } from '@/lib/http'
import { clearPhotoPlaces, photoPlacesSummary } from '@/lib/server/photoPlaces'

export const dynamic = 'force-dynamic'

export const GET = handler(async () => NextResponse.json(await photoPlacesSummary()))

export const DELETE = handler(async () => {
  await clearPhotoPlaces()
  return NextResponse.json(await photoPlacesSummary())
})
