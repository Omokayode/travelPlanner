// lib/domain/homes.ts — where you lived, over time (Settings → Where you've lived). Each home has the
// date you moved there; the first one has none ("before that"). The home on a date decides where a
// trip found in photos starts and ends, and which city never counts as "visited" on that day.
// Someone who never moved has one home — exactly the old single Home city.
import type { Coordinates } from '@/lib/types'

/** Label of a home line added in Settings and not filled in yet: never looked up, never used. */
export const NEW_HOME_LABEL = 'New home'

export interface HomeEntry {
  /** "City, State" (or "City, Region"), as typed/picked */
  label: string
  /** looked up from the label when missing */
  coords?: Coordinates | null
  /** YYYY-MM-DD you moved there; null = the earliest home */
  since: string | null
  /** country of the home (looked up on the server from its position) */
  country?: string | null
}

export interface Home {
  label: string
  coords: Coordinates
  /** a home in a smaller country: trips are shorter, distances scale down (lib/domain/photoTrips) */
  compact?: boolean
}

/** Countries where trips are long (a 200-mile day out is normal). Elsewhere a trip is often ~100 miles. */
export const LARGE_COUNTRIES = new Set(['United States', 'Canada', 'Australia', 'Brazil', 'Russia', 'China'])
export const isCompactCountry = (country?: string | null) => !!country && !LARGE_COUNTRIES.has(country)

/** Homes sorted oldest first; the one without a date goes first. Empty labels dropped. */
export function sortHomes<T extends HomeEntry>(homes: readonly T[]): T[] {
  return homes
    .filter((h) => h.label?.trim())
    .slice()
    .sort((a, b) => (a.since ?? '').localeCompare(b.since ?? ''))
}

/**
 * The stored list, or — before anyone used the timeline — the single Home city. The newest home is
 * the current one (kept in AppSettings.homeCity for older code paths).
 */
export function homesFrom(stored: unknown, homeCity: string | null | undefined): HomeEntry[] {
  const list = Array.isArray(stored)
    ? (stored as HomeEntry[]).filter((h) => h && typeof h.label === 'string').map((h) => ({ label: h.label.trim(), coords: h.coords ?? null, since: h.since || null }))
    : []
  if (list.length) return sortHomes(list)
  return homeCity?.trim() ? [{ label: homeCity.trim(), coords: null, since: null }] : []
}

/** The home on `date` (YYYY-MM-DD): the newest one you had moved to by then; before every move, the first. */
export function homeOn<T extends HomeEntry>(date: string, homes: readonly T[]): T | null {
  const sorted = sortHomes(homes)
  let cur: T | null = sorted[0] ?? null
  for (const h of sorted) if (!h.since || h.since <= date) cur = h
  return cur
}

/** The current home (the newest). */
export const currentHome = <T extends HomeEntry>(homes: readonly T[]): T | null => sortHomes(homes).slice(-1)[0] ?? null

/** Every home in effect at some point from `start` to `end`, oldest first. */
export function homesBetween<T extends HomeEntry>(start: string, end: string, homes: readonly T[]): T[] {
  const sorted = sortHomes(homes)
  const first = homeOn(start, sorted)
  return sorted.filter((h) => h === first || (!!h.since && h.since > start && h.since <= end))
}

/** A function date → home, for the photo engine; null when no home has a position. */
export type HomeAt = (date: string) => Home

export function homeLine(homes: readonly HomeEntry[]): HomeAt | null {
  const placed = sortHomes(homes).filter((h): h is HomeEntry & { coords: Coordinates } => !!h.coords)
  if (!placed.length) return null
  return (date) => {
    const h = homeOn(date, placed)!
    return { label: h.label, coords: h.coords, ...(isCompactCountry(h.country) ? { compact: true } : {}) }
  }
}

/** date → home label (lower case) for "the home city never counts". */
export function homeLabelAt(homes: readonly HomeEntry[]): (date: string) => string | null {
  return (date) => homeOn(date, homes)?.label.trim().toLowerCase() ?? null
}

/** "2021-06" / "2021-06-15" → "2021-06-15" (month only = the 1st); anything else → null. */
export function normalizeSince(v: string | null | undefined): string | null {
  const s = v?.trim()
  if (!s) return null
  if (/^\d{4}-\d{2}$/.test(s)) return `${s}-01`
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null
}
