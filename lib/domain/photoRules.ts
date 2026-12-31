// lib/domain/photoRules.ts — which photos are yours (Settings → Your photos). Pure functions; the
// Immich reads live in lib/server/photoTrips.ts.
//
// A rule is an album or a camera (phone), optionally limited to dates: "Captured by Me from
// 2021-03-14", "Acme Phone 2 until 2021-03-13". On a date, a photo is yours when it is in one of
// that day's albums or was taken with one of that day's cameras. Days no rule covers fall back to
// the phone that took the most photos that month (monthCameraPhotos).
//
// No rules saved = the default: the "Captured by Me" album (or the album named in the older single
// setting), counted from the day it really begins (albumCompleteFrom): phone sync often puts a few
// older photos in it, then nothing for months.

export type PhotoRuleKind = 'album' | 'camera'

export interface PhotoRule {
  kind: PhotoRuleKind
  /** album name, or camera "Make Model" as cameraName() writes it */
  name: string
  /** first day the rule applies (YYYY-MM-DD); null = from the start */
  from: string | null
  /** last day the rule applies; null = until today */
  to: string | null
}

export const DEFAULT_PHOTO_ALBUM = 'Captured by Me'
export const MAX_PHOTO_RULES = 20

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** Rules from what was saved; null when nothing valid was saved (→ the default). */
export function normalizeRules(raw: unknown): PhotoRule[] | null {
  if (!Array.isArray(raw)) return null
  const out: PhotoRule[] = []
  for (const r of raw.slice(0, MAX_PHOTO_RULES)) {
    if (!r || typeof r !== 'object') continue
    const o = r as Record<string, unknown>
    const kind = o.kind === 'camera' ? 'camera' : o.kind === 'album' ? 'album' : null
    const name = typeof o.name === 'string' ? o.name.trim().slice(0, 200) : ''
    if (!kind || !name) continue
    let from = typeof o.from === 'string' && DATE.test(o.from) ? o.from : null
    let to = typeof o.to === 'string' && DATE.test(o.to) ? o.to : null
    if (from && to && to < from) [from, to] = [to, from]
    out.push({ kind, name, from, to })
  }
  return out.length ? out : null
}

/** Does the rule apply on this date? */
export function ruleCovers(rule: PhotoRule, date: string): boolean {
  return (!rule.from || date >= rule.from) && (!rule.to || date <= rule.to)
}

/** Does the rule apply on any day from `from` to `to`? */
export function ruleOverlaps(rule: PhotoRule, from: string, to: string): boolean {
  return (!rule.from || to >= rule.from) && (!rule.to || from <= rule.to)
}

const key = (s: string) => s.trim().toLowerCase()

/** Same camera, whatever the case and spacing. */
export function sameCamera(a: string | undefined, b: string): boolean {
  return !!a && key(a).replace(/\s+/g, ' ') === key(b).replace(/\s+/g, ' ')
}

export interface OwnablePhoto {
  assetId: string
  /** the day the photo belongs to, YYYY-MM-DD */
  date: string
  camera?: string
}

/**
 * Split photos by the rules: `own` = covered by a rule that day and matching it; `uncovered` = days
 * no rule covers (the caller applies the phone-of-the-month rule to those). `albums` holds each
 * album's photo ids (by lower-case album name) for the dates asked.
 */
export function splitByRules<T extends OwnablePhoto>(photos: T[], rules: PhotoRule[], albums: Map<string, Set<string>>): { own: T[]; uncovered: T[] } {
  const own: T[] = []
  const uncovered: T[] = []
  for (const p of photos) {
    const today = rules.filter((r) => ruleCovers(r, p.date))
    if (!today.length) {
      uncovered.push(p)
      continue
    }
    const mine = today.some((r) => (r.kind === 'camera' ? sameCamera(p.camera, r.name) : !!albums.get(key(r.name))?.has(p.assetId)))
    if (mine) own.push(p)
  }
  return { own, uncovered }
}

/** Album names the rules need for photos from `from` to `to`. */
export function albumsNeeded(rules: PhotoRule[], from: string, to: string): string[] {
  return Array.from(new Set(rules.filter((r) => r.kind === 'album' && ruleOverlaps(r, from, to)).map((r) => key(r.name))))
}

const monthIndex = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1

/** An album with no photos for this many whole months in a row wasn’t keeping up yet (two quiet months happen). */
export const ALBUM_GAP_MONTHS = 3

/**
 * The day an album really begins: the first photo after its last gap of ALBUM_GAP_MONTHS or more
 * whole months without any photo; else its first photo. null for an empty album. Photo sync
 * often puts a few older photos (an old phone's) in "Captured by Me", then nothing until the phone
 * that keeps it filled.
 */
export function albumCompleteFrom(dates: string[], gapMonths = ALBUM_GAP_MONTHS): string | null {
  const days = dates.filter((d) => DATE.test(d)).sort()
  if (!days.length) return null
  let start = days[0]
  for (let i = 1; i < days.length; i++) {
    const empty = monthIndex(days[i]) - monthIndex(days[i - 1]) - 1
    if (empty >= gapMonths) start = days[i]
  }
  return start
}

/** The day before (for "until" when another rule starts). */
export function dayBefore(date: string): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

/** The default rules: the album from the day it really begins (from = null when unknown). */
export function defaultRules(album: string | null, from: string | null): PhotoRule[] {
  return album ? [{ kind: 'album', name: album, from, to: null }] : []
}

const fmtDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

/** One rule in words: "the “Captured by Me” album from 10 Oct 2023". */
export function ruleText(r: PhotoRule): string {
  const what = r.kind === 'album' ? `the “${r.name}” album` : `photos from ${r.name}`
  if (r.from && r.to) return `${what} from ${fmtDay(r.from)} to ${fmtDay(r.to)}`
  if (r.from) return `${what} from ${fmtDay(r.from)}`
  if (r.to) return `${what} until ${fmtDay(r.to)}`
  return what
}

/** The rules in words, for the scan and check dialogs. */
export function rulesText(rules: PhotoRule[], phoneRule: boolean): string {
  const parts = rules.map(ruleText)
  if (phoneRule) parts.push(rules.length ? 'other days: the phone that took the most photos that month' : 'the phone that took the most photos each month')
  return `Your photos: ${parts.join('; ')}.`
}
