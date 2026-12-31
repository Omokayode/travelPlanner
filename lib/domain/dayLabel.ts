// lib/domain/dayLabel.ts — days are named by their date and where you were, not "Day 3":
// "Sat, Jun 8 · San Jose, Palo Alto". A day title, when set, replaces the cities.
import { format, parseISO } from 'date-fns'
import type { Day } from '@/lib/types'
import { cityLabel, cityName } from './cities'

/** The day's cities in order, once each (airports by their city: "Orlando (MCO)" → Orlando). */
export function dayCities(day: Pick<Day, 'places'>, max = 3): string[] {
  const out: string[] = []
  for (const p of day.places) {
    let name: string | null = null
    if (p.category === 'airport') name = p.location.city?.trim() || p.name.replace(/\s*\([A-Z]{3}\)\s*$/, '').trim()
    else {
      const label = cityLabel(p)
      name = label ? cityName(label) : null
    }
    if (name && !out.some((x) => x.toLowerCase() === name!.toLowerCase())) out.push(name)
  }
  return out.slice(0, max)
}

/** "Sat, Jun 8" */
export const dayDate = (date: string) => format(parseISO(date), 'EEE, MMM d')

/** Where the day was: its title, else its cities, else its first place, else ''. */
export function dayWhere(day: Pick<Day, 'places' | 'title'>): string {
  return day.title?.trim() || dayCities(day).join(', ') || day.places[0]?.name || ''
}

/** "Sat, Jun 8 · San Jose, Palo Alto" */
export function dayHeading(day: Pick<Day, 'date' | 'places' | 'title'>): string {
  const where = dayWhere(day)
  return where ? `${dayDate(day.date)} · ${where}` : dayDate(day.date)
}
