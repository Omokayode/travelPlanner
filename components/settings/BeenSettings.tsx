'use client'

// Settings → Where I've been: which countries' states count in "states" (dashboard and Where I've
// been; the US by default), and Places from my photos (scan the library, count them or not).
import { useEffect, useState } from 'react'
import { Globe2, Plus, X } from 'lucide-react'
import { api } from '@/lib/client'
import PhotoPlacesCard from '@/components/PhotoPlacesCard'

interface Props {
  stateCountries: string[]
  immich: boolean
  onSave: (stateCountries: string[]) => Promise<void> | void
}

export default function BeenSettings({ stateCountries, immich, onSave }: Props) {
  const [countries, setCountries] = useState<string[]>([])
  const [adding, setAdding] = useState('')

  // countries you have places in (to pick from)
  useEffect(() => {
    api<{ countries: { name: string }[] }>('/api/map')
      .then((d) => setCountries(d.countries.map((c) => c.name).sort()))
      .catch(() => setCountries([]))
  }, [])

  const choices = countries.filter((c) => !stateCountries.includes(c))
  const add = (c: string) => {
    if (!c) return
    onSave([...stateCountries, c])
    setAdding('')
  }
  const remove = (c: string) => onSave(stateCountries.filter((x) => x !== c))

  return (
    <section className="tp-card p-5 space-y-3">
      <h2 className="text-sm font-semibold text-ink flex items-center gap-2">
        <Globe2 className="w-4 h-4 text-accent" /> Where I&apos;ve been
      </h2>
      <div className="space-y-2">
        <div className="tp-label">States count in</div>
        <div className="flex flex-wrap items-center gap-1.5">
          {stateCountries.map((c) => (
            <span key={c} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-ink/5 text-xs text-ink-2">
              {c}
              {stateCountries.length > 1 && (
                <button type="button" onClick={() => remove(c)} aria-label={`Stop counting states in ${c}`} className="hover:text-danger">
                  <X className="w-3 h-3" />
                </button>
              )}
            </span>
          ))}
          {choices.length > 0 && (
            <span className="inline-flex items-center gap-1">
              <select className="tp-input py-1 text-xs w-auto" value={adding} onChange={(e) => setAdding(e.target.value)} aria-label="Add a country">
                <option value="">Add a country…</option>
                {choices.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <button type="button" className="tp-btn-ghost p-1" disabled={!adding} onClick={() => add(adding)} aria-label="Add">
                <Plus className="w-4 h-4" />
              </button>
            </span>
          )}
        </div>
        <p className="text-xs text-ink-3">
          The states number on the dashboard and on Where I&apos;ve been counts states in these countries. Regions elsewhere still show under
          Countries.
        </p>
      </div>
      {immich && <PhotoPlacesCard compact />}
    </section>
  )
}
