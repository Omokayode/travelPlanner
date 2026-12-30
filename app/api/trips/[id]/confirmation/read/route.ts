// POST /api/trips/:id/confirmation/read {"text": "…pasted email…"} — what a confirmation email says
// (a stay, flights or a car rental): the built-in rules, else your own AI server. Saves nothing.
// Streams JSON lines (lib/server/ndjson.ts) because the AI can take a minute: progress, then
// {"result": ParsedConfirmation}. The email text isn't stored or logged.
import { NextRequest } from 'next/server'
import { z } from 'zod'
import prisma from '@/lib/db'
import { handler, notFound, parseBody } from '@/lib/http'
import { ndjsonResponse } from '@/lib/server/ndjson'
import { isoDate } from '@/lib/server/store'
import { readConfirmation } from '@/lib/server/confirmations'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

const body = z.object({ text: z.string().trim().min(20, 'Paste the whole email').max(60_000) })

export const POST = handler(async (req: NextRequest, { params }: { params: { id: string } }) => {
  const { text } = await parseBody(req, body)
  const trip = await prisma.trip.findUnique({ where: { id: params.id }, select: { startDate: true } })
  if (!trip) throw notFound()
  return ndjsonResponse('result', () => readConfirmation(text, isoDate(trip.startDate)), 'Reading the confirmation…')
})
