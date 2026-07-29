import type { LatLng, PlaceCandidate } from '../types'
import { searchPlaces } from './geocode'
import { autocompletePlaces, newSessionToken, placeDetails } from './googlePlaces'
import { hasPlacesSearch } from './placesKey'

// The one thing both search boxes talk to.
//
// There are two ways this app can turn typing into a place and they have
// different shapes. Google autocomplete answers with names and place ids, and
// the coordinates arrive later, only for the row somebody picked. The
// OpenStreetMap geocoders answer with coordinates up front. Rather than teach
// every caller both shapes, a suggestion here is "something you can put in a
// list and then choose", and choosing it is async in both cases.
//
// Google is used when there is a key for it and the free geocoders are the
// fallback, not a second opinion: merging two rankings of the same query would
// produce a list ordered by nothing in particular.

export type PlaceSuggestion = {
  id: string
  name: string
  address: string
  /** Present when the source already knew where it was. Google's does not. */
  point?: LatLng
  /** Present on a Google prediction, and the thing coordinates are fetched with. */
  placeId?: string
}

export type SearchSource = 'google' | 'osm'

export type SuggestionResult = { source: SearchSource; suggestions: PlaceSuggestion[] }

/**
 * One character matches most of the city and costs a request to say so. Two is
 * the shortest query worth sending to anything.
 */
export const MIN_QUERY_LENGTH = 2

const isAbort = (error: unknown) => error instanceof DOMException && error.name === 'AbortError'

const fromCandidate = (place: PlaceCandidate): PlaceSuggestion =>
  ({ id: place.id, name: place.name, address: place.address, point: { lat: place.lat, lng: place.lng } })

/**
 * A run of keystrokes and the choice that ends it.
 *
 * Google bills that as one session if every request carries the same token, so
 * the token is held here and rolled once a place has been resolved. The
 * OpenStreetMap path ignores it entirely, which is why the branch lives inside
 * the session rather than in each caller.
 */
export function createSearchSession() {
  let token = ''
  const currentToken = () => (token ||= newSessionToken())
  // Which source the next search would use. Not a method, so a caller that
  // destructures the session does not get a broken `this`.
  const source = (): SearchSource => (hasPlacesSearch() ? 'google' : 'osm')

  return {
    /** Which source a search would go to, for interfaces that say what they searched. */
    source,

    async suggest(query: string, signal?: AbortSignal): Promise<SuggestionResult> {
      const trimmed = query.trim()
      if (trimmed.length < MIN_QUERY_LENGTH) return { source: source(), suggestions: [] }

      if (hasPlacesSearch()) {
        try {
          const found = await autocompletePlaces(trimmed, currentToken(), signal)
          return {
            source: 'google',
            suggestions: found.map((suggestion) => ({
              id: `google-${suggestion.placeId}`,
              name: suggestion.name,
              address: suggestion.address,
              placeId: suggestion.placeId,
            })),
          }
        } catch (error) {
          // A cancelled request is not a failed provider. Anything else falls
          // through to the geocoders: a worse list beats an error message, and
          // the two failures that get here are a key Google will not accept and
          // a network that is having a bad minute.
          if (isAbort(error)) throw error
        }
      }

      const places = await searchPlaces(trimmed)
      return { source: 'osm', suggestions: places.map(fromCandidate) }
    },

    /**
     * The coordinates for a chosen suggestion, and the end of the billing
     * session. Throws if Google refuses, because a venue without a location is
     * not something the caller can do anything with.
     */
    async resolve(suggestion: PlaceSuggestion, signal?: AbortSignal): Promise<PlaceCandidate> {
      if (suggestion.point) {
        return { id: suggestion.id, name: suggestion.name, address: suggestion.address, ...suggestion.point }
      }
      if (!suggestion.placeId) throw new Error('That result has no location')
      const place = await placeDetails(suggestion.placeId, currentToken(), signal)
      // Rolled only on success. A failed details call has not closed the session
      // with Google, so the next attempt should still be part of it.
      token = ''
      return place
    },

    /** Abandon the current session, so the next keystroke starts a new one. */
    reset() {
      token = ''
    },
  }
}

export type SearchSession = ReturnType<typeof createSearchSession>
