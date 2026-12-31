// lib/domain/gridIndex.ts — points bucketed into 1° cells, so "what's within N miles" looks at a few
// cells instead of every city/airport/park in the world.
import type { Coordinates } from '@/lib/types'

const CELL = 1 // degrees

export class GridIndex<T extends { lat: number; lng: number }> {
  private cells = new Map<string, T[]>()

  constructor(items: readonly T[]) {
    for (const it of items) {
      const k = this.key(Math.floor(it.lat / CELL), Math.floor(it.lng / CELL))
      const list = this.cells.get(k)
      if (list) list.push(it)
      else this.cells.set(k, [it])
    }
  }

  private key(r: number, c: number) {
    return `${r}:${c}`
  }

  /** Candidates within roughly `miles` of `at` (a superset: check the real distance yourself). */
  near(at: Coordinates, miles: number): T[] {
    const dLat = miles / 69 + 0.01
    const cos = Math.max(0.05, Math.cos((at.lat * Math.PI) / 180))
    const dLng = Math.min(180, miles / (69 * cos) + 0.01)
    const r0 = Math.floor((at.lat - dLat) / CELL)
    const r1 = Math.floor((at.lat + dLat) / CELL)
    const out: T[] = []
    const spanCells = Math.ceil((2 * dLng) / CELL) + 1
    const c0 = Math.floor((at.lng - dLng) / CELL)
    for (let r = r0; r <= r1; r++) {
      for (let i = 0; i < Math.min(spanCells, 360 / CELL); i++) {
        let c = c0 + i
        // wrap around the date line
        const half = 180 / CELL
        if (c >= half) c -= 2 * half
        if (c < -half) c += 2 * half
        const list = this.cells.get(this.key(r, c))
        if (list) for (const it of list) out.push(it)
      }
    }
    return out
  }
}
