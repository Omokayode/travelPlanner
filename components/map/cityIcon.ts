// components/map/cityIcon.ts — the map look shared by Where I've been and the trip map: a city is a dot
// with a dark name chip (optionally a count after it); a sight, park or stop is a small round badge
// with its icon. Leaflet divIcons (browser only).
import L from 'leaflet'

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

export interface CityIconOpts {
  name: string
  /** shown after the name in green ("· 3") */
  count?: number
  /** show the name chip (else only the dot) */
  labelled?: boolean
  /** dot size in px (9–16) */
  size?: number
  color?: string
  active?: boolean
  faded?: boolean
}

export function cityIcon({ name, count, labelled = true, size = 12, color = '#10b981', active = false, faded = false }: CityIconOpts) {
  const s = active ? size + 4 : size
  const chip = labelled
    ? `<div style="position:absolute;left:${s / 2 + 4}px;top:50%;transform:translateY(-50%);white-space:nowrap;padding:2px 6px;border-radius:5px;
        background:rgb(17 24 39/.88);color:#fff;font:600 ${active ? 12 : 11}px/1.2 system-ui,sans-serif;box-shadow:0 1px 3px rgb(0 0 0/.35)">${esc(name)}${
          count != null ? ` <span style="color:#6ee7b7;font-weight:700">· ${count}</span>` : ''
        }</div>`
    : ''
  return L.divIcon({
    className: '',
    iconSize: [s, s],
    iconAnchor: [s / 2, s / 2],
    html: `<div style="position:relative;width:${s}px;height:${s}px;border-radius:9999px;background:${color};border:2px solid #fff;
      box-shadow:0 1px 4px rgb(0 0 0/.45);opacity:${faded ? 0.4 : 1};${active ? `outline:4px solid ${color}55;` : ''}">${chip}</div>`,
  })
}

/** A small round badge with an emoji (sight, park, food…). */
export function badgeIcon(emoji: string, { color = '#fff', active = false, faded = false }: { color?: string; active?: boolean; faded?: boolean } = {}) {
  const s = active ? 28 : 22
  return L.divIcon({
    className: '',
    iconSize: [s, s],
    iconAnchor: [s / 2, s / 2],
    html: `<div style="width:${s}px;height:${s}px;border-radius:9999px;background:#fff;display:flex;align-items:center;justify-content:center;
      font-size:${active ? 15 : 12}px;border:2px solid ${color};box-shadow:0 1px 4px rgb(0 0 0/.4);opacity:${faded ? 0.4 : 1}">${emoji}</div>`,
  })
}
