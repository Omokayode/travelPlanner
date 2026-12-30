import { describe, expect, it } from 'vitest'
import { guessKind, parseByRules, stripCards, toIsoDate, yearHint } from './confirmations'

// An Airbnb hotel-room receipt as pasted from Gmail (code, phone and card changed).
const AIRBNB = `airbnb
Confirmed: Your November 21 – 25 trip, here’s your Airbnb receipt
Inbox
This reservation is in the past
Days Inn Orlando Convention Center | 2 Double Beds
Sat, Nov 21 - Wed, Nov 25
Check-in starts at 4:00 PM
Sat, Nov 21
Check-out before 11:00 AM
Wed, Nov 25
Confirmation number
HMTEST1234
Phone
+1 555-010-0199
Based on this email
Correct?

Airbnb <automated@airbnb.com>
Nov 20, 2026, 4:08 PM
to me

Airbnb
You’re all set for Orlando
Days Inn Orlando Convention Center | 2 Double Beds
Hotel room hosted by Days Inn Orlando Conv. Center/Int'l Drive
Check-in

Sat, Nov 21

After 4:00 PM

Checkout

Wed, Nov 25

By 11:00 AM

Address
Orlando, FL, USA

Get directions
Guests
1 adult
Cancellation policy
Cancel before check-in at 4:00 PM on November 21 for a partial refund.
Price breakdown
$81.75 x 4 nights

$327.00

Taxes

$40.88

Total (USD)

$367.88

Payment
Mastercard 4321

November 20, 2026, 4:08:37 PM CST
$367.88
Confirmation code: HMTEST1234`

describe('Airbnb receipt by rules', () => {
  const r = parseByRules(AIRBNB)
  it('is a stay read by the rules', () => {
    expect(r?.kind).toBe('lodging')
    expect(r?.source).toBe('rules')
  })
  it('reads the stay', () => {
    expect(r?.lodging).toEqual({
      name: 'Days Inn Orlando Convention Center',
      checkIn: '2026-11-21',
      checkOut: '2026-11-25',
      checkInTime: '4:00 PM',
      checkOutTime: '11:00 AM',
      address: 'Orlando, FL, USA',
      phone: '+1 555-010-0199',
      bookingRef: 'HMTEST1234',
      nightly: 81.75,
      nights: 4,
      taxes: 40.88,
      total: 367.88,
    })
  })
})

describe('helpers', () => {
  it('cuts out card numbers', () => {
    expect(stripCards('Mastercard 4321 paid')).toBe('Mastercard [card] paid')
    expect(stripCards('card 4111 1111 1111 1111 ok')).toBe('card [card] ok')
    expect(stripCards('call +1 555-010-0199')).toBe('call +1 555-010-0199')
  })
  it('gives dates a year from the email, rolling into next year', () => {
    const hint = yearHint('Sent Nov 20, 2026, 4:08 PM')
    expect(toIsoDate('Sat, Nov 21', hint)).toBe('2026-11-21')
    expect(toIsoDate('Fri, Mar 5', hint)).toBe('2027-03-05')
    expect(toIsoDate('March 5, 2025', hint)).toBe('2025-03-05')
  })
  it('guesses what kind of email it is', () => {
    expect(guessKind(AIRBNB)).toBe('lodging')
    expect(guessKind('Your flight DL 1234 departs MKE 6:05 AM, arrives ATL')).toBe('flight')
    expect(guessKind('Your car rental pick-up is at MCO')).toBe('car')
    expect(guessKind('Hello there')).toBe('unknown')
  })
  it('an email the rules cannot read goes to the AI (null)', () => {
    expect(parseByRules('Your flight DL 1234 departs MKE 6:05 AM')).toBeNull()
  })
})
