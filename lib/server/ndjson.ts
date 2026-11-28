// lib/server/ndjson.ts — slow answers as a stream of JSON lines: {"progress": "…"} while working
// (repeated every 15 s even when nothing new happens), then {"<key>": result} or {"error": "…"}.
// Cloudflare drops a request after 100 s without a byte (error 524); the repeats keep it open.
import 'server-only'

const HEARTBEAT_MS = 15_000

export function ndjsonResponse<T>(key: string, work: (progress: (msg: string) => void) => Promise<T>, firstMessage = 'Working…'): Response {
  const enc = new TextEncoder()
  const stream = new ReadableStream({
    async start(controller) {
      let open = true
      let last = firstMessage
      const send = (o: unknown) => {
        if (open) controller.enqueue(enc.encode(JSON.stringify(o) + '\n'))
      }
      const progress = (msg: string) => {
        last = msg
        send({ progress: msg })
      }
      progress(firstMessage)
      const beat = setInterval(() => send({ progress: last }), HEARTBEAT_MS)
      try {
        send({ [key]: await work(progress) })
      } catch (err) {
        send({ error: err instanceof Error && err.message ? err.message : 'Something went wrong' })
      } finally {
        clearInterval(beat)
        open = false
        controller.close()
      }
    },
  })
  return new Response(stream, {
    headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' },
  })
}
