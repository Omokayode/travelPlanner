// POST /api/trips/:id/photo-check {"apply": ["<suggestion id>", …], "airports": {"<id>": "SFO"}} — apply the
// ticked "Check with photos" suggestions (worked out again on the server; nothing is deleted).
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { handler, parseBody } from '@/lib/http'
import { applyPhotoCheck } from '@/lib/server/photoCheck'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

const body = z.object({
  apply: z.array(z.string().max(400)).min(1).max(200),
  airports: z.record(z.string().max(400), z.string().regex(/^[A-Z]{3}$/)).optional(),
})

export const POST = handler(async (req: NextRequest, { params }: { params: { id: string } }) => {
  const { apply, airports } = await parseBody(req, body)
  return NextResponse.json(await applyPhotoCheck(params.id, apply, airports ?? {}))
})
