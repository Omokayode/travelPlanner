'use client'

// components/map/FlightLeg.tsx — a flight drawn the way flight trackers do: a curved great-circle
// path (solid to the plane, dashed after it), a plane at the middle pointing along the route, and
// dark airport chips ("DALLAS (DFW)") at both ends. `coords` must already be the arc (lib/domain/geo
// greatCircle); two points are turned into one here.
import { useMemo, type ReactNode } from 'react'
import { Marker, Polyline, Popup } from 'react-leaflet'
import L from 'leaflet'
import { bearing, greatCircle } from '@/lib/domain/geo'

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

function planeIcon(color: string, heading: number, faded: boolean) {
  // the SVG plane points up (north); rotate it to the heading
  return L.divIcon({
    className: '',
    iconSize: [26, 26],
    iconAnchor: [13, 13],
    html: `<div style="width:26px;height:26px;transform:rotate(${heading.toFixed(0)}deg);opacity:${faded ? 0.4 : 1};filter:drop-shadow(0 1px 2px rgb(0 0 0/.5))">
      <svg viewBox="0 0 24 24" width="26" height="26"><path fill="${color}" stroke="#fff" stroke-width="1" stroke-linejoin="round"
        d="M12 1.5c.9 0 1.5.9 1.5 2v5.6l8 4.6v2.1l-8-2.4v4.9l2.4 1.9v1.6L12 21l-3.9.8v-1.6l2.4-1.9v-4.9l-8 2.4v-2.1l8-4.6V3.5c0-1.1.6-2 1.5-2z"/></svg></div>`,
  })
}

function labelIcon(text: string, faded: boolean) {
  return L.divIcon({
    className: '',
    iconSize: [0, 0],
    // chip sits above the airport point, clear of a place pin drawn there
    html: `<div style="position:absolute;left:0;bottom:18px;transform:translateX(-50%);white-space:nowrap;padding:3px 7px;border-radius:5px;
      background:rgb(17 24 39/.92);color:#fff;font:600 11px/1.2 system-ui,sans-serif;letter-spacing:.02em;box-shadow:0 1px 4px rgb(0 0 0/.4);
      opacity:${faded ? 0.45 : 1};pointer-events:none">${esc(text)}</div>`,
  })
}

export interface FlightLegProps {
  coords: [number, number][]
  color: string
  from?: string
  to?: string
  faded?: boolean
  /** show the airport chips (off for faded days to keep the map readable) */
  labels?: boolean
  weight?: number
  children?: ReactNode // popup content
}

export default function FlightLeg({ coords, color, from, to, faded = false, labels = true, weight = 2.5, children }: FlightLegProps) {
  const arc = useMemo(() => {
    if (coords.length > 2) return coords
    const [a, b] = coords
    return greatCircle({ lat: a[0], lng: a[1] }, { lat: b[0], lng: b[1] }, 48)
  }, [coords])
  const mid = Math.floor(arc.length / 2)
  const flown = arc.slice(0, mid + 1)
  const ahead = arc.slice(mid)
  const p = arc[mid]
  const q = arc[Math.min(mid + 1, arc.length - 1)]
  const heading = bearing({ lat: p[0], lng: p[1] }, { lat: q[0], lng: q[1] })
  const opacity = faded ? 0.3 : 0.9
  const start = arc[0]
  const end = arc[arc.length - 1]

  return (
    <>
      <Polyline positions={flown} pathOptions={{ color, weight, opacity }}>{children && <Popup>{children}</Popup>}</Polyline>
      <Polyline positions={ahead} pathOptions={{ color, weight, opacity, dashArray: '8 6' }}>{children && <Popup>{children}</Popup>}</Polyline>
      <Marker position={p} icon={planeIcon(color, heading, faded)} interactive={false} zIndexOffset={faded ? -400 : 400} />
      {labels && from && <Marker position={start} icon={labelIcon(from, faded)} interactive={false} />}
      {labels && to && <Marker position={end} icon={labelIcon(to, faded)} interactive={false} />}
    </>
  )
}
