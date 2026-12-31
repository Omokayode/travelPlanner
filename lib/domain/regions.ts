// lib/domain/regions.ts — one spelling for where a place is: "United States" for US/USA/blank-with-a-US-
// state, state names as written. Used for the states/countries counts (Where I've been, dashboard).
const US_STATES = new Set([
  'Alabama', 'Alaska', 'Arizona', 'Arkansas', 'California', 'Colorado', 'Connecticut', 'Delaware', 'District of Columbia',
  'Florida', 'Georgia', 'Hawaii', 'Idaho', 'Illinois', 'Indiana', 'Iowa', 'Kansas', 'Kentucky', 'Louisiana', 'Maine',
  'Maryland', 'Massachusetts', 'Michigan', 'Minnesota', 'Mississippi', 'Missouri', 'Montana', 'Nebraska', 'Nevada',
  'New Hampshire', 'New Jersey', 'New Mexico', 'New York', 'North Carolina', 'North Dakota', 'Ohio', 'Oklahoma', 'Oregon',
  'Pennsylvania', 'Rhode Island', 'South Carolina', 'South Dakota', 'Tennessee', 'Texas', 'Utah', 'Vermont', 'Virginia',
  'Washington', 'West Virginia', 'Wisconsin', 'Wyoming', 'Puerto Rico',
])
const US_NAMES = new Set(['us', 'usa', 'u.s.', 'u.s.a.', 'united states', 'united states of america'])

/** "US states" for the US, "states" otherwise (the dashboard's country filter, Where I've been). */
export function statesLabel(n: number, country?: string | null): string {
  const word = n === 1 ? 'state' : 'states'
  return country === 'United States' ? `US ${word}` : word
}

/** The dashboard's country filter ('' = all countries), remembered in this browser. */
export const DASH_COUNTRY_KEY = 'tp-dash-country'

/** Places from the photo library count on the pages (switch remembered in this browser). */
export const PHOTO_PLACES_KEY = 'tp-photo-places'
export const photoPlacesOn = () => {
  try {
    return localStorage.getItem(PHOTO_PLACES_KEY) !== 'off'
  } catch {
    return true
  }
}

export const isUsState = (state?: string | null) => !!state && US_STATES.has(state.trim())

/** {state, country} with the country filled in for US states and US spellings made one. */
export function region(loc: { state?: string | null; country?: string | null }): { state?: string; country?: string } {
  const state = loc.state?.trim() || undefined
  let country = loc.country?.trim() || undefined
  if (country && US_NAMES.has(country.toLowerCase())) country = 'United States'
  if (!country && isUsState(state)) country = 'United States'
  return { state, country }
}

const US_ABBR: Record<string, string> = {
  Alabama: 'AL', Alaska: 'AK', Arizona: 'AZ', Arkansas: 'AR', California: 'CA', Colorado: 'CO', Connecticut: 'CT', Delaware: 'DE',
  'District of Columbia': 'DC', Florida: 'FL', Georgia: 'GA', Hawaii: 'HI', Idaho: 'ID', Illinois: 'IL', Indiana: 'IN', Iowa: 'IA',
  Kansas: 'KS', Kentucky: 'KY', Louisiana: 'LA', Maine: 'ME', Maryland: 'MD', Massachusetts: 'MA', Michigan: 'MI', Minnesota: 'MN',
  Mississippi: 'MS', Missouri: 'MO', Montana: 'MT', Nebraska: 'NE', Nevada: 'NV', 'New Hampshire': 'NH', 'New Jersey': 'NJ',
  'New Mexico': 'NM', 'New York': 'NY', 'North Carolina': 'NC', 'North Dakota': 'ND', Ohio: 'OH', Oklahoma: 'OK', Oregon: 'OR',
  Pennsylvania: 'PA', 'Rhode Island': 'RI', 'South Carolina': 'SC', 'South Dakota': 'SD', Tennessee: 'TN', Texas: 'TX', Utah: 'UT',
  Vermont: 'VT', Virginia: 'VA', Washington: 'WA', 'West Virginia': 'WV', Wisconsin: 'WI', Wyoming: 'WY', 'Puerto Rico': 'PR',
}

/** "TX" → "Texas" (US state codes, e.g. an NPS site's "TN-NC" → the first, Tennessee). */
export const stateFromCode = (codes: string | null | undefined) => {
  const code = codes?.split(/[-,\s]+/)[0]?.trim().toUpperCase()
  return code ? Object.entries(US_ABBR).find(([, v]) => v === code)?.[0] : undefined
}

/** "Texas" → "TX"; other regions as written ("Bavaria"). */
export const stateShort = (state: string) => US_ABBR[state.trim()] ?? state.trim()

/** The states of a trip's visited cities ("City, State" labels), in order, once each. */
export function tripStates(visitedCities: string[]): string[] {
  const out: string[] = []
  for (const label of visitedCities) {
    const state = label.split(',')[1]?.trim()
    if (state && !out.includes(state)) out.push(state)
  }
  return out
}
