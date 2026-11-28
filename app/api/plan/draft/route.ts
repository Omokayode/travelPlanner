// POST /api/plan/draft {"outline": …, "startDate": "YYYY-MM-DD"} → a draft trip with real places
// (not saved). Streams newline-delimited JSON: {"progress": "…"} lines (repeated every 15 s),
// then {"draft": …} or {"error": "…"} — keeps slow lookups from timing out behind the proxy.
import { NextRequest } from 'next/server'
import { z } from 'zod'
import { handler, parseBody } from '@/lib/http'
import { dateSchema, outlineSchema } from '@/lib/schemas'
import { buildDraft } from '@/lib/server/planner'
import { ndjsonResponse } from '@/lib/server/ndjson'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

export const POST = handler(async (req: NextRequest) => {
  const { outline, startDate } = await parseBody(req, z.object({ outline: outlineSchema, startDate: dateSchema }))
  return ndjsonResponse('draft', (progress) => buildDraft(outline, startDate, progress), 'Starting…')
})
