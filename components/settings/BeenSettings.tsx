'use client'

// Settings → Where I've been: Places from my photos (scan the library, update, count them or not).
// (The dashboard picks a country for its numbers itself.)
import { Globe2 } from 'lucide-react'
import PhotoPlacesCard from '@/components/PhotoPlacesCard'

export default function BeenSettings({ immich }: { immich: boolean }) {
  if (!immich) return null
  return (
    <section id="been" className="tp-card p-5 space-y-3 scroll-mt-20">
      <h2 className="text-sm font-semibold text-ink flex items-center gap-2">
        <Globe2 className="w-4 h-4 text-accent" /> Where I&apos;ve been
      </h2>
      <PhotoPlacesCard compact />
    </section>
  )
}
