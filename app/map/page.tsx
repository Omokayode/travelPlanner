'use client'

// Where I've been: the map of everywhere you've been, and beside it the counts (states, cities,
// National Parks, countries, miles driven) and lists of your states, countries and parks — tap one to
// see what's in it and fly the map there. Places you've lived count (🏠), and places from your photo
// library (📷, Places from my photos) unless switched off. Trips are a "by year" filter and colours.
import { useCallback, useEffect, useMemo, useState } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { Globe2, Landmark, Flag, Trees, Building2, ChevronDown, Route } from 'lucide-react'
import clsx from 'clsx'
import Navbar from '@/components/Navbar'
import { api, reportError } from '@/lib/client'
import { DASH_COUNTRY_KEY, photoPlacesOn, statesLabel } from '@/lib/domain/regions'
import type { Layers, MapPark, MapPlace, MapSight, MapTrip } from '@/components/WorldMap'

const WorldMap = dynamic(() => import('@/components/WorldMap'), {
  ssr: false,
  loading: () => <div className="w-full h-full skeleton rounded-none" />,
})

type TripRef = { id: string; name: string }
type City = MapPlace
type Sight = MapSight & { state?: string; country?: string; first: string }
type Park = MapPark & { state?: string; country?: string; first: string; last?: string }
interface StateRow {
  name: string
  country: string
  days: number
  visits: number
  first: string | null
  cities: City[]
  sights: Sight[]
  parks: Park[]
}
interface CountryRow {
  name: string
  days: number
  first: string | null
  states: string[]
  cities: City[]
  parks: Park[]
}
interface MapData {
  trips: (MapTrip & { miles: number; milesDriven: number; days: number; daysVisited: number })[]
  places: City[]
  sights: Sight[]
  parks: Park[]
  states: StateRow[]
  countries: CountryRow[]
  byCountry: { name: string }[]
  totals: { trips: number; miles: number; milesDriven: number; milesFlown: number; cities: number; states: number; countries: number; parks: number; monuments: number; sights: number }
}

type Tab = 'states' | 'countries' | 'parks'
type Sort = 'visits' | 'az' | 'first'
type Viewable = { trips: TripRef[]; source?: 'photos'; first?: string; last?: string }

/** in the year's trips — or, for a place from photos, seen in that year */
const inView = (x: Viewable, ids: Set<string> | null, year: string | null) =>
  !ids || x.trips.some((t) => ids.has(t.id)) || (x.source === 'photos' && !!year && (x.first ?? '') <= `${year}-12-31` && (x.last ?? x.first ?? '') >= `${year}-01-01`)

const byFirst = (a: string | null | undefined, b: string | null | undefined) => (a ?? '9999').localeCompare(b ?? '9999')

export default function MapPage() {
  const [data, setData] = useState<MapData | null>(null)
  const [year, setYear] = useState<string | null>(null)
  // one country or all ('' = all) — the same choice as the dashboard's
  const [country, setCountry] = useState('')
  useEffect(() => {
    try {
      setCountry(localStorage.getItem(DASH_COUNTRY_KEY) ?? '')
    } catch {
      /* all */
    }
  }, [])
  const pickCountry = (v: string) => {
    setCountry(v)
    setOpen(null)
    try {
      localStorage.setItem(DASH_COUNTRY_KEY, v)
    } catch {
      /* this visit only */
    }
  }
  const [open, setOpen] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('states')
  const [sort, setSort] = useState<Sort>('visits')
  const [focus, setFocus] = useState<[number, number][] | null>(null)
  const [layers, setLayers] = useState<Layers>({ places: true, parks: true, sights: false, stops: false, lodgings: false, routes: true })
  // places from photos: scanned and managed in Settings → Where I've been; here only a line about them
  const [photoNote, setPhotoNote] = useState<{ scanned: boolean; count: number; on: boolean } | null>(null)

  const load = useCallback(() => {
    api<MapData>(`/api/map${photoPlacesOn() ? '' : '?photos=0'}`).then(setData).catch((e) => reportError(e, 'Could not load the map'))
    api<{ scannedTo: string | null; cities: number; parks: number }>('/api/photo-places')
      .then((p) => setPhotoNote({ scanned: !!p.scannedTo, count: p.cities + p.parks, on: photoPlacesOn() }))
      .catch(() => setPhotoNote(null))
  }, [])
  useEffect(() => load(), [load])

  const years = useMemo(() => Array.from(new Set((data?.trips ?? []).map((t) => t.startDate.slice(0, 4)))).sort().reverse(), [data])

  const view = useMemo(() => {
    if (!data) return null
    const byYear = year ? data.trips.filter((t) => t.startDate.startsWith(year)) : data.trips
    const ids = year ? new Set(byYear.map((t) => t.id)) : null
    // the country filter: only what's in that country (parks are all in the US)
    const inCountry = (x: { country?: string }) => !country || x.country === country
    const keep = <T extends Viewable & { country?: string }>(xs: T[]) => xs.filter((x) => inView(x, ids, year) && inCountry(x))
    const states = data.states
      .map((s) => {
        const cities = keep(s.cities)
        return { ...s, cities, sights: keep(s.sights), parks: keep(s.parks), days: cities.reduce((n, c) => n + c.days, 0) }
      })
      .filter((s) => (!ids || s.cities.length || s.sights.length || s.parks.length) && (!country || s.country === country))
    const countries = data.countries
      .map((c) => {
        const cities = keep(c.cities)
        return { ...c, cities, parks: keep(c.parks), days: cities.reduce((n, x) => n + x.days, 0), states: c.states.filter((n) => states.some((s) => s.name === n && s.country === c.name)) }
      })
      .filter((c) => (!ids || c.cities.length || c.parks.length) && (!country || c.name === country))
    const places = keep(data.places)
    const parks = keep(data.parks)
    const sights = keep(data.sights)
    // routes only of trips with a place in that country
    const inTripsHere = country ? new Set([...places, ...parks, ...sights].flatMap((x) => x.trips.map((t) => t.id))) : null
    const trips = inTripsHere ? byYear.filter((t) => inTripsHere.has(t.id)) : byYear
    const totals = year || country
      ? {
          states: states.length,
          cities: places.length,
          parks: parks.filter((p) => p.kind === 'park').length,
          monuments: parks.filter((p) => p.kind === 'monument').length,
          countries: countries.length,
          milesDriven: trips.reduce((n, t) => n + t.milesDriven, 0),
        }
      : data.totals
    return { trips, states, countries, places, parks, sights, totals }
  }, [data, year, country])

  // the lists, sorted
  const sorted = useMemo(() => {
    if (!view) return null
    const cmp = <T extends { name: string; days: number; first: string | null }>(a: T, b: T) =>
      sort === 'az' ? a.name.localeCompare(b.name) : sort === 'first' ? byFirst(a.first, b.first) || a.name.localeCompare(b.name) : b.days - a.days || a.name.localeCompare(b.name)
    const parks = [...view.parks].sort((a, b) =>
      a.kind !== b.kind
        ? a.kind === 'park' ? -1 : 1
        : sort === 'first' ? byFirst(a.first, b.first) : sort === 'visits' ? b.trips.length - a.trips.length || a.name.localeCompare(b.name) : a.name.localeCompare(b.name),
    )
    // every state, grouped by country: the US first, then the countries with most days; sorted inside each
    const groups = new Map<string, StateRow[]>()
    for (const st of view.states) groups.set(st.country || 'Other', [...(groups.get(st.country || 'Other') ?? []), st])
    const stateGroups = Array.from(groups.entries())
      .map(([country, rows]) => ({ country, rows: rows.sort(cmp), days: rows.reduce((n, r) => n + r.days, 0) }))
      .sort((a, b) => (a.country === 'United States' ? -1 : b.country === 'United States' ? 1 : b.days - a.days || a.country.localeCompare(b.country)))
    return { states: stateGroups.flatMap((g) => g.rows), stateGroups, countries: [...view.countries].sort(cmp), parks }
  }, [view, sort])

  const toggle = (k: keyof Layers) => setLayers((l) => ({ ...l, [k]: !l[k] }))
  const pick = (key: string, pts: { lat: number; lng: number }[]) => {
    setOpen((o) => (o === key ? null : key))
    if (pts.length) setFocus(pts.map((p) => [p.lat, p.lng] as [number, number]))
  }
  const pickTab = (k: Tab) => {
    setTab(k)
    setOpen(null)
    if (k === 'parks') setLayers((l) => ({ ...l, parks: true }))
  }

  const t = view?.totals
  const usStates = view?.states.filter((s) => s.country === 'United States').length ?? 0
  const stat = (v: number | undefined) => (v == null ? <span className="skeleton inline-block w-10 h-6" /> : v.toLocaleString())
  const tripLinks = (refs: TripRef[]) =>
    Array.from(new Map(refs.map((tr) => [tr.id, tr])).values()).map((tr, i) => (
      <span key={tr.id}>
        {i > 0 && ' · '}
        <Link href={`/trips/${tr.id}`} className="hover:text-accent">{tr.name}</Link>
      </span>
    ))
  const cityRow = (c: City) => (
    <li key={`${c.name}-${c.lat}`} className="flex justify-between gap-2 text-ink-2">
      <button type="button" className="truncate hover:text-accent text-left" onClick={() => setFocus([[c.lat, c.lng]])}>
        {c.home ? '🏠 ' : ''}{c.name}{c.source === 'photos' ? ' 📷' : ''}
      </button>
      <span className="text-xs text-ink-3 tabular-nums" title={c.source === 'photos' ? `${c.days} day${c.days === 1 ? '' : 's'} in your photos` : `${c.visits} visit${c.visits === 1 ? '' : 's'}, ${c.days} day${c.days === 1 ? '' : 's'}`}>
        {c.source === 'photos' ? `${c.days}d` : c.visits ? `${c.visits}× · ${c.days}d` : ''}
      </span>
    </li>
  )
  const parkRow = (p: Park) => (
    <li key={p.code} className="text-ink-2">
      <button type="button" className="hover:text-accent text-left" onClick={() => setFocus([[p.lat, p.lng]])}>
        {p.kind === 'park' ? '🌲' : '🏛️'} {p.name}{p.source === 'photos' ? ' 📷' : ''}
      </button>
    </li>
  )
  const chip = (on: boolean) => clsx('shrink-0 whitespace-nowrap px-3 py-1 rounded-full text-xs border transition-colors', on ? 'bg-emerald-500 text-white border-emerald-500' : 'border-line text-ink-2 hover:text-ink')
  const plural = (n: number, one: string, many: string) => (n ? `${n} ${n === 1 ? one : many}` : '')

  return (
    <div className="min-h-screen bg-page flex flex-col">
      <Navbar />
      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
        <aside className="order-2 lg:order-1 lg:w-[22rem] lg:shrink-0 lg:border-r border-line p-4 space-y-5 lg:overflow-y-auto lg:h-[calc(100vh-3.5rem)]">
          <div>
            <h1 className="font-display text-2xl font-semibold text-ink flex items-center gap-2">
              <Globe2 className="w-5 h-5 text-accent" /> Where I&apos;ve been
            </h1>
            <p className="text-xs text-ink-3 mt-1">Counts use days marked as done, places you&apos;ve lived (🏠) and places from your photos (📷).</p>
          </div>

          {/* the numbers */}
          <div className="grid grid-cols-2 gap-2">
            {[
              {
                icon: Landmark,
                label: t?.states === 1 ? 'state' : 'states',
                value: t?.states,
                sub: usStates && usStates !== t?.states ? `${usStates} ${statesLabel(usStates, 'United States')}` : undefined,
              },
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
              <Route className="w-3.5 h-3.5" /> {t.milesDriven.toLocaleString()} miles driven
            </p>
          )}

          {photoNote && (
            <p className="text-xs text-ink-3 -mt-3">
              📷{' '}
              {!photoNote.scanned ? (
                <>Find more places in your photos — <Link href="/settings#been" className="text-accent hover:underline">Settings</Link></>
              ) : photoNote.on ? (
                <>{photoNote.count.toLocaleString()} places from your photos count (<Link href="/settings#been" className="text-accent hover:underline">Settings</Link>)</>
              ) : (
                <>Places from your photos are off (<Link href="/settings#been" className="text-accent hover:underline">Settings</Link>)</>
              )}
            </p>
          )}

          {/* one country or all */}
          {data && data.byCountry.length > 1 && (
            <div>
              <div className="tp-label">Country</div>
              <select className="tp-input py-1 text-xs w-auto" value={country} onChange={(e) => pickCountry(e.target.value)} aria-label="Country">
                <option value="">All countries</option>
                {data.byCountry.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
              </select>
            </div>
          )}

          {/* by year */}
          {years.length > 1 && (
            <div>
              <div className="tp-label">Years</div>
              <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-1 px-1 sm:flex-wrap">
                {[null, ...years].map((y) => (
                  <button key={y ?? 'all'} type="button" aria-pressed={year === y} onClick={() => { setYear(y); setOpen(null) }} className={chip(year === y)}>
                    {y ?? 'All'}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* map layers */}
          <div>
            <div className="tp-label">Show on the map</div>
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-1 px-1 sm:flex-wrap">
              {(
                [
                  ['places', 'Cities'],
                  ['parks', 'Parks'],
                  ['sights', 'Sights'],
                  ['routes', 'Routes'],
                  ['stops', 'Stops'],
                  ['lodgings', 'Lodging'],
                ] as const
              ).map(([k, label]) => (
                <button key={k} type="button" aria-pressed={layers[k]} onClick={() => toggle(k)} className={chip(layers[k])}>
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* the lists: states / countries / parks */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <div role="tablist" className="flex gap-1 p-1 bg-ink/5 rounded-xl">
                {(['states', 'countries', 'parks'] as const).map((k) => (
                  <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => pickTab(k)}
                    className={clsx('px-3 py-1 rounded-lg text-xs font-medium capitalize', tab === k ? 'bg-card text-ink shadow-sm' : 'text-ink-3')}>
                    {k}
                  </button>
                ))}
              </div>
              <select className="tp-input py-1 text-xs w-auto" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
                <option value="visits">Most visited</option>
                <option value="az">A–Z</option>
                <option value="first">First visited</option>
              </select>
            </div>

            <ul className="divide-y divide-line border-y border-line">
              {tab === 'states' &&
                sorted?.states.map((s, i, all) => {
                  const key = `s|${s.country}|${s.name}`
                  const heading = i === 0 || all[i - 1].country !== s.country
                  const isOpen = open === key
                  const bits = [plural(s.cities.length, 'city', 'cities'), plural(s.parks.length, 'park', 'parks'), plural(s.sights.length, 'sight', 'sights')].filter(Boolean)
                  return (
                    <li key={key}>
                      {heading && (sorted.stateGroups.length > 1) && (
                        <div className="pt-2 pb-1 text-[11px] uppercase tracking-wide text-ink-4">
                          {s.country || 'Other'} · {sorted.stateGroups.find((g) => g.country === (s.country || 'Other'))?.rows.length}
                        </div>
                      )}
                      <button type="button" onClick={() => pick(key, [...s.cities, ...s.sights, ...s.parks])} aria-expanded={isOpen} className="w-full flex items-center gap-2 py-2 text-left hover:text-accent">
                        <ChevronDown className={clsx('w-4 h-4 text-ink-4 shrink-0 transition-transform', !isOpen && '-rotate-90')} />
                        <span className="flex-1 min-w-0">
                          <span className="text-sm font-medium text-ink">{s.name}</span>
                          <span className="block text-xs text-ink-3">{bits.join(' · ') || 'passed through'}</span>
                        </span>
                        {s.days > 0 && <span className="text-xs text-ink-3 tabular-nums">{s.days}d</span>}
                      </button>
                      {isOpen && (
                        <div className="pl-6 pb-3 space-y-2 text-sm">
                          {s.cities.length > 0 && <ul className="space-y-0.5">{s.cities.map(cityRow)}</ul>}
                          {s.parks.length > 0 && <ul className="space-y-0.5">{s.parks.map(parkRow)}</ul>}
                          {s.sights.length > 0 && (
                            <ul className="space-y-0.5">
                              {s.sights.map((x) => (
                                <li key={x.name} className="text-ink-2">
                                  <button type="button" className="hover:text-accent text-left" onClick={() => setFocus([[x.lat, x.lng]])}>⭐ {x.name}</button>
                                </li>
                              ))}
                            </ul>
                          )}
                          <p className="text-xs text-ink-4">{tripLinks([...s.cities, ...s.parks, ...s.sights].flatMap((x) => x.trips))}</p>
                        </div>
                      )}
                    </li>
                  )
                })}

              {tab === 'countries' &&
                sorted?.countries.map((c) => {
                  const key = `c|${c.name}`
                  const isOpen = open === key
                  const bits = [plural(c.states.length, 'state', 'states'), plural(c.cities.length, 'city', 'cities'), plural(c.parks.length, 'park', 'parks')].filter(Boolean)
                  return (
                    <li key={key}>
                      <button type="button" onClick={() => pick(key, [...c.cities, ...c.parks])} aria-expanded={isOpen} className="w-full flex items-center gap-2 py-2 text-left hover:text-accent">
                        <ChevronDown className={clsx('w-4 h-4 text-ink-4 shrink-0 transition-transform', !isOpen && '-rotate-90')} />
                        <span className="flex-1 min-w-0">
                          <span className="text-sm font-medium text-ink">{c.name}</span>
                          <span className="block text-xs text-ink-3">{bits.join(' · ')}</span>
                        </span>
                        {c.days > 0 && <span className="text-xs text-ink-3 tabular-nums">{c.days}d</span>}
                      </button>
                      {isOpen && (
                        <div className="pl-6 pb-3 space-y-2 text-sm">
                          {c.states.length > 0 && <p className="text-xs text-ink-3">{[...c.states].sort().join(' · ')}</p>}
                          {c.cities.length > 0 && <ul className="space-y-0.5">{[...c.cities].sort((a, b) => b.days - a.days || a.name.localeCompare(b.name)).map(cityRow)}</ul>}
                          {c.parks.length > 0 && <ul className="space-y-0.5">{c.parks.map(parkRow)}</ul>}
                        </div>
                      )}
                    </li>
                  )
                })}

              {tab === 'parks' &&
                sorted?.parks.map((p, i, all) => (
                  <li key={p.code}>
                    {(i === 0 || all[i - 1].kind !== p.kind) && (
                      <div className="pt-2 pb-1 text-[11px] uppercase tracking-wide text-ink-4">{p.kind === 'park' ? 'National Parks' : 'Monuments & sites'}</div>
                    )}
                    <button type="button" onClick={() => pick(`p|${p.code}`, [p])} className="w-full flex items-center gap-2 py-2 text-left hover:text-accent">
                      <span className="flex-1 min-w-0">
                        <span className="text-sm font-medium text-ink">{p.kind === 'park' ? '🌲' : '🏛️'} {p.name}{p.source === 'photos' ? ' 📷' : ''}</span>
                        <span className="block text-xs text-ink-3">
                          {[p.state, p.first ? `first ${new Date(`${p.first}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })}` : ''].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                    </button>
                    {open === `p|${p.code}` && p.trips.length > 0 && <p className="pl-2 pb-2 text-xs text-ink-4">{tripLinks(p.trips)}</p>}
                  </li>
                ))}

              {data && tab === 'states' && sorted?.states.length === 0 && <li className="py-3 text-sm text-ink-3">No states yet.</li>}
              {data && tab === 'parks' && sorted?.parks.length === 0 && <li className="py-3 text-sm text-ink-3">No National Park Service sites yet.</li>}
              {!data && [0, 1, 2, 3].map((i) => <li key={i} className="skeleton h-10 my-1" />)}
            </ul>
          </div>
        </aside>

        <div className="order-1 lg:order-2 shrink-0 lg:shrink lg:flex-1 h-[45vh] lg:h-[calc(100vh-3.5rem)] relative">
          {data && data.trips.length === 0 && data.places.length === 0 ? (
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
