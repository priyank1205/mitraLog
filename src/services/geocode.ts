import type { PlaceCandidate } from '../types'
import { requestQueue } from './requestQueue'

const PHOTON = 'https://photon.komoot.io/api/'
const NOMINATIM = 'https://nominatim.openstreetmap.org/search'
const DEBUG_GEOCODER = () => localStorage.getItem('weekend-meetup-debug') === '1'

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

async function searchPhoton(query: string, signal: AbortSignal): Promise<PlaceCandidate[]> {
  const params = new URLSearchParams({ q: query, lat: '12.9716', lon: '77.5946', limit: '8' })
  const url = `${PHOTON}?${params}`
  const response = await fetch(url, { signal, headers: { Accept: 'application/json' } })
  if (!response.ok) {
    reportFailure(url, response.status, await response.text())
    throw new Error('Photon search is unavailable')
  }
  const payload = await response.json() as { features?: Array<{ geometry?: { coordinates?: unknown[] }; properties?: Record<string, unknown> }> }
  return (payload.features ?? []).flatMap((feature, index) => {
    const [lng, lat] = feature.geometry?.coordinates ?? []
    if (typeof lat !== 'number' || typeof lng !== 'number') return []
    const label = photonLabel(feature.properties ?? {})
    return [{ id: `photon-${index}-${lat}-${lng}`, ...label, lat, lng }]
  })
}

async function searchNominatim(query: string, signal: AbortSignal): Promise<PlaceCandidate[]> {
  const params = new URLSearchParams({ q: query, format: 'jsonv2', limit: '8', countrycodes: 'in', bounded: '1', viewbox: '77.35,13.25,77.90,12.70' })
  const url = `${NOMINATIM}?${params}`
  const response = await fetch(url, { signal, headers: { Accept: 'application/json' } })
  if (!response.ok) {
    reportFailure(url, response.status, await response.text())
    throw new Error('Nominatim search is unavailable')
  }
  const payload = await response.json() as Array<{ place_id: number; display_name: string; lat: string; lon: string }>
  return payload.flatMap((entry) => {
    const lat = Number(entry.lat)
    const lng = Number(entry.lon)
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return []
    const [name = entry.display_name] = entry.display_name.split(',')
    return [{ id: `nominatim-${entry.place_id}`, name, address: entry.display_name, lat, lng }]
  })
}

export async function searchPlaces(query: string): Promise<PlaceCandidate[]> {
  if (!query.trim()) return []
  try {
    const photon = await requestQueue.enqueue((signal) => searchPhoton(query.trim(), signal)).promise
    if (photon.length) return photon
  } catch {
    // Nominatim is the intentionally quieter fallback below.
  }
  return requestQueue.enqueue((signal) => searchNominatim(query.trim(), signal)).promise
}
