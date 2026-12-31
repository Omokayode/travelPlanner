// components/WorldMap.tsx — all trips on one map (loaded client-side only; see app/map/page.tsx).
// Cities: a dot + a name chip with the number of visits (labels for every city from zoom 5, only the
// most visited below that). Flights: great-circle arcs with a plane and airport chips (FlightLeg).
// Stops and lodgings: clustered.
'use client'

import { useEffect, useMemo, useState } from 'react'
import { MapContainer, Polyline, Popup, ZoomControl, useMap, useMapEvents } from 'react-leaflet'
import MapTiles from '@/components/map/MapTiles'
import FlightLeg from '@/components/map/FlightLeg'
import { badgeIcon, cityIcon, esc } from '@/components/map/cityIcon'
import { format, parseISO } from 'date-fns'
import L from 'leaflet'
import 'leaflet.markercluster'
import 'leaflet.markercluster/dist/MarkerCluster.css'
import { PLACE_ICONS, type PlaceCategory, type TransportMode } from '@/lib/types'

export interface MapTrip {
  id: string
  name: string
  color: string
  startDate: string
  endDate: string
  legs: { id: string; dayId: string; dayNumber: number; date: string; mode: TransportMode; label: string; coords: [number, number][]; from?: string; to?: string }[]
  stops: { id: string; dayId: string; name: string; type: string; lat: number; lng: number }[]
  lodgings: { id: string; name: string; city: string | null; lat: number; lng: number; checkIn: string }[]
}
export interface MapPlace {
  name: string
  state?: string
  country?: string
  lat: number
  lng: number
  /** separate stays (consecutive days in a trip count once) */
  visits: number
  /** days spent there */
  days: number
  trips: { id: string; name: string }[]
  /** a place you've lived */
  home?: boolean
  /** only from your photo library (no trip) */
  source?: 'photos'
  first?: string
  last?: string
}
export interface MapSight {
  name: string
  category: string
  lat: number
  lng: number
  trips: { id: string; name: string }[]
}
export interface MapPark {
  code: string
  name: string
  kind: 'park' | 'monument'
  lat: number
  lng: number
  trips: { id: string; name: string }[]
  source?: 'photos'
  first?: string
}
export interface Layers {
  places: boolean
  stops: boolean
  lodgings: boolean
  parks: boolean
  sights: boolean
  /** route lines and flight arcs */
  routes: boolean
}

const fmtDate = (d: string) => format(parseISO(d), 'EEE, MMM d, yyyy')


const PIN = 'display:flex;align-items:center;justify-content:center;border-radius:9999px;font-size:13px;'

/** Below this zoom only the TOP_LABELS most visited cities show their name. */
const LABEL_ZOOM = 5
const TOP_LABELS = 8

/** Every city you've been to, with its name and visits; popups list days and trips. */
function CityLayer({ places, show }: { places: MapPlace[]; show: boolean }) {
  const map = useMap()
  useEffect(() => {
    if (!show) return
    const top = new Set([...places].sort((a, b) => b.visits - a.visits || b.days - a.days).slice(0, TOP_LABELS))
    const group = L.layerGroup()
    const markers = places.map((p) => {
      const m = L.marker([p.lat, p.lng], { icon: cityIcon({ name: p.name, count: p.visits || undefined, size: Math.min(16, 9 + p.visits), labelled: top.has(p) || map.getZoom() >= LABEL_ZOOM }), title: p.name, riseOnHover: true })
      m.bindPopup(
        `<div style="min-width:160px"><strong>${esc(p.name)}</strong>${p.state ? `, ${esc(p.state)}` : ''}<br>` +
          (p.home ? '<span>🏠 lived here</span><br>' : '') +
          (p.source === 'photos'
            ? `<span style="opacity:.7">📷 from your photos · ${p.days} day${p.days === 1 ? '' : 's'}</span><br>`
            : p.visits
              ? `<span style="opacity:.7">${p.visits} visit${p.visits === 1 ? '' : 's'} · ${p.days} day${p.days === 1 ? '' : 's'}</span><br>`
              : '') +
          p.trips.map((t) => `<a href="/trips/${encodeURIComponent(t.id)}" style="color:#10b981">${esc(t.name)}</a>`).join('<br>') +
          '</div>',
      )
      group.addLayer(m)
      return { m, p }
    })
    let labelledAll = map.getZoom() >= LABEL_ZOOM
    const onZoom = () => {
      const all = map.getZoom() >= LABEL_ZOOM
      if (all === labelledAll) return
      labelledAll = all
      for (const { m, p } of markers) m.setIcon(cityIcon({ name: p.name, count: p.visits || undefined, size: Math.min(16, 9 + p.visits), labelled: all || top.has(p) }))
    }
    map.on('zoomend', onZoom)
    map.addLayer(group)
    return () => {
      map.off('zoomend', onZoom)
      map.removeLayer(group)
    }
  }, [map, places, show])
  return null
}

/** Markers for stops/lodgings in one clustered layer, rebuilt when the data changes. */
function ClusterLayer({ trips, layers }: { trips: MapTrip[]; layers: Layers }) {
  const map = useMap()
  useEffect(() => {
    const group = L.markerClusterGroup({
      showCoverageOnHover: false,
      maxClusterRadius: 45,
      iconCreateFunction: (c) =>
        L.divIcon({
          html: `<div style="${PIN}width:36px;height:36px;background:rgb(16 185 129 / .9);color:#fff;font-weight:600;border:3px solid rgb(16 185 129 / .35);background-clip:padding-box">${c.getChildCount()}</div>`,
          className: '',
          iconSize: [36, 36],
        }),
    })
    for (const t of trips) {
      if (layers.stops) {
        for (const s of t.stops) {
          const m = L.marker([s.lat, s.lng], {
            icon: L.divIcon({
              html: `<div style="${PIN}width:26px;height:26px;background:rgb(var(--card));border:2px solid ${t.color}">${PLACE_ICONS[s.type as PlaceCategory] || '📍'}</div>`,
              className: '',
              iconSize: [26, 26],
              iconAnchor: [13, 13],
            }),
            title: s.name,
          })
          m.bindPopup(`<strong>${esc(s.name)}</strong><br><a href="/trips/${encodeURIComponent(t.id)}/day/${encodeURIComponent(s.dayId)}" style="color:#10b981">${esc(t.name)}</a>`)
          group.addLayer(m)
        }
      }
      if (layers.lodgings) {
        for (const l of t.lodgings) {
          const m = L.marker([l.lat, l.lng], {
            icon: L.divIcon({
              html: `<div style="${PIN}width:26px;height:26px;background:rgb(var(--card));border:2px solid #3b82f6">🏨</div>`,
              className: '',
              iconSize: [26, 26],
              iconAnchor: [13, 13],
            }),
            title: l.name,
          })
          m.bindPopup(`<strong>${esc(l.name)}</strong>${l.city ? `<br>${esc(l.city)}` : ''}<br><a href="/trips/${encodeURIComponent(t.id)}" style="color:#10b981">${esc(t.name)}</a>`)
          group.addLayer(m)
        }
      }
    }
    map.addLayer(group)
    return () => {
      map.removeLayer(group)
    }
  }, [map, trips, layers])
  return null
}

/** Flights: arcs and planes always; airport chips only when zoomed in (all trips at once would pile up). */
function Flights({ trips }: { trips: MapTrip[] }) {
  const [zoom, setZoom] = useState(4)
  const map = useMapEvents({ zoomend: () => setZoom(map.getZoom()) })
  useEffect(() => setZoom(map.getZoom()), [map])
  return (
    <>
      {trips.flatMap((t) =>
        t.legs
          .filter((l) => l.mode === 'flight')
          .map((l) => (
            <FlightLeg key={l.id} coords={l.coords} color={t.color} from={l.from} to={l.to} weight={2.5} labels={zoom >= LABEL_ZOOM}>
              <strong>{t.name}</strong>
              <br />
              <a href={`/trips/${t.id}/day/${l.dayId}`} style={{ color: '#10b981' }}>
                {fmtDate(l.date)}: {l.label}
              </a>
            </FlightLeg>
          )),
      )}
    </>
  )
}

function FitAll({ bounds }: { bounds: L.LatLngBounds | null }) {
  const map = useMap()
  useEffect(() => {
    if (bounds?.isValid()) map.fitBounds(bounds, { padding: [30, 30], maxZoom: 9 })
  }, [map, bounds])
  return null
}

/** Fly to a chosen area (a state picked in the side panel). */
function FlyTo({ focus }: { focus: [number, number][] | null }) {
  const map = useMap()
  useEffect(() => {
    if (!focus?.length) return
    if (focus.length === 1) map.flyTo(focus[0], 9, { duration: 0.6 })
    else map.flyToBounds(L.latLngBounds(focus), { padding: [40, 40], maxZoom: 9, duration: 0.6 })
  }, [map, focus])
  return null
}

const tripLinks = (trips: { id: string; name: string }[]) =>
  trips.map((t) => `<a href="/trips/${encodeURIComponent(t.id)}" style="color:#10b981">${esc(t.name)}</a>`).join('<br>')

/** National Park Service sites (🌲 National Parks, 🏛️ monuments & sites) and sights you've been to. */
function BadgeLayer({ parks, sights, layers }: { parks: MapPark[]; sights: MapSight[]; layers: Layers }) {
  const map = useMap()
  useEffect(() => {
    const group = L.layerGroup()
    if (layers.parks)
      for (const p of parks) {
        const m = L.marker([p.lat, p.lng], { icon: badgeIcon(p.kind === 'park' ? '🌲' : '🏛️', { color: p.kind === 'park' ? '#15803d' : '#a16207' }), title: p.name, zIndexOffset: 200 })
        m.bindPopup(`<strong>${esc(p.name)}</strong><br><span style="opacity:.7">${p.kind === 'park' ? 'National Park' : 'National Park Service site'}${p.source === 'photos' ? ' · 📷 from your photos' : ''}</span><br>${tripLinks(p.trips)}`)
        group.addLayer(m)
      }
    if (layers.sights)
      for (const s of sights) {
        const m = L.marker([s.lat, s.lng], { icon: badgeIcon(PLACE_ICONS[s.category as PlaceCategory] || '📍', { color: '#10b981' }), title: s.name })
        m.bindPopup(`<strong>${esc(s.name)}</strong><br>${tripLinks(s.trips)}`)
        group.addLayer(m)
      }
    map.addLayer(group)
    return () => {
      map.removeLayer(group)
    }
  }, [map, parks, sights, layers])
  return null
}

export default function WorldMap({
  trips,
  places,
  layers,
  parks = [],
  sights = [],
  focus = null,
}: {
  trips: MapTrip[]
  places: MapPlace[]
  layers: Layers
  parks?: MapPark[]
  sights?: MapSight[]
  focus?: [number, number][] | null
}) {
  // fit to the routes and the places shown (a country filter can leave places with no route)
  const bounds = useMemo(() => {
    const pts: [number, number][] = [
      ...trips.flatMap((t) => t.legs.flatMap((l) => [l.coords[0], l.coords[l.coords.length - 1]])),
      ...places.map((p) => [p.lat, p.lng] as [number, number]),
      ...parks.map((p) => [p.lat, p.lng] as [number, number]),
    ]
    return pts.length ? L.latLngBounds(pts) : null
  }, [trips, places, parks])

  return (
    <MapContainer center={[39.5, -95]} zoom={4} zoomControl={false} worldCopyJump style={{ height: '100%', width: '100%', borderRadius: 0 }}>
      <MapTiles />
      <ZoomControl position="bottomright" />
      <FitAll bounds={bounds} />
      {layers.routes !== false && trips.flatMap((t) =>
        t.legs.filter((l) => l.mode !== 'flight').map((l) => (
          <Polyline
            key={l.id}
            positions={l.coords}
            pathOptions={{ color: t.color, weight: 3, opacity: 0.85 }}
          >
            <Popup>
              <strong>{t.name}</strong>
              <br />
              <a href={`/trips/${t.id}/day/${l.dayId}`} style={{ color: '#10b981' }}>
                {fmtDate(l.date)}: {l.label}
              </a>
            </Popup>
          </Polyline>
        )),
      )}
      {layers.routes !== false && <Flights trips={trips} />}
      <CityLayer places={places} show={layers.places} />
      <BadgeLayer parks={parks} sights={sights} layers={layers} />
      <FlyTo focus={focus} />
      <ClusterLayer trips={trips} layers={layers} />
    </MapContainer>
  )
}
