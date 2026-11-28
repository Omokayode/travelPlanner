// lib/domain/hotelLinks.ts — "book direct" links with your dates filled in (pure).
//
// Big chains' own sites take a city (or, for Marriott, a point) plus dates in the URL, so the
// link opens that chain's hotels around the place for your nights. Formats were taken from real
// 2025–26 links (chains block automated checks); each chain wants dates differently. Other
// hotels link to their own website (no dates — independents have no common format).
// Airbnb/Vrbo: a search of the city for the dates (neither has a public search API).
import type { Coordinates } from '@/lib/types'

export interface StayDates {
  /** city name, e.g. "Phoenix" */
  city: string
  /** state as stored (either "AZ" or "Arizona"), may be missing */
  state?: string
  checkIn: string // YYYY-MM-DD
  checkOut: string // YYYY-MM-DD
  adults?: number
}

const STATES: Record<string, string> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut',
  DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois',
  IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
  MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana',
  NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
  NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania',
  RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah',
  VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
}

/** "AZ" / "arizona" / "Arizona" → { abbr: "AZ", name: "Arizona" } (US states only). */
export function usState(s?: string): { abbr: string; name: string } | undefined {
  if (!s) return undefined
  const t = s.trim()
  const up = t.toUpperCase()
  if (STATES[up]) return { abbr: up, name: STATES[up] }
  const hit = Object.entries(STATES).find(([, n]) => n.toLowerCase() === t.toLowerCase())
  return hit ? { abbr: hit[0], name: hit[1] } : undefined
}

const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-')
const parts = (d: string) => {
  const [y, m, day] = d.split('-').map(Number)
  return { y, m, day }
}
const where = (s: StayDates) => {
  const st = usState(s.state)
  return { st, text: st ? `${s.city}, ${st.name}, USA` : [s.city, s.state].filter(Boolean).join(', ') }
}

export type Chain = 'hilton' | 'marriott' | 'ihg' | 'hyatt' | 'choice' | 'wyndham' | 'bestwestern'

const CHAINS: [Chain, string, RegExp][] = [
  ['hilton', 'Hilton', /\b(hilton|hampton inn|home2|tru by hilton|embassy suites|doubletree|homewood suites|canopy by hilton|curio|tapestry|signia|spark by hilton|motto by hilton)\b/i],
  ['marriott', 'Marriott', /\b(marriott|fairfield|courtyard|residence inn|springhill|towneplace|four points|sheraton|westin|aloft|moxy|ac hotel|element|le m[eé]ridien|renaissance|delta hotels|autograph collection)\b/i],
  ['ihg', 'IHG', /\b(holiday inn|candlewood|avid hotel|staybridge|crowne plaza|hotel indigo|kimpton|intercontinental|even hotel)\b/i],
  ['hyatt', 'Hyatt', /\b(hyatt|caption by hyatt)\b/i],
  ['choice', 'Choice Hotels', /\b(comfort inn|comfort suites|quality inn|sleep inn|cambria|clarion|mainstay|ascend|econo ?lodge|rodeway|everhome)\b/i],
  ['wyndham', 'Wyndham', /\b(wyndham|days inn|super ?8|la quinta|ramada|baymont|microtel|wingate|travelodge|howard johnson|americinn|hawthorn|trademark collection)\b/i],
  ['bestwestern', 'Best Western', /\b(best western|surestay|aiden)\b/i],
]

export function hotelChain(name: string): { chain: Chain; label: string } | undefined {
  const hit = CHAINS.find(([, , re]) => re.test(name))
  return hit ? { chain: hit[0], label: hit[1] } : undefined
}

/** The chain's own search for the dates, or undefined (unknown chain, or no dated link for it). */
export function chainSearchUrl(chain: Chain, s: StayDates, at?: Coordinates): string | undefined {
  const adults = s.adults ?? 2
  const { st, text } = where(s)
  const ci = parts(s.checkIn)
  const co = parts(s.checkOut)
  switch (chain) {
    case 'hilton':
      return `https://www.hilton.com/en/search/?${new URLSearchParams({ query: text, arrivalDate: s.checkIn, departureDate: s.checkOut, flexibleDates: 'false', numRooms: '1', numAdults: String(adults), numChildren: '0' })}`
    case 'marriott': {
      const mdy = (p: typeof ci) => `${String(p.m).padStart(2, '0')}/${String(p.day).padStart(2, '0')}/${p.y}`
      const q = new URLSearchParams({ searchType: 'InCity', 'destinationAddress.destination': text })
      if (at) {
        q.set('destinationAddress.latitude', String(at.lat))
        q.set('destinationAddress.longitude', String(at.lng))
      }
      if (st) q.set('destinationAddress.stateProvince', st.abbr)
      q.set('destinationAddress.country', 'US')
      q.set('fromDate', mdy(ci))
      q.set('toDate', mdy(co))
      q.set('flexibleDateSearch', 'false')
      return `https://www.marriott.com/search/submitSearch.mi?${q}`
    }
    case 'ihg': {
      // month is zero-based (00 = January) in qCiMy / qCoMy
      const my = (p: typeof ci) => `${String(p.m - 1).padStart(2, '0')}${p.y}`
      return `https://www.ihg.com/hotels/us/en/find-hotels/hotel-search?${new URLSearchParams({ qDest: text, qCiD: String(ci.day), qCiMy: my(ci), qCoD: String(co.day), qCoMy: my(co), qAdlt: String(adults), qChld: '0', qRms: '1' })}`
    }
    case 'hyatt':
      return `https://www.hyatt.com/search/hotels/en-US/${encodeURIComponent(text)}?${new URLSearchParams({ checkinDate: s.checkIn, checkoutDate: s.checkOut, rooms: '1', adults: String(adults), kids: '0', rate: 'Standard' })}`
    case 'choice':
      if (!st) return undefined
      return `https://www.choicehotels.com/${slug(st.name)}/${slug(s.city)}/hotels?${new URLSearchParams({ checkInDate: s.checkIn, checkOutDate: s.checkOut, adults: String(adults), rooms: '1' })}`
    case 'wyndham': {
      if (!st) return undefined
      const mdy = (p: typeof ci) => `${p.m}/${p.day}/${p.y}`
      return `https://www.wyndhamhotels.com/hotels/${slug(s.city)}-${st.abbr.toLowerCase()}?${new URLSearchParams({ brand_id: 'ALL', checkInDate: mdy(ci), checkOutDate: mdy(co), adults: String(adults), children: '0', rooms: '1', useWRPoints: 'false' })}`
    }
    default:
      return undefined // Best Western: dates on its search page aren't reliable — use the hotel's website
  }
}

/** Where "Book direct" goes for a hotel: its chain's dated search, else its own website. */
export function directLink(h: { name: string; coords?: Coordinates; website?: string }, s: StayDates): { url: string; label: string; dated: boolean } | undefined {
  const c = hotelChain(h.name)
  const url = c && chainSearchUrl(c.chain, s, h.coords)
  if (c && url) return { url, label: `Book on ${c.label}`, dated: true }
  if (h.website && /^https?:\/\//.test(h.website)) return { url: h.website, label: 'Hotel website', dated: false }
  return undefined
}

/** Airbnb search of the city for the dates ("Phoenix, AZ" → /s/Phoenix--AZ/homes). */
export function airbnbUrl(s: StayDates): string {
  const st = usState(s.state)
  const place = [s.city, st ? st.abbr : s.state].filter(Boolean).join(', ')
  const path = place.replace(/,\s*/g, '--').replace(/\s+/g, '-')
  return `https://www.airbnb.com/s/${encodeURIComponent(path).replace(/%2D/gi, '-')}/homes?${new URLSearchParams({ checkin: s.checkIn, checkout: s.checkOut, adults: String(s.adults ?? 2) })}`
}

export function vrboUrl(s: StayDates): string {
  const { text } = where(s)
  return `https://www.vrbo.com/search?${new URLSearchParams({ destination: text, startDate: s.checkIn, endDate: s.checkOut, adults: String(s.adults ?? 2) })}`
}
