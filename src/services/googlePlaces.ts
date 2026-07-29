import type { PlaceCandidate } from '../types'
import { disablePlacesSearch, placesApiKey } from './placesKey'

// Autocomplete, the half of place search that has to keep up with typing.
//
// Places API (New), which is two calls rather than one on purpose. Autocomplete
// returns place ids and text, no coordinates; coordinates cost a Place Details
// call, and that call is only worth making for the one place somebody actually
// picked rather than for the ten they scrolled past. The session token is what
// makes that pair cheap: Google bills a run of autocomplete requests plus the
// details call that closes them as a single session, so the token has to be the
// same string throughout and a fresh one has to start the next search.
//
// This deliberately does not go through `requestQueue`. That queue exists to
// keep a 1.1 second gap between calls to free community servers which will
// otherwise rate limit us. Autocomplete is a paid endpoint designed to be hit on
// a keystroke, and putting it behind a serialised one-a-second queue would make
// it slower than the geocoders it replaces.

const PLACES = 'https://places.googleapis.com/v1'

// The same generous metro box the OpenStreetMap geocoders get, as a bias rather
// than a restriction. Google ranks a biased area up; it does not hide what falls
// outside, which is what a friend who has moved to Chennai needs.
const BIAS_RECTANGLE = {
  low: { latitude: 12.65, longitude: 77.30 },
  high: { latitude: 13.30, longitude: 77.95 },
}

// Only what the list draws and what identifies the row. Everything else on a
// prediction is a field this app never reads and a response it has to parse.
const AUTOCOMPLETE_FIELDS = 'suggestions.placePrediction.placeId,suggestions.placePrediction.text,suggestions.placePrediction.structuredFormat'
// id, displayName, formattedAddress and location are all Essentials-tier fields,
// which is the tier a session token covers. Asking for anything richer here
// would quietly move the call to a dearer SKU for data nothing displays.
const DETAILS_FIELDS = 'id,displayName,formattedAddress,location'

export type GoogleSuggestion = { placeId: string; name: string; address: string }

/** A rejection of the key rather than of the request. Permanent until reload. */
const KEY_REJECTED = new Set([400, 401, 403])

// Google puts the useful part in error.message, and the two failures somebody
// will actually hit — Places API not enabled on the key, and a referrer
// restriction that does not list this site — are unrecognisable from a generic
// "search failed".
function describeError(payload: unknown, status: number): string {
  const message = (payload as { error?: { message?: string } } | null)?.error?.message
  return message ? `Google Places: ${message}` : `Google Places returned ${status}`
}

async function readOrThrow(response: Response) {
  const payload = await response.json().catch(() => null) as unknown
  if (!response.ok) {
    if (KEY_REJECTED.has(response.status)) disablePlacesSearch()
    throw new Error(describeError(payload, response.status))
  }
  return payload
}

/** A session token groups a run of autocomplete calls with the details call that ends it. */
export function newSessionToken(): string {
  try {
    return crypto.randomUUID()
  } catch {
    return `session-${Date.now()}-${Math.random().toString(36).slice(2)}`
  }
}

const text = (value: unknown): string =>
  typeof (value as { text?: unknown } | null)?.text === 'string' ? (value as { text: string }).text : ''

export async function autocompletePlaces(
  input: string,
  sessionToken: string,
  signal?: AbortSignal,
): Promise<GoogleSuggestion[]> {
  const response = await fetch(`${PLACES}/places:autocomplete`, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': placesApiKey(),
      'X-Goog-FieldMask': AUTOCOMPLETE_FIELDS,
    },
    body: JSON.stringify({ input, sessionToken, locationBias: { rectangle: BIAS_RECTANGLE } }),
  })
  const payload = await readOrThrow(response) as {
    suggestions?: Array<{ placePrediction?: { placeId?: string; text?: unknown; structuredFormat?: { mainText?: unknown; secondaryText?: unknown } } }>
  }
  return (payload.suggestions ?? []).flatMap((suggestion) => {
    // Responses also carry `queryPrediction` entries, which are search terms
    // rather than places. There is nothing to put a pin on, so they are dropped.
    const prediction = suggestion.placePrediction
    if (!prediction?.placeId) return []
    const full = text(prediction.text)
    const name = text(prediction.structuredFormat?.mainText) || full
    if (!name) return []
    return [{ placeId: prediction.placeId, name, address: text(prediction.structuredFormat?.secondaryText) || full }]
  })
}

/**
 * The coordinates behind a prediction, fetched once somebody has chosen it.
 *
 * `sessionToken` must be the token the predictions were fetched under, or the
 * session does not close and both halves are billed separately.
 */
export async function placeDetails(
  placeId: string,
  sessionToken: string,
  signal?: AbortSignal,
): Promise<PlaceCandidate> {
  const params = new URLSearchParams({ fields: DETAILS_FIELDS, sessionToken })
  const response = await fetch(`${PLACES}/places/${encodeURIComponent(placeId)}?${params}`, {
    signal,
    headers: {
      'X-Goog-Api-Key': placesApiKey(),
      'X-Goog-FieldMask': DETAILS_FIELDS,
    },
  })
  const payload = await readOrThrow(response) as {
    id?: string
    displayName?: unknown
    formattedAddress?: string
    location?: { latitude?: number; longitude?: number }
  }
  const lat = payload.location?.latitude
  const lng = payload.location?.longitude
  if (typeof lat !== 'number' || typeof lng !== 'number') throw new Error('Google Places gave no location for that')
  const name = text(payload.displayName) || payload.formattedAddress || 'Unnamed place'
  return { id: `google-${payload.id ?? placeId}`, name, address: payload.formattedAddress || name, lat, lng }
}
