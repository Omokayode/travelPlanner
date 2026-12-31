// app/page.tsx — dashboard: where you've been (states, cities, National Parks, countries), then trips:
// on the road / coming up / the last 3 as cards, older ones as short rows by year.
'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Plus, Globe, Sparkles, Landmark, Building2, Trees, Flag } from 'lucide-react'
import Navbar from '@/components/Navbar'
import TripCard, { TripCardSkeleton, TripRow } from '@/components/TripCard'
import PhotoTripFinder from '@/components/PhotoTripFinder'
import { Trip } from '@/lib/types'
import { tripStats, tripStatus, type TripStatus } from '@/lib/domain/trip'
import { todayLocal } from '@/lib/domain/dates'
import { api, reportError } from '@/lib/client'
import { useAppSettings } from '@/lib/useAppSettings'
import { DASH_COUNTRY_KEY, photoPlacesOn, statesLabel } from '@/lib/domain/regions'

/** Past trips shown as full cards; older ones are short rows. */
const RECENT = 3

interface BeenTotals {
  states: number
  cities: number
  countries: number
  parks: number
  monuments: number
  miles: number
  milesDriven: number
}

interface CountryTotals {
  name: string
  states: number
  cities: number
  parks: number
  monuments: number
}

export default function HomePage() {
  const [trips, setTrips] = useState<Trip[]>([])
  const [loading, setLoading] = useState(true)
  const [reload, setReload] = useState(0)
  const [been, setBeen] = useState<BeenTotals | null>(null)
  const [byCountry, setByCountry] = useState<CountryTotals[]>([])
  // the numbers for one country or all ('' = all); the US first time, then what you picked last
  const [country, setCountry] = useState<string | null>(null)
  const settings = useAppSettings()

  useEffect(() => {
    api<{ totals: BeenTotals; byCountry: CountryTotals[] }>(`/api/map?summary=1${photoPlacesOn() ? '' : '&photos=0'}`)
      .then((d) => {
        setBeen(d.totals)
        setByCountry(d.byCountry)
        let saved: string | null = null
        try {
          saved = localStorage.getItem(DASH_COUNTRY_KEY)
        } catch {
          /* private mode */
        }
        const names = d.byCountry.map((c) => c.name)
        setCountry(saved !== null && (saved === '' || names.includes(saved)) ? saved : names.includes('United States') ? 'United States' : '')
      })
      .catch(() => setBeen(null))
  }, [reload])

  useEffect(() => {
    let alive = true
    api<Trip[]>('/api/trips')
      .then((data) => alive && setTrips(data))
      .catch((err) => alive && reportError(err, 'Could not load your trips'))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [reload])

  const handleDelete = async (id: string) => {
    try {
      await api(`/api/trips/${id}`, 'DELETE')
      setTrips((prev) => prev.filter((t) => t.id !== id))
    } catch (err) {
      reportError(err, 'Could not delete the trip')
    }
  }

  const groups = useMemo(() => {
    const today = todayLocal()
    const withStatus = trips.map((t) => ({ trip: t, status: tripStatus(t.startDate, t.endDate, today) }))
    const of = (k: TripStatus['kind']) => withStatus.filter((x) => x.status.kind === k)
    const past = of('past').sort((a, b) => b.trip.startDate.localeCompare(a.trip.startDate))
    return [
      { key: 'ongoing', title: 'On the road', items: of('ongoing') },
      { key: 'upcoming', title: 'Coming up', items: of('upcoming').sort((a, b) => a.trip.startDate.localeCompare(b.trip.startDate)) },
      { key: 'recent', title: 'Recent trips', items: past.slice(0, RECENT) },
    ].filter((g) => g.items.length)
  }, [trips])
  // older trips: short rows, grouped by year
  const older = useMemo(() => {
    const today = todayLocal()
    const past = trips.filter((t) => tripStatus(t.startDate, t.endDate, today).kind === 'past').sort((a, b) => b.startDate.localeCompare(a.startDate)).slice(RECENT)
    const byYear = new Map<string, Trip[]>()
    for (const t of past) byYear.set(t.startDate.slice(0, 4), [...(byYear.get(t.startDate.slice(0, 4)) ?? []), t])
    return Array.from(byYear.entries())
  }, [trips])

  return (
    <div className="min-h-screen bg-page">
      <Navbar />

      {!loading && trips.length === 0 ? (
        <div className="max-w-2xl mx-auto px-4 py-20 text-center">
          <div className="relative inline-block mb-6">
            <div className="w-20 h-20 rounded-2xl bg-emerald-500/15 border border-emerald-500/20 flex items-center justify-center mx-auto">
              <Globe className="w-10 h-10 text-accent" />
            </div>
            <div className="absolute -top-1 -right-1 w-6 h-6 rounded-full bg-emerald-500 flex items-center justify-center">
              <Sparkles className="w-3 h-3 text-white" />
            </div>
          </div>
          <h1 className="font-display text-4xl font-semibold text-ink mb-3 text-balance">Plan your next adventure</h1>
          <p className="text-ink-2 mb-8 max-w-md mx-auto">
            Map road trips, flights and trains — with routes, stops, weather, expenses and packing lists.
          </p>
          <Link href="/trips/new" className="tp-btn-primary px-6 py-3 rounded-xl text-base">
            <Plus className="w-5 h-5" />
            Plan a trip
          </Link>
        </div>
      ) : (
        <div className="max-w-6xl mx-auto px-4 py-6 sm:py-8">
          <div className="flex items-center justify-between gap-4 mb-6">
            <div>
              <h1 className="font-display text-3xl font-semibold text-ink leading-tight">My trips</h1>
              <p className="text-ink-3 text-sm mt-1">
                {loading ? ' ' : `${trips.length} trip${trips.length !== 1 ? 's' : ''}`}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {settings?.immichConfigured && <PhotoTripFinder onCreated={() => setReload((n) => n + 1)} />}
              <Link href="/trips/new" className="hidden md:inline-flex tp-btn-primary rounded-xl">
                <Plus className="w-4 h-4" />
                New trip
              </Link>
            </div>
          </div>

          {been && (been.cities > 0 || been.states > 0) && (() => {
            const one = country ? byCountry.find((c) => c.name === country) : undefined
            const n = one ?? been
            const pickCountry = (v: string) => {
              setCountry(v)
              try {
                localStorage.setItem(DASH_COUNTRY_KEY, v)
              } catch {
                /* this visit only */
              }
            }
            return (
            <div className="mb-8">
            {byCountry.length > 1 && (
              <div className="flex justify-end mb-2">
                <select className="tp-input py-1 text-xs w-auto" value={country ?? ''} onChange={(e) => pickCountry(e.target.value)} aria-label="Show numbers for">
                  <option value="">All countries</option>
                  {byCountry.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
                </select>
              </div>
            )}
            <Link href="/map" className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 group" aria-label="Open Where I've been">
              {[
                { icon: Landmark, value: n.states, label: statesLabel(n.states, country) },
                { icon: Building2, value: n.cities, label: n.cities === 1 ? 'city' : 'cities' },
                { icon: Trees, value: n.parks, label: n.parks === 1 ? 'national park' : 'national parks', sub: n.monuments ? `+ ${n.monuments} monument${n.monuments === 1 ? '' : 's'} & sites` : undefined },
                { icon: Flag, value: been.countries, label: been.countries === 1 ? 'country' : 'countries' },
              ].map((s) => (
                <div key={s.label} className="tp-card p-3 sm:p-4 group-hover:border-emerald-500/30 transition-colors">
                  <s.icon className="w-5 h-5 text-accent mb-1 sm:mb-2" />
                  <div className="text-2xl sm:text-3xl font-bold text-ink leading-none">{s.value.toLocaleString()}</div>
                  <div className="text-ink-3 text-xs mt-1">{s.label}</div>
                  {s.sub && <div className="text-[11px] text-ink-4">{s.sub}</div>}
                </div>
              ))}
              <p className="col-span-2 sm:col-span-4 text-xs text-ink-3">
 {been.milesDriven.toLocaleString()} miles driven · <span className="text-accent group-hover:underline">Where I&apos;ve been →</span>
              </p>
            </Link>
            </div>
            )
          })()}

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {[0, 1, 2].map((i) => (
                <TripCardSkeleton key={i} />
              ))}
            </div>
          ) : (
            <div className="space-y-8">
              {groups.map((g) => (
                <section key={g.key} aria-labelledby={`h-${g.key}`}>
                  <h2 id={`h-${g.key}`} className="text-sm font-semibold text-ink-2 uppercase tracking-wide mb-3">
                    {g.title}
                  </h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {g.items.map(({ trip, status }) => (
                      <TripCard
                        key={trip.id}
                        trip={trip}
                        stats={tripStats(trip)}
                        status={status}
                        autoCover={!!settings?.immichConfigured}
                        onDelete={handleDelete}
                      />
                    ))}
                  </div>
                </section>
              ))}
              {older.length > 0 && (
                <section aria-labelledby="h-older">
                  <h2 id="h-older" className="text-sm font-semibold text-ink-2 uppercase tracking-wide mb-2">Earlier trips</h2>
                  <div className="space-y-4">
                    {older.map(([year, list]) => (
                      <div key={year}>
                        <div className="text-xs font-semibold text-ink-3 mb-1">{year}</div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-x-4">
                          {list.map((t) => (
                            <TripRow key={t.id} trip={t} autoCover={!!settings?.immichConfigured} />
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
