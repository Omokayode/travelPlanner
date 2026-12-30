// POST /api/tolls/recheck — re-price the tolls of every saved drive: Google (current toll pass)
// first, the regional estimate where Google has no price. Streams JSON lines (lib/server/ndjson.ts):
// progress, then {"result": {drives, google, estimate, changed, before, after}}.
import { handler } from '@/lib/http'
import { ndjsonResponse } from '@/lib/server/ndjson'
import { recheckTolls } from '@/lib/server/tolls'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

export const POST = handler(async () =>
  ndjsonResponse('result', (progress) => recheckTolls((done, total) => progress(`Checked ${done} of ${total} drives…`)), 'Looking up toll prices…'),
)
