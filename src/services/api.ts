import type { Activity, LatLng, SuggestedVenue, Venue } from '../types'
import { matrixKey, readCache, routeKey, writeCache } from './cache'
import { requestQueue } from './requestQueue'
import { mergeTableMatrices, validateTableMatrix, type TableValue } from './tableMatrix'

const OSRM = 'https://router.project-osrm.org'
const OVERPASS = 'https://overpass-api.de/api/interpreter'
const TABLE_COORDINATE_CAP = 89
const DEBUG_TABLE = () => localStorage.getItem('weekend-meetup-debug') === '1'

export type CachedRoute = { durationSec: number; distanceM: number; geometry: GeoJSON.LineString }

export function route(origin: LatLng, destination: LatLng) {
  const key = routeKey(origin, destination)
  const cached = readCache<CachedRoute>(key)
  if (cached) return { promise: Promise.resolve(cached), cancel: () => undefined }
  return requestQueue.enqueue(async (signal) => {
    const url = `${OSRM}/route/v1/driving/${origin.lng},${origin.lat};${destination.lng},${destination.lat}?overview=full&geometries=geojson&steps=false&alternatives=false`
    const response = await fetch(url, { signal })
    if (!response.ok) throw new Error('Routing service is unavailable')
    const payload = await response.json() as { code: string; routes?: Array<{ duration: number; distance: number; geometry: GeoJSON.LineString }> }
    const first = payload.routes?.[0]
    if (payload.code !== 'Ok' || !first) throw new Error('No driving route found')
    const result = { durationSec: first.duration, distanceM: first.distance, geometry: first.geometry }
    writeCache(key, result)
    return result
  })
}

export async function matrix(origins: LatLng[], candidates: LatLng[]) {
  const key = matrixKey(origins, candidates)
  const cached = readCache<(number | null)[][]>(key)
  if (cached) return cached
  if (!origins.length || !candidates.length) return Array.from({ length: origins.length }, () => [])
  const perRequest = TABLE_COORDINATE_CAP - origins.length
  if (perRequest < 1) throw new Error('Too many attendees for the routing table')
  const chunks = Array.from({ length: Math.ceil(candidates.length / perRequest) }, (_, index) => candidates.slice(index * perRequest, (index + 1) * perRequest))
  const matrices = await Promise.all(chunks.map((destinations) => requestQueue.enqueue(async (signal) => {
    const coordinates = [...origins, ...destinations].map((point) => `${point.lng},${point.lat}`).join(';')
    const sources = origins.map((_, index) => index).join(';')
    const destinationParam = destinations.map((_, index) => origins.length + index).join(';')
    const url = `${OSRM}/table/v1/driving/${coordinates}?sources=${sources}&destinations=${destinationParam}&annotations=duration,distance`
    const response = await fetch(url, { signal })
    const payload = await response.json() as { code: string; message?: string; durations?: TableValue[][]; distances?: TableValue[][] }
    if (DEBUG_TABLE()) console.debug('OSRM table', { url, status: response.status, code: payload.code, dimensions: payload.durations ? [payload.durations.length, payload.durations[0]?.length ?? 0] : undefined })
    if (!response.ok || payload.code !== 'Ok') throw new Error(payload.message ?? 'Suggestions are unavailable right now')
    const durations = validateTableMatrix(payload.durations, origins.length, destinations.length)
    validateTableMatrix(payload.distances, origins.length, destinations.length)
    return durations
  }).promise))
  const merged = mergeTableMatrices(matrices, origins.length)
  writeCache(key, merged)
  return merged
}

export async function findPois(center: LatLng, activity: Activity): Promise<Venue[]> {
  const filters = activity === 'sports'
    ? '["leisure"~"sports_centre|pitch"]'
    : '["amenity"~"restaurant|cafe|bar"]'
  const query = `[out:json][timeout:25];(node${filters}(around:2000,${center.lat},${center.lng});way${filters}(around:2000,${center.lat},${center.lng}););out center 25;`
  return requestQueue.enqueue(async (signal) => {
    const response = await fetch(OVERPASS, { method: 'POST', signal, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ data: query }) })
    if (!response.ok) throw new Error('Venue lookup is unavailable')
    const payload = await response.json() as { elements: Array<{ id: number; lat?: number; lon?: number; center?: LatLng; tags?: Record<string, string> }> }
    return payload.elements.flatMap((element) => {
      const point = element.lat !== undefined ? { lat: element.lat, lng: element.lon! } : element.center
      if (!point || !element.tags?.name) return []
      return [{ id: `poi-${element.id}`, name: element.tags.name, ...point, kind: activity === 'sports' ? 'sports' : (element.tags.amenity === 'cafe' ? 'cafe' : 'restaurant'), saved: false } as Venue]
    })
  }).promise
}

export function rankCandidates(candidates: Venue[], durations: (number | null)[][], objective: 'fairest' | 'total' | 'ledger', debts: Record<string, number>, friendIds: string[]): SuggestedVenue[] {
  return candidates.flatMap((candidate, index) => {
    const times = durations.map((row) => row[index])
    if (times.some((time) => typeof time !== 'number')) return []
    const known = times as number[]
    const total = known.reduce((sum, time) => sum + time, 0)
    const debtScore = known.reduce((sum, time, friendIndex) => sum + time * (1 + Math.max(0, debts[friendIds[friendIndex]] ?? 0) / 3600), 0)
    const score = objective === 'fairest' ? Math.max(...known) : objective === 'total' ? total : debtScore
    return [{ ...candidate, score, durationsSec: known, source: 'grid' as const }]
  }).sort((left, right) => left.score - right.score)
}
