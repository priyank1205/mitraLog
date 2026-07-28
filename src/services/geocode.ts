import type { PlaceCandidate } from '../types'
import { toLatLng } from './coords'
import { requestQueue } from './requestQueue'

const PHOTON = 'https://photon.komoot.io/api/'
const NOMINATIM = 'https://nominatim.openstreetmap.org/search'
const OVERPASS = 'https://overpass-api.de/api/interpreter'
const DEBUG_GEOCODER = () => localStorage.getItem('weekend-meetup-debug') === '1'

// Generous metro box. Photon indexes the whole planet with only a soft distance
// bias, so without this a search for "MG Road" can rank Paris above Bengaluru.
const PHOTON_BBOX = '77.30,12.65,77.95,13.30'
// Nominatim gets the same area as a ranking bias only. bounded=1 used to hard
// exclude anything whose centroid fell outside, which silently dropped correct
// matches on the edge of the box.
const NOMINATIM_VIEWBOX = '77.30,13.30,77.95,12.65'
// Overpass wants south,west,north,east.
const OVERPASS_BBOX = '12.65,77.30,13.30,77.95'

// Photon is usually well ranked but thin on Indian POIs. Below this many hits we
// also ask Nominatim and merge, rather than trusting a short Photon list.
const THIN_RESULT_THRESHOLD = 5

function reportFailure(url: string, status: number, body: string) {
  if (DEBUG_GEOCODER()) console.debug('Geocoder failure', { url, status, body })
}

function photonLabel(properties: Record<string, unknown>) {
  const name = String(properties.name ?? properties.street ?? properties.city ?? 'Unnamed place')
  const detail = [properties.housenumber, properties.street, properties.district, properties.city, properties.state, properties.country]
    .filter((part, index, all) => part && all.indexOf(part) === index)
    .join(', ')
  return { name, address: detail || name }
}

// Two sources describing the same place agree to within a few metres. Four
// decimal places is roughly 11m, close enough to collapse duplicates without
// merging genuinely adjacent venues.
const dedupeKey = (place: PlaceCandidate) => `${place.lat.toFixed(4)},${place.lng.toFixed(4)}`

function mergeCandidates(...groups: PlaceCandidate[][]): PlaceCandidate[] {
  const seen = new Set<string>()
  return groups.flat().filter((place) => {
    const key = dedupeKey(place)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

async function searchPhoton(query: string, signal: AbortSignal): Promise<PlaceCandidate[]> {
  const params = new URLSearchParams({ q: query, lat: '12.9716', lon: '77.5946', limit: '10', bbox: PHOTON_BBOX })
  const url = `${PHOTON}?${params}`
  const response = await fetch(url, { signal, headers: { Accept: 'application/json' } })
  if (!response.ok) {
    reportFailure(url, response.status, await response.text())
    throw new Error('Photon search is unavailable')
  }
  const payload = await response.json() as { features?: Array<{ geometry?: { coordinates?: unknown[] }; properties?: Record<string, unknown> }> }
  return (payload.features ?? []).flatMap((feature, index) => {
    const [lng, lat] = feature.geometry?.coordinates ?? []
    const point = toLatLng({ lat, lng })
    if (!point) return []
    return [{ id: `photon-${index}-${point.lat}-${point.lng}`, ...photonLabel(feature.properties ?? {}), ...point }]
  })
}

async function searchNominatim(query: string, signal: AbortSignal): Promise<PlaceCandidate[]> {
  const params = new URLSearchParams({ q: query, format: 'jsonv2', limit: '10', countrycodes: 'in', viewbox: NOMINATIM_VIEWBOX })
  const url = `${NOMINATIM}?${params}`
  const response = await fetch(url, { signal, headers: { Accept: 'application/json' } })
  if (!response.ok) {
    reportFailure(url, response.status, await response.text())
    throw new Error('Nominatim search is unavailable')
  }
  const payload = await response.json() as Array<{ place_id: number; display_name: string; lat: string; lon: string }>
  return payload.flatMap((entry) => {
    const point = toLatLng(entry)
    if (!point) return []
    const [name = entry.display_name] = entry.display_name.split(',')
    return [{ id: `nominatim-${entry.place_id}`, name: name.trim(), address: entry.display_name, ...point }]
  })
}

export async function searchPlaces(query: string): Promise<PlaceCandidate[]> {
  const trimmed = query.trim()
  if (!trimmed) return []
  let photon: PlaceCandidate[] = []
  let photonFailed = false
  try {
    photon = await requestQueue.enqueue((signal) => searchPhoton(trimmed, signal)).promise
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    photonFailed = true
  }
  // A confident Photon result set is returned as is. A thin or failed one is
  // topped up from Nominatim: both index OpenStreetMap, but they rank it very
  // differently, and the old code returned on any non-empty Photon response.
  if (!photonFailed && photon.length >= THIN_RESULT_THRESHOLD) return photon
  try {
    const nominatim = await requestQueue.enqueue((signal) => searchNominatim(trimmed, signal)).promise
    return mergeCandidates(photon, nominatim)
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    if (photonFailed) throw new Error('Address search is unavailable')
    return photon
  }
}

// Overpass matches substrings anywhere in a name, where the geocoders match
// tokens and prefixes. That finds places which are in OpenStreetMap but which
// Photon and Nominatim rank into oblivion.
//
// A case insensitive regex cannot use an index, so the tag filter in front of it
// is load bearing, not a relevance nicety. Searching every named object in the
// Bengaluru box takes over 90 seconds and returns 504. Constrained to these five
// POI keys it comes back in roughly 15 to 20 seconds. Adding residential or
// place tiers pushes it back over the limit, so apartment complex names are out
// of reach this way: save those as places instead.
//
// It is still slow enough that it must stay behind a deliberate action, never on
// a keystroke, and it can fail under load. Callers must handle that.
const POI_KEYS = ['amenity', 'shop', 'leisure', 'tourism', 'office']

const escapeForOverpassRegex = (value: string) =>
  value.replace(/[\\"]/g, '\\$&').replace(/[.*+?^${}()|[\]]/g, '\\$&')

export async function searchPlacesDeep(query: string): Promise<PlaceCandidate[]> {
  const trimmed = query.trim()
  if (trimmed.length < 3) return []
  const pattern = escapeForOverpassRegex(trimmed)
  const clauses = POI_KEYS.map((key) => `nwr["name"~"${pattern}",i]["${key}"](${OVERPASS_BBOX});`).join('')
  const overpassQuery = `[out:json][timeout:45];(${clauses});out center 40;`
  return requestQueue.enqueue(async (signal) => {
    const response = await fetch(OVERPASS, { method: 'POST', signal, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ data: overpassQuery }) })
    if (!response.ok) {
      reportFailure(OVERPASS, response.status, await response.text())
      throw new Error('Deep search is unavailable')
    }
    const payload = await response.json() as { elements?: Array<{ id: number; type: string; tags?: Record<string, string>; center?: unknown }> }
    const places = (payload.elements ?? []).flatMap((element) => {
      const point = toLatLng(element) ?? toLatLng(element.center)
      const name = element.tags?.name
      if (!point || !name) return []
      const address = [element.tags?.['addr:street'], element.tags?.['addr:suburb'], element.tags?.['addr:city'] ?? 'Bengaluru']
        .filter((part, index, all) => part && all.indexOf(part) === index)
        .join(', ')
      return [{ id: `overpass-${element.type}-${element.id}`, name, address, ...point }]
    })
    return mergeCandidates(places)
  }).promise
}
