'use client'

// components/trip/TripTitle.tsx — the trip name as the page title; the pencil turns it into a text
// box (Enter or leaving the box saves, Esc cancels). Saves through PUT /api/trips/:id { name }.
import { useEffect, useRef, useState } from 'react'
import { Check, Edit2 } from 'lucide-react'
import { api, reportError, toast } from '@/lib/client'

const MAX = 80

export default function TripTitle({ tripId, name, onRenamed, readOnly }: { tripId: string; name: string; onRenamed: () => void; readOnly?: boolean }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(name)
  const [saving, setSaving] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const done = useRef(false)

  useEffect(() => {
    if (!editing) setDraft(name)
  }, [name, editing])
  useEffect(() => {
    if (editing) input.current?.select()
  }, [editing])

  async function save() {
    if (done.current) return
    done.current = true
    const next = draft.trim().slice(0, MAX)
    if (!next || next === name) {
      setEditing(false)
      return
    }
    setSaving(true)
    try {
      await api(`/api/trips/${tripId}`, 'PUT', { name: next })
      toast.info('Trip renamed')
      onRenamed()
    } catch (e) {
      reportError(e, 'Could not rename the trip')
      setDraft(name)
    } finally {
      setSaving(false)
      setEditing(false)
    }
  }

  if (readOnly) return <h1 className="font-display text-[1.75rem] sm:text-4xl font-semibold text-ink leading-tight text-balance">{name}</h1>
  if (!editing)
    return (
      <h1 className="group font-display text-[1.75rem] sm:text-4xl font-semibold text-ink leading-tight text-balance">
        {name}
        <button
          type="button"
          onClick={() => {
            done.current = false
            setEditing(true)
          }}
          aria-label="Rename trip"
          title="Rename trip"
          className="ml-2 align-middle p-1.5 rounded-lg text-ink-4 hover:text-accent hover:bg-ink/5"
        >
          <Edit2 className="w-4 h-4" />
        </button>
      </h1>
    )

  return (
    <div className="flex items-center gap-2">
      <input
        ref={input}
        value={draft}
        maxLength={MAX}
        disabled={saving}
        aria-label="Trip name"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            save()
          } else if (e.key === 'Escape') {
            done.current = true
            setDraft(name)
            setEditing(false)
          }
        }}
        className="tp-input flex-1 min-w-0 font-display text-2xl sm:text-3xl font-semibold"
      />
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={save} aria-label="Save name" className="p-2 rounded-lg text-accent hover:bg-ink/5">
        <Check className="w-5 h-5" />
      </button>
    </div>
  )
}
