import { NextRequest, NextResponse } from 'next/server'
import { getImmichConfig, immichFetch, ImmichError, UUID_RE } from '@/lib/immich'
import { cardImage } from '@/lib/server/imageCache'

// Streams an Immich photo through the app, so the browser never needs the API key.
//   small      Immich's own thumbnail (~250 px webp, ~20 KB) — grids, pickers, icons
//   card       the preview scaled to 640 px webp (cached on disk) — dashboard cards
//   thumbnail  Immich's preview (~1440 px) — the trip banner and the lightbox
//   original   the original file
const KINDS = ['small', 'card', 'thumbnail', 'original'] as const
type Kind = (typeof KINDS)[number]

// A photo never changes under its id, so browsers may keep it for a month.
const CACHE = 'private, max-age=2592000, immutable'

export async function GET(_req: NextRequest, { params }: { params: { assetId: string; kind: string } }) {
  const { assetId } = params
  const kind = params.kind as Kind
  if (!UUID_RE.test(assetId) || !KINDS.includes(kind)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }
  const cfg = await getImmichConfig()
  if (!cfg) return NextResponse.json({ error: 'Immich is not configured' }, { status: 503 })

  try {
    if (kind === 'card') {
      const img = await cardImage(assetId, async () => {
        const r = await immichFetch(cfg, `/assets/${assetId}/thumbnail?size=preview`, { headers: { Accept: '*/*' } })
        return Buffer.from(await r.arrayBuffer())
      })
      return new NextResponse(new Uint8Array(img), {
        status: 200,
        headers: { 'content-type': 'image/webp', 'content-length': String(img.length), 'cache-control': CACHE },
      })
    }

    const path =
      kind === 'small'
        ? `/assets/${assetId}/thumbnail?size=thumbnail`
        : kind === 'thumbnail'
          ? `/assets/${assetId}/thumbnail?size=preview`
          : `/assets/${assetId}/original`
    const upstream = await immichFetch(cfg, path, { headers: { Accept: '*/*' } })
    const headers = new Headers()
    for (const h of ['content-type', 'content-length', 'last-modified', 'etag']) {
      const v = upstream.headers.get(h)
      if (v) headers.set(h, v)
    }
    headers.set('cache-control', CACHE)
    if (kind === 'original') headers.set('content-disposition', 'inline')
    return new NextResponse(upstream.body, { status: 200, headers })
  } catch (err) {
    const status = err instanceof ImmichError ? err.status : 502
    console.error(`Immich ${kind} failed`, err instanceof ImmichError ? err.status : err)
    return NextResponse.json({ error: 'Image unavailable' }, { status: status === 404 ? 404 : 502 })
  }
}
