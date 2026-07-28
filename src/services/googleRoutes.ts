import type { LatLng } from '../types'
import { routesApiKey } from './routesKey'

// The traffic-aware half of the routing.
//
// TRAFFIC_AWARE_OPTIMAL is documented as the mode maps.google.com and the Google
// Maps app use: an exhaustive search that weighs live and historical traffic for
// the departure time given. It is the slower and the dearer of the two
// traffic-aware settings, and it is the only one that answers the question this
// app asks, which is what a drive will actually cost on the evening chosen. The
// cheaper TRAFFIC_AWARE exists and is not used, because a rough traffic estimate
// is the thing that was already wrong.
//
// Choosing the route is not done here. Google's first route is what Google Maps
// shows, so re-ranking its alternatives on duration would produce a route Google
// would not recommend and then attribute it to Google. The best route is
// routes[0], deliberately.

const ROUTES = 'https://routes.googleapis.com'
const PREFERENCE = 'TRAFFIC_AWARE_OPTIMAL'

/**
 * Google's own cap on a TRAFFIC_AWARE_OPTIMAL matrix. The general matrix cap is
 * 625; asking for the Google Maps model brings it down to this, so the chunking
 * in `matrix` is sized from here rather than from a number chosen by feel.
 */
export const MATRIX_ELEMENT_CAP = 100

export type GoogleRoute = { durationSec: number; distanceM: number; geometry: GeoJSON.LineString }

const location = (point: LatLng) => ({ location: { latLng: { latitude: point.lat, longitude: point.lng } } })

/**
 * Protobuf durations arrive as "1234s", sometimes with fractional digits.
 * Returns null rather than NaN so a malformed value cannot be rounded into a
 * plausible looking number of minutes.
 */
export function parseDuration(value: unknown): number | null {
  if (typeof value !== 'string' || !value.endsWith('s')) return null
  const seconds = Number(value.slice(0, -1))
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : null
}

// Google puts the useful part in error.message. Surfacing it matters more than
// usual here: the two failures a person will actually hit are a key that has not
// had Routes API enabled on it and a referrer restriction that does not include
// the site, and both are unrecognisable from a generic "routing failed".
function describeError(payload: unknown, status: number): string {
  const message = (payload as { error?: { message?: string } } | null)?.error?.message
  return message ? `Google Routes: ${message}` : `Google Routes returned ${status}`
}

async function post(path: string, fieldMask: string, body: unknown, signal: AbortSignal) {
  const response = await fetch(`${ROUTES}${path}`, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': routesApiKey(),
      'X-Goog-FieldMask': fieldMask,
    },
    body: JSON.stringify(body),
  })
  const payload = await response.json().catch(() => null) as unknown
  if (!response.ok) throw new Error(describeError(payload, response.status))
  return payload
}

/** One drive, timed for `departAt`, with the geometry the map draws. */
export async function computeRoute(
  origin: LatLng,
  destination: LatLng,
  departAt: Date,
  signal: AbortSignal,
): Promise<GoogleRoute> {
  // GEO_JSON_LINESTRING rather than the encoded polyline: the map already speaks
  // GeoJSON, and the alternative is carrying a decoder for a format nothing else
  // in the app uses.
  const payload = await post('/directions/v2:computeRoutes', 'routes.duration,routes.distanceMeters,routes.polyline.geoJsonLinestring', {
    origin: location(origin),
    destination: location(destination),
    travelMode: 'DRIVE',
    routingPreference: PREFERENCE,
    departureTime: departAt.toISOString(),
    polylineEncoding: 'GEO_JSON_LINESTRING',
  }, signal) as {
    routes?: Array<{ duration?: string; distanceMeters?: number; polyline?: { geoJsonLinestring?: GeoJSON.LineString } }>
  }

  const best = payload.routes?.[0]
  const durationSec = parseDuration(best?.duration)
  const geometry = best?.polyline?.geoJsonLinestring
  if (durationSec === null || !best || !geometry) throw new Error('No driving route found')
  return { durationSec, distanceM: best.distanceMeters ?? 0, geometry }
}

/**
 * Everyone against every candidate, timed for `departAt`.
 *
 * Elements come back in whatever order the service produced them and an
 * unreachable pair may be reported rather than omitted, so the grid is filled by
 * index rather than by arrival. Anything the response never mentions stays null,
 * which is what `rankCandidates` already reads as "not reachable for someone".
 */
export async function computeRouteMatrix(
  origins: LatLng[],
  destinations: LatLng[],
  departAt: Date,
  signal: AbortSignal,
): Promise<(number | null)[][]> {
  const payload = await post('/distanceMatrix/v2:computeRouteMatrix', 'originIndex,destinationIndex,duration,condition', {
    origins: origins.map((point) => ({ waypoint: location(point) })),
    destinations: destinations.map((point) => ({ waypoint: location(point) })),
    travelMode: 'DRIVE',
    routingPreference: PREFERENCE,
    departureTime: departAt.toISOString(),
  }, signal) as Array<{ originIndex?: number; destinationIndex?: number; duration?: string; condition?: string }>

  if (!Array.isArray(payload)) throw new Error('Google Routes returned an unreadable matrix')

  const grid: (number | null)[][] = origins.map(() => destinations.map(() => null))
  for (const element of payload) {
    const { originIndex: row, destinationIndex: column } = element
    if (typeof row !== 'number' || typeof column !== 'number') continue
    if (row < 0 || row >= origins.length || column < 0 || column >= destinations.length) continue
    if (element.condition !== 'ROUTE_EXISTS') continue
    grid[row][column] = parseDuration(element.duration)
  }
  return grid
}
