// lib/domain/fares.ts — a default ticket price for a flight without one (marked "est."), until a real
// price is typed in or read from a confirmation email. One way, economy: base + rate × miles.
// The default (≈ $180 for 1,000 miles) is in line with average US domestic one-way fares; change it
// under Settings → Maps & Google.

export interface FlightFare {
  /** dollars per flight */
  base: number
  /** dollars per mile */
  perMile: number
}

export const DEFAULT_FLIGHT_FARE: FlightFare = { base: 60, perMile: 0.11 }

/** Saved fare settings (any shape) → valid ones; anything missing or odd uses the default. */
export function parseFlightFare(saved: unknown): FlightFare {
  const out = { ...DEFAULT_FLIGHT_FARE }
  if (!saved || typeof saved !== 'object') return out
  const s = saved as Record<string, unknown>
  if (typeof s.base === 'number' && s.base >= 0 && s.base <= 5000) out.base = s.base
  if (typeof s.perMile === 'number' && s.perMile >= 0 && s.perMile <= 5) out.perMile = s.perMile
  return out
}

/** Estimated one-way ticket for `miles`, whole dollars (0 without a distance). */
export function estimateFare(miles: number | undefined | null, fare: FlightFare = DEFAULT_FLIGHT_FARE): number {
  return miles && miles > 0 ? Math.round(fare.base + fare.perMile * miles) : 0
}
