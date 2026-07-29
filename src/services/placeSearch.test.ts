import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSearchSession } from './placeSearch'
import { resetPlacesSearchLatch, setPlacesApiKey } from './placesKey'

beforeEach(() => {
  localStorage.clear()
  resetPlacesSearchLatch()
})

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
  resetPlacesSearchLatch()
})

const googlePrediction = (placeId: string, main: string, secondary: string) => ({
  placePrediction: {
    placeId,
    text: { text: `${main}, ${secondary}` },
    structuredFormat: { mainText: { text: main }, secondaryText: { text: secondary } },
  },
})

/** Routes every URL this module can reach, so a stray call is visible rather than silent. */
function stubEverything(handlers: {
  autocomplete?: () => Response
  details?: () => Response
  photon?: unknown
  nominatim?: unknown
}) {
  const calls: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const url = String(input)
    calls.push(url)
    if (url.includes('places:autocomplete')) return handlers.autocomplete?.() ?? new Response('{}', { status: 500 })
    if (url.includes('places.googleapis.com/v1/places/')) return handlers.details?.() ?? new Response('{}', { status: 500 })
    if (url.includes('photon')) {
      if (handlers.photon === undefined) return new Response('nope', { status: 503 })
      return new Response(JSON.stringify(handlers.photon), { status: 200 })
    }
    if (url.includes('nominatim')) {
      if (handlers.nominatim === undefined) return new Response('nope', { status: 503 })
      return new Response(JSON.stringify(handlers.nominatim), { status: 200 })
    }
    return new Response('{}', { status: 404 })
  }))
  return calls
}

const photon = { features: [{ geometry: { coordinates: [77.60, 12.97] }, properties: { name: 'Church Street', city: 'Bengaluru' } }] }

describe('a search session without a Places key', () => {
  it('uses the OpenStreetMap geocoders and hands back coordinates directly', async () => {
    const calls = stubEverything({ photon, nominatim: [] })
    const session = createSearchSession()
    const found = await session.suggest('church street')
    expect(found.source).toBe('osm')
    expect(found.suggestions[0].point).toEqual({ lat: 12.97, lng: 77.60 })
    expect(calls.some((url) => url.includes('googleapis'))).toBe(false)
  })

  // The geocoders already know where everything is, so choosing a row must not
  // cost a round trip.
  it('resolves a chosen place without another request', async () => {
    stubEverything({ photon, nominatim: [] })
    const session = createSearchSession()
    const found = await session.suggest('church street')
    const before = vi.mocked(fetch).mock.calls.length
    const place = await session.resolve(found.suggestions[0])
    expect(place.lat).toBe(12.97)
    expect(vi.mocked(fetch).mock.calls).toHaveLength(before)
  })
})

describe('a search session with a Places key', () => {
  beforeEach(() => { setPlacesApiKey('test-key') })

  it('completes against Google and fetches coordinates only for the chosen row', async () => {
    const calls = stubEverything({
      autocomplete: () => new Response(JSON.stringify({
        suggestions: [googlePrediction('ChIJ1', 'Toit', 'Indiranagar'), googlePrediction('ChIJ2', 'Toit Cafe', 'Whitefield')],
      }), { status: 200 }),
      details: () => new Response(JSON.stringify({
        id: 'ChIJ1', displayName: { text: 'Toit' }, formattedAddress: '100 Feet Rd, Indiranagar', location: { latitude: 12.9784, longitude: 77.6408 },
      }), { status: 200 }),
    })
    const session = createSearchSession()
    const found = await session.suggest('toit')
    expect(found.source).toBe('google')
    expect(found.suggestions.map((suggestion) => suggestion.name)).toEqual(['Toit', 'Toit Cafe'])
    expect(found.suggestions.every((suggestion) => suggestion.point === undefined)).toBe(true)

    const place = await session.resolve(found.suggestions[0])
    expect(place).toMatchObject({ name: 'Toit', lat: 12.9784, lng: 77.6408 })
    expect(calls.filter((url) => url.includes('places.googleapis.com/v1/places/'))).toHaveLength(1)
  })

  // One token across a run of keystrokes plus the details call that ends it is
  // what Google bills as a single session. A new token per request bills each
  // keystroke on its own.
  it('holds one session token across keystrokes and rolls it after a choice', async () => {
    const tokens: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('places:autocomplete')) {
        tokens.push(JSON.parse(String(init?.body)).sessionToken)
        return new Response(JSON.stringify({ suggestions: [googlePrediction('ChIJ1', 'Toit', 'Indiranagar')] }), { status: 200 })
      }
      tokens.push(new URL(url).searchParams.get('sessionToken') ?? '')
      return new Response(JSON.stringify({ id: 'ChIJ1', displayName: { text: 'Toit' }, location: { latitude: 12.9, longitude: 77.6 } }), { status: 200 })
    }))

    const session = createSearchSession()
    const first = await session.suggest('to')
    await session.suggest('toi')
    await session.resolve((await session.suggest('toit')).suggestions[0])
    expect(new Set(tokens).size).toBe(1)
    expect(first.suggestions).toHaveLength(1)

    await session.suggest('koshy')
    expect(tokens.at(-1)).not.toBe(tokens[0])
  })

  it('falls back to the geocoders when Google refuses the key', async () => {
    const calls = stubEverything({
      autocomplete: () => new Response(JSON.stringify({ error: { message: 'API key not valid' } }), { status: 403 }),
      photon,
      nominatim: [],
    })
    const session = createSearchSession()
    const found = await session.suggest('church street')
    expect(found.source).toBe('osm')
    expect(found.suggestions[0].name).toBe('Church Street')

    // And having been refused once, it stops asking.
    await session.suggest('koshy')
    expect(calls.filter((url) => url.includes('places:autocomplete'))).toHaveLength(1)
  })

  it('reports failure when Google and both geocoders are all down', async () => {
    stubEverything({})
    await expect(createSearchSession().suggest('anything')).rejects.toThrow(/unavailable/i)
  })
})

describe('query length', () => {
  it('does not search on a single character, which matches half the city', async () => {
    const calls = stubEverything({ photon, nominatim: [] })
    const session = createSearchSession()
    expect((await session.suggest('t')).suggestions).toEqual([])
    expect((await session.suggest('  ')).suggestions).toEqual([])
    expect(calls).toHaveLength(0)
  })
})
