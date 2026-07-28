import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computeRoute, computeRouteMatrix, MATRIX_ELEMENT_CAP, parseDuration } from './googleRoutes'
import { setRoutesApiKey } from './routesKey'

const HOME = { lat: 12.9719, lng: 77.6412 }
const HOME_B = { lat: 13.0345, lng: 77.5971 }
const VENUE = { lat: 12.9763, lng: 77.5929 }
const DEPART = new Date('2026-08-01T13:30:00.000Z')
const LINE: GeoJSON.LineString = { type: 'LineString', coordinates: [[77.64, 12.97], [77.59, 12.98]] }

const respond = (payload: unknown, status = 200) =>
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(payload), { status })))

const lastRequest = () => {
  const call = vi.mocked(fetch).mock.calls[0]
  return { url: String(call[0]), init: call[1]!, body: JSON.parse(String(call[1]!.body)) }
}

const signal = () => new AbortController().signal

beforeEach(() => { localStorage.clear(); setRoutesApiKey('test-key') })
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear() })

describe('parseDuration', () => {
  it('reads a protobuf duration', () => {
    expect(parseDuration('1234s')).toBe(1234)
    expect(parseDuration('3.5s')).toBe(3.5)
  })

  // Returning null rather than NaN, because NaN divided by 60 and rounded is
  // still NaN but every step between here and the screen would happily carry it.
  it('refuses anything that is not one', () => {
    expect(parseDuration('1234')).toBeNull()
    expect(parseDuration('abcs')).toBeNull()
    expect(parseDuration(1234)).toBeNull()
    expect(parseDuration(undefined)).toBeNull()
    expect(parseDuration('-5s')).toBeNull()
  })
})

describe('computeRoute', () => {
  it('asks for the Google Maps traffic model at the departure time given', async () => {
    respond({ routes: [{ duration: '2400s', distanceMeters: 14200, polyline: { geoJsonLinestring: LINE } }] })
    await computeRoute(HOME, VENUE, DEPART, signal())

    const { url, init, body } = lastRequest()
    expect(url).toBe('https://routes.googleapis.com/directions/v2:computeRoutes')
    expect((init.headers as Record<string, string>)['X-Goog-Api-Key']).toBe('test-key')
    // TRAFFIC_AWARE_OPTIMAL is the whole point: TRAFFIC_AWARE is the cheaper,
    // rougher setting, and a rough traffic estimate is what was already wrong.
    expect(body.routingPreference).toBe('TRAFFIC_AWARE_OPTIMAL')
    expect(body.travelMode).toBe('DRIVE')
    expect(body.departureTime).toBe('2026-08-01T13:30:00.000Z')
    expect(body.origin).toEqual({ location: { latLng: { latitude: HOME.lat, longitude: HOME.lng } } })
    expect(body.destination).toEqual({ location: { latLng: { latitude: VENUE.lat, longitude: VENUE.lng } } })
  })

  // The field mask is not optional decoration: Routes returns nothing at all
  // without one, and a mask that omits a field silently drops it.
  it('asks for exactly the fields it reads back', async () => {
    respond({ routes: [{ duration: '2400s', distanceMeters: 14200, polyline: { geoJsonLinestring: LINE } }] })
    await computeRoute(HOME, VENUE, DEPART, signal())
    const mask = (lastRequest().init.headers as Record<string, string>)['X-Goog-FieldMask'].split(',')
    expect(mask).toEqual(['routes.duration', 'routes.distanceMeters', 'routes.polyline.geoJsonLinestring'])
    expect(lastRequest().body.polylineEncoding).toBe('GEO_JSON_LINESTRING')
  })

  it('returns the first route, which is the one Google Maps shows', async () => {
    respond({ routes: [
      { duration: '2400s', distanceMeters: 14200, polyline: { geoJsonLinestring: LINE } },
      { duration: '2100s', distanceMeters: 19000, polyline: { geoJsonLinestring: LINE } },
    ] })
    const result = await computeRoute(HOME, VENUE, DEPART, signal())
    // Not the 2100s alternative. Re-ranking Google's own alternatives would draw
    // a route Google would not recommend and then call it Google's answer.
    expect(result.durationSec).toBe(2400)
    expect(result.distanceM).toBe(14200)
    expect(result.geometry).toEqual(LINE)
  })

  it('surfaces what Google said about a rejected key', async () => {
    respond({ error: { code: 403, message: 'Routes API has not been used in project 123 before or it is disabled.' } }, 403)
    await expect(computeRoute(HOME, VENUE, DEPART, signal())).rejects.toThrow(/Routes API has not been used/)
  })

  it('fails rather than inventing a route when the response has none', async () => {
    respond({ routes: [] })
    await expect(computeRoute(HOME, VENUE, DEPART, signal())).rejects.toThrow(/No driving route found/)
  })

  it('fails rather than reporting a zero when the duration is unreadable', async () => {
    respond({ routes: [{ duration: 'soon', distanceMeters: 14200, polyline: { geoJsonLinestring: LINE } }] })
    await expect(computeRoute(HOME, VENUE, DEPART, signal())).rejects.toThrow(/No driving route found/)
  })
})

describe('computeRouteMatrix', () => {
  it('fills the grid by index rather than by arrival order', async () => {
    // Deliberately shuffled: the REST response is a stream of elements and
    // nothing promises they arrive in reading order. Filling positionally would
    // hand one person another person's drive.
    respond([
      { originIndex: 1, destinationIndex: 1, duration: '400s', condition: 'ROUTE_EXISTS' },
      { originIndex: 0, destinationIndex: 0, duration: '100s', condition: 'ROUTE_EXISTS' },
      { originIndex: 1, destinationIndex: 0, duration: '300s', condition: 'ROUTE_EXISTS' },
      { originIndex: 0, destinationIndex: 1, duration: '200s', condition: 'ROUTE_EXISTS' },
    ])
    const grid = await computeRouteMatrix([HOME, HOME_B], [VENUE, HOME_B], DEPART, signal())
    expect(grid).toEqual([[100, 200], [300, 400]])
  })

  it('leaves an unreachable pair null instead of dropping the column', async () => {
    respond([
      { originIndex: 0, destinationIndex: 0, duration: '100s', condition: 'ROUTE_EXISTS' },
      { originIndex: 0, destinationIndex: 1, condition: 'ROUTE_NOT_FOUND' },
    ])
    const grid = await computeRouteMatrix([HOME], [VENUE, HOME_B], DEPART, signal())
    // rankCandidates already reads a null as "not reachable for someone" and
    // drops the candidate. A shortened row would misalign every column after it.
    expect(grid).toEqual([[100, null]])
  })

  it('leaves anything the response never mentions null', async () => {
    respond([{ originIndex: 0, destinationIndex: 0, duration: '100s', condition: 'ROUTE_EXISTS' }])
    expect(await computeRouteMatrix([HOME], [VENUE, HOME_B], DEPART, signal())).toEqual([[100, null]])
  })

  it('ignores an element pointing outside the grid it asked for', async () => {
    respond([
      { originIndex: 0, destinationIndex: 0, duration: '100s', condition: 'ROUTE_EXISTS' },
      { originIndex: 9, destinationIndex: 9, duration: '999s', condition: 'ROUTE_EXISTS' },
    ])
    expect(await computeRouteMatrix([HOME], [VENUE], DEPART, signal())).toEqual([[100]])
  })

  it('sends the departure time and the traffic model', async () => {
    respond([])
    await computeRouteMatrix([HOME], [VENUE], DEPART, signal())
    const { url, body } = lastRequest()
    expect(url).toBe('https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix')
    expect(body.departureTime).toBe('2026-08-01T13:30:00.000Z')
    expect(body.routingPreference).toBe('TRAFFIC_AWARE_OPTIMAL')
    expect(body.origins).toEqual([{ waypoint: { location: { latLng: { latitude: HOME.lat, longitude: HOME.lng } } } }])
  })

  it('throws when the response is not the array of elements it documents', async () => {
    respond({ elements: [] })
    await expect(computeRouteMatrix([HOME], [VENUE], DEPART, signal())).rejects.toThrow(/unreadable matrix/)
  })
})

describe('MATRIX_ELEMENT_CAP', () => {
  // Google's documented cap for TRAFFIC_AWARE_OPTIMAL specifically. The general
  // matrix cap is 625, and chunking to that would fail every request.
  it('is the traffic-aware limit, not the general one', () => {
    expect(MATRIX_ELEMENT_CAP).toBe(100)
  })
})
