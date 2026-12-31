// 1.13.1: Settings → Your photos — albums and phones by date. (Made-up phones and dates.)
import { describe, expect, it } from 'vitest'
import {
  albumCompleteFrom,
  albumsNeeded,
  dayBefore,
  defaultRules,
  normalizeRules,
  ruleCovers,
  rulesText,
  sameCamera,
  splitByRules,
  type PhotoRule,
} from './photoRules'
import { monthCameraPhotos } from './photoTrips'

const photo = (assetId: string, date: string, camera?: string) => ({ assetId, date, camera })

describe('albumCompleteFrom', () => {
  it('starts after the last gap of 3+ empty months', () => {
    // a few old-phone photos in spring 2020, nothing Jun 2020 – Feb 2021, then filled from 14 Mar 2021
    const dates = ['2020-03-02', '2020-04-10', '2020-05-20', '2021-03-14', '2021-03-20', '2021-04-01', '2021-06-01']
    expect(albumCompleteFrom(dates)).toBe('2021-03-14')
  })
  it('two quiet months are not a gap; three are', () => {
    expect(albumCompleteFrom(['2022-01-05', '2022-04-01', '2022-05-01'])).toBe('2022-01-05')
    expect(albumCompleteFrom(['2022-01-05', '2022-05-01'])).toBe('2022-05-01')
  })
  it('order does not matter; empty → null', () => {
    expect(albumCompleteFrom(['2021-05-01', '2020-03-02', '2021-03-14'])).toBe('2021-03-14')
    expect(albumCompleteFrom([])).toBeNull()
  })
})

describe('normalizeRules', () => {
  it('keeps valid lines, swaps reversed dates, drops junk', () => {
    expect(
      normalizeRules([
        { kind: 'album', name: ' Mine ', from: '2021-03-14', to: null },
        { kind: 'camera', name: 'Acme Phone 2', from: '2021-03-13', to: '2019-01-01' },
        { kind: 'video', name: 'x' },
        { kind: 'album', name: '  ' },
        'nope',
      ]),
    ).toEqual([
      { kind: 'album', name: 'Mine', from: '2021-03-14', to: null },
      { kind: 'camera', name: 'Acme Phone 2', from: '2019-01-01', to: '2021-03-13' },
    ])
  })
  it('nothing valid → null (automatic)', () => {
    expect(normalizeRules([])).toBeNull()
    expect(normalizeRules(null)).toBeNull()
    expect(normalizeRules('x')).toBeNull()
  })
})

describe('splitByRules', () => {
  const rules: PhotoRule[] = [
    { kind: 'album', name: 'Captured by Me', from: '2021-03-14', to: null },
    { kind: 'camera', name: 'Acme Phone 2', from: '2019-06-01', to: dayBefore('2021-03-14') },
  ]
  const albums = new Map([['captured by me', new Set(['in-album'])]])

  it('album days need the album; phone days need the phone; others are uncovered', () => {
    const photos = [
      photo('in-album', '2021-05-01', 'Fruit Phone 12'),
      photo('shared', '2021-05-01', 'Fruit Phone 12'),
      photo('old-mine', '2020-08-12', 'acme  phone 2'),
      photo('old-friend', '2020-08-12', 'Fruit Phone 9'),
      photo('older', '2019-01-01', 'Acme Phone 1'),
    ]
    const { own, uncovered } = splitByRules(photos, rules, albums)
    expect(own.map((p) => p.assetId)).toEqual(['in-album', 'old-mine'])
    expect(uncovered.map((p) => p.assetId)).toEqual(['older'])
  })

  it('the day before the album starts is the phone’s, the album’s first day is the album’s', () => {
    const { own } = splitByRules([photo('a', '2021-03-13', 'Acme Phone 2'), photo('b', '2021-03-14', 'Acme Phone 2')], rules, albums)
    expect(own.map((p) => p.assetId)).toEqual(['a'])
  })

  it('a friend’s phone that outnumbers yours no longer wins those months', () => {
    const month = [...Array.from({ length: 30 }, (_, i) => photo(`f${i}`, '2020-08-10', 'Fruit Phone 9')), ...Array.from({ length: 5 }, (_, i) => photo(`m${i}`, '2020-08-11', 'Acme Phone 2'))]
    expect(monthCameraPhotos(month).every((p) => p.camera === 'Fruit Phone 9')).toBe(true)
    const { own, uncovered } = splitByRules(month, rules, albums)
    expect(uncovered).toEqual([])
    expect(own.map((p) => p.camera)).toEqual(Array(5).fill('Acme Phone 2'))
  })

  it('no rules → everything uncovered (phone of the month)', () => {
    const { own, uncovered } = splitByRules([photo('x', '2020-01-01', 'A')], [], new Map())
    expect(own).toEqual([])
    expect(uncovered).toHaveLength(1)
  })
})

describe('helpers', () => {
  it('ruleCovers limits', () => {
    const r: PhotoRule = { kind: 'camera', name: 'X', from: '2020-01-01', to: '2020-12-31' }
    expect([ruleCovers(r, '2019-12-31'), ruleCovers(r, '2020-01-01'), ruleCovers(r, '2020-12-31'), ruleCovers(r, '2021-01-01')]).toEqual([false, true, true, false])
  })
  it('albumsNeeded only for the dates asked', () => {
    const rules: PhotoRule[] = [
      { kind: 'album', name: 'New', from: '2021-03-14', to: null },
      { kind: 'album', name: 'Old', from: null, to: '2018-12-31' },
      { kind: 'camera', name: 'X', from: null, to: null },
    ]
    expect(albumsNeeded(rules, '2021-01-01', '2021-04-01')).toEqual(['new'])
    expect(albumsNeeded(rules, '2018-06-01', '2018-07-01')).toEqual(['old'])
  })
  it('sameCamera ignores case and spacing; no camera never matches', () => {
    expect(sameCamera('ACME  Phone 2', 'acme phone 2')).toBe(true)
    expect(sameCamera(undefined, 'acme phone 2')).toBe(false)
  })
  it('defaultRules and text', () => {
    expect(defaultRules('Captured by Me', '2021-03-14')).toEqual([{ kind: 'album', name: 'Captured by Me', from: '2021-03-14', to: null }])
    expect(defaultRules(null, null)).toEqual([])
    expect(rulesText(defaultRules('Captured by Me', '2021-03-14'), true)).toBe(
      'Your photos: the “Captured by Me” album from Mar 14, 2021; other days: the phone that took the most photos that month.',
    )
    expect(rulesText([], true)).toBe('Your photos: the phone that took the most photos each month.')
    expect(dayBefore('2021-03-01')).toBe('2021-02-28')
  })
})
