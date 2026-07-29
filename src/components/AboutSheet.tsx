import { useState } from 'react'
import { formatBytes } from '../services/format'
import { placesApiKey, placesKeySource, setPlacesApiKey } from '../services/placesKey'
import { keySource, routesApiKey, setRoutesApiKey } from '../services/routesKey'
import { Sheet } from './Sheet'
import { Button } from './ui/Button'
import { Field } from './ui/Field'

type Props = {
  cacheBytes: number
  onClearCache: () => void
  onReset: () => void
  onClose: () => void
}

// What used to be Settings, minus everything that was really a route to another
// screen. Manage friends and Saved places were two taps deep behind a gear here;
// they are top level now, which leaves this sheet with the only thing it was
// ever actually about: what the app is storing and where the numbers come from.
export function AboutSheet({ cacheBytes, onClearCache, onReset, onClose }: Props) {
  const [confirmingReset, setConfirmingReset] = useState(false)
  const [key, setKey] = useState(() => (keySource() === 'device' ? routesApiKey() : ''))
  const [savedKey, setSavedKey] = useState(false)
  const [placesKey, setPlacesKey] = useState(() => (placesKeySource() === 'device' ? placesApiKey() : ''))
  const [savedPlacesKey, setSavedPlacesKey] = useState(false)
  const source = keySource()
  const placesSource = placesKeySource()

  const applyKey = () => {
    setRoutesApiKey(key)
    setSavedKey(true)
    // Times already on screen were measured by whichever service was configured
    // a moment ago, and there is no honest way to relabel them in place.
    window.location.reload()
  }

  // No reload for this one. Nothing on screen was produced by the place search,
  // so there is nothing standing behind it that would become a lie; the next
  // keystroke in a search box picks the new key up.
  const applyPlacesKey = () => {
    setPlacesApiKey(placesKey)
    setSavedPlacesKey(true)
  }

  const placesPlaceholder = placesSource === 'build' ? 'Using the built-in key'
    : placesSource === 'routes' ? 'Using the Routes key above'
    : 'AIza…'

  return <Sheet
    title="About and data"
    intro="Everything this app knows lives in this browser. There is no account and no server holding a copy."
    onClose={onClose}
  >
    <div className="sheet-section">
      <h3>Driving times</h3>
      <p>
        {source === 'none'
          ? 'Without a key, times come from the free OSRM server. It has no traffic data and no notion of a departure time, so a Saturday evening drive and an empty road at 4am come back as the same number, and the hour in the plan changes nothing.'
          : 'Times come from the Google Routes API, measured for the hour in the plan using live and historical traffic. That is the same model the Google Maps app uses, so the numbers should match what it shows you for the same departure time.'}
      </p>
      <p>
        A key here is stored on this device only and is used for this browser's requests.
        {source === 'build' && ' This app was built with one already, so leaving the box empty is fine.'}
      </p>
      <Field
        label="Google Routes API key"
        hint="Needs the Routes API enabled. Restrict it to this site's referrer: a key in a web page is always visible, so the restriction is what protects it, not secrecy."
      >
        {(props) => <input
          {...props}
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={key}
          placeholder={source === 'build' ? 'Using the built-in key' : 'AIza…'}
          onChange={(event) => { setKey(event.target.value); setSavedKey(false) }}
        />}
      </Field>
      <div className="sheet-actions">
        <Button onClick={applyKey} disabled={savedKey}>{savedKey ? 'Saved' : 'Save key and reload'}</Button>
      </div>
    </div>

    <div className="sheet-section">
      <h3>Searching for places</h3>
      <p>
        {placesSource === 'none'
          ? 'Without a key, venue and address search comes from the free OpenStreetMap geocoders. They are thin on Indian shops, restaurants and apartment blocks, which is why there is a slower "search harder" pass behind the results.'
          : 'Venue and address search comes from Google Places, so what you type completes against the same index the Google Maps app searches. If Google refuses the key, search quietly falls back to the free OpenStreetMap geocoders.'}
      </p>
      <p>
        {placesSource === 'routes'
          ? 'The Routes key above is being used for this too. That works if Places API (New) is enabled on it; otherwise put a separate key here.'
          : 'A key here is stored on this device only and is used for this browser’s requests.'}
        {placesSource === 'build' && ' This app was built with one already, so leaving the box empty is fine.'}
      </p>
      <Field
        label="Google Places API key"
        hint="Needs Places API (New) enabled. Restrict it to this site's referrer: a key in a web page is always visible, so the restriction is what protects it, not secrecy."
      >
        {(props) => <input
          {...props}
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={placesKey}
          placeholder={placesPlaceholder}
          onChange={(event) => { setPlacesKey(event.target.value); setSavedPlacesKey(false) }}
        />}
      </Field>
      <div className="sheet-actions">
        <Button onClick={applyPlacesKey} disabled={savedPlacesKey}>{savedPlacesKey ? 'Saved' : 'Save key'}</Button>
      </div>
    </div>

    <div className="sheet-section">
      <h3>Cached routes</h3>
      <p>
        Free-flow routes are cached permanently, because homes do not move. This is what makes
        toggling people instant after the first couple of weekends. They are cleared automatically
        when a home changes or a friend is deleted.
      </p>
      <p>
        Traffic-aware routes cannot be kept that way, because they are answers about one particular
        quarter of an hour. They are cached for the departure time they were measured for and
        dropped once that time has passed.
      </p>
      <div className="sheet-actions">
        <Button variant="danger" onClick={onClearCache}>Clear {formatBytes(cacheBytes)} of cached routes</Button>
      </div>
    </div>

    <div className="sheet-section">
      <h3>Sources</h3>
      <p>
        {source === 'none' ? 'Driving times from OSRM, free flow and without traffic.' : 'Driving times from the Google Routes API, with traffic for the chosen departure time.'}
        {placesSource === 'none' ? ' Place search from Photon and Nominatim.' : ' Place search from Google Places.'}
        {' '}Map tiles and place data © OpenStreetMap contributors. Personal, non-commercial use only.
      </p>
    </div>

    <div className="sheet-section">
      <h3>Start over</h3>
      <p>
        Removes the friends, saved places, logged meetups and current plan held on this device,
        along with every cached route and the name you tapped on an invite, and puts the sample
        group back.
      </p>
      {confirmingReset ? <div className="confirm-row">
        <span>This cannot be undone. Export the friend list first if you want to keep it.</span>
        <Button variant="danger" onClick={onReset}>Delete it all</Button>
        <Button onClick={() => setConfirmingReset(false)}>Keep it</Button>
      </div> : <div className="sheet-actions">
        <Button variant="danger" onClick={() => setConfirmingReset(true)}>Reset this device</Button>
      </div>}
    </div>
  </Sheet>
}
