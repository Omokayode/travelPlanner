// lib/domain/tripLog.ts — the trip log under Budget: what a trip really cost and how far you drove.
// Pure functions over the trip's expenses (fuel stops are expenses with gallons / price / odometer).
//
// - completeFuel: any two of price per gallon, gallons and total give the third.
// - fuelLog:      fuel stops in order with the odometer at each pump. Readings you didn't write down
//                 are estimated: the miles between two known readings are shared out by the gallons
//                 bought at each stop (the fuel for the stretch after it); before the first or after
//                 the last known reading, gallons × the trip's MPG. Miles, gallons, MPG, $/gallon.
// - logTotals:    spending by kind (fuel, tolls, lodging, other) and by who paid, with an even split.

import type { Expense } from '@/lib/types'

const round = (v: number, d = 1) => Math.round(v * 10 ** d) / 10 ** d
const pos = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0

/** Fill in the missing one of price per gallon, gallons and total (total = price × gallons). */
export function completeFuel(price?: number | null, gallons?: number | null, total?: number | null): { price: number | null; gallons: number | null; total: number | null } {
  const p = pos(price) ? price : null
  const g = pos(gallons) ? gallons : null
  const t = pos(total) ? total : null
  if (p && g && !t) return { price: p, gallons: g, total: round(p * g, 2) }
  if (p && t && !g) return { price: p, gallons: round(t / p, 3), total: t }
  if (g && t && !p) return { price: round(t / g, 3), gallons: g, total: t }
  return { price: p, gallons: g, total: t }
}

export interface FuelStopRow {
  id: string
  name: string
  date: string
  total: number
  gallons: number | null
  price: number | null
  /** the reading at the pump: written down, or estimated */
  odometer: number | null
  estimated: boolean
  /** miles driven from this stop to the next stop (or to the end of the trip) */
  legMiles: number | null
}

export interface FuelLog {
  stops: FuelStopRow[]
  start: number | null
  /** the odometer at the end, when written down */
  end: number | null
  miles: number | null
  gallons: number
  fuelCost: number
  mpg: number | null
  pricePerGallon: number | null
  /** some readings were estimated */
  estimates: boolean
}

const isFuel = (e: Expense) => e.category === 'fuel'

/** Fuel stops in the order they happened: by date, then as entered. */
export function fuelStops(expenses: Expense[]): Expense[] {
  return expenses
    .map((e, i) => ({ e, i }))
    .filter(({ e }) => isFuel(e))
    .sort((a, b) => a.e.date.localeCompare(b.e.date) || a.i - b.i)
    .map(({ e }) => e)
}

/**
 * The fuel log of a trip. Points in order: the trip's start odometer (if known), each stop, the end
 * odometer (if known). The stretch after a stop runs on the gallons bought there; the stretch from
 * the start to the first stop runs on the tank you left with (the average fill-up).
 */
export function fuelLog(expenses: Expense[], start?: number | null, end?: number | null): FuelLog {
  const stops = fuelStops(expenses).map((e) => {
    const f = completeFuel(e.pricePerGallon, e.gallons, e.amount)
    return { e, price: f.price, gallons: f.gallons, total: e.amount }
  })
  const gallons = stops.reduce((s, x) => s + (x.gallons ?? 0), 0)
  const fuelCost = stops.reduce((s, x) => s + x.total, 0)
  const avgGallons = stops.length && gallons ? gallons / stops.filter((x) => x.gallons).length : 0

  // points: [start?] stops... [end?]
  type Point = { value: number | null; known: boolean; weight: number } // weight = fuel for the stretch after it
  const pts: Point[] = []
  const hasStart = start != null && Number.isFinite(start)
  const hasEnd = end != null && Number.isFinite(end)
  if (hasStart) pts.push({ value: start as number, known: true, weight: avgGallons })
  for (const s of stops) {
    const o = s.e.odometer
    pts.push({ value: o != null && Number.isFinite(o) ? o : null, known: o != null && Number.isFinite(o), weight: s.gallons ?? avgGallons })
  }
  if (hasEnd) pts.push({ value: end as number, known: true, weight: 0 })

  // between two known readings: share the miles by fuel
  const known = pts.map((p, i) => (p.known ? i : -1)).filter((i) => i >= 0)
  for (let k = 0; k + 1 < known.length; k++) {
    const a = known[k]
    const b = known[k + 1]
    if (b - a < 2) continue
    const miles = (pts[b].value as number) - (pts[a].value as number)
    const w = pts.slice(a, b).map((p) => p.weight || 1)
    const sum = w.reduce((s, x) => s + x, 0)
    let v = pts[a].value as number
    for (let i = a + 1; i < b; i++) {
      v += (miles * w[i - a - 1]) / sum
      pts[i].value = v
    }
  }
  // outside the known readings: gallons × MPG from the known part
  if (known.length >= 2) {
    const a = known[0]
    const b = known[known.length - 1]
    const span = (pts[b].value as number) - (pts[a].value as number)
    const fuel = pts.slice(a, b).reduce((s, p) => s + (p.weight || 0), 0)
    const mpg = fuel > 0 ? span / fuel : 0
    if (mpg > 0) {
      for (let i = b + 1; i < pts.length; i++) pts[i].value = (pts[i - 1].value as number) + pts[i - 1].weight * mpg
      for (let i = a - 1; i >= 0; i--) pts[i].value = (pts[i + 1].value as number) - pts[i].weight * mpg
    }
  }

  const off = hasStart ? 1 : 0
  const rows: FuelStopRow[] = stops.map((s, i) => {
    const p = pts[i + off]
    const next = pts[i + off + 1]
    return {
      id: s.e.id,
      name: s.e.name,
      date: s.e.date,
      total: s.total,
      gallons: s.gallons,
      price: s.price,
      odometer: p.value == null ? null : round(p.value),
      estimated: !p.known && p.value != null,
      legMiles: p.value != null && next?.value != null ? round(next.value - p.value) : null,
    }
  })
  const first = pts[0]?.value ?? null
  const lastPt = pts[pts.length - 1]
  const endValue = hasEnd ? (end as number) : null
  const miles = first != null && lastPt?.value != null && pts.length > 1 ? round(lastPt.value - first) : null
  return {
    stops: rows,
    start: hasStart ? (start as number) : null,
    end: endValue,
    miles: miles != null && miles > 0 ? miles : null,
    gallons: round(gallons, 3),
    fuelCost: round(fuelCost, 2),
    mpg: miles && gallons ? round(miles / gallons, 1) : null,
    pricePerGallon: gallons ? round(fuelCost / gallons, 3) : null,
    estimates: rows.some((r) => r.estimated),
  }
}

export type LogKind = 'fuel' | 'tolls' | 'lodging' | 'other'

export const LOG_KIND_LABELS: Record<LogKind, string> = { fuel: 'Gas', tolls: 'Tolls', lodging: 'Lodging', other: 'Other' }

export function logKind(e: Expense): LogKind {
  if (e.category === 'fuel') return 'fuel'
  if (e.category === 'tolls') return 'tolls'
  if (e.category === 'accommodation') return 'lodging'
  return 'other'
}

/** Who paid: empty = you. */
export const YOU = 'You'
export const payer = (e: Expense) => e.paidBy?.trim() || YOU

export interface LogTotals {
  total: number
  byKind: Record<LogKind, number>
  /** who paid what, most first; share = an even split; balance = paid − share (+ = is owed) */
  people: { name: string; paid: number; share: number; balance: number }[]
}

export function logTotals(expenses: Expense[]): LogTotals {
  const byKind: Record<LogKind, number> = { fuel: 0, tolls: 0, lodging: 0, other: 0 }
  const paid = new Map<string, number>()
  let total = 0
  for (const e of expenses) {
    total += e.amount
    byKind[logKind(e)] += e.amount
    const who = payer(e)
    paid.set(who, (paid.get(who) ?? 0) + e.amount)
  }
  const n = paid.size || 1
  const share = total / n
  const people = Array.from(paid.entries())
    .map(([name, p]) => ({ name, paid: round(p, 2), share: round(share, 2), balance: round(p - share, 2) }))
    .sort((a, b) => b.paid - a.paid || a.name.localeCompare(b.name))
  for (const k of Object.keys(byKind) as LogKind[]) byKind[k] = round(byKind[k], 2)
  return { total: round(total, 2), byKind, people }
}
