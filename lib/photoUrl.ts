// lib/photoUrl.ts — pick the size of an Immich photo served by our proxy
// (/api/immich/assets/<id>/<kind>, see app/api/immich/assets/[assetId]/[kind]/route.ts).
// Stored cover URLs point at the large preview; cards and lists ask for a smaller copy.
// Any other URL (an outside image) is returned unchanged.
export type PhotoSize = 'small' | 'card' | 'thumbnail'

const PROXY = /^(\/api\/immich\/assets\/[0-9a-f-]{36})\/(small|card|thumbnail)$/i

export function photoSize(url: string | null | undefined, size: PhotoSize): string | null {
  if (!url) return null
  const m = PROXY.exec(url)
  return m ? `${m[1]}/${size}` : url
}
