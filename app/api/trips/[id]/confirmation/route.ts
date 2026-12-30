// POST /api/trips/:id/confirmation {kind, lodging | flights (+ flightBookingRef, flightTotal) | car} —
// save what you approved from a confirmation email (lib/server/confirmations.ts saveConfirmation).
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { handler, parseBody } from '@/lib/http'
import { saveConfirmation } from '@/lib/server/confirmations'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const s = (max: number) => z.string().trim().max(max).optional().transform((v) => v || undefined)
const amount = z.number().nonnegative().max(1_000_000).optional()

const body = z.object({
  kind: z.enum(['lodging', 'flight', 'car']),
  lodging: z
    .object({
      name: z.string().trim().min(1).max(200),
      checkIn: day,
      checkOut: day,
      checkInTime: s(20),
      checkOutTime: s(20),
      address: s(300),
      phone: s(40),
      bookingRef: s(40),
      nightly: amount,
      nights: z.number().int().min(0).max(366).optional(),
      taxes: amount,
      total: amount,
    })
    .refine((l) => l.checkOut >= l.checkIn, 'Check-out must be on or after check-in')
    .optional(),
  flights: z
    .array(
      z.object({
        carrier: s(80),
        flightNumber: s(12),
        from: z.string().regex(/^[A-Z]{3}$/).optional(),
        to: z.string().regex(/^[A-Z]{3}$/).optional(),
        departure: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).optional(),
        arrival: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).optional(),
      }),
    )
    .max(12)
    .optional(),
  flightBookingRef: s(40),
  flightTotal: amount,
  car: z
    .object({
      company: s(80),
      pickup: day.optional(),
      pickupTime: s(20),
      dropoff: day.optional(),
      dropoffTime: s(20),
      location: s(300),
      bookingRef: s(40),
      total: amount,
    })
    .optional(),
})

export const POST = handler(async (req: NextRequest, { params }: { params: { id: string } }) =>
  NextResponse.json(await saveConfirmation(params.id, await parseBody(req, body))),
)
