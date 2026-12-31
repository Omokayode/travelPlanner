// POST /api/settings/homes/suggest — homes your photos suggest (lib/domain/homeSuggest.ts), streamed as
// ndjson (key "homes"): reads your library a year at a time, newest first, back to the year of your
// oldest photo. Only evening/night photos are kept, and only on the server.
// Nothing is saved: Settings shows the suggestion and you accept or edit it.
import { HttpError, handler } from '@/lib/http'
import { getImmichConfig, immichErrorMessage, immichFetch, type ImmichConfig } from '@/lib/immich'
import { ndjsonResponse } from '@/lib/server/ndjson'
import { photoPoints } from '@/lib/server/photoTrips'
import { suggestHomes, type NightPhoto, NIGHT_FROM_HOUR, NIGHT_TO_HOUR } from '@/lib/domain/homeSuggest'
import { todayLocal } from '@/lib/domain/dates'

export const dynamic = 'force-dynamic'

const OLDEST_YEAR = 1990

/** Year of the oldest photo in the library (Immich search, oldest first, one result). */
async function oldestYear(cfg: ImmichConfig): Promise<number> {
  const res = await immichFetch(cfg, '/search/metadata', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ order: 'asc', size: 1, page: 1, withExif: false }),
  })
  const data = (await res.json()) as { assets?: { items?: { localDateTime?: string; fileCreatedAt?: string }[] } }
  const first = data.assets?.items?.[0]
  const y = Number((first?.localDateTime || first?.fileCreatedAt || '').slice(0, 4))
  return Number.isFinite(y) && y >= OLDEST_YEAR ? y : OLDEST_YEAR
}

export const POST = handler(async () => {
  const cfg = await getImmichConfig()
  if (!cfg) throw new HttpError(503, 'Immich is not set up (Settings → Photos)')
  return ndjsonResponse(
    'homes',
    async (progress) => {
      const night: NightPhoto[] = []
      const thisYear = Number(todayLocal().slice(0, 4))
      let first: number
      try {
        first = await oldestYear(cfg)
      } catch (err) {
        throw new Error(immichErrorMessage(err))
      }
      for (let y = thisYear; y >= first; y--) {
        progress(`Reading your photos from ${y}…`)
        let points
        try {
          points = await photoPoints(cfg, `${y}-01-01`, `${y}-12-31`)
        } catch (err) {
          throw new Error(immichErrorMessage(err))
        }
        for (const p of points) {
          const h = Number(p.time.slice(11, 13))
          if (h >= NIGHT_FROM_HOUR || h < NIGHT_TO_HOUR) night.push({ time: p.time, lat: p.lat, lng: p.lng })
        }
      }
      progress('Working out where you lived…')
      return suggestHomes(night)
    },
    'Reading your photos…',
  )
})
