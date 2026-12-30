import { NextRequest, NextResponse } from 'next/server'
import { greatCircle, haversineMiles } from '@/lib/domain/geo'
import { searchPlaces } from '@/lib/osm'

// OpenSky Network - completely free, no API key required
// https://openskynetwork.github.io/opensky-api/rest.html

/** Airport position by ICAO code, via the shared (cached, rate-limited) Nominatim search. */
async function getAirportCoords(icao: string): Promise<{ lat: number; lng: number; name: string; city: string } | null> {
  if (!/^[A-Z0-9]{3,4}$/i.test(icao)) return null
  try {
    const [r] = await searchPlaces(`${icao} airport`, 1)
    if (!r) return null
    return { lat: r.coords.lat, lng: r.coords.lng, name: r.name, city: r.city || r.state || icao }
  } catch {
    return null
  }
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const flightNumber = searchParams.get('flight')?.replace(/\s/g, '').toUpperCase()
  const date = searchParams.get('date') // yyyy-MM-dd

  if (!flightNumber || !date) {
    return NextResponse.json({ error: 'flight and date required' }, { status: 400 })
  }

  try {
    // OpenSky routes API - returns origin/destination for a callsign (no auth needed)
    const routeRes = await fetch(
      `https://opensky-network.org/api/routes?callsign=${flightNumber}`,
      { headers: { 'Accept': 'application/json' } }
    )

    if (!routeRes.ok) {
      return NextResponse.json({
        error: 'Flight not found in OpenSky. Try entering airports manually.',
        notFound: true,
      }, { status: 404 })
    }

    const routeData = await routeRes.json()
    const route: string[] = routeData.route || []

    if (route.length < 2) {
      return NextResponse.json({ error: 'No route data found for this flight number', notFound: true }, { status: 404 })
    }

    const [originIcao, destIcao] = route

    // Get airport coordinates via Nominatim
    const [origin, dest] = await Promise.all([
      getAirportCoords(originIcao),
      getAirportCoords(destIcao),
    ])

    // Parse the carrier from flight number (e.g. DL1234 → Delta)
    const airlineCode = flightNumber.replace(/\d+/, '')

    // Build great-circle arc
    const trackPoints = origin && dest ? greatCircle(origin, dest, 60) : []

    // Estimate duration from distance (rough: ~500mph cruise)
    let durationMinutes = null
    if (origin && dest) {
      const distMiles = haversineMiles(origin, dest)
      durationMinutes = Math.round(distMiles / 500 * 60)
    }

    return NextResponse.json({
      flightNumber,
      date,
      airline: airlineCode,
      from: origin ? {
        iata: originIcao,
        name: origin.name,
        city: origin.city,
        coords: { lat: origin.lat, lng: origin.lng },
      } : null,
      to: dest ? {
        iata: destIcao,
        name: dest.name,
        city: dest.city,
        coords: { lat: dest.lat, lng: dest.lng },
      } : null,
      trackPoints,
      durationMinutes,
      source: 'opensky',
    })
  } catch (err) {
    console.error('Flight lookup error:', err)
    return NextResponse.json({ error: 'Flight lookup failed' }, { status: 500 })
  }
}
