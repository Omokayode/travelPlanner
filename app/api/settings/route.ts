import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { z } from 'zod'
import prisma from '@/lib/db'
import { handler, parseBody } from '@/lib/http'
import { recomputeVisitedCities } from '@/lib/server/store'
import { poiCacheSummary } from '@/lib/server/poiCache'
import { MAP_STYLE_IDS } from '@/lib/mapStyles'
import { TOLL_PASSES, tollPassId } from '@/lib/domain/google'
import { parseTollRates } from '@/lib/domain/tolls'
import { parseFlightFare } from '@/lib/domain/fares'
import { currentHome, homesFrom, normalizeSince, sortHomes } from '@/lib/domain/homes'
import { MAX_PHOTO_RULES, normalizeRules } from '@/lib/domain/photoRules'
import { dateSchema } from '@/lib/schemas'

export const dynamic = 'force-dynamic' // never pre-render or cache at build time

const vehicle = z.object({
  make: z.string().max(80),
  model: z.string().max(80).optional().default(''),
  year: z.number().int().min(1900).max(2100).optional().nullable(),
  fuelEfficiency: z.number().positive().max(500),
  fuelType: z.enum(['regular', 'premium', 'diesel', 'electric']),
  tankSize: z.number().positive().max(500).optional().nullable(),
})

const price = z.number().nonnegative().max(50).nullable().optional()

/** $/mile with a tag and cash, per toll region (Settings → Maps & Google) */
const rate = z.object({ tag: z.number().min(0).max(1), cash: z.number().min(0).max(1) })
const tollRates = z.object({ east: rate, midwest: rate, south: rate, west: rate })

// Every field optional: the page sends only what changed (or the whole object, minus the key).
const settingsInput = z
  .object({
    immichUrl: z
      .string()
      .trim()
      .max(300)
      .refine((v) => v === '' || /^https?:\/\/[^\s]+$/.test(v), 'must be an http(s) URL')
      .nullable()
      .optional(),
    // Only written when a new key is typed in; '' leaves the saved key alone.
    immichApiKey: z.string().trim().max(200).optional(),
    clearImmichApiKey: z.boolean().optional(),
    immichAlbumId: z.string().trim().max(64).nullable().optional(),
    /** trips from photos: only photos in this album count (null = "Captured by Me", "" = none) */
    photoAlbum: z.string().trim().max(200).nullable().optional(),
    /** countries whose states count in "states" (Where I've been, dashboard); null/[] = the US */
    stateCountries: z.array(z.string().trim().min(1).max(100)).max(50).nullable().optional(),
    /** which photos are yours: albums and phones by date (lib/domain/photoRules.ts); null/[] = the default */
    photoRules: z
      .array(
        z.object({
          kind: z.enum(['album', 'camera']),
          name: z.string().trim().min(1).max(200),
          from: dateSchema.nullable().optional(),
          to: dateSchema.nullable().optional(),
        }),
      )
      .max(MAX_PHOTO_RULES)
      .nullable()
      .optional(),
    gasPriceRegular: price,
    gasPricePremium: price,
    gasPriceDiesel: price,
    savedVehicles: z.array(vehicle).max(50).optional(),
    /** "City, State" you travel from — not counted as a city visited */
    homeCity: z.string().trim().max(200).nullable().optional(),
    /** where you lived over time (lib/domain/homes.ts); the newest becomes homeCity. [] = none */
    homes: z
      .array(
        z.object({
          label: z.string().trim().min(1).max(200),
          coords: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).nullable().optional(),
          since: z.string().trim().max(10).nullable().optional(),
        }),
      )
      .max(30)
      .optional(),
    /** Ollama model for planning; null = server default */
    aiModel: z.string().trim().max(120).regex(/^[\w.:/-]*$/).nullable().optional(),
    /** Google keys: only written when typed in ('' leaves the saved one alone) */
    googleServerKey: z.string().trim().max(200).regex(/^[\w-]*$/, 'not a Google API key').optional(),
    clearGoogleServerKey: z.boolean().optional(),
    googleMapsKey: z.string().trim().max(200).regex(/^[\w-]*$/, 'not a Google API key').optional(),
    clearGoogleMapsKey: z.boolean().optional(),
    mapStyle: z.enum(MAP_STYLE_IDS).nullable().optional(),
    hotelPreference: z.enum(['budget', 'rated']).nullable().optional(),
    aiArrangeDays: z.boolean().optional(),
    tollPass: z
      .string()
      .refine((v) => v === '' || TOLL_PASSES.some((t) => t.id === v), 'unknown toll pass')
      .nullable()
      .optional(),
    /** null = back to the built-in rates */
    tollRates: tollRates.nullable().optional(),
    /** default flight ticket: dollars + dollars per mile; null = built-in */
    flightFare: z.object({ base: z.number().min(0).max(5000), perMile: z.number().min(0).max(5) }).nullable().optional(),
  })
  .strip()

type Stored = Awaited<ReturnType<typeof load>>

async function load() {
  return prisma.appSettings.upsert({ where: { id: 'singleton' }, create: { id: 'singleton' }, update: {} })
}

/** What the browser sees: everything except the key itself. */
async function publicView(s: Stored) {
  const { immichApiKey, googleServerKey, googleMapsKey, ...rest } = s
  const serverSet = Boolean(googleServerKey || process.env.GOOGLE_SERVER_KEY)
  const mapsSet = Boolean(googleMapsKey || process.env.GOOGLE_MAPS_KEY)
  return {
    ...rest,
    /** always a list: before the timeline was used, the single home city */
    homes: homesFrom(s.homes, s.homeCity),
    /** null = the default (the album from the day it really begins) */
    photoRules: normalizeRules(s.photoRules),
    stateCountries: Array.isArray(s.stateCountries) && s.stateCountries.length ? (s.stateCountries as string[]) : ['United States'],
    tollPass: tollPassId(s.tollPass),
    tollRates: parseTollRates(s.tollRates),
    tollRatesCustom: s.tollRates != null,
    flightFare: parseFlightFare(s.flightFare),
    flightFareCustom: s.flightFare != null,
    googleServerKeySet: serverSet,
    googleMapsKeySet: mapsSet,
    googleMapsReady: serverSet && mapsSet,
    poiCache: await poiCacheSummary().catch(() => null),
    immichKeySet: Boolean(immichApiKey),
    immichFromEnv: Boolean(process.env.IMMICH_URL && process.env.IMMICH_API_KEY),
    immichUrlFromEnv: Boolean(process.env.IMMICH_URL),
    immichConfigured: Boolean((process.env.IMMICH_URL || s.immichUrl) && (process.env.IMMICH_API_KEY || immichApiKey)),
  }
}

export const GET = handler(async () => NextResponse.json(await publicView(await load())))

export const PUT = handler(async (req: NextRequest) => {
  const { immichApiKey, clearImmichApiKey, googleServerKey, clearGoogleServerKey, googleMapsKey, clearGoogleMapsKey, tollRates: rates, flightFare: fare, homes, photoRules, stateCountries, ...rest } = await parseBody(req, settingsInput)
  const data: Prisma.AppSettingsUpdateInput = { ...rest }
  if (homes !== undefined) {
    // one home without a date (the earliest), dates as YYYY-MM-DD, oldest first; the newest is the home city
    const list = sortHomes(homes.map((h) => ({ label: h.label, coords: h.coords ?? null, since: normalizeSince(h.since) })))
    const seenUndated = list.findIndex((h) => !h.since)
    const clean = list.filter((h, i) => h.since || i === seenUndated)
    data.homes = clean.length ? (clean as unknown as Prisma.InputJsonValue) : Prisma.DbNull
    data.homeCity = currentHome(clean)?.label ?? null
  }
  if (stateCountries !== undefined) {
    const list = Array.from(new Set((stateCountries ?? []).map((c) => c.trim()).filter(Boolean)))
    data.stateCountries = list.length ? list : Prisma.DbNull
  }
  if (photoRules !== undefined) {
    const clean = normalizeRules(photoRules)
    data.photoRules = clean ? (clean as unknown as Prisma.InputJsonValue) : Prisma.DbNull
  }
  if (googleServerKey) data.googleServerKey = googleServerKey
  if (clearGoogleServerKey) data.googleServerKey = null
  if (googleMapsKey) data.googleMapsKey = googleMapsKey
  if (clearGoogleMapsKey) data.googleMapsKey = null
  if (data.tollPass === '') data.tollPass = null
  if (rates !== undefined) data.tollRates = rates === null ? Prisma.DbNull : rates
  if (fare !== undefined) data.flightFare = fare === null ? Prisma.DbNull : fare
  if (immichApiKey) data.immichApiKey = immichApiKey
  if (clearImmichApiKey) data.immichApiKey = null
  if (data.immichUrl === '') data.immichUrl = null
  if (data.homeCity === '') data.homeCity = null
  if (data.aiModel === '') data.aiModel = null
  const saved = await prisma.$transaction(async (tx) => {
    const before = await tx.appSettings.findUnique({ where: { id: 'singleton' }, select: { homeCity: true, homes: true } })
    // an old client changing only the home city: the newest home follows
    if (homes === undefined && data.homeCity !== undefined && Array.isArray(before?.homes) && before.homes.length) {
      const list = homesFrom(before.homes, null)
      list[list.length - 1] = { label: (data.homeCity as string | null) ?? list[list.length - 1].label, coords: null, since: list[list.length - 1].since }
      data.homes = list as unknown as Prisma.InputJsonValue
    }
    const s = await tx.appSettings.upsert({
      where: { id: 'singleton' },
      create: { id: 'singleton', ...(data as Omit<Prisma.AppSettingsCreateInput, 'id'>) },
      update: data,
    })
    // a different home (or home history) changes what counts as visited on every trip
    if ((before?.homeCity ?? null) !== s.homeCity || JSON.stringify(before?.homes ?? null) !== JSON.stringify(s.homes ?? null)) {
      const trips = await tx.trip.findMany({ select: { id: true } })
      for (const t of trips) await recomputeVisitedCities(tx, t.id)
    }
    return s
  })
  return NextResponse.json(await publicView(saved))
})
