import { savedVenues as seedVenues } from '../config/friends'
import type { Venue } from '../types'
import { readVenue } from './venue'

export const SAVED_PLACES_KEY = 'weekend-meetup-saved-places'

// OpenStreetMap does not index most Bengaluru businesses, apartment complexes or
// informal landmarks, and no free geocoder can return data that is not in the
// underlying database. The group's own list is the only coverage that reliably
// improves over time, so it is stored rather than hardcoded.
export function loadSavedPlaces(): Venue[] {
  try {
    const stored = localStorage.getItem(SAVED_PLACES_KEY)
    if (stored === null) return structuredClone(seedVenues)
    const parsed = JSON.parse(stored) as unknown
    if (!Array.isArray(parsed)) return structuredClone(seedVenues)
    return parsed.flatMap((entry) => {
      const venue = readVenue(entry)
      // Everything in this list is saved by definition, whatever the stored
      // record happens to claim.
      return venue ? [{ ...venue, saved: true }] : []
    })
  } catch {
    return structuredClone(seedVenues)
  }
}

export function saveSavedPlaces(places: Venue[]) {
  try { localStorage.setItem(SAVED_PLACES_KEY, JSON.stringify(places)) } catch { /* storage is optional */ }
}
