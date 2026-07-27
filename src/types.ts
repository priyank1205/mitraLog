export type LatLng = { lat: number; lng: number }

export type PlaceCandidate = LatLng & { id: string; name: string; address: string }

export type Friend = {
  id: string
  name: string
  color: string
  home: LatLng & { label: string }
  active: boolean
}

export type VenueKind = 'home' | 'sports' | 'restaurant' | 'cafe' | 'other'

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
}

export type Meetup = {
  id: string
  dateISO: string
  venueId: string
  attendeeIds: string[]
  durationsSec: Record<string, number>
}

export type Objective = 'fairest' | 'total' | 'ledger'
export type Activity = 'sports' | 'food'

export type SuggestedVenue = Venue & {
  score: number
  durationsSec: number[]
  source: 'grid' | 'poi'
}
