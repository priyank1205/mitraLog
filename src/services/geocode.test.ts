import { afterEach, describe, expect, it, vi } from 'vitest'
import { searchPlaces, searchPlacesDeep } from './geocode'

afterEach(() => { vi.unstubAllGlobals() })

const photonFeature = (name: string, lng: number, lat: number) =>
  ({ geometry: { coordinates: [lng, lat] }, properties: { name, city: 'Bengaluru' } })

const nominatimEntry = (place_id: number, display_name: string, lat: string, lon: string) =>
  ({ place_id, display_name, lat, lon })

function stubRoutes(handlers: { photon?: unknown; nominatim?: unknown; overpass?: unknown }) {
  const calls: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const url = String(input)
    calls.push(url)
    if (url.includes('photon')) {
      if (handlers.photon === undefined) return new Response('nope', { status: 503 })
      return new Response(JSON.stringify(handlers.photon), { status: 200 })
    }
    if (url.includes('nominatim')) {
      if (handlers.nominatim === undefined) return new Response('nope', { status: 503 })
      return new Response(JSON.stringify(handlers.nominatim), { status: 200 })
    }
    return new Response(JSON.stringify(handlers.overpass ?? { elements: [] }), { status: 200 })
  }))
  return calls
}

describe('searchPlaces', () => {
  // The old code returned on any non-empty Photon response, so a single weak hit
  // suppressed Nominatim entirely. Photon and Nominatim index the same
  // OpenStreetMap data but rank it very differently.
  it('tops up a thin Photon result set from Nominatim', async () => {
    stubRoutes({
      photon: { features: [photonFeature('Only hit', 77.60, 12.97)] },
      nominatim: [nominatimEntry(1, 'Second place, Bengaluru', '12.98', '77.61')],
    })
    const places = await searchPlaces('church street')
    expect(places.map((place) => place.name)).toEqual(['Only hit', 'Second place'])
  })

  it('does not call Nominatim when Photon is confident', async () => {
    const calls = stubRoutes({
      photon: { features: Array.from({ length: 6 }, (_, index) => photonFeature(`Hit ${index}`, 77.6 + index / 100, 12.97)) },
      nominatim: [nominatimEntry(1, 'Should not appear', '12.98', '77.61')],
    })
    const places = await searchPlaces('indiranagar')
    expect(places).toHaveLength(6)
    expect(calls.some((url) => url.includes('nominatim'))).toBe(false)
  })

  it('falls back to Nominatim when Photon fails outright', async () => {
    stubRoutes({ nominatim: [nominatimEntry(1, 'Fallback place, Bengaluru', '12.98', '77.61')] })
    const places = await searchPlaces('somewhere')
    expect(places.map((place) => place.name)).toEqual(['Fallback place'])
  })

  it('reports failure when both sources are down', async () => {
    stubRoutes({})
    await expect(searchPlaces('somewhere')).rejects.toThrow(/unavailable/i)
  })

  it('collapses the same place returned by both sources', async () => {
    stubRoutes({
      photon: { features: [photonFeature('Cubbon Park', 77.5929, 12.9763)] },
      nominatim: [nominatimEntry(1, 'Cubbon Park, Bengaluru', '12.97631', '77.59288')],
    })
    const places = await searchPlaces('cubbon')
    expect(places).toHaveLength(1)
  })

  it('sends a bounding box to Photon so it cannot rank another continent first', async () => {
    const calls = stubRoutes({ photon: { features: [] }, nominatim: [] })
    await searchPlaces('mg road')
    expect(calls[0]).toContain('bbox=')
  })
})

describe('searchPlacesDeep', () => {
  it('constrains the regex with POI tag filters', async () => {
    // Without a tag filter this query scans every named object in the box and
    // returns 504 from the public server. The filters are load bearing.
    const calls = stubRoutes({ overpass: { elements: [] } })
    await searchPlacesDeep('zion')
    const body = calls.join('')
    expect(body).toBeTruthy()
    for (const key of ['amenity', 'shop', 'leisure', 'tourism', 'office']) {
      expect(decodeURIComponent(String(vi.mocked(fetch).mock.calls[0][1]?.body))).toContain(`"${key}"`)
    }
  })

  it('escapes regex metacharacters so a query cannot break out of the pattern', async () => {
    stubRoutes({ overpass: { elements: [] } })
    await searchPlacesDeep('a"](node;out;//')
    const body = decodeURIComponent(String(vi.mocked(fetch).mock.calls[0][1]?.body))
    expect(body).not.toContain('a"](node;out;//')
    expect(body).toContain('\\"')
  })

  it('ignores queries too short to be worth the wait', async () => {
    const calls = stubRoutes({ overpass: { elements: [] } })
    await expect(searchPlacesDeep('ab')).resolves.toEqual([])
    expect(calls).toHaveLength(0)
  })

  it('reads way centres, not just nodes', async () => {
    stubRoutes({
      overpass: {
        elements: [
          { type: 'way', id: 1, center: { lat: 12.96, lon: 77.63 }, tags: { name: 'Domlur Club', leisure: 'sports_centre' } },
          { type: 'node', id: 2, lat: 12.97, lon: 77.64, tags: { name: 'Stay Fit' } },
        ],
      },
    })
    const places = await searchPlacesDeep('club')
    expect(places).toHaveLength(2)
    expect(places.every((place) => Number.isFinite(place.lng))).toBe(true)
  })
})
