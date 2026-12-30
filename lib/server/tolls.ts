// lib/server/tolls.ts — re-price the tolls of every saved drive (Settings → "Re-check tolls").
//
// Drives keep the toll they were priced at when they were planned. This goes over every routed
// drive, asks Google again (with the current toll pass), falls back to the regional estimate,
// and updates the toll and the leg's total cost. Fuel is left as it was. When Google fails (e.g.
// the project's daily request limit), a drive that already has a Google price keeps it, and after
// a quota error Google isn't asked again in that run.
import 'server-only'
import { Prisma } from '@prisma/client'
import prisma from '@/lib/db'
import { googleKeys, lookupTolls } from '@/lib/server/google'
import { savedTollRates, tollFor, TOLL_LOOKUP_MILES } from '@/lib/server/travel'

export interface TollRecheck {
  drives: number
  google: number
  estimate: number
  changed: number
  /** Google failed and the drive kept its earlier Google price */
  kept: number
  /** Google's daily request limit was reached during the run */
  quota: boolean
  before: number
  after: number
}

const money = (v: Prisma.Decimal | null | undefined) => (v == null ? null : Number(v))
const round2 = (n: number) => Math.round(n * 100) / 100

export async function recheckTolls(onProgress?: (done: number, total: number) => void): Promise<TollRecheck> {
  const [google, rates] = await Promise.all([googleKeys().catch(() => null), savedTollRates()])
  const days = await prisma.day.findMany({
    select: {
      places: {
        orderBy: { position: 'asc' },
        select: { id: true, placeLat: true, placeLng: true, travelMode: true, travelAuto: true, travelMiles: true, travelRoute: true, fuelCost: true, tollCost: true, tollSource: true },
      },
    },
  })
  const hops: { id: string; a: { lat: number; lng: number }; b: { lat: number; lng: number }; miles: number; route: [number, number][] | null; fuel: number | null; toll: number | null; source: string | null }[] = []
  for (const d of days) {
    d.places.forEach((p, i) => {
      if (i === 0 || p.travelMode !== 'drive' || !p.travelAuto || !(p.travelMiles && p.travelMiles > 0)) return
      const prev = d.places[i - 1]
      hops.push({
        id: p.id,
        a: { lat: prev.placeLat, lng: prev.placeLng },
        b: { lat: p.placeLat, lng: p.placeLng },
        miles: p.travelMiles,
        route: Array.isArray(p.travelRoute) ? (p.travelRoute as [number, number][]) : null,
        fuel: money(p.fuelCost),
        toll: money(p.tollCost),
        source: p.tollSource,
      })
    })
  }

  const out: TollRecheck = { drives: hops.length, google: 0, estimate: 0, changed: 0, kept: 0, quota: false, before: 0, after: 0 }
  let done = 0
  // a few at a time: Google answers in ~1 s, and results are cached for 12 h
  for (let i = 0; i < hops.length; i += 4) {
    const batch = hops.slice(i, i + 4)
    const priced = await Promise.all(
      batch.map(async (h) => {
        // short city hops skip Google, like a new drive does (lib/server/travel.ts)
        const ask = h.miles >= TOLL_LOOKUP_MILES && !!google?.serverKey && !out.quota
        const r = ask ? await lookupTolls(h.a, h.b, google!) : null
        if (r?.failed === 'quota') out.quota = true
        // no answer from Google: keep a Google price the drive already has
        const keep = h.source === 'google' && h.toll != null && (r?.failed != null || (h.miles >= TOLL_LOOKUP_MILES && out.quota))
        return { h, keep, ...tollFor({ distance: h.miles, routeCoords: h.route ?? undefined }, h.a, h.b, r?.price, rates, !!google?.tollPass) }
      }),
    )
    for (const { h, keep, toll, source } of priced) {
      out.before += h.toll ?? 0
      if (keep) {
        out.kept++
        out.google++
        out.after += h.toll ?? 0
        continue
      }
      const t = round2(toll)
      out[source]++
      out.after += t
      if (h.toll !== t) out.changed++
      await prisma.place.update({
        where: { id: h.id },
        data: { tollCost: t, tollSource: source, travelCost: h.fuel != null ? round2(h.fuel + t) : undefined },
      })
    }
    done += batch.length
    onProgress?.(done, hops.length)
  }
  out.before = round2(out.before)
  out.after = round2(out.after)
  return out
}
