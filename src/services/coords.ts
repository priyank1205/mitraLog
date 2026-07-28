import type { LatLng } from '../types'

// Every coordinate this app consumes arrives as untyped JSON from a third party,
// and the three sources disagree about the longitude key and its type:
//   OSRM      { location: [lng, lat] }        numbers
//   Overpass  { lat, lon } and { center: { lat, lon } }   numbers, key is "lon"
//   Nominatim { lat: "12.97", lon: "77.59" }  strings
// Casting those straight onto LatLng is what put `lng: undefined` into the
// routing pipeline. Everything crossing the network boundary goes through here.

function readNumber(value: unknown): number {
  if (typeof value === 'number') return value
  if (typeof value === 'string' && value.trim() !== '') return Number(value)
  return Number.NaN
}

export function toLatLng(source: unknown): LatLng | null {
  if (!source || typeof source !== 'object') return null
  const point = source as Record<string, unknown>
  const lat = readNumber(point.lat)
  const lng = readNumber(point.lng ?? point.lon)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null
  return { lat, lng }
}

export function isUsableLatLng(point: unknown): point is LatLng {
  return toLatLng(point) !== null
}
