'use client'

// components/trip/CoverPicker.tsx — the trip's cover at the top of the trip page, with "Change cover":
// suggested covers from your own photos (favourites, scenic shots, not at home or an airport, spread over
// the days), all your photos from the trip, or no cover. Uses /api/trips/:id/cover(/suggestions).
import { useState } from 'react'
import { ImagePlus, Loader2, Sparkles, Star } from 'lucide-react'
import Dialog from '@/components/ui/Dialog'
import { api, reportError, toast } from '@/lib/client'

interface Choices {
  suggestions: { assetId: string; date: string; favorite: boolean }[]
  all: { assetId: string; date: string }[]
}

const thumb = (id: string) => `/api/immich/assets/${id}/small`

export default function CoverPicker({ tripId, cover, immich, onChanged, readOnly }: { tripId: string; cover?: string | null; immich: boolean; onChanged: () => void; readOnly?: boolean }) {
  const [open, setOpen] = useState(false)
  const [choices, setChoices] = useState<Choices | null>(null)
  const [showAll, setShowAll] = useState(false)
  const [busy, setBusy] = useState(false)
  const [broken, setBroken] = useState(false)

  async function openPicker() {
    setOpen(true)
    setShowAll(false)
    if (choices) return
    try {
      setChoices(await api<Choices>(`/api/trips/${tripId}/cover/suggestions`))
    } catch (e) {
      reportError(e, 'Could not load your photos')
    }
  }

  async function pick(body: object, message: string) {
    setBusy(true)
    try {
      await api(`/api/trips/${tripId}/cover`, 'POST', body)
      toast.info(message)
      setOpen(false)
      setBroken(false)
      onChanged()
    } catch (e) {
      reportError(e, 'Could not change the cover')
    } finally {
      setBusy(false)
    }
  }

  const has = !!cover && !broken
  if ((!immich || readOnly) && !has) return null
  return (
    <>
      {has ? (
        <div className="relative mb-4 rounded-2xl overflow-hidden h-36 sm:h-44 bg-ink/5">
          {/* eslint-disable-next-line @next/next/no-img-element -- served by our own Immich proxy */}
          <img src={cover!} alt="" className="w-full h-full object-cover" onError={() => setBroken(true)} />
          {immich && !readOnly && (
            <button type="button" onClick={openPicker}
              className="absolute right-2 bottom-2 inline-flex items-center gap-1.5 rounded-lg bg-black/60 px-2.5 py-1.5 text-xs font-medium text-white backdrop-blur hover:bg-black/75">
              <ImagePlus className="w-3.5 h-3.5" /> Change cover
            </button>
          )}
        </div>
      ) : (
        <button type="button" onClick={openPicker} className="mb-3 inline-flex items-center gap-1.5 text-xs text-ink-3 hover:text-accent">
          <ImagePlus className="w-3.5 h-3.5" /> Add a cover photo
        </button>
      )}
      <Dialog open={open} onClose={() => !busy && setOpen(false)} title="Cover photo" size="lg" icon={<ImagePlus className="w-5 h-5 text-accent" />}>
        <div className="space-y-4">
          {!choices && <p className="text-sm text-ink-3 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Finding good photos…</p>}
          {choices && (
            <>
              <div className="space-y-2">
                <div className="tp-label flex items-center gap-1"><Sparkles className="w-3.5 h-3.5" /> Suggested</div>
                {choices.suggestions.length === 0 && <p className="text-sm text-ink-3">None of your photos from these days look like a cover.</p>}
                <div className="grid grid-cols-3 gap-2">
                  {choices.suggestions.map((s) => (
                    <button key={s.assetId} type="button" disabled={busy} onClick={() => pick({ assetId: s.assetId }, 'Cover photo updated')}
                      aria-label={`Use the photo from ${s.date} as the cover`} className="relative aspect-[4/3] rounded-xl overflow-hidden border border-line hover:border-emerald-500/60">
                      {/* eslint-disable-next-line @next/next/no-img-element -- our own Immich proxy */}
                      <img src={thumb(s.assetId)} alt="" loading="lazy" className="w-full h-full object-cover" />
                      {s.favorite && <Star className="absolute left-1.5 top-1.5 w-4 h-4 text-amber-300 fill-amber-300 drop-shadow" />}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {!showAll && choices.all.length > 0 && (
                  <button type="button" className="tp-btn-ghost text-sm" onClick={() => setShowAll(true)}>See all {choices.all.length} photos</button>
                )}
                {has && (
                  <button type="button" className="tp-btn-ghost text-sm" disabled={busy} onClick={() => pick({ none: true }, 'Cover removed')}>No cover</button>
                )}
              </div>
              {showAll && (
                <div className="grid grid-cols-4 gap-1.5 max-h-[45vh] overflow-y-auto">
                  {choices.all.map((s) => (
                    <button key={s.assetId} type="button" disabled={busy} onClick={() => pick({ assetId: s.assetId }, 'Cover photo updated')}
                      aria-label={`Use the photo from ${s.date} as the cover`} className="aspect-square rounded-lg overflow-hidden border border-line hover:border-emerald-500/60">
                      {/* eslint-disable-next-line @next/next/no-img-element -- our own Immich proxy */}
                      <img src={thumb(s.assetId)} alt="" loading="lazy" className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </Dialog>
    </>
  )
}
