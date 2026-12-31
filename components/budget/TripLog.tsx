'use client'

// Budget → Trip log: what the trip really cost and how far you drove, kept as you go (no budget
// needed). Fuel stops (price per gallon, gallons, total — any two — and the odometer at the pump;
// readings you skip are estimated from the gallons), tolls, lodging and other costs with who paid.
// Everything is stored as the trip's expenses (lib/domain/tripLog.ts does the sums).
import { useMemo, useState } from 'react'
import { Fuel, Plus, Trash2, Edit2, X, Check, Users, Gauge } from 'lucide-react'
import clsx from 'clsx'
import { api, reportError } from '@/lib/client'
import type { Expense, ExpenseCategory, Trip } from '@/lib/types'
import { todayLocal } from '@/lib/domain/dates'
import { completeFuel, fuelLog, logKind, logTotals, LOG_KIND_LABELS, YOU, type LogKind } from '@/lib/domain/tripLog'

interface Props {
  tripId: string
  trip?: Trip
  expenses: Expense[]
  onExpenses: (next: Expense[]) => void
}

const money = (v: number) => `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const miles = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 1 })
const num = (s: string) => (s.trim() === '' ? null : Number(s))
const shortDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

/** kinds of cost you can add besides fuel */
const COST_KINDS: { id: string; label: string; category: ExpenseCategory }[] = [
  { id: 'tolls', label: 'Toll', category: 'tolls' },
  { id: 'lodging', label: 'Lodging', category: 'accommodation' },
  { id: 'food', label: 'Food & drink', category: 'food' },
  { id: 'parking', label: 'Parking / transport', category: 'transport' },
  { id: 'activities', label: 'Activity', category: 'activities' },
  { id: 'shopping', label: 'Shopping', category: 'shopping' },
  { id: 'misc', label: 'Other', category: 'misc' },
]

interface FuelForm { name: string; date: string; price: string; gallons: string; total: string; odometer: string; paidBy: string }
interface CostForm { kind: string; name: string; date: string; amount: string; paidBy: string }

const defaultDate = (trip?: Trip) => {
  const t = todayLocal()
  if (!trip) return t
  return t < trip.startDate ? trip.startDate : t > trip.endDate ? trip.endDate : t
}

export default function TripLog({ tripId, trip, expenses, onExpenses }: Props) {
  const [odo, setOdo] = useState({ start: trip?.odometerStart?.toString() ?? '', end: trip?.odometerEnd?.toString() ?? '' })
  const [saved, setSaved] = useState({ start: trip?.odometerStart ?? null, end: trip?.odometerEnd ?? null })
  const [fuelForm, setFuelForm] = useState<FuelForm | null>(null)
  const [costForm, setCostForm] = useState<CostForm | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const log = useMemo(() => fuelLog(expenses, saved.start, saved.end), [expenses, saved])
  const totals = useMemo(() => logTotals(expenses), [expenses])
  const others = useMemo(
    () => expenses.filter((e) => e.category !== 'fuel').sort((a, b) => a.date.localeCompare(b.date)),
    [expenses],
  )
  const people = useMemo(() => Array.from(new Set(expenses.map((e) => e.paidBy?.trim()).filter((p): p is string => !!p))).sort(), [expenses])

  const saveOdometer = async (which: 'start' | 'end') => {
    const v = num(odo[which])
    if (v !== null && !(v >= 0)) return
    if (v === saved[which]) return
    try {
      await api(`/api/trips/${tripId}`, 'PUT', which === 'start' ? { odometerStart: v } : { odometerEnd: v })
      setSaved((s) => ({ ...s, [which]: v }))
    } catch (err) {
      reportError(err, 'Could not save the odometer')
    }
  }

  const put = async (body: Record<string, unknown>, id?: string) => {
    setBusy(true)
    try {
      if (id) {
        const updated = await api<Expense>(`/api/trips/${tripId}/expenses/${id}`, 'PUT', body)
        onExpenses(expenses.map((e) => (e.id === id ? updated : e)))
      } else {
        const created = await api<Expense>(`/api/trips/${tripId}/expenses`, 'POST', body)
        onExpenses([...expenses, created])
      }
      return true
    } catch (err) {
      reportError(err, 'Could not save')
      return false
    } finally {
      setBusy(false)
    }
  }

  const remove = async (e: Expense) => {
    if (!confirm(`Delete “${e.name}”?`)) return
    try {
      await api(`/api/trips/${tripId}/expenses/${e.id}`, 'DELETE')
      onExpenses(expenses.filter((x) => x.id !== e.id))
    } catch (err) {
      reportError(err, 'Could not delete')
    }
  }

  const keep = (e?: Expense) => (e ? { notes: e.notes ?? null, receipt: e.receipt ?? null, paymentMethod: e.paymentMethod ?? null } : {})

  const saveFuel = async () => {
    if (!fuelForm) return
    const f = completeFuel(num(fuelForm.price), num(fuelForm.gallons), num(fuelForm.total))
    if (!f.total) return
    const e = editing ? expenses.find((x) => x.id === editing) : undefined
    const ok = await put(
      {
        ...keep(e),
        name: fuelForm.name.trim() || 'Gas',
        amount: f.total,
        category: 'fuel',
        date: fuelForm.date,
        gallons: f.gallons,
        pricePerGallon: f.price,
        odometer: num(fuelForm.odometer),
        paidBy: fuelForm.paidBy.trim() || null,
      },
      editing ?? undefined,
    )
    if (ok) {
      setFuelForm(null)
      setEditing(null)
    }
  }

  const saveCost = async () => {
    if (!costForm) return
    const amount = num(costForm.amount)
    if (!amount || !costForm.name.trim()) return
    const kind = COST_KINDS.find((k) => k.id === costForm.kind) ?? COST_KINDS[COST_KINDS.length - 1]
    const e = editing ? expenses.find((x) => x.id === editing) : undefined
    const ok = await put(
      { ...keep(e), name: costForm.name.trim(), amount, category: kind.category, date: costForm.date, paidBy: costForm.paidBy.trim() || null },
      editing ?? undefined,
    )
    if (ok) {
      setCostForm(null)
      setEditing(null)
    }
  }

  const editFuel = (e: Expense) => {
    setCostForm(null)
    setEditing(e.id)
    setFuelForm({
      name: e.name,
      date: e.date,
      price: e.pricePerGallon?.toString() ?? '',
      gallons: e.gallons?.toString() ?? '',
      total: e.amount.toString(),
      odometer: e.odometer?.toString() ?? '',
      paidBy: e.paidBy ?? '',
    })
  }
  const editCost = (e: Expense) => {
    setFuelForm(null)
    setEditing(e.id)
    const kind = COST_KINDS.find((k) => k.category === e.category)?.id ?? 'misc'
    setCostForm({ kind, name: e.name, date: e.date, amount: e.amount.toString(), paidBy: e.paidBy ?? '' })
  }

  const preview = fuelForm ? completeFuel(num(fuelForm.price), num(fuelForm.gallons), num(fuelForm.total)) : null
  const byId = new Map(log.stops.map((s) => [s.id, s]))

  return (
    <div className="space-y-4">
      {/* the numbers */}
      <div className="tp-card p-4 space-y-3">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-xs text-ink-3 uppercase tracking-wide">Spent on this trip</span>
          <span className="text-2xl font-semibold text-ink">{money(totals.total)}</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
          {(Object.keys(LOG_KIND_LABELS) as LogKind[]).map((k) => (
            <div key={k} className="rounded-xl bg-ink/5 py-2">
              <div className="text-[11px] text-ink-3">{LOG_KIND_LABELS[k]}</div>
              <div className="text-sm font-semibold text-ink">{money(totals.byKind[k])}</div>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
          <Stat label="Miles" value={log.miles != null ? miles(log.miles) : '—'} />
          <Stat label="MPG" value={log.mpg != null ? log.mpg.toFixed(1) : '—'} />
          <Stat label="Gas per gallon" value={log.pricePerGallon != null ? `$${log.pricePerGallon.toFixed(2)}` : '—'} />
          <Stat label="Gas per mile" value={log.miles ? `$${(log.fuelCost / log.miles).toFixed(3)}` : '—'} />
        </div>
      </div>

      {/* odometer */}
      <div className="tp-card p-4 space-y-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-ink">
          <Gauge className="w-4 h-4 text-accent" /> Odometer
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs text-ink-2 space-y-1">
            <span>When you left</span>
            <input className="tp-input w-full" type="number" inputMode="decimal" placeholder="e.g. 52140" value={odo.start}
              onChange={(e) => setOdo((o) => ({ ...o, start: e.target.value }))} onBlur={() => saveOdometer('start')} />
          </label>
          <label className="text-xs text-ink-2 space-y-1">
            <span>When you got back</span>
            <input className="tp-input w-full" type="number" inputMode="decimal" placeholder="e.g. 53480" value={odo.end}
              onChange={(e) => setOdo((o) => ({ ...o, end: e.target.value }))} onBlur={() => saveOdometer('end')} />
          </label>
        </div>
        <p className="text-[11px] text-ink-3">
          Write the reading at each fill-up when you can. Ones you skip are estimated from the gallons bought (shown with ≈). Trip miles from 0
          work too: start at 0.
        </p>
      </div>

      {/* fuel stops */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-medium text-ink-2 uppercase tracking-wide flex items-center gap-1.5">
            <Fuel className="w-4 h-4" /> Fuel stops <span className="text-ink-4 normal-case">{log.stops.length || ''}</span>
          </h3>
          <button type="button" className="tp-btn text-xs py-1.5" onClick={() => { setCostForm(null); setEditing(null); setFuelForm({ name: '', date: defaultDate(trip), price: '', gallons: '', total: '', odometer: '', paidBy: '' }) }}>
            <Plus className="w-3.5 h-3.5" /> Fuel stop
          </button>
        </div>

        {fuelForm && (
          <div className="tp-card p-4 space-y-3 border border-emerald-500/20">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-accent">{editing ? 'Edit' : 'Add'} fuel stop</span>
              <button type="button" onClick={() => { setFuelForm(null); setEditing(null) }} className="text-ink/30 hover:text-ink/60" aria-label="Close"><X className="w-4 h-4" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input className="tp-input" placeholder="Where (e.g. Springfield)" value={fuelForm.name} onChange={(e) => setFuelForm({ ...fuelForm, name: e.target.value })} aria-label="Where" />
              <input className="tp-input" type="date" value={fuelForm.date} onChange={(e) => setFuelForm({ ...fuelForm, date: e.target.value })} aria-label="Date" />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <Field label="$ / gallon" value={fuelForm.price} hint={preview?.price && !fuelForm.price ? preview.price.toFixed(3) : ''} onChange={(v) => setFuelForm({ ...fuelForm, price: v })} />
              <Field label="Gallons" value={fuelForm.gallons} hint={preview?.gallons && !fuelForm.gallons ? preview.gallons.toFixed(3) : ''} onChange={(v) => setFuelForm({ ...fuelForm, gallons: v })} />
              <Field label="Total $" value={fuelForm.total} hint={preview?.total && !fuelForm.total ? preview.total.toFixed(2) : ''} onChange={(v) => setFuelForm({ ...fuelForm, total: v })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Odometer (optional)" value={fuelForm.odometer} onChange={(v) => setFuelForm({ ...fuelForm, odometer: v })} />
              <PaidBy value={fuelForm.paidBy} people={people} onChange={(v) => setFuelForm({ ...fuelForm, paidBy: v })} />
            </div>
            <p className="text-[11px] text-ink-3">Any two of price, gallons and total are enough.</p>
            <div className="flex justify-end">
              <button type="button" className="tp-btn text-sm" disabled={busy || !preview?.total} onClick={saveFuel}><Check className="w-4 h-4" /> Save</button>
            </div>
          </div>
        )}

        {log.stops.length > 0 && (
          <div className="tp-card overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-[11px] text-ink-3 text-left">
                  <th className="px-3 py-2 font-medium">Stop</th>
                  <th className="px-2 py-2 font-medium text-right hidden sm:table-cell">$/gal</th>
                  <th className="px-2 py-2 font-medium text-right">Gallons</th>
                  <th className="px-2 py-2 font-medium text-right">Total</th>
                  <th className="px-2 py-2 font-medium text-right">Odometer</th>
                  <th className="px-2 py-2 font-medium text-right">Miles</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {log.stops.map((s) => {
                  const e = expenses.find((x) => x.id === s.id) as Expense
                  return (
                    <tr key={s.id} className="border-t border-line">
                      <td className="px-3 py-2">
                        <div className="text-ink">{s.name}</div>
                        <div className="text-[11px] text-ink-3">
                          {shortDate(s.date)}
                          <span className="sm:hidden">{s.price != null ? ` · $${s.price.toFixed(2)}/gal` : ''}</span>
                          {e.paidBy ? ` · ${e.paidBy}` : ''}
                        </div>
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums hidden sm:table-cell">{s.price != null ? s.price.toFixed(2) : '—'}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{s.gallons != null ? s.gallons.toFixed(2) : '—'}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{s.total.toFixed(2)}</td>
                      <td className={clsx('px-2 py-2 text-right tabular-nums', s.estimated && 'text-ink-3 italic')} title={s.estimated ? 'Estimated from the gallons' : undefined}>
                        {s.odometer != null ? `${s.estimated ? '≈' : ''}${miles(s.odometer)}` : '—'}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums text-ink-2">{byId.get(s.id)?.legMiles != null ? miles(byId.get(s.id)!.legMiles!) : '—'}</td>
                      <td className="px-2 py-2 whitespace-nowrap text-right">
                        <button type="button" className="text-ink/30 hover:text-ink/70 p-1" onClick={() => editFuel(e)} aria-label={`Edit ${s.name}`}><Edit2 className="w-3.5 h-3.5" /></button>
                        <button type="button" className="text-ink/30 hover:text-danger p-1" onClick={() => remove(e)} aria-label={`Delete ${s.name}`}><Trash2 className="w-3.5 h-3.5" /></button>
                      </td>
                    </tr>
                  )
                })}
                <tr className="border-t border-line font-semibold">
                  <td className="px-3 py-2">Total</td>
                  <td className="px-2 py-2 text-right tabular-nums hidden sm:table-cell">{log.pricePerGallon != null ? log.pricePerGallon.toFixed(2) : ''}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{log.gallons.toFixed(2)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{log.fuelCost.toFixed(2)}</td>
                  <td />
                  <td className="px-2 py-2 text-right tabular-nums">{log.miles != null ? miles(log.miles) : ''}</td>
                  <td />
                </tr>
              </tbody>
            </table>
          </div>
        )}
        {!log.stops.length && !fuelForm && <p className="text-sm text-ink-3">No fuel stops yet.</p>}
      </section>

      {/* other costs */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-medium text-ink-2 uppercase tracking-wide">Tolls, lodging and the rest</h3>
          <button type="button" className="tp-btn text-xs py-1.5" onClick={() => { setFuelForm(null); setEditing(null); setCostForm({ kind: 'tolls', name: '', date: defaultDate(trip), amount: '', paidBy: '' }) }}>
            <Plus className="w-3.5 h-3.5" /> Cost
          </button>
        </div>

        {costForm && (
          <div className="tp-card p-4 space-y-3 border border-emerald-500/20">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-accent">{editing ? 'Edit' : 'Add'} cost</span>
              <button type="button" onClick={() => { setCostForm(null); setEditing(null) }} className="text-ink/30 hover:text-ink/60" aria-label="Close"><X className="w-4 h-4" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <select className="tp-input" value={costForm.kind} onChange={(e) => setCostForm({ ...costForm, kind: e.target.value })} aria-label="Kind">
                {COST_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
              </select>
              <input className="tp-input" placeholder="What (e.g. Airbnb Pittsburgh)" value={costForm.name} onChange={(e) => setCostForm({ ...costForm, name: e.target.value })} aria-label="What" />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <Field label="Amount $" value={costForm.amount} onChange={(v) => setCostForm({ ...costForm, amount: v })} />
              <label className="text-[11px] text-ink-3 space-y-1">
                <span>Date</span>
                <input className="tp-input w-full" type="date" value={costForm.date} onChange={(e) => setCostForm({ ...costForm, date: e.target.value })} />
              </label>
              <PaidBy value={costForm.paidBy} people={people} onChange={(v) => setCostForm({ ...costForm, paidBy: v })} />
            </div>
            <div className="flex justify-end">
              <button type="button" className="tp-btn text-sm" disabled={busy || !num(costForm.amount) || !costForm.name.trim()} onClick={saveCost}><Check className="w-4 h-4" /> Save</button>
            </div>
          </div>
        )}

        {others.length > 0 && (
          <ul className="tp-card divide-y divide-line">
            {others.map((e) => (
              <li key={e.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="text-[11px] text-ink-3 w-16 shrink-0">{LOG_KIND_LABELS[logKind(e)]}</span>
                <span className="flex-1 min-w-0">
                  <span className="text-ink">{e.name}</span>
                  <span className="block text-[11px] text-ink-3">{shortDate(e.date)}{e.paidBy ? ` · ${e.paidBy}` : ''}</span>
                </span>
                <span className="tabular-nums text-ink">{e.amount.toFixed(2)}</span>
                <button type="button" className="text-ink/30 hover:text-ink/70 p-1" onClick={() => editCost(e)} aria-label={`Edit ${e.name}`}><Edit2 className="w-3.5 h-3.5" /></button>
                <button type="button" className="text-ink/30 hover:text-danger p-1" onClick={() => remove(e)} aria-label={`Delete ${e.name}`}><Trash2 className="w-3.5 h-3.5" /></button>
              </li>
            ))}
          </ul>
        )}
        {!others.length && !costForm && <p className="text-sm text-ink-3">No other costs yet.</p>}
      </section>

      {/* who paid */}
      {totals.people.length > 1 && (
        <section className="tp-card p-4 space-y-2">
          <h3 className="text-sm font-semibold text-ink flex items-center gap-2"><Users className="w-4 h-4 text-accent" /> Who paid</h3>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-[11px] text-ink-3 text-left">
                <th className="py-1 font-medium" />
                <th className="py-1 font-medium text-right">Paid</th>
                <th className="py-1 font-medium text-right">Of the total</th>
              </tr>
            </thead>
            <tbody>
              {totals.people.map((p) => (
                <tr key={p.name} className="border-t border-line">
                  <td className="py-1.5">{p.name}</td>
                  <td className="py-1.5 text-right tabular-nums">{money(p.paid)}</td>
                  <td className="py-1.5 text-right tabular-nums text-ink-3">{totals.total ? Math.round((100 * p.paid) / totals.total) : 0}%</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-[11px] text-ink-3">Costs without a name are yours ({YOU}).</p>
        </section>
      )}
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line py-2">
      <div className="text-[11px] text-ink-3">{label}</div>
      <div className="text-sm font-semibold text-ink tabular-nums">{value}</div>
    </div>
  )
}

function Field({ label, value, hint, onChange }: { label: string; value: string; hint?: string; onChange: (v: string) => void }) {
  return (
    <label className="text-[11px] text-ink-3 space-y-1">
      <span>{label}</span>
      <input className="tp-input w-full" type="number" inputMode="decimal" step="any" value={value} placeholder={hint || ''} onChange={(e) => onChange(e.target.value)} />
    </label>
  )
}

function PaidBy({ value, people, onChange }: { value: string; people: string[]; onChange: (v: string) => void }) {
  return (
    <label className="text-[11px] text-ink-3 space-y-1">
      <span>Paid by</span>
      <input className="tp-input w-full" list="trip-log-people" placeholder={YOU} value={value} onChange={(e) => onChange(e.target.value)} />
      <datalist id="trip-log-people">
        {people.map((p) => <option key={p} value={p} />)}
      </datalist>
    </label>
  )
}

