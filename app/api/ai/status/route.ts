// GET /api/ai/status — is AI planning available, which model, which models are installed, and
// whether the AI also arranges the days.
import { NextResponse } from 'next/server'
import prisma from '@/lib/db'
import { handler } from '@/lib/http'
import { aiModel, listModels, ollamaUrl } from '@/lib/server/ai'

export const dynamic = 'force-dynamic'

export const GET = handler(async () => {
  const configured = !!ollamaUrl()
  const models = configured ? await listModels() : null
  const s = await prisma.appSettings.findUnique({ where: { id: 'singleton' }, select: { aiArrangeDays: true } })
  return NextResponse.json({ configured, reachable: !!models, model: await aiModel(), models: models ?? [], arrangeDays: !!s?.aiArrangeDays })
})
