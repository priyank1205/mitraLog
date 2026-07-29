// Where the Google Places key comes from.
//
// Same bargain as the Routes key next door: a Maps key in a static site is
// visible however it gets there, so the protection is an HTTP referrer
// restriction on the key itself rather than secrecy about its value. The build
// bakes one in if CI was given one, and a device can point the app at its own
// quota without rebuilding anything.
//
// Most people have one Google Maps Platform key with several APIs enabled on it,
// so an unset Places key falls back to the Routes one rather than making
// somebody paste the same string into two boxes. A key that turns out to be
// restricted to Routes only is not a disaster: the first rejection latches
// Places off for this page load and search goes back to the free geocoders.

import { routesApiKey } from './routesKey'

const STORAGE_KEY = 'weekend-meetup-places-key'

const built = (import.meta.env.VITE_GOOGLE_PLACES_KEY ?? '').trim()

function stored(): string {
  try { return (localStorage.getItem(STORAGE_KEY) ?? '').trim() } catch { return '' }
}

/**
 * A key rejected once will be rejected on every keystroke after it, and this
 * runs on every keystroke. Held in memory only, so reloading after fixing the
 * key's API restrictions is enough to try again.
 */
let latchedOff = false

/** The device's own key, then the build's, then whatever Routes is using. */
export function placesApiKey(): string {
  return stored() || built || routesApiKey()
}

export function setPlacesApiKey(value: string) {
  try {
    const trimmed = value.trim()
    if (trimmed) localStorage.setItem(STORAGE_KEY, trimmed)
    else localStorage.removeItem(STORAGE_KEY)
  } catch { /* storage is optional */ }
  latchedOff = false
}

/** Whether autocomplete should be attempted at all. Everything upstream branches on this. */
export const hasPlacesSearch = () => !latchedOff && placesApiKey() !== ''

/**
 * Called when Google rejects the key itself rather than the request. Stops the
 * app spending a round trip per keystroke on an answer that cannot come.
 */
export function disablePlacesSearch() {
  latchedOff = true
}

/** Test seam. Production never re-enables within a page load. */
export function resetPlacesSearchLatch() {
  latchedOff = false
}

/** For the settings sheet, which should say whose quota is being spent. */
export const placesKeySource = (): 'device' | 'build' | 'routes' | 'none' =>
  stored() ? 'device' : built ? 'build' : routesApiKey() ? 'routes' : 'none'
