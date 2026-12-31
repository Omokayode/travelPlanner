// app/trips/[id]/page.tsx — the trip: all days with their places on the left (Wanderlog style),
// a map on the right that follows the day you are reading. Lodging, packing, budget and photos
// are separate views. On phones the map opens from a button.
'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { format, parseISO } from 'date-fns'
import { ArrowLeft, BedDouble, Camera, Car, CalendarDays, Edit2, Layers, Eye, Lock, LockOpen, Map as MapIcon, MapPin, Package, Plane, Receipt, Route, Train, Trash2, X, ListOrdered } from 'lucide-react'
import clsx from 'clsx'
import Navbar from '@/components/Navbar'
import PageSkeleton from '@/components/ui/PageSkeleton'
import { confirmDialog } from '@/components/ui/Confirm'
import PackingListPanel from '@/components/PackingListPanel'
import BudgetPanel from '@/components/BudgetPanel'
import LodgingPanel from '@/components/LodgingPanel'
import ImmichPanel from '@/components/ImmichPanel'
import QuickAdd from '@/components/QuickAdd'
import ShareTrip from '@/components/ShareTrip'
import EditDatesDialog from '@/components/trip/EditDatesDialog'
import TripTitle from '@/components/trip/TripTitle'
import ConfirmationPaste from '@/components/trip/ConfirmationPaste'
import PhotoCheck from '@/components/trip/PhotoCheck'
import CoverPicker from '@/components/trip/CoverPicker'
import { useAppSettings } from '@/lib/useAppSettings'
import DaySection, { insertBetween, type DragState } from '@/components/itinerary/DaySection'
import PlaceEditor from '@/components/itinerary/PlaceEditor'
import TravelEditor from '@/components/itinerary/TravelEditor'
import StopsOnTheWay from '@/components/itinerary/StopsOnTheWay'
import PlacesMap from '@/components/itinerary/PlacesMapLazy'
import type { Day, Lodging, Place, Travel, Trip } from '@/lib/types'
import { lodgingForDate, tripStats } from '@/lib/domain/trip'
import { todayLocal } from '@/lib/domain/dates'
import { cityName } from '@/lib/domain/cities'
import TripSummary, { rowLabel } from '@/components/trip/TripSummary'
import { rowDays, summaryRows } from '@/lib/domain/tripSummary'
import { foldQuietDays, quietRange, dayHeading, dayWhere } from '@/lib/domain/dayLabel'
import { dayColor } from '@/lib/dayColors'
import { formatMiles } from '@/lib/format'
import { api, reportError, toast } from '@/lib/client'
import { useMediaQuery } from '@/lib/useMediaQuery'

const TYPE_ICONS = { road_trip: Car, flight: Plane, train: Train, mixed: Layers }
type View = 'itinerary' | 'lodging' | 'packing' | 'budget' | 'photos'
const VIEWS: { key: View; label: string; icon: typeof Car }[] = [
  { key: 'itinerary', label: 'Itinerary', icon: ListOrdered },
  { key: 'lodging', label: 'Lodging', icon: BedDouble },
  { key: 'packing', label: 'Packing', icon: Package },
  { key: 'budget', label: 'Budget', icon: Receipt },
  { key: 'photos', label: 'Photos', icon: Camera },
]

export default function TripPage() {
  const appSettings = useAppSettings()
  const params = useParams()
  const router = useRouter()
  const tripId = params.id as string

  const [trip, setTrip] = useState<Trip | null>(null)
  const tripRef = useRef<Trip | null>(null)
  tripRef.current = trip
  const [loading, setLoading] = useState(true)
  const [view, setView] = useState<View>('itinerary')
  const [activeDay, setActiveDay] = useState(1)
  const [activePlace, setActivePlace] = useState<string | null>(null)
  const [saving, setSaving] = useState<Set<number>>(new Set())
  const [drag, setDrag] = useState<DragState | null>(null)
  const [placeEdit, setPlaceEdit] = useState<{ place: Place; dayNumber: number } | null>(null)
  const [travelEdit, setTravelEdit] = useState<{ from: Place; to: Place; day: Day } | null>(null)
  const [stopsFor, setStopsFor] = useState<{ from: Place; to: Place; dayNumber: number } | null>(null)
  const [editingDates, setEditingDates] = useState(false)
  const [mapOpen, setMapOpen] = useState(false)
  // finished trips open as a summary (1.17); the choice is remembered per trip; null = the default
  const [summaryOn, setSummaryOn] = useState<boolean | null>(null)
  const [summaryFocus, setSummaryFocus] = useState<number[] | null>(null)
  const [summaryLabel, setSummaryLabel] = useState('')
  const queues = useRef(new Map<number, Promise<unknown>>())
  const wide = useMediaQuery('(min-width: 1024px)') // lg: map beside the list

  const load = useCallback(
    async (quiet = false) => {
      try {
        setTrip(await api<Trip>(`/api/trips/${tripId}`))
      } catch (err) {
        if (!quiet) {
          reportError(err, 'Could not load the trip')
          router.push('/')
        }
      } finally {
        setLoading(false)
      }
    },
    [tripId, router],
  )
  useEffect(() => {
    load()
  }, [load])

  const SUMMARY_KEY = `tp-summary-${tripId}`
  useEffect(() => {
    try {
      const v = localStorage.getItem(SUMMARY_KEY)
      setSummaryOn(v === null ? null : v === 'on')
    } catch {
      /* default */
    }
  }, [SUMMARY_KEY])
  const chooseSummary = (on: boolean) => {
    setSummaryOn(on)
    setSummaryFocus(null)
    try {
      localStorage.setItem(SUMMARY_KEY, on ? 'on' : 'off')
    } catch {
      /* this visit only */
    }
  }

  // quiet days (nothing in them yet) fold into one row; open runs are remembered per trip (key = first day number)
  const QUIET_KEY = `tp-quiet-open-${tripId}`
  const [openQuiet, setOpenQuiet] = useState<Set<number>>(new Set())
  useEffect(() => {
    try {
      setOpenQuiet(new Set(JSON.parse(localStorage.getItem(QUIET_KEY) || '[]') as number[]))
    } catch {
      /* none remembered */
    }
  }, [QUIET_KEY])
  const toggleQuiet = (first: number, open?: boolean) =>
    setOpenQuiet((prev) => {
      const next = new Set(prev)
      if (open ?? !next.has(first)) next.add(first)
      else next.delete(first)
      try {
        localStorage.setItem(QUIET_KEY, JSON.stringify(Array.from(next)))
      } catch {
        /* private mode */
      }
      return next
    })
  /** open the folded run a day is in (jumping to it) */
  const revealDay = (n: number) => {
    const run = foldQuietDays(tripRef.current?.days ?? []).find((r) => r.kind === 'quiet' && r.days.some((d) => d.dayNumber === n))
    if (run && run.kind === 'quiet') toggleQuiet(run.days[0].dayNumber, true)
  }

  // jump to #day-N (old day links redirect here)
  useEffect(() => {
    if (!trip) return
    const m = /^#day-(\d+)$/.exec(window.location.hash)
    if (m) revealDay(Number(m[1]))
    if (m) setTimeout(() => document.getElementById(`day-${m[1]}`)?.scrollIntoView({ block: 'start' }), 80)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, after the first load
  }, [!!trip])

  // which day is being read → the map follows it
  const sections = useRef(new Map<number, HTMLElement>())
  useEffect(() => {
    if (!trip || view !== 'itinerary') return
    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        const n = Number((visible[0]?.target as HTMLElement | undefined)?.dataset.day)
        if (n) setActiveDay(n)
      },
      { rootMargin: '-30% 0px -60% 0px' },
    )
    sections.current.forEach((el) => io.observe(el))
    return () => io.disconnect()
  }, [trip, view])

  const replaceDays = (days: Day[]) =>
    setTrip((t) => (t ? { ...t, days: t.days.map((d) => days.find((x) => x.id === d.id) ?? d) } : t))

  /** Save one day: shown at once, travel filled in when the server answers. Saves of a day run in order. */
  const saveDay = (day: Day) => {
    replaceDays([day])
    setSaving((s) => new Set(s).add(day.dayNumber))
    const prev = queues.current.get(day.dayNumber) ?? Promise.resolve()
    const run = prev
      .catch(() => undefined)
      .then(() => api<Day>(`/api/trips/${tripId}/days/${day.id}`, 'PUT', day))
      .then((saved) => replaceDays([saved]))
      .catch((err) => {
        reportError(err, 'Could not save the day')
        load(true)
      })
      .finally(() => {
        if (queues.current.get(day.dayNumber) === run) {
          queues.current.delete(day.dayNumber)
          setSaving((s) => {
            const n = new Set(s)
            n.delete(day.dayNumber)
            return n
          })
          if (!queues.current.size) load(true) // cities and totals from the server
        }
      })
    queues.current.set(day.dayNumber, run)
  }

  /** Save several days together (a place moving between days). */
  const saveDays = async (days: Day[]) => {
    replaceDays(days)
    setSaving((s) => new Set([...Array.from(s), ...days.map((d) => d.dayNumber)]))
    try {
      replaceDays(await api<Day[]>(`/api/trips/${tripId}/days`, 'PUT', { days }))
      load(true)
    } catch (err) {
      reportError(err, 'Could not move the place')
      load(true)
    } finally {
      setSaving((s) => {
        const n = new Set(s)
        days.forEach((d) => n.delete(d.dayNumber))
        return n
      })
    }
  }

  /** A place that becomes a day's first has no travel to it; the first place that stays first keeps
   *  its overnight leg (travel from where the day before ended). */
  const firstNoTravel = (places: Place[], was: Place[]) => places.map((p, i) => (i === 0 && p.id !== was[0]?.id ? { ...p, travel: undefined } : p))
  const dayByNumber = (n: number) => tripRef.current?.days.find((d) => d.dayNumber === n)

  /** Move a place to another day (at index, or the end). */
  const moveToDay = (placeId: string, fromN: number, toN: number, index?: number, changed?: Place) => {
    const from = dayByNumber(fromN)
    const to = dayByNumber(toN)
    if (!from || !to) return
    const p = changed ?? from.places.find((x) => x.id === placeId)
    if (!p) return
    const moved: Place = { ...p, travel: p.travel?.auto === false ? p.travel : { mode: p.travel?.mode || 'drive', auto: true } }
    const target = [...to.places]
    target.splice(index ?? target.length, 0, moved)
    saveDays([
      { ...from, places: firstNoTravel(from.places.filter((x) => x.id !== placeId), from.places) },
      { ...to, places: firstNoTravel(target, to.places) },
    ])
  }

  const onDropAt = (toN: number, index: number) => {
    const d = drag
    setDrag(null)
    if (!d) return
    if (d.dayNumber !== toN) return moveToDay(d.placeId, d.dayNumber, toN, index)
    const day = dayByNumber(toN)
    if (!day) return
    const from = day.places.findIndex((p) => p.id === d.placeId)
    if (from < 0) return
    const next = [...day.places]
    const [p] = next.splice(from, 1)
    next.splice(index > from ? index - 1 : index, 0, p)
    if (next.every((x, i) => x.id === day.places[i].id)) return
    saveDay({ ...day, places: firstNoTravel(next, day.places) })
  }

  const focusPlace = (id: string, dayNumber?: number) => {
    setActivePlace(id)
    if (dayNumber) setActiveDay(dayNumber)
  }
  const revealPlace = (id: string, dayNumber: number) => {
    focusPlace(id, dayNumber)
    setMapOpen(false)
    document.getElementById(`place-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  /** Locked = the trip opens in view mode (no edit buttons). Edit still works; it's a view, not a block. */
  const [editMode, setEditMode] = useState<boolean | null>(null) // null = follow the lock
  const setLocked = async (locked: boolean) => {
    try {
      await api(`/api/trips/${tripId}`, 'PUT', { locked })
      setTrip((t) => (t ? { ...t, locked } : t))
      setEditMode(null)
      toast.info(locked ? 'Trip locked — it opens without edit buttons' : 'Trip unlocked')
    } catch (err) {
      reportError(err, locked ? 'Could not lock the trip' : 'Could not unlock the trip')
    }
  }
  const [lockHintHidden, setLockHintHidden] = useState(true)
  useEffect(() => {
    setLockHintHidden(typeof window !== 'undefined' && localStorage.getItem(`tp-lock-hint-${tripId}`) === 'no')
  }, [tripId])
  const hideLockHint = () => {
    localStorage.setItem(`tp-lock-hint-${tripId}`, 'no')
    setLockHintHidden(true)
  }

  const handleDelete = async () => {
    const ok = await confirmDialog({
      title: `Delete “${trip?.name}”?`,
      message: 'All its days, places, lodging, packing list and expenses are deleted too. This cannot be undone.',
      confirmLabel: 'Delete trip',
      danger: true,
    })
    if (!ok) return
    try {
      await api(`/api/trips/${tripId}`, 'DELETE')
      router.push('/')
    } catch (err) {
      reportError(err, 'Could not delete the trip')
    }
  }

  const days = useMemo(() => [...(trip?.days || [])].sort((a, b) => a.dayNumber - b.dayNumber), [trip])
  const mapDays = useMemo(() => days.map((d) => ({ dayNumber: d.dayNumber, date: d.date, color: dayColor(d.dayNumber), places: d.places })), [days])

  if (loading)
    return (
      <div className="min-h-screen bg-page">
        <Navbar />
        <PageSkeleton />
      </div>
    )
  if (!trip) return null

  const TypeIcon = TYPE_ICONS[trip.type]
  const stats = tripStats(trip)
  const todayDay = days.find((d) => d.date === todayLocal())
  const showMap = view === 'itinerary'
  const dayOptions = days.map((d) => ({ dayNumber: d.dayNumber, label: dayHeading(d) }))
  const dateOf = (n: number) => days.find((d) => d.dayNumber === n)?.date
  const locked = !!trip.locked
  const viewOnly = editMode === null ? locked : !editMode
  const finished = trip.endDate < todayLocal()
  const summary = finished && view === 'itinerary' && (summaryOn ?? true)
  const focusRow = (nums: number[] | null, label: string) => {
    setSummaryFocus(nums)
    setSummaryLabel(nums ? label : '')
  }
  /** from the summary into the day view, at that day */
  const openDay = (n: number) => {
    chooseSummary(false)
    revealDay(n)
    setActiveDay(n)
    setTimeout(() => document.getElementById(`day-${n}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120)
  }

  return (
    <div className="min-h-screen bg-page">
      <Navbar />
      <div className={clsx('lg:grid', showMap && wide ? 'lg:grid-cols-[13rem_minmax(0,1fr)_minmax(0,42%)]' : 'lg:grid-cols-[13rem_minmax(0,1fr)]')}>
        {/* ── left: sections and days (wide screens) ── */}
        <aside className="hidden lg:block border-r border-line">
          <nav aria-label="Trip" className="sticky top-14 h-[calc(100vh-3.5rem)] overflow-y-auto p-3 space-y-1 text-sm">
            {VIEWS.map((v) => (
              <div key={v.key}>
                <button type="button" onClick={() => setView(v.key)} aria-current={view === v.key ? 'page' : undefined}
                  className={clsx('w-full flex items-center gap-2 px-3 py-2 rounded-lg font-medium',
                    view === v.key ? 'bg-ink text-page' : 'text-ink-2 hover:bg-ink/5')}>
                  <v.icon className="w-4 h-4" /> {v.label}
                </button>
                {v.key === 'itinerary' && summary && (
                  <ul className="mt-1 mb-2 space-y-0.5">
                    {summaryRows(days).map((r) => {
                      const first = r.kind === 'day' ? r.day : r.days[0]
                      const nums = rowDays(r)
                      const on = summaryFocus?.join(',') === nums.join(',')
                      return (
                        <li key={first.id}>
                          <button type="button" onClick={() => { focusRow(nums, rowLabel(r)); document.getElementById(`row-${first.dayNumber}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }}
                            className={clsx('w-full text-left block px-3 py-1.5 rounded-lg border-l-2', on ? 'bg-ink/5 text-ink' : 'text-ink-3 hover:text-ink border-transparent')}
                            style={on ? { borderColor: dayColor(first.dayNumber) } : undefined}>
                            <span className="font-medium">{r.kind === 'day' ? format(parseISO(r.day.date), 'EEE M/d') : `${format(parseISO(r.days[0].date), 'M/d')}–${format(parseISO(r.days[r.days.length - 1].date), 'M/d')}`}</span>
                            <span className="block text-xs truncate">{r.kind === 'day' ? r.route.map((x) => x.name).join(' → ') || '—' : r.base ?? 'no plans'}</span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )}
                {v.key === 'itinerary' && view === 'itinerary' && !summary && (
                  <ul className="mt-1 mb-2 space-y-0.5">
                    {foldQuietDays(days).flatMap((r) => r.kind === 'quiet' && !openQuiet.has(r.days[0].dayNumber)
                      ? [(
                        <li key={`q-${r.days[0].id}`}>
                          <button type="button" onClick={() => toggleQuiet(r.days[0].dayNumber, true)}
                            className="w-full text-left block px-3 py-1.5 rounded-lg border-l-2 border-transparent text-ink-4 hover:text-ink">
                            <span className="font-medium">{quietRange(r.days)}</span>
                            <span className="block text-xs">{r.days.length} quiet days ▸</span>
                          </button>
                        </li>
                      )]
                      : (r.kind === 'quiet' ? r.days : [r.day]).map((d) => (
                      <li key={d.id}>
                        <a href={`#day-${d.dayNumber}`}
                          className={clsx('block px-3 py-1.5 rounded-lg border-l-2', activeDay === d.dayNumber ? 'bg-ink/5 text-ink' : 'text-ink-3 hover:text-ink border-transparent')}
                          style={activeDay === d.dayNumber ? { borderColor: dayColor(d.dayNumber) } : undefined}>
                          <span className="font-medium">{format(parseISO(d.date), 'EEE M/d')}</span>
                          <span className="block text-xs truncate">{dayWhere(d) || '—'}</span>
                        </a>
                      </li>
                    )))}
                  </ul>
                )}
              </div>
            ))}
          </nav>
        </aside>

        {/* ── middle: header + the chosen view ── */}
        <main className="min-w-0 px-4 sm:px-6 py-5">
          <CoverPicker tripId={tripId} cover={trip.coverPhotoUrl} immich={!!appSettings?.immichConfigured} onChanged={() => load(true)} readOnly={viewOnly} />
          {locked && !viewOnly && (
            <div className="mb-3 flex items-center gap-2 rounded-xl border border-line bg-ink/[0.03] px-3 py-2 text-sm text-ink-2">
              <Lock className="w-4 h-4 text-ink-3 shrink-0" />
              <span className="flex-1">Editing a locked trip.</span>
              <button type="button" onClick={() => setEditMode(null)} className="text-accent hover:underline text-xs font-medium">Done</button>
            </div>
          )}
          {!locked && finished && !lockHintHidden && (
            <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-sm text-ink-2">
              <Lock className="w-4 h-4 text-accent shrink-0" />
              <span className="flex-1">Trip finished — lock it? It opens as a clean view without edit buttons (you can still edit).</span>
              <button type="button" onClick={() => { hideLockHint(); setLocked(true) }} className="tp-btn-primary py-1 px-3 text-xs">Lock</button>
              <button type="button" onClick={hideLockHint} className="text-xs text-ink-3 hover:text-ink">Not now</button>
            </div>
          )}
          <header className="flex items-start gap-3 mb-4">
            <Link href="/" aria-label="All trips" className="mt-1 p-2 rounded-lg text-ink-3 hover:text-ink hover:bg-ink/5">
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 text-xs font-medium text-ink-3 uppercase tracking-wide">
                <TypeIcon className="w-4 h-4 text-accent" /> {trip.type.replace('_', ' ')}
              </div>
              <TripTitle tripId={tripId} name={trip.name} onRenamed={() => load(true)} readOnly={viewOnly} />
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-3 mt-1">
                <span className="flex items-center gap-1.5">
                  <CalendarDays className="w-4 h-4" />
                  {format(parseISO(trip.startDate), 'MMM d')} – {format(parseISO(trip.endDate), 'MMM d, yyyy')} · {days.length} days
                </span>
                {!viewOnly && (
                  <button type="button" onClick={() => setEditingDates(true)} className="text-accent/80 hover:text-accent inline-flex items-center gap-1">
                    <Edit2 className="w-3 h-3" /> Edit dates
                  </button>
                )}
              </div>
            </div>
            {!viewOnly && <PhotoCheck tripId={tripId} onApplied={() => load(true)} />}
            {!viewOnly && <ConfirmationPaste tripId={tripId} onSaved={() => load(true)} />}
            <ShareTrip tripId={tripId} token={trip.shareToken} />
            {locked && (
              <button type="button" onClick={() => setEditMode(viewOnly)} aria-pressed={!viewOnly}
                className={clsx('inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border', viewOnly ? 'border-line text-ink-2 hover:text-ink' : 'border-emerald-500/40 text-accent')}>
                {viewOnly ? <><Edit2 className="w-3.5 h-3.5" /> Edit</> : <><Eye className="w-3.5 h-3.5" /> View</>}
              </button>
            )}
            <button type="button" onClick={() => setLocked(!locked)} aria-pressed={locked} aria-label={locked ? 'Unlock trip' : 'Lock trip'}
              title={locked ? 'Unlock trip (always show edit buttons)' : 'Lock trip (open without edit buttons)'}
              className={clsx('p-2 rounded-lg hover:bg-ink/5', locked ? 'text-accent' : 'text-ink-3 hover:text-ink')}>
              {locked ? <Lock className="w-4 h-4" /> : <LockOpen className="w-4 h-4" />}
            </button>
            {!viewOnly && (
              <button type="button" onClick={handleDelete} aria-label="Delete trip" className="p-2 rounded-lg text-ink-3 hover:text-danger hover:bg-red-500/10">
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </header>

          {/* views on phones / tablets */}
          <div role="tablist" className="lg:hidden flex gap-1 mb-4 p-1 bg-ink/5 rounded-xl max-w-full overflow-x-auto">
            {VIEWS.map((v) => (
              <button key={v.key} role="tab" aria-selected={view === v.key} type="button" onClick={() => setView(v.key)}
                className={clsx('flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm whitespace-nowrap',
                  view === v.key ? 'bg-card text-ink shadow-sm' : 'text-ink-3')}>
                <v.icon className="w-4 h-4" /> {v.label}
              </button>
            ))}
          </div>

          {view === 'itinerary' && (
            <>
              {/* overview */}
              <div className="flex flex-wrap gap-2 mb-2">
                {[
                  { icon: Route, text: stats.drivenMiles ? `${formatMiles(stats.drivenMiles)} driven` : null },
                  { icon: Plane, text: stats.flownMiles ? `${formatMiles(stats.flownMiles)} flown` : null },
                  { icon: Car, text: stats.totalDrivingHours ? `${stats.totalDrivingHours}h on the move` : null },
                  { icon: Receipt, text: stats.totalFuelCost ? `$${Math.round(stats.totalFuelCost + stats.totalTollCost)} fuel & tolls` : null },
                  { icon: MapPin, text: `${stats.citiesCount} ${stats.citiesCount === 1 ? 'city' : 'cities'} visited` },
                ]
                  .filter((s) => s.text)
                  .map((s) => (
                    <span key={s.text} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-ink/5 text-xs text-ink-2">
                      <s.icon className="w-3.5 h-3.5" /> {s.text}
                    </span>
                  ))}
                {trip.vehicle && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-ink/5 text-xs text-ink-2">
                    <Car className="w-3.5 h-3.5" /> {trip.vehicle.make} {trip.vehicle.model} · {trip.vehicle.fuelEfficiency} mpg
                  </span>
                )}
              </div>
              {trip.visitedCities.length > 0 && (
                <p className="text-xs text-ink-3 mb-2">
                  Visited: {trip.visitedCities.map(cityName).join(' · ')}
                </p>
              )}
              {finished && (
                <div role="tablist" aria-label="How to show the trip" className="flex gap-1 p-1 bg-ink/5 rounded-xl w-fit mb-3">
                  {([['summary', 'Summary'], ['days', 'Day by day']] as const).map(([k, label]) => (
                    <button key={k} role="tab" type="button" aria-selected={(k === 'summary') === summary} onClick={() => chooseSummary(k === 'summary')}
                      className={clsx('px-3 py-1 rounded-lg text-xs font-medium', (k === 'summary') === summary ? 'bg-card text-ink shadow-sm' : 'text-ink-3')}>
                      {label}
                    </button>
                  ))}
                </div>
              )}
              {summary && (
                <>
                  {!wide && (
                    <button type="button" onClick={() => setMapOpen(true)} className="relative block w-full h-[35vh] mb-3 rounded-xl overflow-hidden border border-line" aria-label="Open the map">
                      <span className="absolute inset-0 pointer-events-none">
                        <PlacesMap days={mapDays} lodgings={trip.lodgings} focusDays={summaryFocus} />
                      </span>
                      <span className="absolute top-2 left-2 z-[500] px-2.5 py-1 rounded-full bg-page/90 text-[11px] font-medium text-ink shadow">{summaryLabel || 'Whole trip'} · tap to open</span>
                    </button>
                  )}
                  <TripSummary
                    days={days}
                    photos={!!appSettings?.immichConfigured}
                    colorOf={dayColor}
                    focus={summaryFocus}
                    onFocus={focusRow}
                    onOpenDay={openDay}
                    onShowOnMap={wide ? undefined : (nums, label) => { focusRow(nums, label); setMapOpen(true) }}
                  />
                </>
              )}

              {!summary && foldQuietDays(days).map((r) => {
                if (r.kind === 'quiet' && !openQuiet.has(r.days[0].dayNumber))
                  return (
                    <div key={`q-${r.days[0].id}`} className="relative my-3">
                      {r.days.map((d) => <span key={d.id} id={`day-${d.dayNumber}`} className="absolute -top-20" aria-hidden />)}
                      <button type="button" onClick={() => toggleQuiet(r.days[0].dayNumber, true)}
                        className="w-full flex items-center justify-between gap-2 px-4 py-2.5 rounded-xl border border-dashed border-line text-sm text-ink-3 hover:text-ink hover:border-ink/30">
                        <span><span className="font-medium text-ink-2">{quietRange(r.days)}</span> · {r.days.length} quiet days</span>
                        <span className="text-xs">Show ▸</span>
                      </button>
                    </div>
                  )
                const list = r.kind === 'quiet' ? r.days : [r.day]
                return (
                  <div key={`r-${list[0].id}`}>
                    {r.kind === 'quiet' && (
                      <button type="button" onClick={() => toggleQuiet(r.days[0].dayNumber, false)} className="text-xs text-ink-4 hover:text-ink mb-1">
                        Fold {r.days.length} quiet days ▴
                      </button>
                    )}
                    {list.map((d) => { const i = days.indexOf(d); return (
                <DaySection
                  key={d.id}
                  ref={(el) => {
                    if (el) sections.current.set(d.dayNumber, el)
                    else sections.current.delete(d.dayNumber)
                  }}
                  tripId={tripId}
                  day={d}
                  color={dayColor(d.dayNumber)}
                  lodging={lodgingForDate(trip.lodgings, d.date)}
                  previousEnd={days[i - 1]?.places[days[i - 1].places.length - 1]}
                  saving={saving.has(d.dayNumber)}
                  readOnly={viewOnly}
                  activePlaceId={activePlace}
                  onSave={saveDay}
                  onFocusPlace={(id) => focusPlace(id, d.dayNumber)}
                  onEditPlace={(place, dayNumber) => setPlaceEdit({ place, dayNumber })}
                  onEditTravel={(from, to, day) => setTravelEdit({ from, to, day })}
                  onFindStops={(from, to, day) => setStopsFor({ from, to, dayNumber: day.dayNumber })}
                  drag={drag}
                  setDrag={setDrag}
                  onDropAt={onDropAt}
                />
                    )})}
                  </div>
                )
              })}
            </>
          )}

          {view === 'photos' && <ImmichPanel tripId={tripId} startDate={trip.startDate} endDate={trip.endDate} onPlacesAdded={() => load(true)} readOnly={viewOnly} />}
          {/* view mode (a locked trip): lodging, packing and budget stay readable, their controls are disabled */}
          <fieldset disabled={viewOnly} className="contents">
          {view === 'lodging' && (
            <div className="max-w-2xl">
              <LodgingPanel trip={trip} onUpdate={(lodgings: Lodging[]) => setTrip((t) => (t ? { ...t, lodgings } : t))} />
            </div>
          )}
          {view === 'packing' && (
            <div className="max-w-2xl">
              <PackingListPanel tripId={tripId} tripType={trip.type} />
            </div>
          )}
          {view === 'budget' && (
            <div className="max-w-2xl">
              <BudgetPanel tripId={tripId} trip={trip} />
            </div>
          )}
          </fieldset>
        </main>

        {/* ── right: map of the day being read (wide screens) ── */}
        {showMap && wide && (
          <div className="border-l border-line">
            <div className="sticky top-14 h-[calc(100vh-3.5rem)]">
              <PlacesMap days={mapDays} lodgings={trip.lodgings} focusDay={summary ? null : activeDay} focusDays={summary ? summaryFocus : null} activePlaceId={activePlace} onPlaceClick={revealPlace} />
              <div className="absolute top-3 left-3 z-[500] px-3 py-1.5 rounded-full bg-page/90 backdrop-blur text-xs font-medium text-ink shadow flex items-center gap-1.5">
                {summary ? (
                  <>{summaryLabel || 'Whole trip'}</>
                ) : (
                  <>
                    <span className="w-2.5 h-2.5 rounded-full" style={{ background: dayColor(activeDay) }} />
                    {dateOf(activeDay) ? dayHeading(days.find((d) => d.dayNumber === activeDay)!) : ''}
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* phones: map button + full-screen map */}
      {showMap && !wide && (
        <button type="button" onClick={() => setMapOpen(true)}
          className="lg:hidden fixed z-30 left-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] md:bottom-6 flex items-center gap-2 px-4 h-12 rounded-full bg-ink text-page shadow-lg">
          <MapIcon className="w-5 h-5" /> Map
        </button>
      )}
      {mapOpen && !wide && (
        <div className="fixed inset-0 z-[1050] bg-page flex flex-col" role="dialog" aria-modal="true" aria-label="Map">
          <div className="flex items-center gap-2 p-2 pt-[max(0.5rem,env(safe-area-inset-top))] border-b border-line">
            <div className="flex-1 flex gap-1 overflow-x-auto">
              {summary && <span className="px-2 py-1.5 text-xs font-medium text-ink">{summaryLabel || 'Whole trip'}</span>}
              {!summary && days.map((d) => (
                <button key={d.id} type="button" onClick={() => setActiveDay(d.dayNumber)}
                  className={clsx('px-3 py-1.5 rounded-full text-xs whitespace-nowrap border',
                    activeDay === d.dayNumber ? 'text-white border-transparent' : 'border-line text-ink-2')}
                  style={activeDay === d.dayNumber ? { background: dayColor(d.dayNumber) } : undefined}>
                  {format(parseISO(d.date), 'EEE M/d')}
                </button>
              ))}
            </div>
            <button type="button" onClick={() => setMapOpen(false)} aria-label="Close map" className="p-2 rounded-lg text-ink-2 hover:bg-ink/5">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="flex-1">
            <PlacesMap days={mapDays} lodgings={trip.lodgings} focusDay={summary ? null : activeDay} focusDays={summary ? summaryFocus : null} activePlaceId={activePlace} onPlaceClick={revealPlace} />
          </div>
        </div>
      )}

      <EditDatesDialog open={editingDates} tripId={tripId} startDate={trip.startDate} endDate={trip.endDate} dayCount={days.length}
        onClose={() => setEditingDates(false)} onChanged={() => load(true)} />

      <PlaceEditor
        place={placeEdit?.place ?? null}
        dayNumber={placeEdit?.dayNumber ?? 1}
        days={dayOptions}
        onClose={() => setPlaceEdit(null)}
        onSave={(place, toN) => {
          const fromN = placeEdit!.dayNumber
          setPlaceEdit(null)
          if (toN !== fromN) return moveToDay(place.id, fromN, toN, undefined, place)
          const day = dayByNumber(fromN)
          if (day) saveDay({ ...day, places: day.places.map((p) => (p.id === place.id ? place : p)) })
        }}
      />

      <TravelEditor
        open={!!travelEdit}
        from={travelEdit?.from ?? null}
        to={travelEdit?.to ?? null}
        date={travelEdit?.day.date ?? trip.startDate}
        onClose={() => setTravelEdit(null)}
        onSave={(travel: Travel, patch) => {
          const te = travelEdit!
          setTravelEdit(null)
          const day = dayByNumber(te.day.dayNumber)
          if (day) saveDay({ ...day, places: day.places.map((p) => (p.id === te.to.id ? { ...p, ...patch, travel } : p)) })
        }}
      />

      <StopsOnTheWay
        from={stopsFor?.from ?? null}
        to={stopsFor?.to ?? null}
        onClose={() => setStopsFor(null)}
        onAdd={(place) => {
          const s = stopsFor!
          const day = dayByNumber(s.dayNumber)
          if (day) saveDay({ ...day, places: insertBetween(day.places, s.from.id, s.to.id, place) })
        }}
      />

      {todayDay && !viewOnly && <QuickAdd tripId={tripId} day={todayDay} onSaved={() => load(true)} />}
    </div>
  )
}
