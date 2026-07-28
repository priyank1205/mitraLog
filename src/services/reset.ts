import { clearRoutingCache } from './cache'
import { FRIENDS_KEY } from './friendsStore'
import { HISTORY_KEY } from './historyStore'
import { ME_KEY } from './meStore'
import { SAVED_PLACES_KEY } from './placesStore'
import { SESSION_KEY } from './sessionStore'

// Every key this app owns, named in one place, so "start over" cannot quietly
// leave one behind and hand somebody a half reset device.
export const OWNED_KEYS = [FRIENDS_KEY, SAVED_PLACES_KEY, HISTORY_KEY, SESSION_KEY, ME_KEY]

// Removing is enough. Each store falls back to its seed when its key is absent,
// so reading back through loadFriends and loadSavedPlaces returns the sample
// group rather than an empty app with no way in.
//
// The routing cache goes with it. It is keyed by coordinates rather than by
// friend, so leaving it behind would keep measurements for homes that no longer
// exist, and the cache has no expiry to eventually clear them out.
export function resetLocalData() {
  for (const key of OWNED_KEYS) {
    try { localStorage.removeItem(key) } catch { /* storage is optional */ }
  }
  clearRoutingCache()
}
