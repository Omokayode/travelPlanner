import { describe, expect, it } from 'vitest'
import { airbnbUrl, chainSearchUrl, directLink, hotelChain, usState, vrboUrl } from './hotelLinks'

const stay = { city: 'Phoenix', state: 'AZ', checkIn: '2026-12-10', checkOut: '2026-12-12' }
const q = (url: string) => new URL(url).searchParams

describe('hotelLinks', () => {
  it('knows the chains by brand', () => {
    expect(hotelChain('Hampton Inn & Suites Phoenix Downtown')?.chain).toBe('hilton')
    expect(hotelChain('Holiday Inn Express Sedona')?.chain).toBe('ihg')
    expect(hotelChain('Days Inn by Wyndham Flagstaff')?.chain).toBe('wyndham')
    expect(hotelChain('Courtyard by Marriott Tempe')?.chain).toBe('marriott')
    expect(hotelChain('Comfort Suites Phoenix')?.chain).toBe('choice')
    expect(hotelChain('Hotel Valley Ho')).toBeUndefined()
  })
  it('states both ways', () => {
    expect(usState('az')).toEqual({ abbr: 'AZ', name: 'Arizona' })
    expect(usState('New Mexico')).toEqual({ abbr: 'NM', name: 'New Mexico' })
    expect(usState('Ontario')).toBeUndefined()
  })
  it('Hilton / Hyatt: ISO dates', () => {
    const h = q(chainSearchUrl('hilton', stay)!)
    expect([h.get('query'), h.get('arrivalDate'), h.get('departureDate'), h.get('numAdults')]).toEqual(['Phoenix, Arizona, USA', '2026-12-10', '2026-12-12', '2'])
    const y = chainSearchUrl('hyatt', stay)!
    expect(y).toContain('/search/hotels/en-US/Phoenix%2C%20Arizona%2C%20USA?')
    expect(q(y).get('checkinDate')).toBe('2026-12-10')
  })
  it('Marriott: MM/DD/YYYY and the point', () => {
    const m = q(chainSearchUrl('marriott', stay, { lat: 33.45, lng: -112.07 })!)
    expect([m.get('fromDate'), m.get('toDate'), m.get('destinationAddress.latitude'), m.get('destinationAddress.stateProvince')]).toEqual(['12/10/2026', '12/12/2026', '33.45', 'AZ'])
  })
  it('IHG: day + zero-based month', () => {
    const i = q(chainSearchUrl('ihg', { ...stay, checkIn: '2026-12-31', checkOut: '2027-01-02' })!)
    expect([i.get('qCiD'), i.get('qCiMy'), i.get('qCoD'), i.get('qCoMy')]).toEqual(['31', '112026', '2', '002027'])
  })
  it('Choice / Wyndham: city in the path', () => {
    expect(chainSearchUrl('choice', { ...stay, city: 'Fort Worth', state: 'Texas' })).toMatch(/^https:\/\/www\.choicehotels\.com\/texas\/fort-worth\/hotels\?checkInDate=2026-12-10&checkOutDate=2026-12-12/)
    const w = chainSearchUrl('wyndham', stay)!
    expect(w).toMatch(/^https:\/\/www\.wyndhamhotels\.com\/hotels\/phoenix-az\?/)
    expect(q(w).get('checkInDate')).toBe('12/10/2026')
    expect(chainSearchUrl('choice', { ...stay, state: undefined })).toBeUndefined()
  })
  it('direct link: chain with dates, else the website, else nothing', () => {
    expect(directLink({ name: 'Super 8 Phoenix' }, stay)).toMatchObject({ label: 'Book on Wyndham', dated: true })
    expect(directLink({ name: 'Best Western Sedona', website: 'https://bw.example/x' }, stay)).toEqual({ url: 'https://bw.example/x', label: 'Hotel website', dated: false })
    expect(directLink({ name: 'Hotel Valley Ho', website: 'javascript:alert(1)' }, stay)).toBeUndefined()
  })
  it('Airbnb / Vrbo searches', () => {
    expect(airbnbUrl(stay)).toBe('https://www.airbnb.com/s/Phoenix--AZ/homes?checkin=2026-12-10&checkout=2026-12-12&adults=2')
    expect(airbnbUrl({ ...stay, city: 'Las Vegas', state: 'Nevada' })).toContain('/s/Las-Vegas--NV/homes?')
    expect(q(vrboUrl(stay)).get('destination')).toBe('Phoenix, Arizona, USA')
  })
})
