'use client'

// Where I've been: the map of everywhere you've been, and beside it the counts (states, cities,
// National Parks, countries, miles) and your states — tap one to see its cities, parks and sights and
// fly the map there. Trips matter less here: they're a "by year" filter, and their colours on the map.
import { useEffect, useMemo, useState } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { Globe2, Landmark, Flag, Trees, Building2, ChevronDown, Route } from 'lucide-react'
import clsx from 'clsx'
import Navbar from '@/components/Navbar'
import { api, reportError } from '@/lib/client'
import type { Layers, MapPark, MapPlace, MapSight, MapTrip } from '@/components/WorldMap'

const WorldMap = dynamic(() => import('@/components/WorldMap'), {
  ssr: false,
  loading: () => <div className="w-full h-full skeleton rounded-none" />,
})

type TripRef = { id: string; name: string }
type City = MapPlace
type Sight = MapSight & { state?: string; country?: string; first: string }
type Park = MapPark & { state?: string; country?: string; first: string }
interface StateRow {
  name: string
  country: string
  days: number
  visits: number
  cities: City[]
  sights: Sight[]
  parks: Park[]
}
interface MapData {
  trips: (MapTrip & { miles: number; days: number; daysVisited: number })[]
  places: City[]
  sights: Sight[]
  parks: Park[]
  states: StateRow[]
  totals: { trips: number; miles: number; cities: number; states: number; countries: number; parks: number; monuments: number; sights: number }
}

const inTrips = (refs: TripRef[], ids: Set<string> | null) => !ids || refs.some((t) => ids.has(t.id))

export default function MapPage() {
  const [data, setData] = useState<MapData | null>(null)
  const [year, setYear] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [focus, setFocus] = useState<[number, number][] | null>(null)
  const [layers, setLayers] = useState<Layers>({ places: true, parks: true, sights: false, stops: false, lodgings: false })

  useEffect(() => {
    api<MapData>('/api/map').then(setData).catch((e) => reportError(e, 'Could not load the map'))
  }, [])

  const years = useMemo(() => Array.from(new Set((data?.trips ?? []).map((t) => t.startDate.slice(0, 4)))).sort().reverse(), [data])
  const view = useMemo(() => {
    if (!data) return null
    const trips = year ? data.trips.filter((t) => t.startDate.startsWith(year)) : data.trips
    const ids = year ? new Set(trips.map((t) => t.id)) : null
    const states = data.states
      .map((s) => {
        const cities = s.cities.filter((c) => inTrips(c.trips, ids))
        return { ...s, cities, sights: s.sights.filter((x) => inTrips(x.trips, ids)), parks: s.parks.filter((x) => inTrips(x.trips, ids)), days: cities.reduce((n, c) => n + c.days, 0) }
      })
      .filter((s) => !ids || s.cities.length || s.sights.length || s.parks.length)
      .sort((a, b) => b.days - a.days || b.cities.length - a.cities.length || a.name.localeCompare(b.name))
    const places = data.places.filter((c) => inTrips(c.trips, ids))
    const parks = data.parks.filter((p) => inTrips(p.trips, ids))
    const sights = data.sights.filter((p) => inTrips(p.trips, ids))
    const totals = year
      ? {
          states: states.length,
          cities: places.length,
          parks: parks.filter((p) => p.kind === 'park').length,
          monuments: parks.filter((p) => p.kind === 'monument').length,
          countries: new Set(states.map((s) => s.country).filter(Boolean)).size,
          miles: trips.reduce((n, t) => n + t.miles, 0),
        }
      : data.totals
    return { trips, states, places, parks, sights, totals }
  }, [data, year])

  const toggle = (k: keyof Layers) => setLayers((l) => ({ ...l, [k]: !l[k] }))
  const pickState = (s: StateRow) => {
    const key = `${s.country}|${s.name}`
    setOpen((o) => (o === key ? null : key))
    const pts = [...s.cities, ...s.sights, ...s.parks].map((p) => [p.lat, p.lng] as [number, number])
    if (pts.length) setFocus(pts)
  }

  const t = view?.totals
  const stat = (v: number | undefined) => (v == null ? <span className="skeleton inline-block w-10 h-6" /> : v.toLocaleString())

  return (
    <div className="min-h-screen bg-page flex flex-col">
      <Navbar />
      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
        <aside className="order-2 lg:order-1 lg:w-[22rem] lg:shrink-0 lg:border-r border-line p-4 space-y-5 lg:overflow-y-auto lg:h-[calc(100vh-3.5rem)]">
          <div>
            <h1 className="font-display text-2xl font-semibold text-ink flex items-center gap-2">
              <Globe2 className="w-5 h-5 text-accent" /> Where I&apos;ve been
            </h1>
            <p className="text-xs text-ink-3 mt-1">Counts use days marked as done. Your home city never counts.</p>
          </div>

          {/* the numbers */}
          <div className="grid grid-cols-2 gap-2">
            {[
              { icon: Landmark, label: t?.states === 1 ? 'state' : 'states', value: t?.states },
              { icon: Building2, label: t?.cities === 1 ? 'city' : 'cities', value: t?.cities },
              { icon: Trees, label: t?.parks === 1 ? 'national park' : 'national parks', value: t?.parks, sub: t?.monuments ? `+ ${t.monuments} monument${t.monuments === 1 ? '' : 's'} & sites` : undefined },
              { icon: Flag, label: t?.countries === 1 ? 'country' : 'countries', value: t?.countries },
            ].map((s) => (
              <div key={s.label} className="tp-card p-3">
                <s.icon className="w-4 h-4 text-accent mb-1" />
                <div className="text-2xl font-semibold text-ink leading-none">{stat(s.value)}</div>
                <div className="text-xs text-ink-3 mt-1">{s.label}</div>
                {s.sub && <div className="text-[11px] text-ink-4">{s.sub}</div>}
              </div>
            ))}
          </div>
          {t && (
            <p className="text-xs text-ink-3 flex items-center gap-1.5 -mt-2">
              <Route className="w-3.5 h-3.5" /> {t.miles.toLocaleString()} miles travelled
            </p>
          )}

          {/* by year */}
          {years.length > 1 && (
            <div>
              <div className="tp-label">Years</div>
              <div className="flex flex-wrap gap-1.5">
                {[null, ...years].map((y) => (
                  <button key={y ?? 'all'} type="button" aria-pressed={year === y} onClick={() => { setYear(y); setOpen(null) }}
                    className={clsx('px-3 py-1 rounded-full text-xs border transition-colors', year === y ? 'bg-emerald-500 text-white border-emerald-500' : 'border-line text-ink-2 hover:text-ink')}>
                    {y ?? 'All'}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* map layers */}
          <div>
            <div className="tp-label">Show on the map</div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['places', 'Cities'],
                  ['parks', 'Parks'],
                  ['sights', 'Sights'],
                  ['stops', 'Stops'],
                  ['lodgings', 'Lodging'],
                ] as const
              ).map(([k, label]) => (
                <button key={k} type="button" aria-pressed={layers[k]} onClick={() => toggle(k)}
                  className={clsx('px-3 py-1 rounded-full text-xs border transition-colors', layers[k] ? 'bg-emerald-500 text-white border-emerald-500' : 'border-line text-ink-2 hover:text-ink')}>
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* states → cities, parks, sights */}
          <div>
            <div className="tp-label">States</div>
            <ul className="divide-y divide-line border-y border-line">
              {view?.states.map((s) => {
                const key = `${s.country}|${s.name}`
                const isOpen = open === key
                const bits = [
                  s.cities.length ? `${s.cities.length} ${s.cities.length === 1 ? 'city' : 'cities'}` : '',
                  s.parks.length ? `${s.parks.length} ${s.parks.length === 1 ? 'park' : 'parks'}` : '',
                  s.sights.length ? `${s.sights.length} ${s.sights.length === 1 ? 'sight' : 'sights'}` : '',
                ].filter(Boolean)
                return (
                  <li key={key}>
                    <button type="button" onClick={() => pickState(s)} aria-expanded={isOpen} className="w-full flex items-center gap-2 py-2 text-left hover:text-accent">
                      <ChevronDown className={clsx('w-4 h-4 text-ink-4 shrink-0 transition-transform', !isOpen && '-rotate-90')} />
                      <span className="flex-1 min-w-0">
                        <span className="text-sm font-medium text-ink">{s.name}</span>
                        {s.country && s.country !== 'United States' && <span className="text-xs text-ink-4">, {s.country}</span>}
                        <span className="block text-xs text-ink-3">{bits.join(' · ') || 'passed through'}</span>
                      </span>
                      {s.days > 0 && <span className="text-xs text-ink-3 tabular-nums">{s.days}d</span>}
                    </button>
                    {isOpen && (
                      <div className="pl-6 pb-3 space-y-2 text-sm">
                        {s.cities.length > 0 && (
                          <ul className="space-y-0.5">
                            {s.cities.map((c) => (
                              <li key={c.name} className="flex justify-between gap-2 text-ink-2">
                                <button type="button" className="truncate hover:text-accent text-left" onClick={() => setFocus([[c.lat, c.lng]])}>
                                  {c.name}
                                </button>
                                <span className="text-xs text-ink-3 tabular-nums" title={`${c.visits} visit${c.visits === 1 ? '' : 's'}, ${c.days} day${c.days === 1 ? '' : 's'}`}>
                                  {c.visits}× · {c.days}d
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                        {s.parks.length > 0 && (
                          <ul className="space-y-0.5">
                            {s.parks.map((p) => (
                              <li key={p.code} className="text-ink-2">
                                <button type="button" className="hover:text-accent text-left" onClick={() => setFocus([[p.lat, p.lng]])}>
                                  {p.kind === 'park' ? '🌲' : '🏛️'} {p.name}
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                        {s.sights.length > 0 && (
                          <ul className="space-y-0.5">
                            {s.sights.map((x) => (
                              <li key={x.name} className="text-ink-2">
                                <button type="button" className="hover:text-accent text-left" onClick={() => setFocus([[x.lat, x.lng]])}>
                                  ⭐ {x.name}
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                        <p className="text-xs text-ink-4">
                          {Array.from(new Map([...s.cities, ...s.parks, ...s.sights].flatMap((x) => x.trips).map((tr) => [tr.id, tr])).values()).map((tr, i) => (
                            <span key={tr.id}>
                              {i > 0 && ' · '}
                              <Link href={`/trips/${tr.id}`} className="hover:text-accent">{tr.name}</Link>
                            </span>
                          ))}
                        </p>
                      </div>
                    )}
                  </li>
                )
              })}
              {!data && [0, 1, 2, 3].map((i) => <li key={i} className="skeleton h-10 my-1" />)}
            </ul>
          </div>
        </aside>

        <div className="order-1 lg:order-2 shrink-0 lg:shrink lg:flex-1 h-[60vh] lg:h-[calc(100vh-3.5rem)] relative">
          {data && data.trips.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center p-6">
              <Globe2 className="w-10 h-10 text-ink-4 mb-3" />
              <p className="text-ink-2">No trips yet — your routes will show up here.</p>
              <Link href="/trips/new" className="tp-btn-primary mt-4">Plan a trip</Link>
            </div>
          ) : view ? (
            <WorldMap trips={view.trips} places={view.places} parks={view.parks} sights={view.sights} layers={layers} focus={focus} />
          ) : (
            <div className="w-full h-full skeleton rounded-none" />
          )}
        </div>
      </div>
    </div>
  )
}
