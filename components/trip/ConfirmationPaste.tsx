'use client'

// components/trip/ConfirmationPaste.tsx — "Paste a confirmation": paste a hotel / Airbnb, flight or
// car-rental email; the app reads it (rules, else your own AI server), shows what it found to check
// and correct, and saves only that to the trip. The email itself isn't kept.
import { useState } from 'react'
import { ClipboardPaste, Loader2, Check } from 'lucide-react'
import Dialog from '@/components/ui/Dialog'
import { api, reportError, streamApi, toast } from '@/lib/client'

interface Lodging {
  name: string
  checkIn: string
  checkOut: string
  checkInTime?: string
  checkOutTime?: string
  address?: string
  phone?: string
  bookingRef?: string
  nightly?: number
  nights?: number
  taxes?: number
  total?: number
}
interface Flight {
  carrier?: string
  flightNumber?: string
  from?: string
  to?: string
  departure?: string
  arrival?: string
}
interface Car {
  company?: string
  pickup?: string
  pickupTime?: string
  dropoff?: string
  dropoffTime?: string
  location?: string
  bookingRef?: string
  total?: number
}
interface Parsed {
  kind: 'lodging' | 'flight' | 'car' | 'unknown'
  lodging?: Lodging
  flights?: Flight[]
  flightBookingRef?: string
  flightTotal?: number
  car?: Car
  source: 'rules' | 'ai'
}

const KIND: Record<Parsed['kind'], string> = { lodging: 'Stay', flight: 'Flights', car: 'Car rental', unknown: 'Not a booking' }
const numOrUndef = (v: string) => (v.trim() === '' || !Number.isFinite(Number(v)) ? undefined : Number(v))

function Field({ label, value, onChange, type = 'text', id }: { label: string; value?: string | number; onChange: (v: string) => void; type?: string; id: string }) {
  return (
    <div className="min-w-0">
      <label className="tp-label" htmlFor={id}>{label}</label>
      <input id={id} type={type} className="tp-input w-full min-w-0" value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}

export default function ConfirmationPaste({ tripId, onSaved }: { tripId: string; onSaved: () => void }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState<'' | 'read' | 'save'>('')
  const [progress, setProgress] = useState('')
  const [parsed, setParsed] = useState<Parsed | null>(null)

  const close = () => {
    if (busy) return
    setOpen(false)
    setParsed(null)
    setText('')
  }

  async function read() {
    setBusy('read')
    setParsed(null)
    try {
      setParsed(await streamApi<Parsed>(`/api/trips/${tripId}/confirmation/read`, { text }, 'result', setProgress))
    } catch (e) {
      reportError(e, 'Could not read the confirmation')
    } finally {
      setBusy('')
      setProgress('')
    }
  }

  async function save() {
    if (!parsed || parsed.kind === 'unknown') return
    setBusy('save')
    try {
      const { source: _s, ...body } = parsed
      const r = await api<{ lodging?: string; replaced?: boolean; flights?: string[]; notFound?: string[]; expense?: string }>(`/api/trips/${tripId}/confirmation`, 'POST', body)
      toast.info(
        r.lodging
          ? `${r.replaced ? 'Updated' : 'Added'} the stay at ${r.lodging}`
          : r.flights
            ? `Flight details added: ${r.flights.join(', ')}${r.notFound?.length ? ` (not in this trip: ${r.notFound.join(', ')})` : ''}`
            : `Added ${r.expense} to expenses`,
      )
      setOpen(false)
      setParsed(null)
      setText('')
      onSaved()
    } catch (e) {
      reportError(e, 'Could not save it')
    } finally {
      setBusy('')
    }
  }

  const setL = (k: keyof Lodging, v: string) =>
    setParsed((p) => (p && p.lodging ? { ...p, lodging: { ...p.lodging, [k]: ['nightly', 'nights', 'taxes', 'total'].includes(k) ? numOrUndef(v) : v } } : p))
  const setF = (i: number, k: keyof Flight, v: string) =>
    setParsed((p) => (p && p.flights ? { ...p, flights: p.flights.map((f, j) => (j === i ? { ...f, [k]: k === 'from' || k === 'to' ? v.toUpperCase() : v } : f)) } : p))
  const setC = (k: keyof Car, v: string) => setParsed((p) => (p && p.car ? { ...p, car: { ...p.car, [k]: k === 'total' ? numOrUndef(v) : v } } : p))

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label="Paste a confirmation" title="Paste a confirmation email"
        className="p-2 rounded-lg text-ink-3 hover:text-accent hover:bg-accent/10">
        <ClipboardPaste className="w-4 h-4" />
      </button>
      <Dialog open={open} onClose={close} title="Paste a confirmation" size="lg" icon={<ClipboardPaste className="w-5 h-5 text-accent" />}>
        <div className="space-y-4">
          {!parsed && (
            <>
              <p className="text-sm text-ink-3">
                Paste a hotel, Airbnb, flight or car-rental confirmation email. You’ll see what was found before anything is saved; the email itself isn’t kept,
                and card numbers are cut out.
              </p>
              <textarea aria-label="Confirmation email" className="tp-input w-full h-48 text-sm font-mono" value={text} onChange={(e) => setText(e.target.value)}
                placeholder="Paste the whole email here…" />
              <div className="flex justify-end">
                <button type="button" className="tp-btn-primary" disabled={text.trim().length < 20 || busy !== ''} onClick={read}>
                  {busy === 'read' ? <Loader2 className="w-4 h-4 animate-spin" /> : <ClipboardPaste className="w-4 h-4" />} Read it
                </button>
              </div>
              {busy === 'read' && <p className="text-sm text-ink-3">{progress || 'Reading…'}</p>}
            </>
          )}

          {parsed && (
            <div className="space-y-3">
              <p className="text-xs text-ink-4">
                {KIND[parsed.kind]} · read by {parsed.source === 'rules' ? 'the built-in rules' : 'your AI server'} — check and correct before saving.
              </p>
              {parsed.kind === 'unknown' && <p className="text-sm text-ink-3">This doesn’t look like a hotel, flight or car-rental confirmation.</p>}

              {parsed.kind === 'lodging' && parsed.lodging && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="col-span-2"><Field id="cf-name" label="Place" value={parsed.lodging.name} onChange={(v) => setL('name', v)} /></div>
                  <Field id="cf-in" label="Check-in" type="date" value={parsed.lodging.checkIn} onChange={(v) => setL('checkIn', v)} />
                  <Field id="cf-out" label="Check-out" type="date" value={parsed.lodging.checkOut} onChange={(v) => setL('checkOut', v)} />
                  <Field id="cf-intime" label="Check-in time" value={parsed.lodging.checkInTime} onChange={(v) => setL('checkInTime', v)} />
                  <Field id="cf-outtime" label="Check-out time" value={parsed.lodging.checkOutTime} onChange={(v) => setL('checkOutTime', v)} />
                  <div className="col-span-2"><Field id="cf-addr" label="Address" value={parsed.lodging.address} onChange={(v) => setL('address', v)} /></div>
                  <Field id="cf-ref" label="Confirmation" value={parsed.lodging.bookingRef} onChange={(v) => setL('bookingRef', v)} />
                  <Field id="cf-phone" label="Phone" value={parsed.lodging.phone} onChange={(v) => setL('phone', v)} />
                  <Field id="cf-total" label="Total ($)" type="number" value={parsed.lodging.total} onChange={(v) => setL('total', v)} />
                  {parsed.lodging.nightly != null && (
                    <p className="text-xs text-ink-4 self-end pb-2">
                      ${parsed.lodging.nightly.toFixed(2)} × {parsed.lodging.nights} nights{parsed.lodging.taxes != null ? ` + $${parsed.lodging.taxes.toFixed(2)} taxes` : ''}
                    </p>
                  )}
                </div>
              )}

              {parsed.kind === 'flight' && (
                <div className="space-y-3">
                  {(parsed.flights ?? []).map((f, i) => (
                    <div key={i} className="tp-card p-3 grid grid-cols-2 sm:grid-cols-3 gap-2">
                      <Field id={`cf-car-${i}`} label="Airline" value={f.carrier} onChange={(v) => setF(i, 'carrier', v)} />
                      <Field id={`cf-num-${i}`} label="Flight" value={f.flightNumber} onChange={(v) => setF(i, 'flightNumber', v)} />
                      <div className="grid grid-cols-2 gap-2 col-span-2 sm:col-span-1">
                        <Field id={`cf-from-${i}`} label="From" value={f.from} onChange={(v) => setF(i, 'from', v)} />
                        <Field id={`cf-to-${i}`} label="To" value={f.to} onChange={(v) => setF(i, 'to', v)} />
                      </div>
                      <Field id={`cf-dep-${i}`} label="Departs" type="datetime-local" value={f.departure} onChange={(v) => setF(i, 'departure', v)} />
                      <Field id={`cf-arr-${i}`} label="Arrives" type="datetime-local" value={f.arrival} onChange={(v) => setF(i, 'arrival', v)} />
                    </div>
                  ))}
                  <div className="grid grid-cols-2 gap-3">
                    <Field id="cf-fref" label="Confirmation" value={parsed.flightBookingRef} onChange={(v) => setParsed((p) => p && { ...p, flightBookingRef: v })} />
                    <Field id="cf-ftotal" label="Total paid ($)" type="number" value={parsed.flightTotal}
                      onChange={(v) => setParsed((p) => p && { ...p, flightTotal: numOrUndef(v) })} />
                  </div>
                  <p className="text-xs text-ink-4">Each flight goes onto the trip’s flight on that date; the total is split between them.</p>
                </div>
              )}

              {parsed.kind === 'car' && parsed.car && (
                <div className="grid grid-cols-2 gap-3">
                  <Field id="cf-co" label="Company" value={parsed.car.company} onChange={(v) => setC('company', v)} />
                  <Field id="cf-cref" label="Confirmation" value={parsed.car.bookingRef} onChange={(v) => setC('bookingRef', v)} />
                  <Field id="cf-pu" label="Pick-up" type="date" value={parsed.car.pickup} onChange={(v) => setC('pickup', v)} />
                  <Field id="cf-do" label="Return" type="date" value={parsed.car.dropoff} onChange={(v) => setC('dropoff', v)} />
                  <div className="col-span-2"><Field id="cf-loc" label="Where" value={parsed.car.location} onChange={(v) => setC('location', v)} /></div>
                  <Field id="cf-ctotal" label="Total ($)" type="number" value={parsed.car.total} onChange={(v) => setC('total', v)} />
                </div>
              )}

              <div className="flex justify-between gap-2">
                <button type="button" className="tp-btn-ghost" onClick={() => setParsed(null)} disabled={busy !== ''}>Back</button>
                <button type="button" className="tp-btn-primary" onClick={save} disabled={parsed.kind === 'unknown' || busy !== ''}>
                  {busy === 'save' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Save to trip
                </button>
              </div>
            </div>
          )}
        </div>
      </Dialog>
    </>
  )
}
