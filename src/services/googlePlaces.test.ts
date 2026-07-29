import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { autocompletePlaces, placeDetails } from './googlePlaces'
import { hasPlacesSearch, resetPlacesSearchLatch, setPlacesApiKey } from './placesKey'

beforeEach(() => {
  localStorage.clear()
  resetPlacesSearchLatch()
  setPlacesApiKey('test-key')
})

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
  resetPlacesSearchLatch()
})

const stub = (payload: unknown, status = 200) => {
  const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
    new Response(JSON.stringify(payload), { status }))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const prediction = (placeId: string, main: string, secondary: string) => ({
  placePrediction: {
    placeId,
    text: { text: `${main}, ${secondary}` },
    structuredFormat: { mainText: { text: main }, secondaryText: { text: secondary } },
  },
})

describe('autocompletePlaces', () => {
  it('reads the structured name and address off a prediction', async () => {
    stub({ suggestions: [prediction('ChIJ1', 'Toit', 'Indiranagar, Bengaluru')] })
    const found = await autocompletePlaces('toit', 'session-1')
    expect(found).toEqual([{ placeId: 'ChIJ1', name: 'Toit', address: 'Indiranagar, Bengaluru' }])
  })

  // Autocomplete also answers with search terms rather than places. There is
  // nothing to put a pin on, so a row for one would be a dead end in the list.
  it('drops query predictions, which have no place to resolve to', async () => {
    stub({ suggestions: [prediction('ChIJ1', 'Toit', 'Indiranagar'), { queryPrediction: { text: { text: 'toit brewpub' } } }] })
    const found = await autocompletePlaces('toit', 'session-1')
    expect(found).toHaveLength(1)
  })

  it('biases to Bengaluru without excluding what falls outside it', async () => {
    const fetchMock = stub({ suggestions: [] })
    await autocompletePlaces('mg road', 'session-1')
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body))
    expect(body.locationBias.rectangle.low).toEqual({ latitude: 12.65, longitude: 77.30 })
    expect(body.locationRestriction).toBeUndefined()
  })

  it('carries the session token, which is what makes the pair one billed session', async () => {
    const fetchMock = stub({ suggestions: [] })
    await autocompletePlaces('toit', 'session-abc')
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).sessionToken).toBe('session-abc')
  })

  // A key Google will not accept is rejected identically on every keystroke
  // after the first, and this runs on every keystroke.
  it('latches search off when the key itself is refused', async () => {
    stub({ error: { message: 'Places API has not been used in project 1 before' } }, 403)
    await expect(autocompletePlaces('toit', 'session-1')).rejects.toThrow(/Places API has not been used/)
    expect(hasPlacesSearch()).toBe(false)
  })

  it('leaves search on when the failure was the server having a bad minute', async () => {
    stub({ error: { message: 'internal' } }, 500)
    await expect(autocompletePlaces('toit', 'session-1')).rejects.toThrow(/Google Places/)
    expect(hasPlacesSearch()).toBe(true)
  })
})

describe('placeDetails', () => {
  it('turns a place id into somewhere with coordinates', async () => {
    stub({
      id: 'ChIJ1',
      displayName: { text: 'Toit' },
      formattedAddress: '298, 100 Feet Rd, Indiranagar, Bengaluru',
      location: { latitude: 12.9784, longitude: 77.6408 },
    })
    const place = await placeDetails('ChIJ1', 'session-1')
    expect(place).toEqual({
      id: 'google-ChIJ1',
      name: 'Toit',
      address: '298, 100 Feet Rd, Indiranagar, Bengaluru',
      lat: 12.9784,
      lng: 77.6408,
    })
  })

  // Rounding a missing coordinate into a plausible looking pin is worse than
  // saying the lookup failed: the map would show a place at the equator.
  it('refuses a response with no location rather than inventing one', async () => {
    stub({ id: 'ChIJ1', displayName: { text: 'Toit' } })
    await expect(placeDetails('ChIJ1', 'session-1')).rejects.toThrow(/no location/i)
  })

  it('sends the session token so the run of predictions is billed once', async () => {
    stub({ id: 'ChIJ1', displayName: { text: 'Toit' }, location: { latitude: 12.9, longitude: 77.6 } })
    await placeDetails('ChIJ1', 'session-abc')
    expect(String(vi.mocked(fetch).mock.calls[0][0])).toContain('sessionToken=session-abc')
  })
})
