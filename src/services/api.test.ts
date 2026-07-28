import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { findPois, matrix, rankCandidates, route } from './api'
import { matrixKey } from './cache'
import { setRoutesApiKey } from './routesKey'
import { trafficFallbackReason } from './trafficStatus'
import fixture from '../test/fixtures/overpass-sports.json'
import type { Venue } from '../types'

const INDIRANAGAR = { lat: 12.9719, lng: 77.6412 }
const KORAMANGALA = { lat: 12.9352, lng: 77.6245 }
const CUBBON = { lat: 12.9763, lng: 77.5929 }
const DEPART = new Date('2026-08-01T13:30:00.000Z')
const LINE: GeoJSON.LineString = { type: 'LineString', coordinates: [[77.64, 12.97], [77.59, 12.98]] }

function stubOverpass(payload: unknown) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(payload), { status: 200 })))
}

const json = (payload: unknown, status = 200) => new Response(JSON.stringify(payload), { status })

const googleRoute = (durationSec: number) => ({ routes: [{ duration: `${durationSec}s`, distanceMeters: 14200, polyline: { geoJsonLinestring: LINE } }] })
const osrmRoute = (...durations: number[]) => ({ code: 'Ok', routes: durations.map((duration) => ({ duration, distance: duration * 10, geometry: LINE })) })

const urlOf = (call: Parameters<typeof fetch>) => String(call[0])

beforeEach(() => { localStorage.clear() })
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear() })

describe('findPois', () => {
  // The regression test for the suggest-mode crash. Overpass returns way
  // geometry as `center: { lat, lon }`. Spreading that onto a Venue without
  // renaming produced `lng: undefined`, which then reached matrixKey and threw
  // "Cannot read properties of undefined (reading 'toFixed')". The fixture is a
  // real captured response containing both nodes and named ways.
  it('reads the longitude of a way from center.lon', async () => {
    stubOverpass(fixture)
    const venues = await findPois([INDIRANAGAR], 'sports')

    expect(venues.length).toBeGreaterThan(0)
    for (const venue of venues) {
      expect(Number.isFinite(venue.lat)).toBe(true)
      expect(Number.isFinite(venue.lng)).toBe(true)
    }

    const domlurClub = venues.find((venue) => venue.name === 'Domlur Club')
    expect(domlurClub).toBeDefined()
    expect(domlurClub!.lng).toBeCloseTo(77.6370815, 6)
  })

  it('produces venues that can be turned into a cache key', async () => {
    // matrixKey is the first statement of matrix(), so this is exactly where the
    // crash surfaced, before any request was made.
    stubOverpass(fixture)
    const venues = await findPois([INDIRANAGAR], 'sports')
    expect(() => matrixKey([INDIRANAGAR], venues)).not.toThrow()
  })

  it('drops elements with no name and no usable coordinate', async () => {
    stubOverpass({
      elements: [
        { type: 'way', id: 1, center: { lat: 12.9, lon: 77.6 } },
        { type: 'node', id: 2, lat: 12.9, lon: 77.6 },
        { type: 'node', id: 3, tags: { name: 'No coordinates' } },
        { type: 'way', id: 4, center: { lat: 12.95, lon: 77.65 }, tags: { name: 'Keeper' } },
      ],
    })
    const venues = await findPois([INDIRANAGAR], 'sports')
    expect(venues.map((venue) => venue.name)).toEqual(['Keeper'])
  })

  it('survives an empty element list', async () => {
    stubOverpass({})
    await expect(findPois([INDIRANAGAR], 'sports')).resolves.toEqual([])
  })

  // Three separate calls cost three round trips plus 2.2s of enforced queue gap
  // for data one union returns, against a free server that has rate limited us
  // before. The batching is the point, so the test asserts the call count.
  it('asks for every candidate zone in a single request', async () => {
    stubOverpass({})
    const zones = [INDIRANAGAR, { lat: 13.0345, lng: 77.5971 }, { lat: 12.9121, lng: 77.6446 }]
    await findPois(zones, 'sports')

    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1)
    const body = decodeURIComponent(String(vi.mocked(fetch).mock.calls[0][1]?.body))
    for (const zone of zones) expect(body).toContain(`${zone.lat},${zone.lng}`)
  })

  it('makes no request at all when there is nowhere to look', async () => {
    stubOverpass({})
    await expect(findPois([], 'sports')).resolves.toEqual([])
    expect(vi.mocked(fetch)).not.toHaveBeenCalled()
  })
})

describe('route', () => {
  it('goes to Google for the departure time when a key is configured', async () => {
    setRoutesApiKey('test-key')
    vi.stubGlobal('fetch', vi.fn(async () => json(googleRoute(2400))))

    const result = await route(INDIRANAGAR, CUBBON, DEPART).promise
    expect(result.durationSec).toBe(2400)
    // The flag is what lets the panel tell a traffic-aware minute from a
    // free-flow one, which are otherwise printed identically.
    expect(result.traffic).toBe(true)
    expect(urlOf(vi.mocked(fetch).mock.calls[0])).toContain('routes.googleapis.com')
  })

  it('stays on free-flow OSRM with no key', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(osrmRoute(1500))))

    const result = await route(INDIRANAGAR, CUBBON, DEPART).promise
    expect(result.traffic).toBe(false)
    expect(urlOf(vi.mocked(fetch).mock.calls[0])).toContain('router.project-osrm.org')
  })

  it('stays on free-flow OSRM when nothing asked about a departure time', async () => {
    setRoutesApiKey('test-key')
    vi.stubGlobal('fetch', vi.fn(async () => json(osrmRoute(1500))))

    const result = await route(INDIRANAGAR, CUBBON).promise
    expect(result.traffic).toBe(false)
    expect(urlOf(vi.mocked(fetch).mock.calls[0])).toContain('router.project-osrm.org')
  })

  // The quiet failure this whole change has to avoid: a key Google rejects sends
  // every request back to OSRM, and without the flag and the reason the app
  // would carry on showing the same optimistic numbers under a new label.
  it('falls back to OSRM when Google refuses, and says why', async () => {
    setRoutesApiKey('bad-key')
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) =>
      String(input).includes('routes.googleapis.com')
        ? json({ error: { message: 'API key not valid.' } }, 400)
        : json(osrmRoute(1500))))

    const result = await route(INDIRANAGAR, CUBBON, DEPART).promise
    expect(result.durationSec).toBe(1500)
    expect(result.traffic).toBe(false)
    expect(trafficFallbackReason()).toMatch(/API key not valid/)
  })

  // OSRM's default is alternatives=false, so there was never a choice to make.
  // It has no traffic model, so this is the only route improvement available to
  // the keyless path.
  it('picks the quickest of OSRM\'s alternatives rather than the first', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(osrmRoute(1800, 1500, 2000))))

    const result = await route(INDIRANAGAR, CUBBON).promise
    expect(result.durationSec).toBe(1500)
    expect(urlOf(vi.mocked(fetch).mock.calls[0])).toContain('alternatives=3')
  })

  it('serves a second look at the same departure from cache', async () => {
    setRoutesApiKey('test-key')
    vi.stubGlobal('fetch', vi.fn(async () => json(googleRoute(2400))))

    await route(INDIRANAGAR, CUBBON, DEPART).promise
    await route(INDIRANAGAR, CUBBON, DEPART).promise
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1)
  })

  // Same drive, different evening. Serving the cached one would be the original
  // bug wearing a departure time.
  it('re-measures the same drive for a different departure', async () => {
    setRoutesApiKey('test-key')
    vi.stubGlobal('fetch', vi.fn(async () => json(googleRoute(2400))))

    await route(INDIRANAGAR, CUBBON, DEPART).promise
    await route(INDIRANAGAR, CUBBON, new Date('2026-08-03T03:30:00.000Z')).promise
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(2)
  })
})

describe('matrix', () => {
  it('times candidates with Google when given a departure time', async () => {
    setRoutesApiKey('test-key')
    vi.stubGlobal('fetch', vi.fn(async () => json([
      { originIndex: 0, destinationIndex: 0, duration: '600s', condition: 'ROUTE_EXISTS' },
      { originIndex: 1, destinationIndex: 0, duration: '900s', condition: 'ROUTE_EXISTS' },
    ])))

    expect(await matrix([INDIRANAGAR, KORAMANGALA], [CUBBON], DEPART)).toEqual([[600], [900]])
    expect(urlOf(vi.mocked(fetch).mock.calls[0])).toContain('computeRouteMatrix')
  })

  // The split the suggest flow depends on: the thirty six point grid pass is
  // asked without a departure time, so it must never reach Google and never cost
  // a traffic-aware element.
  it('uses the free OSRM table when no departure time is given', async () => {
    setRoutesApiKey('test-key')
    vi.stubGlobal('fetch', vi.fn(async () => json({ code: 'Ok', durations: [[600]] })))

    expect(await matrix([INDIRANAGAR], [CUBBON])).toEqual([[600]])
    expect(urlOf(vi.mocked(fetch).mock.calls[0])).toContain('router.project-osrm.org')
  })

  it('chunks to Google\'s traffic-aware element cap', async () => {
    setRoutesApiKey('test-key')
    // Two origins caps a request at 50 destinations, so 60 candidates is two.
    const candidates = Array.from({ length: 60 }, (_, index) => ({ lat: 12.9 + index / 1000, lng: 77.6 }))
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { origins: unknown[]; destinations: unknown[] }
      expect(body.origins.length * body.destinations.length).toBeLessThanOrEqual(100)
      return json(body.origins.flatMap((_, row) => body.destinations.map((__, column) => ({
        originIndex: row, destinationIndex: column, duration: '600s', condition: 'ROUTE_EXISTS',
      }))))
    }))

    const result = await matrix([INDIRANAGAR, KORAMANGALA], candidates, DEPART)
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(2)
    expect(result).toHaveLength(2)
    expect(result[0]).toHaveLength(60)
  })

  // A mistyped key should cost the ranking its traffic accuracy, not cost the
  // search its results. The panel says which of the two happened.
  it('falls back to the free-flow table when Google refuses', async () => {
    setRoutesApiKey('bad-key')
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) =>
      String(input).includes('routes.googleapis.com')
        ? json({ error: { message: 'API key not valid.' } }, 400)
        : json({ code: 'Ok', durations: [[600]] })))

    expect(await matrix([INDIRANAGAR], [CUBBON], DEPART)).toEqual([[600]])
    expect(trafficFallbackReason()).toMatch(/API key not valid/)
  })
})

describe('rankCandidates', () => {
  const candidate = (id: string, saved = false): Venue => ({ id, name: id, lat: 12.9, lng: 77.6, kind: 'sports', saved })

  it('drops any candidate that is unreachable for someone', () => {
    const ranked = rankCandidates(
      [candidate('reachable'), candidate('unreachable')],
      [[600, null], [700, 900]],
      'fairest', {}, ['a', 'b'], 'poi',
    )
    expect(ranked.map((item) => item.id)).toEqual(['reachable'])
  })

  // lowTotal is [10, 1000]: 1010 total but a 1000s worst trip.
  // lowWorst  is [500, 520]: 1020 total but only a 520s worst trip.
  // Somebody eating a 1000s drive so the group's sum looks 10s better is the
  // trade `total` used to offer, and nobody chose it.
  const competing: (number | null)[][] = [[10, 500], [1000, 520]]
  const pair = [candidate('lowTotal'), candidate('lowWorst')]

  it('scores fairest by the worst single trip, not the total', () => {
    const ranked = rankCandidates(pair, competing, 'fairest', {}, ['a', 'b'], 'poi')
    expect(ranked[0].id).toBe('lowWorst')
  })

  it('weights the ledger objective towards whoever is owed travel time', () => {
    // b is owed an hour, so their minutes count double and a venue that is cheap
    // for b wins even though the two are mirror images of each other.
    const cheapForB = [candidate('cheapForA'), candidate('cheapForB')]
    const durations: (number | null)[][] = [[300, 900], [900, 300]]
    const ranked = rankCandidates(cheapForB, durations, 'ledger', { a: 0, b: 3600 }, ['a', 'b'], 'poi')
    expect(ranked[0].id).toBe('cheapForB')
  })

  // The ledger tilts the ranking, it does not take it over. Somebody owed five
  // hours cannot send the group on a two hour drive to shave a minute off their
  // own, which is what an uncapped weight did.
  it('never lets one person weigh more than double', () => {
    const options = [candidate('closeForEveryone'), candidate('closeForBOnly')]
    const durations: (number | null)[][] = [[600, 3000], [700, 600]]
    const ranked = rankCandidates(options, durations, 'ledger', { a: 0, b: 18000 }, ['a', 'b'], 'poi')
    expect(ranked[0].id).toBe('closeForEveryone')
  })

  it('marks saved places as saved whatever source is requested', () => {
    const ranked = rankCandidates([candidate('mine', true)], [[600]], 'fairest', {}, ['a'], 'poi')
    expect(ranked[0].source).toBe('saved')
  })
})
