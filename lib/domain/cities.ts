// lib/domain/cities.ts — what counts as a city visited. Same rules as the 1.7.0 migration:
// a place's city (or, for a "city" place without one, its name — unless that name is just the
// state), labelled "City, State"; each label once; the home city never counts.
import type { Day, Place } from '@/lib/types'

export function cityLabel(p: Pick<Place, 'category' | 'location'>): string | null {
  const { city, name, state } = p.location
  const c = city?.trim() || (p.category === 'city' && name?.trim() && name.trim().toLowerCase() !== state?.trim().toLowerCase() ? name.trim() : '')
  if (!c) return null
  return state?.trim() ? `${c}, ${state.trim()}` : c
}

/** The home city: one label, or the home on each date (lib/domain/homes.ts homeLabelAt). */
export type HomeLabel = string | null | undefined | ((date: string) => string | null)
const homeOnDay = (home: HomeLabel, date: string) => (typeof home === 'function' ? home(date) : home?.trim().toLowerCase() || null)

/** Unique city labels of visited days, in the order first reached, without the home city of that day. */
export function visitedCities(days: Pick<Day, 'dayNumber' | 'date' | 'visited' | 'places'>[], homeCity?: HomeLabel): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const d of [...days].sort((a, b) => a.dayNumber - b.dayNumber)) {
    if (!d.visited) continue
    const home = homeOnDay(homeCity, d.date)
    for (const p of d.places) {
      const label = cityLabel(p)
      if (!label || seen.has(label.toLowerCase()) || label.toLowerCase() === home) continue
      seen.add(label.toLowerCase())
      out.push(label)
    }
  }
  return out
}

/** "City, State" → "City" for compact chips. */
export const cityName = (label: string) => label.split(',')[0]

/**
 * Separate stays in a city during one trip: each run of consecutive day numbers is one visit.
 * Days 7 and 9 = 2 visits (passed through twice); days 1–5 = 1 visit (one stay of five days).
 */
export function countStays(dayNumbers: number[]): number {
  const days = Array.from(new Set(dayNumbers)).sort((a, b) => a - b)
  let stays = 0
  for (let i = 0; i < days.length; i++) if (i === 0 || days[i] !== days[i - 1] + 1) stays++
  return stays
}
