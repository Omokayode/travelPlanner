// lib/server/imageCache.ts — 640 px webp copies of Immich previews for the dashboard cards, made once
// with sharp and kept on disk (IMAGE_CACHE_DIR, default /app/data/cache/img or ./.cache/img). If the
// disk can't be written the copy is still made and served, just not kept.
import 'server-only'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const CARD_WIDTH = 640

function cacheDir(): string {
  if (process.env.IMAGE_CACHE_DIR) return process.env.IMAGE_CACHE_DIR
  return process.env.NODE_ENV === 'production' ? '/app/data/cache/img' : path.join(process.cwd(), '.cache', 'img')
}

const inflight = new Map<string, Promise<Buffer>>()

/** The card-sized copy of a photo: from disk, or made from `source()` (the full preview) and stored. */
export function cardImage(assetId: string, source: () => Promise<Buffer>): Promise<Buffer> {
  const running = inflight.get(assetId)
  if (running) return running
  const job = (async () => {
    const file = path.join(cacheDir(), `${assetId}-card.webp`)
    try {
      return await readFile(file)
    } catch {
      // not made yet
    }
    const sharp = (await import('sharp')).default
    const out = await sharp(await source())
      .rotate()
      .resize({ width: CARD_WIDTH, withoutEnlargement: true })
      .webp({ quality: 72 })
      .toBuffer()
    try {
      await mkdir(cacheDir(), { recursive: true })
      await writeFile(file, out)
    } catch (err) {
      console.warn('Image cache not writable', (err as Error).message)
    }
    return out
  })().finally(() => inflight.delete(assetId))
  inflight.set(assetId, job)
  return job
}
