// lib/domain/confirmations.ts — reading a pasted confirmation email (hotel / Airbnb, flight, car rental).
// Pure: rules for the common layouts here; anything they can't read is sent to your own AI server
// (lib/server/confirmations.ts) with the same result shape. Nothing from the email is kept except the
// details you approve, and card numbers are cut out before anything else happens.

export interface ParsedLodging {
  name: string
  checkIn: string // YYYY-MM-DD
  checkOut: string
  checkInTime?: string // "4:00 PM"
  checkOutTime?: string
  address?: string
  phone?: string
  bookingRef?: string
  nightly?: number
  nights?: number
  taxes?: number
  total?: number
}

export interface ParsedFlight {
  carrier?: string
  flightNumber?: string
  from?: string // IATA
  to?: string
  departure?: string // local "YYYY-MM-DDTHH:mm"
  arrival?: string
}

export interface ParsedCar {
  company?: string
  pickup?: string // YYYY-MM-DD
  pickupTime?: string
  dropoff?: string
  dropoffTime?: string
  location?: string
  bookingRef?: string
  total?: number
}

export interface ParsedConfirmation {
  kind: 'lodging' | 'flight' | 'car' | 'unknown'
  lodging?: ParsedLodging
  flights?: ParsedFlight[]
  flightBookingRef?: string
  flightTotal?: number
  car?: ParsedCar
  /** who read it: the built-in rules or the AI */
  source: 'rules' | 'ai'
}

/** Card numbers out: long digit runs, and the last four after a card name ("Mastercard 5887"). */
export function stripCards(text: string): string {
  return text
    .replace(/\b\d(?:[ -]?\d){12,18}\b/g, '[card]')
    .replace(/\b(visa|mastercard|master card|amex|american express|discover|card ending( in)?)\s*[•*xX.\s-]*\d{4}\b/gi, '$1 [card]')
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const MONTH_RE = '(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)'
const DATE_RE = new RegExp(`(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*,?\\s+)?${MONTH_RE}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?`, 'i')
const TIME_RE = /(\d{1,2}(?::\d{2})?\s*(?:AM|PM|a\.m\.|p\.m\.))/i
const pad = (n: number) => String(n).padStart(2, '0')
const money = (s: string | undefined) => (s ? Number(s.replace(/,/g, '')) : undefined)

/** The year to give a date with none: the email's own date, else the trip's start. */
export function yearHint(text: string, tripStart?: string): { year: number; month: number } | null {
  const m = text.match(new RegExp(`${MONTH_RE}\\.?\\s+(\\d{1,2}),?\\s+(\\d{4})`, 'i'))
  if (m) return { year: Number(m[3]), month: MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1 }
  if (tripStart) return { year: Number(tripStart.slice(0, 4)), month: Number(tripStart.slice(5, 7)) }
  return null
}

/** "Sat, Nov 21" (+ the year hint: a month well before the email's month is next year) → "YYYY-MM-DD". */
export function toIsoDate(raw: string, hint: { year: number; month: number } | null): string | undefined {
  const m = raw.match(DATE_RE)
  if (!m) return undefined
  const month = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1
  let year = m[3] ? Number(m[3]) : hint?.year
  if (!year) return undefined
  if (!m[3] && hint && month < hint.month - 2) year += 1 // booked in Nov for March → next year
  return `${year}-${pad(month)}-${pad(Number(m[2]))}`
}

/** Text from a label on (the label's own line included), up to `span` characters. */
function from(text: string, label: RegExp, span: number): string {
  const m = label.exec(text)
  return m ? text.slice(m.index, m.index + span) : ''
}

/** Text right after a label (up to `span` characters). */
function after(text: string, label: RegExp, span = 120): string | undefined {
  const m = label.exec(text)
  return m ? text.slice(m.index + m[0].length, m.index + m[0].length + span) : undefined
}

const normTime = (t?: string) => t?.replace(/\s+/g, ' ').replace(/a\.m\./i, 'AM').replace(/p\.m\./i, 'PM').toUpperCase().replace(/^(\d{1,2})\s(AM|PM)$/, '$1:00 $2')

/** Hotel / Airbnb confirmation by rules; null when the check-in/out dates or the name aren't found. */
export function parseLodging(text: string, tripStart?: string): ParsedLodging | null {
  const hint = yearHint(text, tripStart)
  // from the label on: "Check-in\n\nSat, Nov 21\n\nAfter 4:00 PM" or "Check-out before 11:00 AM\nWed, Nov 25"
  const inBlock = from(text, /check[- ]?in(?! starts)\b/i, 90)
  const outBlock = from(text, /check[- ]?out\b/i, 90)
  const checkIn = toIsoDate(inBlock, hint) ?? toIsoDate(from(text, /check[- ]?in starts at/i, 90), hint)
  const checkOut = toIsoDate(outBlock, hint)
  if (!checkIn || !checkOut || checkOut < checkIn) return null

  // the place: Airbnb's "Name | room type" line, or the line after "You're all set for …", or "Hotel: …"
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  let name = lines.find((l) => / \| /.test(l) && l.length < 160)?.split(' | ')[0]
  if (!name) {
    const i = lines.findIndex((l) => /all set for|your (?:stay|reservation) at/i.test(l))
    if (i >= 0) name = /your (?:stay|reservation) at (.+)/i.exec(lines[i])?.[1] ?? lines[i + 1]
  }
  if (!name) name = /(?:hotel|property|accommodation)\s*:\s*(.+)/i.exec(text)?.[1]
  if (!name?.trim()) return null

  const nightly = /\$\s?([\d,]+\.\d{2})\s*[x×]\s*(\d+)\s*nights?/i.exec(text)
  const addressBlock = after(text, /\baddress\b\s*\n/i, 160)
  return {
    name: name.trim().slice(0, 200),
    checkIn,
    checkOut,
    checkInTime: normTime(TIME_RE.exec(inBlock)?.[1] ?? TIME_RE.exec(from(text, /check[- ]?in starts at/i, 40))?.[1]),
    checkOutTime: normTime(TIME_RE.exec(outBlock)?.[1]),
    address: addressBlock?.split(/\n/)[0]?.trim() || undefined,
    phone: /(\+?1?[\s.-]?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4})/.exec(text)?.[1]?.trim(),
    bookingRef: /confirmation (?:code|number|no\.?|#)\s*[:#]?\s*\n?\s*([A-Z0-9]{5,20})\b/i.exec(text)?.[1],
    nightly: money(nightly?.[1]),
    nights: nightly ? Number(nightly[2]) : undefined,
    taxes: money(/\btaxes(?: and fees)?\s*\n?\s*\$\s?([\d,]+\.\d{2})/i.exec(text)?.[1]),
    total: money(/\btotal(?:\s*\([A-Z]{3}\))?\s*\n?\s*\$\s?([\d,]+\.\d{2})/i.exec(text)?.[1]),
  }
}

/** What the email looks like, before asking the AI. */
export function guessKind(text: string): ParsedConfirmation['kind'] {
  if (/check[- ]?in/i.test(text) && /check[- ]?out/i.test(text)) return 'lodging'
  if (/\b(flight|boarding|departs?|departure|itinerary)\b/i.test(text) && /\b[A-Z]{3}\b/.test(text)) return 'flight'
  if (/\b(car|rental|vehicle)\b/i.test(text) && /\bpick[- ]?up\b/i.test(text)) return 'car'
  return 'unknown'
}

/** Rules first: a confirmation they can read fully; null → ask the AI. */
export function parseByRules(text: string, tripStart?: string): ParsedConfirmation | null {
  const clean = stripCards(text)
  if (guessKind(clean) === 'lodging') {
    const lodging = parseLodging(clean, tripStart)
    if (lodging) return { kind: 'lodging', lodging, source: 'rules' }
  }
  return null
}
