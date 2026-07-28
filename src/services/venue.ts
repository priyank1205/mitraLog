import type { Venue, VenueKind } from '../types'
import { toLatLng } from './coords'

// A venue arrives from four places that all lie: Overpass, Nominatim, a saved
// list in localStorage and, since the organiser's plan stopped living in the
// URL, the session the app restores on load. Two of those are hand editable.
//
// The rules were written out once in the saved places store and would have been
// written out a second time for the session, which is how two readers of the
// same shape drift apart. There is one reader.

export const VENUE_KINDS: VenueKind[] = ['home', 'sports', 'restaurant', 'cafe', 'park', 'other']

export function readVenue(entry: unknown): Venue | null {
  const record = entry as Partial<Venue> | null
  const point = toLatLng(record)
  const name = typeof record?.name === 'string' ? record.name.trim() : ''
  if (!point || !name || typeof record?.id !== 'string' || !record.id) return null
  const kind = VENUE_KINDS.includes(record.kind as VenueKind) ? record.kind as VenueKind : 'other'
  return { id: record.id, name, ...point, kind, saved: Boolean(record.saved) }
}
