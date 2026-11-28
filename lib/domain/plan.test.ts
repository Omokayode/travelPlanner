import { describe, expect, it } from 'vitest'
import { dateFromWords, hintsFromText, layoutDays, orderByDistance, pickForDays, rankCandidates, totalNights, validateAiDays, type Candidate, type TripOutline } from './plan'

const city = (name: string, lat = 0, lng = 0) => ({ name, state: 'X', coords: { lat, lng } })
const outline = (p: Partial<TripOutline> = {}): TripOutline => ({
  name: 'Test',
  start: city('Home'),
  stays: [
    { city: city('Phoenix'), nights: 3 },
    { city: city('Sedona'), nights: 2 },
  ],
  returnHome: true,
  interests: ['museums'],
  pace: 'normal',
  mode: 'drive',
  ...p,
})

describe('layoutDays', () => {
  it('nights + 1 days: arrive, explore, move on, go home', () => {
    const days = layoutDays(outline())
    expect(totalNights(outline())).toBe(5)
    expect(days.map((d) => `${d.kind}:${d.city.name}`)).toEqual([
      'travel:Phoenix',
      'explore:Phoenix',
      'explore:Phoenix',
      'travel:Sedona',
      'explore:Sedona',
      'return:Home',
    ])
    expect(days[3].from?.name).toBe('Phoenix')
    expect(days.map((d) => d.slots)).toEqual([1, 4, 4, 1, 4, 0])
  })
  it('one-way trip ends with a last morning; relaxed pace means fewer places', () => {
    const days = layoutDays(outline({ returnHome: false, pace: 'relaxed', stays: [{ city: city('Chicago'), nights: 1 }] }))
    expect(days.map((d) => d.kind)).toEqual(['travel', 'depart'])
    expect(days.map((d) => d.slots)).toEqual([0, 1])
  })
})

const c = (name: string, category: Candidate['category'], known = false, lat = 0): Candidate => ({ name, category, known, coords: { lat, lng: 0 } })

describe('choosing places', () => {
  const list = [c('Diner', 'food'), c('Park', 'park', true), c('Art Museum', 'museum'), c('Cafe', 'coffee'), c('History Museum', 'museum', true), c('Mall', 'shopping')]
  it('ranks your interests first, well-known ones before others', () => {
    expect(rankCandidates(list, ['museums']).map((x) => x.name).slice(0, 3)).toEqual(['History Museum', 'Art Museum', 'Park'])
  })
  it('shares places over days without repeats, one meal a day', () => {
    const days = pickForDays(rankCandidates(list, ['museums', 'food']), [3, 3])
    const all = days.flat().map((x) => x.name)
    expect(new Set(all).size).toBe(all.length)
    for (const d of days) expect(d.filter((x) => x.category === 'food' || x.category === 'coffee').length).toBeLessThanOrEqual(1)
    // takes turns: a museum, a meal, the next museum
    expect(days[0].map((x) => x.name)).toEqual(['History Museum', 'Diner', 'Art Museum'])
  })
  it('mixes interests within a day', () => {
    const many = [c('M1', 'museum', true), c('M2', 'museum', true), c('M3', 'museum', true), c('P1', 'park'), c('H1', 'historical')]
    expect(rankCandidates(many, ['museums', 'nature', 'history']).map((x) => x.name).slice(0, 4)).toEqual(['M1', 'P1', 'H1', 'M2'])
  })
  it('visits nearest first', () => {
    const far = c('Far', 'museum', false, 5)
    const near = c('Near', 'museum', false, 1)
    const mid = c('Mid', 'museum', false, 3)
    expect(orderByDistance([far, near, mid], { lat: 0, lng: 0 }).map((x) => x.name)).toEqual(['Near', 'Mid', 'Far'])
  })
})

describe('hintsFromText', () => {
  it('finds the start city, one-way and interests', () => {
    const h = hintsFromText('5 days in Arizona in mid December from Milwaukee: Phoenix then Sedona, museums and hiking, driving')
    expect(h.start).toEqual({ name: 'Milwaukee', state: undefined })
    expect(h.oneWay).toBe(false)
    expect(h.interests.sort()).toEqual(['museums', 'nature'])
    expect(hintsFromText('one-way from Saint Paul, Minnesota to Denver').start).toEqual({ name: 'Saint Paul', state: 'Minnesota' })
    expect(hintsFromText('one-way to Denver').oneWay).toBe(true)
    expect(hintsFromText('a week in Chicago').start).toBeUndefined()
  })
})

describe('dateFromWords', () => {
  const today = '2026-11-28'
  it('reads month phrases', () => {
    expect(dateFromWords('5 days in Arizona in mid December from Milwaukee', today)).toBe('2026-12-15')
    expect(dateFromWords('early March road trip', today)).toBe('2027-03-05')
    expect(dateFromWords('end of May', today)).toBe('2027-05-22')
    expect(dateFromWords('a week in October', today)).toBe('2027-10-01')
  })
  it('reads day + month both ways, next year when already past', () => {
    expect(dateFromWords('leaving Dec 18', today)).toBe('2026-12-18')
    expect(dateFromWords('from the 3rd of January', today)).toBe('2027-01-03')
    expect(dateFromWords('November 2nd', today)).toBe('2027-11-02')
  })
  it('nothing when there is no date', () => {
    expect(dateFromWords('long weekend in Chicago, back home Sunday', today)).toBeUndefined()
    expect(dateFromWords('may be fun', today)).toBeUndefined()
  })
})

describe('validateAiDays', () => {
  const c = (name: string, category: Candidate['category'] = 'museum'): Candidate => ({ name, category, coords: { lat: 0, lng: 0 } })
  const list = [c('A'), c('B', 'park'), c('Cafe', 'coffee'), c('Diner', 'food'), c('E', 'historical'), c('F', 'park')]
  it('keeps a good answer and tops up short days', () => {
    const days = validateAiDays([[0, 1], [4]], list, list, [2, 2])!
    expect(days.map((d) => d.map((x) => x.name))).toEqual([['A', 'B'], ['E', 'Cafe']])
  })
  it('drops unknown ids, repeats, extra places and a second meal', () => {
    const days = validateAiDays([[0, 0, 99, 2, 3, 1, 4]], list, list, [3])!
    expect(days[0].map((x) => x.name)).toEqual(['A', 'Cafe', 'B'])
  })
  it('null when too little is usable', () => {
    expect(validateAiDays([[99], []], list, list, [3, 3])).toBeNull()
  })
})
