// lib/server/photoPlaces.ts — Where I've been → Places from my photos: the app reads your own photos
// (Settings → Your photos) a year at a time, from the first photo (or the day after the last scan) to
// yesterday, and keeps per place only: days, photo count, first and last day (lib/domain/photoPlaces).
import 'server-only'
import prisma from '@/lib/db'
import type { ImmichConfig } from '@/lib/immich'
import { mergePlaces, scanRange, type PlaceAgg } from '@/lib/domain/photoPlaces'
import { placesOfDays } from '@/lib/domain/photoPlaces'
import { todayLocal } from '@/lib/domain/dates'
import { homeTimeline, oldestPhotoYear, ownPhotos, photoPoints } from './photoTrips'
import { dbDate, isoDate } from './store'

/** What's stored now (for the page). */
export async function photoPlacesSummary() {
  const [s, cities, parks] = await Promise.all([
    prisma.appSettings.findUnique({ where: { id: 'singleton' }, select: { photoPlacesScannedTo: true } }),
    prisma.photoPlace.count({ where: { kind: 'city' } }),
    prisma.photoPlace.count({ where: { kind: 'park' } }),
  ])
  return { scannedTo: s?.photoPlacesScannedTo ?? null, cities, parks }
}

const toAgg = (r: Awaited<ReturnType<typeof prisma.photoPlace.findMany>>[number]): PlaceAgg => ({
  key: r.key,
  kind: r.kind === 'park' ? 'park' : 'city',
  name: r.name,
  state: r.state ?? undefined,
  country: r.country ?? undefined,
  lat: r.lat,
  lng: r.lng,
  parkKind: r.parkKind === 'park' || r.parkKind === 'monument' ? r.parkKind : undefined,
  days: r.days,
  visits: r.visits,
  photos: r.photos,
  firstDate: isoDate(r.firstDate),
  lastDate: isoDate(r.lastDate),
})

/**
 * Scan the library (`full` = forget what was found and start from the first photo). Progress lines
 * go to `progress`; the result is the summary afterwards.
 */
export async function scanPhotoPlaces(cfg: ImmichConfig, full: boolean, progress: (msg: string) => void) {
  const settings = await prisma.appSettings.findUnique({ where: { id: 'singleton' }, select: { photoPlacesScannedTo: true } })
  const range = scanRange(full ? null : (settings?.photoPlacesScannedTo ?? null), full || !settings?.photoPlacesScannedTo ? await oldestPhotoYear(cfg) : 0, todayLocal())
  if (!range) return { ...(await photoPlacesSummary()), read: 0 }
  const homes = await homeTimeline()
  const compact = (date: string) => !!homes?.(date).compact
  const found = new Map<string, PlaceAgg>()
  if (!full) for (const r of await prisma.photoPlace.findMany()) found.set(r.key, toAgg(r))

  let read = 0
  for (let y = Number(range.from.slice(0, 4)); y <= Number(range.to.slice(0, 4)); y++) {
    const from = y === Number(range.from.slice(0, 4)) ? range.from : `${y}-01-01`
    const to = y === Number(range.to.slice(0, 4)) ? range.to : `${y}-12-31`
    progress(`${y}: reading your photos…`)
    const points = await photoPoints(cfg, from, to)
    const own = points.length ? (await ownPhotos(cfg, points, from, to)).points : []
    read += own.length
    mergePlaces(found, placesOfDays(own, compact))
    progress(`${y}: ${own.length.toLocaleString()} of your photos with a location · ${found.size.toLocaleString()} places so far`)
  }

  const rows = Array.from(found.values())
  await prisma.$transaction(async (tx) => {
    await tx.photoPlace.deleteMany({})
    if (rows.length)
      await tx.photoPlace.createMany({
        data: rows.map((p) => ({
          key: p.key,
          kind: p.kind,
          name: p.name,
          state: p.state ?? null,
          country: p.country ?? null,
          lat: p.lat,
          lng: p.lng,
          parkKind: p.parkKind ?? null,
          days: p.days,
          visits: p.visits,
          photos: p.photos,
          firstDate: dbDate(p.firstDate),
          lastDate: dbDate(p.lastDate),
        })),
      })
    await tx.appSettings.upsert({ where: { id: 'singleton' }, create: { id: 'singleton', photoPlacesScannedTo: range.to }, update: { photoPlacesScannedTo: range.to } })
  })
  return { ...(await photoPlacesSummary()), read }
}

/** Forget the places found in photos (Where I've been → Places from my photos → Remove). */
export async function clearPhotoPlaces() {
  await prisma.$transaction([prisma.photoPlace.deleteMany({}), prisma.appSettings.updateMany({ data: { photoPlacesScannedTo: null } })])
}
