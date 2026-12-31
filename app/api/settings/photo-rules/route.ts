// GET /api/settings/photo-rules — Settings → Your photos: the rules in use now ({rules, auto,
// missingAlbums}; with nothing saved, the default album from the day it really begins), and the
// album names in Immich. ?cameras=1 also lists the cameras in the library with the first and last
// day each took a photo (a few Immich searches per camera, so only when asked).
// Saving goes through PUT /api/settings {photoRules}.
import { NextRequest, NextResponse } from 'next/server'
import { HttpError, handler } from '@/lib/http'
import { getImmichConfig, immichErrorMessage, immichFetch } from '@/lib/immich'
import { cameraSpans, yourPhotoRules } from '@/lib/server/photoTrips'

export const dynamic = 'force-dynamic'

export const GET = handler(async (req: NextRequest) => {
  const cfg = await getImmichConfig()
  if (!cfg) throw new HttpError(503, 'Immich is not set up (Settings → Photos)')
  const withCameras = new URL(req.url).searchParams.get('cameras') === '1'
  try {
    const albums = ((await (await immichFetch(cfg, '/albums')).json()) as { albumName?: string }[])
      .map((a) => a.albumName?.trim())
      .filter((n): n is string => !!n)
    const current = await yourPhotoRules(cfg)
    return NextResponse.json({
      ...current,
      albums: Array.from(new Set(albums)).sort((a, b) => a.localeCompare(b)),
      ...(withCameras ? { cameras: await cameraSpans(cfg) } : {}),
    })
  } catch (err) {
    console.error('Immich photo rules failed', err)
    throw new HttpError(502, immichErrorMessage(err))
  }
})
