// components/itinerary/PlacesMap.tsx — a trip's places on a map, in the same look as Where I've been:
// cities and airports are dots with name chips, sights/food/stops small badges with their icon; routes
// in the day's colour (flights as arcs). The day in focus is fitted to the view, the others faded and
// unlabelled. Load through ./PlacesMapLazy (Leaflet needs the browser).
'use client'

import { useEffect, useMemo } from 'react'
import { MapContainer, Marker, Polyline, Tooltip, ZoomControl, useMap } from 'react-leaflet'
import MapTiles from '@/components/map/MapTiles'
import FlightLeg from '@/components/map/FlightLeg'
import { airportLabel } from '@/lib/domain/geo'
import L from 'leaflet'
import { format, parseISO } from 'date-fns'
import { cityIcon, badgeIcon } from '@/components/map/cityIcon'
import { PLACE_ICONS, type Lodging, type Place } from '@/lib/types'

export interface MapDay {
  dayNumber: number
  /** YYYY-MM-DD */
  date?: string
  color: string
  places: Place[]
}

export interface PlacesMapProps {
  days: MapDay[]
  lodgings?: Lodging[]
  /** day to fit and highlight; null = whole trip */
  focusDay?: number | null
  /** several days to fit and highlight (a summary row); wins over focusDay */
  focusDays?: number[] | null
  /** place to emphasise (hovered / selected card) */
  activePlaceId?: string | null
  onPlaceClick?: (placeId: string, dayNumber: number) => void
  className?: string
}

const CITY_LIKE = new Set(['city', 'airport', 'station'])

/** Short map name: "San Jose" for a city, "Orlando (MCO)" for an airport. */
const mapName = (p: Place) => (p.category === 'city' ? p.location.city?.trim() || p.name.split(',')[0].trim() : p.name)

const fmtDate = (d?: string) => (d ? format(parseISO(d), 'EEE, MMM d') : '')

const LODGING_ICON = L.divIcon({
  className: '',
  iconSize: [24, 24],
  iconAnchor: [12, 12],
  html: '<div style="width:24px;height:24px;border-radius:7px;background:#fff;display:flex;align-items:center;justify-content:center;font-size:13px;box-shadow:0 1px 4px rgb(0 0 0/.4)">🏨</div>',
})

function Fit({ days, focus }: { days: MapDay[]; focus: Set<number> | null }) {
  const map = useMap()
  const key = `${focus ? Array.from(focus).join(',') : 'all'}|${days.map((d) => d.places.map((p) => p.id).join()).join('|')}`
  useEffect(() => {
    const size = map.getSize()
    if (!size.x || !size.y) return // hidden (display:none) — nothing to fit into
    const pick = !focus ? days : days.filter((d) => focus.has(d.dayNumber))
    const pts = pick.flatMap((d) => d.places.map((p) => [p.location.coords.lat, p.location.coords.lng] as [number, number]))
    if (pts.length === 1) map.flyTo(pts[0], Math.max(map.getZoom(), 12), { duration: 0.6 })
    else if (pts.length > 1) map.flyToBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 14, duration: 0.6 })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refit only when the day or its places change
  }, [map, key])
  return null
}

/** Keeps Leaflet's size right when its container changes (sidebar, phone sheet). */
function Resize() {
  const map = useMap()
  useEffect(() => {
    const el = map.getContainer()
    const ro = new ResizeObserver(() => map.invalidateSize())
    ro.observe(el)
    return () => ro.disconnect()
  }, [map])
  return null
}

export default function PlacesMap({ days, lodgings = [], focusDay = null, focusDays = null, activePlaceId, onPlaceClick, className }: PlacesMapProps) {
  const focusKey = focusDays ? focusDays.join(',') : focusDay ?? ''
  // the days in focus (null = the whole trip)
  const focus = useMemo(() => (focusDays?.length ? new Set(focusDays) : focusDay != null ? new Set([focusDay]) : null), [focusKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const inFocus = (n: number) => !focus || focus.has(n)
  const start = useMemo(() => {
    const p = days.flatMap((d) => d.places)[0]
    return p ? ([p.location.coords.lat, p.location.coords.lng] as [number, number]) : ([39.5, -98.35] as [number, number])
  }, [days])

  // one marker per place on the map: the same city on several days (start and end at home, a base you
  // return to) shows once — on the day in focus when it's one of them
  const markers = useMemo(() => {
    const seen = new Map<string, { p: Place; d: MapDay; key: string }>()
    for (const d of days)
      d.places.forEach((p) => {
        const k = `${p.name.toLowerCase()}|${p.location.coords.lat.toFixed(3)}|${p.location.coords.lng.toFixed(3)}`
        const have = seen.get(k)
        if (!have || (focus && focus.has(d.dayNumber) && !focus.has(have.d.dayNumber))) seen.set(k, { p, d, key: `${k}|${p.id}` })
      })
    return Array.from(seen.values())
  }, [days, focus])

  return (
    <MapContainer center={start} zoom={days.some((d) => d.places.length) ? 6 : 4} zoomControl={false} className={className}
      style={{ height: '100%', width: '100%' }}>
      <MapTiles />
      <ZoomControl position="bottomright" />
      <Fit days={days} focus={focus} />
      <Resize />

      {days.flatMap((d, di) => {
        const faded = !inFocus(d.dayNumber)
        // an overnight leg (travel on the day's first place) starts where the day before ended
        const before = days.slice(0, di).reverse().find((x) => x.places.length)?.places.slice(-1)[0]
        return d.places.map((p, i) => {
          const prev = i > 0 ? d.places[i - 1] : before
          if (!prev || !p.travel) return null
          if (p.travel.mode === 'flight') {
            const a = prev.location.coords
            const b = p.location.coords
            return (
              <FlightLeg
                key={`line-${p.id}`}
                coords={[[a.lat, a.lng], [b.lat, b.lng]]}
                color={d.color}
                from={airportLabel(prev.name, prev.location.city)}
                to={airportLabel(p.name, p.location.city)}
                faded={faded}
                labels={false}
                weight={faded ? 2 : 3}
              />
            )
          }
          const coords =
            p.travel.routeCoords && p.travel.routeCoords.length > 1
              ? p.travel.routeCoords
              : ([
                  [prev.location.coords.lat, prev.location.coords.lng],
                  [p.location.coords.lat, p.location.coords.lng],
                ] as [number, number][])
          const straight = !(p.travel.routeCoords && p.travel.routeCoords.length > 1)
          return (
            <Polyline
              key={`line-${p.id}`}
              positions={coords}
              pathOptions={{
                color: d.color,
                weight: faded ? 3 : 4,
                opacity: faded ? 0.3 : 0.85,
                dashArray: straight ? '7 7' : undefined,
              }}
            />
          )
        })
      })}

      {lodgings.map((l) => (
        <Marker key={`stay-${l.id}`} position={[l.location.coords.lat, l.location.coords.lng]} icon={LODGING_ICON}>
          <Tooltip direction="top" offset={[0, -10]}>{l.name}</Tooltip>
        </Marker>
      ))}

      {markers.map(({ p, d, key }) => {
        const faded = !inFocus(d.dayNumber)
        const active = p.id === activePlaceId
        const icon = CITY_LIKE.has(p.category)
          ? cityIcon({ name: mapName(p), color: d.color, active, faded, labelled: !faded || active })
          : badgeIcon(PLACE_ICONS[p.category] || '📍', { color: d.color, active, faded })
        return (
          <Marker
            key={key}
            position={[p.location.coords.lat, p.location.coords.lng]}
            icon={icon}
            zIndexOffset={active ? 1000 : faded ? -500 : CITY_LIKE.has(p.category) ? 100 : 0}
            eventHandlers={{ click: () => onPlaceClick?.(p.id, d.dayNumber) }}
            title={p.name}
          >
            {!CITY_LIKE.has(p.category) && (
              <Tooltip direction="top" offset={[0, -12]}>
                <strong>{p.name}</strong>
                {d.date && (
                  <>
                    <br />
                    {fmtDate(d.date)}
                  </>
                )}
              </Tooltip>
            )}
          </Marker>
        )
      })}
    </MapContainer>
  )
}
