# Trip by JKBLabs

A self-hosted trip planner for road trips, flights and trains. A trip is made of days; each day is
an ordered list of places — cities, sights, restaurants, hotels — and the app works out how you
get from one to the next: drives and walks are routed on the map, flights and trains are as
entered. Around that sit fuel and toll costs, lodging, a packing list, a budget with expenses,
weather, and photos from your own Immich.

**Current version: [1.16.1](releases/1.16.1.md)** · [All release notes](releases/index.md) ·
[Source on GitHub](https://github.com/Omokayode/travelPlanner)

## What it does

- **Plan a trip in a minute** — describe it in plain words ("5 days in Arizona in mid December,
  museums and hiking") or pick the cities and nights. The days fill with real places near each
  city, matched to your interests and pace. An optional AI (your own Ollama) can read the request
  and arrange the days; places always come from Wikipedia and OpenStreetMap, never invented.
- **Days as ordered places** with the travel between them: miles, time, fuel and tolls (real toll
  prices with a Google key, regional estimates otherwise), a map of the day you're reading, and Google/Apple Maps links.
- **Where to stay** — budget-first hotel suggestions per city, "book direct" links that open the
  chain's own site with your dates, Booking.com, and Airbnb/Vrbo searches for the same nights.
- **Budget** worked out from the trip (fuel, tolls, tickets, lodging) next to what you actually
  spent, with receipt photos; a **trip log** of fuel stops (miles, MPG, $/gallon), tolls, lodging
  and who paid, for trips without a budget.
- **On the road** — phone layout, quick add (expense, note, "I'm here"), weather, photos by date.
- **Share** a read-only page with family (no costs, bookings or notes).
- Light and dark themes, a world map of every trip, a day-by-day timeline.

## Data

Maps and places from OpenStreetMap contributors and Wikipedia; cities from
[GeoNames](https://www.geonames.org/) (CC BY 4.0); airports from [OurAirports](https://ourairports.com/data/)
(public domain); National Park Service boundaries from the
[NPS Land Resources Division](https://public-nps.opendata.arcgis.com/) (public domain).

## Running it

See the [README](https://github.com/Omokayode/travelPlanner#readme) for Docker, local development
and the optional pieces (AI, Google keys, Immich, the offline place cache).
