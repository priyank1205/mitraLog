import type { LatLng } from '../types.js'

type GoogleMapsDirectionOptions = {
  destination: LatLng
  origin?: LatLng
}

function toGoogleMapsCoordinates(point: LatLng) {
  return `${point.lat},${point.lng}`
}

export function toGoogleMapsDirUrl({ origin, destination }: GoogleMapsDirectionOptions) {
  const params = new URLSearchParams({
    api: '1',
    destination: toGoogleMapsCoordinates(destination),
    travelmode: 'driving',
  })
  if (origin) params.set('origin', toGoogleMapsCoordinates(origin))
  return `https://www.google.com/maps/dir/?${params.toString()}`
}

export function toGoogleMapsSearchUrl(destination: LatLng) {
  const params = new URLSearchParams({
    api: '1',
    query: toGoogleMapsCoordinates(destination),
  })
  return `https://www.google.com/maps/search/?${params.toString()}`
}
