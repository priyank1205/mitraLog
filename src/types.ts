export type LatLng = { lat: number; lng: number }

export type PlaceCandidate = LatLng & { id: string; name: string; address: string }

export type Friend = {
  id: string
  name: string
  color: string
  home: LatLng & { label: string }
  active: boolean
}

export type VenueKind = 'home' | 'sports' | 'restaurant' | 'cafe' | 'park' | 'other'

export type Venue = LatLng & {
  id: string
  name: string
  kind: VenueKind
  saved: boolean
}

export type RouteResult = {
  friendId: string
  durationSec?: number
  distanceM?: number
  geometry?: GeoJSON.LineString
  status: 'ok' | 'pending' | 'failed'
  error?: string
  /**
   * Whether the time was measured for the plan's departure time with traffic, or
   * is a free-flow estimate that would read the same at 4am. The interface has
   * to be able to tell the two apart, because the numbers cannot.
   */
  traffic?: boolean
}

export type Meetup = {
  id: string
  // When the meetup was logged.
  dateISO: string
  // When the group actually met, once a plan carries a time.
  whenISO?: string
  venueId: string
  // A POI id is "poi-12345" and a dropped pin id is a coordinate pair, so
  // neither can be turned back into something the group would recognise later.
  venueName: string
  venue: LatLng
  attendeeIds: string[]
  durationsSec: Record<string, number>
}

// Shortest worst trip, and shortest worst trip tilted towards whoever the
// ledger says is owed. There used to be a third, `total`, which is the objective
// that lets one person eat an hour so the group's sum looks good, and it was
// offered in a dropdown that asked people to choose a scoring function before
// they were allowed to see an answer.
export type Objective = 'fairest' | 'ledger'
export type Activity = 'sports' | 'food' | 'outdoors'

export type SuggestedVenue = Venue & {
  score: number
  durationsSec: number[]
  source: 'grid' | 'poi' | 'saved'
}
