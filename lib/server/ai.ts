// lib/server/ai.ts — optional AI through Ollama (self-hosted). Reads a trip request written in
// plain words into an outline, and (if switched on) arranges each day from a list of real places.
// Places always come from OpenStreetMap — the model only chooses among them, never invents any.
//
//   OLLAMA_URL    e.g. http://100.81.70.42:11434 (server-side only; Ollama has no login, keep it private)
//   OLLAMA_MODEL  default model (Settings → AI can choose another installed one)
import 'server-only'
import { z } from 'zod'
import prisma from '@/lib/db'
import { INTERESTS, dateFromWords, hintsFromText, type Interest, type Pace, type TripOutline } from '@/lib/domain/plan'

export const DEFAULT_MODEL = process.env.OLLAMA_MODEL || 'qwen2.5:3b'

export function ollamaUrl(): string | null {
  const u = process.env.OLLAMA_URL?.trim()
  return u ? u.replace(/\/+$/, '') : null
}

export async function aiModel(): Promise<string> {
  const s = await prisma.appSettings.findUnique({ where: { id: 'singleton' }, select: { aiModel: true } })
  return s?.aiModel || DEFAULT_MODEL
}

export class AiError extends Error {}

/** Installed models, or null if Ollama is not set up / not reachable. */
export async function listModels(): Promise<{ name: string; sizeGb: number }[] | null> {
  const base = ollamaUrl()
  if (!base) return null
  try {
    const res = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(5000), cache: 'no-store' })
    if (!res.ok) return null
    const data = (await res.json()) as { models?: { name: string; size: number }[] }
    return (data.models || []).map((m) => ({ name: m.name, sizeGb: Math.round(m.size / 1e8) / 10 }))
  } catch {
    return null
  }
}

/** One chat turn that must answer with JSON matching `schema` (Ollama structured outputs). */
/**
 * Request settings per model. Qwen3 "hybrid" models think out loud unless told not to (slow on a
 * CPU, and it breaks JSON answers); the -instruct builds never think. Low temperature for facts.
 */
export function modelOptions(model: string): { think?: boolean; options: Record<string, number> } {
  const small = /:(0\.5|1|1\.5|2|3)b/.test(model)
  return {
    ...(/^qwen3/.test(model) && !/instruct/.test(model) ? { think: false } : {}),
    options: { num_ctx: small ? 4096 : 8192, temperature: 0.2, top_p: 0.8, top_k: 20 },
  }
}

async function chatJson(schema: object, system: string, user: string, timeoutMs = 180_000, keepAlive?: string): Promise<unknown> {
  const base = ollamaUrl()
  if (!base) throw new AiError('AI is not set up (OLLAMA_URL)')
  const model = await aiModel()
  let res: Response
  try {
    res = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
        model,
        stream: false,
        format: schema,
        ...modelOptions(model),
        ...(keepAlive ? { keep_alive: keepAlive } : {}),
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
    })
  } catch (err) {
    throw new AiError(err instanceof Error && err.name === 'TimeoutError' ? 'The AI took too long' : 'Could not reach the AI')
  }
  if (!res.ok) throw new AiError(`The AI answered ${res.status}`)
  const data = (await res.json()) as { message?: { content?: string } }
  try {
    return JSON.parse(data.message?.content || '')
  } catch {
    throw new AiError('The AI did not answer in the expected format')
  }
}

// What the model must return for a trip request.
const OUTLINE_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    startCity: { type: 'string' },
    startState: { type: 'string' },
    startDate: { type: 'string', description: 'YYYY-MM-DD, or empty if not given' },
    stays: {
      type: 'array',
      items: {
        type: 'object',
        properties: { city: { type: 'string' }, state: { type: 'string' }, nights: { type: 'integer' } },
        required: ['city', 'nights'],
      },
    },
    returnHome: { type: 'boolean' },
    interests: { type: 'array', items: { type: 'string', enum: [...INTERESTS] } },
    pace: { type: 'string', enum: ['relaxed', 'normal', 'packed'] },
    mode: { type: 'string', enum: ['drive', 'flight', 'train'] },
  },
  required: ['name', 'startCity', 'stays', 'returnHome', 'interests', 'pace', 'mode'],
}

const outlineAnswer = z.object({
  name: z.string().max(120).catch('My trip'),
  startCity: z.string().max(120).catch(''),
  startState: z.string().max(80).optional().catch(undefined),
  startDate: z.string().optional().catch(undefined),
  stays: z
    .array(z.object({ city: z.string().max(120), state: z.string().max(80).optional().catch(undefined), nights: z.coerce.number().int().min(1).max(30).catch(1) }))
    .max(20)
    .catch([]),
  returnHome: z.boolean().catch(true),
  interests: z.array(z.string()).catch([]),
  pace: z.enum(['relaxed', 'normal', 'packed']).catch('normal'),
  mode: z.enum(['drive', 'flight', 'train']).catch('drive'),
})

/** Plain words → an outline (cities not yet looked up). */
export async function readTripRequest(text: string, today: string, homeCity?: string | null): Promise<TripOutline> {
  const system = [
    'You turn a travel request into a JSON trip outline. Answer with JSON only.',
    `Today is ${today}.`,
    homeCity ? `If the request does not say where the trip starts, it starts in ${homeCity}.` : '',
    'stays: the cities where the traveller sleeps, in order, with the number of nights in each (whole numbers, at least 1).',
    'Use real city names with their US state (or country). Do not invent cities.',
    'If a total length is given (e.g. "5 days"), nights across all stays = days - 1.',
    'returnHome: true unless the request is one-way.',
    `interests: pick only from ${INTERESTS.join(', ')}.`,
    'startDate: YYYY-MM-DD if a date is given or clear (e.g. "next Friday", "Dec 18"); otherwise empty.',
    'name: a short trip name, e.g. "Arizona in December".',
  ]
    .filter(Boolean)
    .join('\n')
  const raw = outlineAnswer.parse(await chatJson(OUTLINE_SCHEMA, system, text.slice(0, 2000)))
  // small models get plain facts wrong; what the words say outright wins
  const hints = hintsFromText(text)
  const modelInterests = raw.interests.filter((i): i is (typeof INTERESTS)[number] => (INTERESTS as readonly string[]).includes(i))
  const interests = Array.from(new Set([...hints.interests, ...modelInterests]))
  const [homeName, homeState] = (homeCity || '').split(',').map((s) => s.trim())
  const start = hints.start ?? (homeName ? { name: homeName, state: homeState || undefined } : { name: raw.startCity.trim(), state: raw.startState?.trim() || undefined })
  return {
    name: raw.name.trim() || 'My trip',
    start,
    stays: raw.stays
      .filter((s) => s.city.trim() && s.city.trim().toLowerCase() !== start.name.toLowerCase())
      .map((s) => ({ city: { name: s.city.trim(), state: s.state?.trim() || undefined }, nights: s.nights })),
    returnHome: !hints.oneWay,
    // a date in the words ("mid December", "Dec 18") beats the model's guess; else the model's
    startDate: dateFromWords(text, today) ?? (raw.startDate && /^\d{4}-\d{2}-\d{2}$/.test(raw.startDate) && raw.startDate >= today ? raw.startDate : undefined),
    interests: interests.length ? interests : ['sights', 'food'],
    pace: raw.pace,
    mode: raw.mode,
  }
}

export interface DayToFill {
  dayNumber: number
  /** arrival/travel days have fewer slots and less time */
  travel: boolean
  slots: number
}

export interface AiCandidate {
  name: string
  category: string
  known?: boolean
}

/**
 * Let the model share a city's real places over its days. Answers place numbers per day; the
 * JSON schema only allows numbers from the list, and the caller still checks the answer
 * (validateAiDays) and falls back to the rule-based picks if it is unusable.
 */
export async function pickDaysWithAi(
  city: string,
  days: DayToFill[],
  candidates: AiCandidate[],
  interests: Interest[],
  pace: Pace,
  timeoutMs = 150_000,
): Promise<number[][]> {
  const ids = candidates.map((_, i) => i)
  const schema = {
    type: 'object',
    properties: {
      days: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            day: { type: 'integer', enum: days.map((d) => d.dayNumber) },
            places: { type: 'array', items: { type: 'integer', enum: ids } },
          },
          required: ['day', 'places'],
        },
      },
    },
    required: ['days'],
  }
  const system = [
    'You plan sightseeing days for a trip. Answer with JSON only.',
    'Choose places ONLY by their number from the list. Never repeat a place.',
    'Each day gets at most the number of places it asks for.',
    'Put places that are near each other on the same day where you can (similar areas, a park next to a museum).',
    'At most one restaurant or cafe per day. Mix kinds of places: not all museums or all parks on one day.',
    'Prefer well-known places and places that match the interests. Skip places that seem minor or odd for a visitor.',
  ].join('\n')
  const user = [
    `City: ${city}. Interests: ${interests.join(', ')}. Pace: ${pace}.`,
    'Days:',
    ...days.map((d) => `- day ${d.dayNumber}: ${d.slots} places${d.travel ? ' (arrival day, keep it light)' : ''}`),
    'Places:',
    ...candidates.map((c, i) => `${i}. ${c.name} (${c.category}${c.known ? ', well known' : ''})`),
  ].join('\n')
  const answer = z
    .object({ days: z.array(z.object({ day: z.number(), places: z.array(z.number()) })).catch([]) })
    .parse(await chatJson(schema, system, user, timeoutMs, '5m'))
  return days.map((d) => answer.days.find((x) => x.day === d.dayNumber)?.places ?? [])
}

// --- confirmation emails (hotel / Airbnb, flight, car rental) ------------------------------------

const LODGING_PROPS = {
  name: { type: 'string', description: 'hotel or listing name' },
  checkIn: { type: 'string', description: 'YYYY-MM-DD' },
  checkOut: { type: 'string', description: 'YYYY-MM-DD' },
  checkInTime: { type: 'string' },
  checkOutTime: { type: 'string' },
  address: { type: 'string' },
  phone: { type: 'string' },
  bookingRef: { type: 'string' },
  total: { type: 'number', description: 'total paid, 0 if the email does not say' },
}
const FLIGHT_ITEM = {
  type: 'object',
  properties: {
    carrier: { type: 'string', description: 'airline name' },
    flightNumber: { type: 'string', description: 'e.g. DL 2214' },
    from: { type: 'string', description: '3-letter code of the departure airport' },
    to: { type: 'string', description: '3-letter code of the arrival airport' },
    departure: { type: 'string', description: 'local YYYY-MM-DDTHH:mm' },
    arrival: { type: 'string', description: 'local YYYY-MM-DDTHH:mm' },
  },
  required: ['carrier', 'flightNumber', 'from', 'to', 'departure', 'arrival'],
}
const CAR_PROPS = {
  company: { type: 'string' },
  pickup: { type: 'string', description: 'YYYY-MM-DD' },
  pickupTime: { type: 'string' },
  dropoff: { type: 'string', description: 'YYYY-MM-DD' },
  dropoffTime: { type: 'string' },
  location: { type: 'string' },
  bookingRef: { type: 'string' },
  total: { type: 'number', description: 'total paid, 0 if the email does not say' },
}
// one schema per kind, with what matters required — a small model leaves out optional parts
const KIND_SCHEMA = { type: 'object', properties: { kind: { type: 'string', enum: ['lodging', 'flight', 'car', 'unknown'] } }, required: ['kind'] }
const SCHEMA_BY_KIND = {
  lodging: { type: 'object', properties: { lodging: { type: 'object', properties: LODGING_PROPS, required: ['name', 'checkIn', 'checkOut', 'total', 'bookingRef'] } }, required: ['lodging'] },
  flight: {
    type: 'object',
    properties: {
      flights: { type: 'array', items: FLIGHT_ITEM, minItems: 1 },
      flightBookingRef: { type: 'string', description: 'confirmation number, or empty' },
      flightTotal: { type: 'number', description: 'total paid for all the flights, 0 if the email does not say' },
    },
    required: ['flights', 'flightBookingRef', 'flightTotal'],
  },
  car: { type: 'object', properties: { car: { type: 'object', properties: CAR_PROPS, required: ['company', 'pickup', 'dropoff', 'total', 'bookingRef'] } }, required: ['car'] },
} as const

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const isoTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/).transform((s) => s.slice(0, 16))
const opt = <T extends z.ZodTypeAny>(t: T) => t.optional().catch(undefined)
const str = (max: number) => opt(z.string().trim().min(1).max(max))
const amount = opt(z.coerce.number().nonnegative().max(1_000_000))

const confirmationAnswer = z.object({
  kind: z.enum(['lodging', 'flight', 'car', 'unknown']).catch('unknown'),
  lodging: opt(
    z.object({
      name: z.string().trim().min(1).max(200),
      checkIn: isoDay,
      checkOut: isoDay,
      checkInTime: str(20),
      checkOutTime: str(20),
      address: str(300),
      phone: str(40),
      bookingRef: str(40),
      total: amount,
    }),
  ),
  flights: opt(
    z
      .array(
        z.object({
          carrier: str(80),
          flightNumber: str(12),
          from: opt(z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/)),
          to: opt(z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/)),
          departure: opt(isoTime),
          arrival: opt(isoTime),
        }),
      )
      .max(12),
  ),
  flightBookingRef: str(40),
  flightTotal: amount,
  car: opt(
    z.object({
      company: str(80),
      pickup: opt(isoDay),
      pickupTime: str(20),
      dropoff: opt(isoDay),
      dropoffTime: str(20),
      location: str(300),
      bookingRef: str(40),
      total: amount,
    }),
  ),
})

/**
 * Ask your own AI server to read a confirmation email (card numbers already cut out). `kind` from the
 * rules when they could tell; otherwise the AI says what kind it is first. Then one question for that
 * kind's details (with the parts that matter required).
 */
export async function readConfirmationWithAi(text: string, yearHint?: number, kind?: 'lodging' | 'flight' | 'car' | 'unknown') {
  const email = text.slice(0, 8000)
  const base = [
    'You read travel confirmation emails and return only the booking details as JSON.',
    'Dates as YYYY-MM-DD, flight times as local YYYY-MM-DDTHH:mm at each airport, airports as 3-letter codes.',
    `If a date has no year, use ${yearHint ?? 'the year the email was sent'}.`,
    'Amounts as plain numbers. Never include card numbers.',
  ].join(' ')
  let k = kind && kind !== 'unknown' ? kind : undefined
  if (!k) {
    const asked = z
      .object({ kind: z.enum(['lodging', 'flight', 'car', 'unknown']).catch('unknown') })
      .parse(await chatJson(KIND_SCHEMA, `${base} kind: "lodging" for a hotel, Airbnb or other stay; "flight" for airline tickets; "car" for a car rental; "unknown" otherwise.`, email, 120_000, '5m'))
    if (asked.kind === 'unknown') return confirmationAnswer.parse({ kind: 'unknown' })
    k = asked.kind
  }
  const what = { lodging: 'This is a hotel or rental stay: give its details.', flight: 'This is an airline booking: list every flight in it, in order.', car: 'This is a car rental: give its details.' }[k]
  const raw = (await chatJson(SCHEMA_BY_KIND[k], `${base} ${what}`, email, 180_000, '5m')) as Record<string, unknown>
  const parsed = confirmationAnswer.parse({ ...raw, kind: k })
  // "0" / "" mean the email didn't say
  if (!parsed.flightTotal) parsed.flightTotal = undefined
  if (parsed.lodging && !parsed.lodging.total) parsed.lodging.total = undefined
  if (parsed.car && !parsed.car.total) parsed.car.total = undefined
  return parsed
}
