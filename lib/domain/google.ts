// lib/domain/google.ts — reading Google Maps Platform answers (pure, so they can be tested).
import type { Coordinates } from '@/lib/types'
import { haversineMiles } from './geo'

/** Google's Money: whole units as a string plus billionths. */
export interface Money {
  currencyCode?: string
  units?: string | number
  nanos?: number
}

export const moneyToNumber = (m: Money) => Number(m.units || 0) + (m.nanos || 0) / 1e9

/**
 * Toll price from a Routes API route:
 * - no tollInfo at all → 0 (no tolls on the way)
 * - tollInfo without a price → null (there are tolls, Google doesn't know the price → estimate)
 * - otherwise the USD prices added up.
 */
export function tollFromRoute(route: { travelAdvisory?: { tollInfo?: { estimatedPrice?: Money[] } } } | undefined): number | null {
  const info = route?.travelAdvisory?.tollInfo
  if (!info) return 0
  const prices = (info.estimatedPrice || []).filter((p) => !p.currencyCode || p.currencyCode === 'USD')
  if (!prices.length) return null
  return Math.round(prices.reduce((n, p) => n + moneyToNumber(p), 0) * 100) / 100
}

// Ids must match Google's TollPass enum exactly (Routes API, RouteModifiers) — a wrong id makes
// Google reject the whole request. 1.11.1 fixed seven ids that were never valid.
export const TOLL_PASSES: { id: string; label: string }[] = [
  { id: 'US_IL_IPASS', label: 'I-PASS (Illinois)' },
  { id: 'US_IL_EZPASSIL', label: 'E-ZPass (Illinois)' },
  { id: 'US_IN_EZPASSIN', label: 'E-ZPass (Indiana)' },
  { id: 'US_MN_EZPASSMN', label: 'E-ZPass (Minnesota)' },
  { id: 'US_OH_EZPASSOH', label: 'E-ZPass (Ohio)' },
  { id: 'US_PA_EZPASSPA', label: 'E-ZPass (Pennsylvania)' },
  { id: 'US_NY_EZPASSNY', label: 'E-ZPass (New York)' },
  { id: 'US_NJ_EZPASSNJ', label: 'E-ZPass (New Jersey)' },
  { id: 'US_MA_EZPASSMA', label: 'E-ZPass (Massachusetts)' },
  { id: 'US_MD_EZPASSMD', label: 'E-ZPass (Maryland)' },
  { id: 'US_VA_EZPASSVA', label: 'E-ZPass (Virginia)' },
  { id: 'US_KS_KTAG', label: 'K-TAG (Kansas)' },
  { id: 'US_TX_TXTAG', label: 'TxTag (Texas)' },
  { id: 'US_TX_TOLLTAG', label: 'TollTag (Texas, NTTA)' },
  { id: 'US_TX_EZTAG', label: 'EZ TAG (Texas, Houston)' },
  { id: 'US_FL_SUNPASS', label: 'SunPass (Florida)' },
  { id: 'US_NC_PEACH_PASS', label: 'Peach Pass (Georgia / North Carolina)' },
  { id: 'US_CA_FASTRAK', label: 'FasTrak (California)' },
  { id: 'US_WA_GOOD_TO_GO', label: 'Good To Go (Washington)' },
]

/** Ids saved before 1.11.1 that Google never accepted → the right one. */
const OLD_TOLL_PASS: Record<string, string> = {
  US_IL_I_PASS: 'US_IL_IPASS',
  US_IN_E_ZPASS: 'US_IN_EZPASSIN',
  US_NY_EZPASS: 'US_NY_EZPASSNY',
  US_PA_E_ZPASS: 'US_PA_EZPASSPA',
  US_OH_E_ZPASS: 'US_OH_EZPASSOH',
  US_MA_EZPASS_MA: 'US_MA_EZPASSMA',
  US_TX_TXTAG_TAG: 'US_TX_TXTAG',
}

/** A saved toll pass → a valid Google id, or null (unknown ids are dropped, not sent). */
export function tollPassId(saved: string | null | undefined): string | null {
  if (!saved) return null
  const id = OLD_TOLL_PASS[saved] ?? saved
  return TOLL_PASSES.some((t) => t.id === id) ? id : null
}

export interface Hotel {
  name: string
  coords: Coordinates
  address?: string
  rating?: number
  reviews?: number
  /** 1 (cheap) … 4 (very expensive) */
  priceLevel?: number
  mapsUrl?: string
  /** the hotel's own website (Google or OpenStreetMap), when known */
  website?: string
  source: 'google' | 'osm'
  /** miles from the centre it was looked up for */
  miles: number
}

const PRICE_LEVELS: Record<string, number> = {
  PRICE_LEVEL_INEXPENSIVE: 1,
  PRICE_LEVEL_MODERATE: 2,
  PRICE_LEVEL_EXPENSIVE: 3,
  PRICE_LEVEL_VERY_EXPENSIVE: 4,
}

export interface GooglePlace {
  id?: string
  displayName?: { text?: string }
  location?: { latitude: number; longitude: number }
  formattedAddress?: string
  rating?: number
  userRatingCount?: number
  priceLevel?: string
  googleMapsUri?: string
  websiteUri?: string
}

export function hotelFromGoogle(p: GooglePlace, centre: Coordinates): Hotel | null {
  if (!p.displayName?.text || !p.location) return null
  const coords = { lat: p.location.latitude, lng: p.location.longitude }
  return {
    name: p.displayName.text,
    coords,
    address: p.formattedAddress,
    rating: p.rating,
    reviews: p.userRatingCount,
    priceLevel: p.priceLevel ? PRICE_LEVELS[p.priceLevel] : undefined,
    mapsUrl: p.googleMapsUri,
    website: p.websiteUri && /^https?:\/\//.test(p.websiteUri) ? p.websiteUri : undefined,
    source: 'google',
    miles: Math.round(haversineMiles(centre, coords) * 10) / 10,
  }
}

/** Budget and mid-price chains people book on road trips. */
const BUDGET_BRANDS =
  /\b(days inn|super ?8|red roof|la quinta|holiday inn( express)?|hampton inn|comfort (inn|suites)|quality inn|best western|microtel|baymont|econo ?lodge|sleep inn|fairfield|country inn|americas best value|america's best value|candlewood|travelodge|rodeway|wingate|ramada|knights inn|howard johnson|inn express|tru by hilton|home2|avid hotel|spark by hilton|cobblestone|americinn|drury)\b/i

/** Motels and extended-stay chains are never suggested. */
const UNWANTED = /\b(motel|motor inn|motor lodge|extended stay|studio 6|woodspring|intown suites|suburban studios|crossland|hometowne studios|siegel suites|my place hotel)\b/i
export const isUnwantedHotel = (h: Pick<Hotel, 'name'>) => UNWANTED.test(h.name)

export const isBudgetHotel = (h: Pick<Hotel, 'name' | 'priceLevel'>) => (h.priceLevel != null && h.priceLevel <= 2) || BUDGET_BRANDS.test(h.name)

export type HotelPreference = 'budget' | 'rated'

/**
 * Which hotels to suggest.
 * - budget (default): cheaper first — price level $/$$ and budget chains (Days Inn, Holiday Inn
 *   Express, Hampton…), decently rated (≥ 3.3 with ≥ 30 reviews when known), never $$$$.
 * - rated: best rated first (≥ 4 with ≥ 50 reviews when known).
 * Motels and extended-stay places are left out either way.
 */
export function pickHotels(all: Hotel[], max = 4, pref: HotelPreference = 'budget'): Hotel[] {
  const list = all.filter((h) => !isUnwantedHotel(h))
  if (pref === 'budget') {
    const ok = list.filter((h) => (h.priceLevel ?? 0) < 4 && (h.rating == null || (h.rating >= 3.3 && (h.reviews ?? 0) >= 30)))
    const pool = ok.length ? ok : list
    const score = (h: Hotel) =>
      (BUDGET_BRANDS.test(h.name) ? 3 : 0) +
      (h.priceLevel != null ? (3 - h.priceLevel) * 1.5 : 0) +
      (h.rating ?? 3.8) * 0.8 +
      Math.log10((h.reviews ?? 0) + 1) * 0.3 -
      h.miles * 0.3
    return [...pool].sort((a, b) => score(b) - score(a) || a.miles - b.miles).slice(0, max)
  }
  const rated = list.filter((h) => h.rating != null)
  const pool = rated.length ? rated.filter((h) => (h.rating ?? 0) >= 4 && (h.reviews ?? 0) >= 50) : list
  const score = (h: Hotel) => (h.rating ?? 0) * 2 + Math.log10((h.reviews ?? 0) + 1) - h.miles * 0.3
  return [...(pool.length ? pool : list)].sort((a, b) => score(b) - score(a) || a.miles - b.miles).slice(0, max)
}

/** "Check prices" link with the dates filled in. */
export function bookingUrl(name: string, city: string | undefined, checkIn: string, checkOut: string, adults = 2): string {
  const q = new URLSearchParams({ ss: [name, city].filter(Boolean).join(', '), checkin: checkIn, checkout: checkOut, group_adults: String(adults), no_rooms: '1' })
  return `https://www.booking.com/searchresults.html?${q}`
}

const norm = (s: string) => s.toLowerCase().replace(/\([^)]*\)/g, '').replace(/[^a-z0-9]/g, '')

/** Find the Google rating for a place by name (and within ~0.5 mi). */
export function matchRating(name: string, at: Coordinates, rated: { name: string; coords: Coordinates; rating?: number; reviews?: number }[]) {
  const n = norm(name)
  if (!n) return undefined
  return rated.find((r) => {
    const m = norm(r.name)
    return (m === n || (m.length > 5 && (m.includes(n) || n.includes(m)))) && haversineMiles(at, r.coords) < 0.5
  })
}
