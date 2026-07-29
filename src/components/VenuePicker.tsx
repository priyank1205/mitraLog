import { useState } from 'react'
import { usePlaceSearch } from '../hooks/usePlaceSearch'
import { searchPlacesDeep } from '../services/geocode'
import type { PlaceSuggestion } from '../services/placeSearch'
import type { Friend, PlaceCandidate, Venue } from '../types'
import { Button } from './ui/Button'
import { Field } from './ui/Field'

type DeepState = 'idle' | 'loading' | 'done' | 'error'

type Props = {
  friends: Friend[]
  savedPlaces: Venue[]
  onChoose: (venue: Venue) => void
  onChooseHome: (friend: Friend) => void
  onPickOnMap: () => void
}

const placeVenue = (place: PlaceCandidate): Venue =>
  ({ id: place.id, name: place.name, lat: place.lat, lng: place.lng, kind: 'other', saved: false })

const coordKey = (place: { lat: number; lng: number }) => `${place.lat.toFixed(4)},${place.lng.toFixed(4)}`

// One place to answer one question: where are we meeting.
//
// There were five answers to it and they were scattered across the screen. A
// search box, a row of friend homes, a row of saved places, a deep search that
// appeared only after a search had already returned, and a long press on the map
// that nothing told you about. Each was reasonable on its own; together they
// meant the app never showed you everything it knew how to find.
//
// The order is deliberate. Search first, because that is what somebody with a
// place in mind reaches for. The things you have already told us about
// underneath, because that is what somebody without one reaches for. The map
// last, because it is the answer for a place no search has ever heard of, and
// that is the rarest case even if it is the most reliable one.
export function VenuePicker({ friends, savedPlaces, onChoose, onChooseHome, onPickOnMap }: Props) {
  const { query, setQuery, results, state, source, resolvingId, resolveError, choose, addResults } = usePlaceSearch()
  const [deep, setDeep] = useState<DeepState>('idle')

  const pick = async (suggestion: PlaceSuggestion) => {
    const place = await choose(suggestion)
    if (place) onChoose(placeVenue(place))
  }

  const runDeepSearch = async () => {
    setDeep('loading')
    try {
      const found = await searchPlacesDeep(query)
      const known = new Set(results.flatMap((place) => place.point ? [coordKey(place.point)] : []))
      addResults(found
        .filter((place) => !known.has(coordKey(place)))
        .map((place) => ({ id: place.id, name: place.name, address: place.address, point: { lat: place.lat, lng: place.lng } })))
      setDeep('done')
    } catch {
      setDeep('error')
    }
  }

  return <div className="venue-picker">
    <Field label="Where">
      {(props) => <input
        {...props}
        type="search"
        value={query}
        onChange={(event) => { setQuery(event.target.value); setDeep('idle') }}
        placeholder="Search for a venue"
      />}
    </Field>

    {state === 'loading' && <p className="search-note">Searching Bengaluru</p>}
    {state === 'empty' && <p className="search-note">Nothing found for that.</p>}
    {state === 'error' && <p className="inline-error">Search is unavailable. Try a saved place, or drop a pin on the map.</p>}
    {state === 'results' && <div className="search-results">
      {results.map((result) => <button
        key={result.id}
        type="button"
        disabled={Boolean(resolvingId)}
        onClick={() => void pick(result)}
      >
        <b>{result.name}</b>
        <span>{resolvingId === result.id ? 'Looking that up…' : result.address}</span>
      </button>)}
    </div>}
    {resolveError && <p className="inline-error">{resolveError}</p>}

    {/* Deep search is a scan of OpenStreetMap, so it is only an answer to
        "not there?" when OpenStreetMap is what answered. It stays behind a
        deliberate tap and says what it costs: 15 to 20 seconds of a free
        server's time, and it sometimes gives up. Google's autocomplete already
        covers the ground it was built to cover. */}
    {source === 'osm' && (state === 'empty' || state === 'results') && <div className="deep-search">
      {deep === 'idle' && <button type="button" onClick={runDeepSearch}>Not there? Search harder, takes about 20 seconds</button>}
      {deep === 'loading' && <p className="search-note">Matching that text against every named venue in Bengaluru. This is slow, and it sometimes gives up.</p>}
      {deep === 'done' && <p className="search-note">That is everything OpenStreetMap has under that name. If it is still missing, drop a pin on the map and save the place yourself.</p>}
      {deep === 'error' && <p className="inline-error">The free search server was busy and gave up. Try again in a minute, or drop a pin on the map instead.</p>}
    </div>}

    <div className="picker-sources">
      {!!savedPlaces.length && <div className="picker-row" role="group" aria-label="Saved places">
        <span className="picker-row-label">Saved</span>
        <div className="picker-chips">
          {savedPlaces.map((place) => <button key={place.id} type="button" onClick={() => onChoose(place)}>{place.name}</button>)}
        </div>
      </div>}

      {/* The row label is a heading, not a name: a screen reader reaching this
          button hears "Karthik's home", not "Karthik" and a column it cannot see.
          A heading over nobody is worse than no heading, so an empty group drops
          the row rather than printing "Homes" over a gap. */}
      {!!friends.length && <div className="picker-row" role="group" aria-label="Friends' homes">
        <span className="picker-row-label">Homes</span>
        <div className="picker-chips">
          {friends.map((friend) => <button
            key={friend.id}
            type="button"
            onClick={() => onChooseHome(friend)}
            aria-label={`${friend.name}'s home`}
          >
            <i style={{ background: friend.color }} />
            {friend.name}
          </button>)}
        </div>
      </div>}

      <Button className="pin-button" onClick={onPickOnMap}>Drop a pin on the map</Button>
    </div>
  </div>
}
