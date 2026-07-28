import type { Activity, LatLng, Objective, SuggestedVenue, Venue, VenueKind } from '../types'
import { matrixKey, readCache, routeKey, trafficMatrixKey, trafficRouteKey, writeCache } from './cache'
import { toLatLng } from './coords'
import { departureBucket } from './departure'
import { computeRoute, computeRouteMatrix, MATRIX_ELEMENT_CAP } from './googleRoutes'
import { requestQueue } from './requestQueue'
import { hasTrafficRouting } from './routesKey'
import { mergeTableMatrices, validateTableMatrix, type TableValue } from './tableMatrix'
import { noteTrafficFallback, noteTrafficSuccess } from './trafficStatus'

const OSRM = 'https://router.project-osrm.org'
const OVERPASS = 'https://overpass-api.de/api/interpreter'
const TABLE_COORDINATE_CAP = 89
const DEBUG_TABLE = () => localStorage.getItem('weekend-meetup-debug') === '1'

// Values are anchored so a tag like "pitch_area" cannot match "pitch".
const ACTIVITY_QUERIES: Record<Activity, string> = {
  sports: '["leisure"~"^(sports_centre|pitch|fitness_centre)$"]',
  food: '["amenity"~"^(restaurant|cafe|bar)$"]',
  outdoors: '["leisure"~"^(park|garden)$"]',
}

const ACTIVITY_KINDS: Record<Activity, VenueKind[]> = {
  sports: ['sports'],
  food: ['restaurant', 'cafe'],
  outdoors: ['park'],
}

export const matchesActivity = (venue: Venue, activity: Activity) => ACTIVITY_KINDS[activity].includes(venue.kind)

export type CachedRoute = {
  durationSec: number
  distanceM: number
  geometry: GeoJSON.LineString
  /**
   * Whether a traffic-aware service answered for a specific departure time.
   * False means free flow, and the interface has to say so: the two numbers
   * look identical and mean completely different things. Entries cached before
   * traffic routing existed have no flag at all, which reads as false.
   */
  traffic?: boolean
}

// OSRM has no traffic model and no departure time, so its idea of the fastest
// route is the fastest route on empty roads. Asking for alternatives and taking
// the quickest is the only improvement available without one: the default
// `alternatives=false` meant there was never a choice to make.
async function freeFlowRoute(origin: LatLng, destination: LatLng, signal: AbortSignal): Promise<CachedRoute> {
  const url = `${OSRM}/route/v1/driving/${origin.lng},${origin.lat};${destination.lng},${destination.lat}?overview=full&geometries=geojson&steps=false&alternatives=3`
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error('Routing service is unavailable')
  const payload = await response.json() as { code: string; routes?: Array<{ duration: number; distance: number; geometry: GeoJSON.LineString }> }
  const routes = payload.routes ?? []
  if (payload.code !== 'Ok' || !routes.length) throw new Error('No driving route found')
  const best = routes.reduce((quickest, candidate) => candidate.duration < quickest.duration ? candidate : quickest)
  return { durationSec: best.duration, distanceM: best.distance, geometry: best.geometry, traffic: false }
}

/**
 * One person's drive to the venue.
 *
 * With a key and a departure time this is Google's answer for that moment, which
 * is the same model the Google Maps app runs and the same route it draws. With
 * neither, or when Google refuses, it is OSRM's free-flow answer, flagged as one
 * so that nothing downstream can quote it as a time for the evening.
 *
 * The two are cached under different keys on purpose. A free-flow route is true
 * forever; a traffic-aware one is true for its fifteen minutes.
 */
export function route(origin: LatLng, destination: LatLng, departAt?: Date | null) {
  const traffic = !!departAt && hasTrafficRouting()
  const key = traffic ? trafficRouteKey(origin, destination, departureBucket(departAt)) : routeKey(origin, destination)
  const cached = readCache<CachedRoute>(key)
  if (cached) return { promise: Promise.resolve(cached), cancel: () => undefined }
  return requestQueue.enqueue(async (signal) => {
    if (traffic) {
      try {
        const timed = { ...await computeRoute(origin, destination, departAt, signal), traffic: true }
        noteTrafficSuccess()
        writeCache(key, timed)
        return timed
      } catch (error) {
        // A cancelled request is not a failed provider, and treating it as one
        // would put a scary sentence on screen every time somebody changed venue
        // mid-request.
        if (error instanceof DOMException && error.name === 'AbortError') throw error
        noteTrafficFallback(error)
      }
    }
    const plain = await freeFlowRoute(origin, destination, signal)
    // Written under the permanent key, not the departure one. It is a free-flow
    // route however it came to be requested, and it stays valid as long as the
    // homes do not move.
    writeCache(routeKey(origin, destination), plain)
    return plain
  })
}

const hasMatrixShape = (value: unknown, rows: number, columns: number) =>
  Array.isArray(value) && value.length === rows &&
  value.every((row) => Array.isArray(row) && row.length === columns)

// Chunked to Google's cap on a traffic-aware matrix rather than to OSRM's cap on
// coordinates, because the two limits count different things: OSRM counts points
// in the URL, Google counts origin-destination pairs.
async function trafficMatrix(origins: LatLng[], candidates: LatLng[], departAt: Date) {
  const perRequest = Math.max(1, Math.floor(MATRIX_ELEMENT_CAP / origins.length))
  const chunks = Array.from({ length: Math.ceil(candidates.length / perRequest) }, (_, index) => candidates.slice(index * perRequest, (index + 1) * perRequest))
  const matrices = await Promise.all(chunks.map((destinations) => requestQueue.enqueue(
    (signal) => computeRouteMatrix(origins, destinations, departAt, signal),
  ).promise))
  return mergeTableMatrices(matrices, origins.length)
}

/**
 * Everyone against every candidate.
 *
 * `departAt` is what splits the two passes of a suggest run. The thirty six
 * point grid that finds the middle goes without it: that pass is answering
 * "roughly whereabouts", nothing it produces is ever shown as a trip time, and
 * at thirty six candidates per person it would blow through Google's hundred
 * element traffic-aware cap several times over for an answer that does not need
 * the precision. The five candidates that come back from it do pass a departure
 * time, because those numbers go straight into the compare table for people to
 * plan around.
 */
export async function matrix(origins: LatLng[], candidates: LatLng[], departAt?: Date | null) {
  if (!origins.length || !candidates.length) return Array.from({ length: origins.length }, () => [])
  const traffic = !!departAt && hasTrafficRouting()
  // Throws a named error rather than a TypeError if a malformed coordinate ever
  // reaches this far. Callers must not pass a partially valid candidate list:
  // rankCandidates indexes columns positionally, so dropping one silently here
  // would misattribute every column after it.
  const key = traffic
    ? trafficMatrixKey(origins, candidates, departureBucket(departAt))
    : matrixKey(origins, candidates)
  const cached = readCache<(number | null)[][]>(key)
  if (hasMatrixShape(cached, origins.length, candidates.length)) return cached as (number | null)[][]
  if (traffic) {
    try {
      const timed = await trafficMatrix(origins, candidates, departAt)
      noteTrafficSuccess()
      writeCache(key, timed)
      return timed
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error
      // Falling through to the table below rather than failing the whole search.
      // Free-flow rankings are still worth having, and the panel says which they
      // are; no suggestions at all because a key was mistyped is worse.
      noteTrafficFallback(error)
    }
  }
  const freeFlowKey = matrixKey(origins, candidates)
  const freeFlowCached = readCache<(number | null)[][]>(freeFlowKey)
  if (hasMatrixShape(freeFlowCached, origins.length, candidates.length)) return freeFlowCached as (number | null)[][]
  const perRequest = TABLE_COORDINATE_CAP - origins.length
  if (perRequest < 1) throw new Error('Too many attendees for the routing table')
  const chunks = Array.from({ length: Math.ceil(candidates.length / perRequest) }, (_, index) => candidates.slice(index * perRequest, (index + 1) * perRequest))
  const matrices = await Promise.all(chunks.map((destinations) => requestQueue.enqueue(async (signal) => {
    const coordinates = [...origins, ...destinations].map((point) => `${point.lng},${point.lat}`).join(';')
    const sources = origins.map((_, index) => index).join(';')
    const destinationParam = destinations.map((_, index) => origins.length + index).join(';')
    // Only durations are consumed. Requesting distances too would enlarge the
    // response and add a failure mode for data nothing reads.
    const url = `${OSRM}/table/v1/driving/${coordinates}?sources=${sources}&destinations=${destinationParam}&annotations=duration`
    const response = await fetch(url, { signal })
    const payload = await response.json() as { code: string; message?: string; durations?: TableValue[][]; distances?: TableValue[][] }
    if (DEBUG_TABLE()) console.debug('OSRM table', { url, status: response.status, code: payload.code, dimensions: payload.durations ? [payload.durations.length, payload.durations[0]?.length ?? 0] : undefined })
    // OSRM's own wording goes to the console for whoever is debugging it, not
    // onto the panel. "Impossible route between points" is a routing engine
    // talking to its author, and this message is shown verbatim to somebody
    // trying to pick a place for Saturday.
    if (!response.ok || payload.code !== 'Ok') {
      console.debug('OSRM table failed', { status: response.status, code: payload.code, message: payload.message })
      throw new Error('The routing server could not measure these trips. Try again in a minute.')
    }
    return validateTableMatrix(payload.durations, origins.length, destinations.length)
  }).promise))
  const merged = mergeTableMatrices(matrices, origins.length)
  writeCache(key, merged)
  return merged
}

// How far from a middle zone we are willing to call something "near it". The map
// draws this radius, because a claim about where we looked should be visible
// rather than buried in a constant.
export const POI_RADIUS_M = 2000
// One query covers every centre, so the cap is for the whole result set rather
// than per centre. It stays under the table coordinate cap so the durations for
// everything found here still fit in a single OSRM request.
const POI_LIMIT = 60

export async function findPois(centres: LatLng[], activity: Activity): Promise<Venue[]> {
  if (!centres.length) return []
  const filters = ACTIVITY_QUERIES[activity]
  // Overpass takes a union, so the three candidate zones go in one query. Asking
  // separately cost three round trips plus 2.2s of enforced queue gap for data a
  // single call returns, on a free server that has already rate limited us once.
  const clauses = centres.flatMap((centre) => [
    `node${filters}(around:${POI_RADIUS_M},${centre.lat},${centre.lng});`,
    `way${filters}(around:${POI_RADIUS_M},${centre.lat},${centre.lng});`,
  ]).join('')
  const query = `[out:json][timeout:25];(${clauses});out center ${POI_LIMIT};`
  return requestQueue.enqueue(async (signal) => {
    const response = await fetch(OVERPASS, { method: 'POST', signal, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ data: query }) })
    if (!response.ok) throw new Error('Venue lookup is unavailable')
    const payload = await response.json() as { elements?: Array<{ id: number; tags?: Record<string, string>; center?: unknown }> }
    return (payload.elements ?? []).flatMap((element) => {
      // Nodes carry lat/lon at the top level. Ways carry `center: { lat, lon }`,
      // with the longitude under "lon" rather than "lng".
      const point = toLatLng(element) ?? toLatLng(element.center)
      const name = element.tags?.name
      if (!point || !name) return []
      const kind: VenueKind = activity === 'sports' ? 'sports'
        : activity === 'outdoors' ? 'park'
        : element.tags?.amenity === 'cafe' ? 'cafe' : 'restaurant'
      return [{ id: `poi-${element.id}`, name, ...point, kind, saved: false }]
    })
  }).promise
}

// An hour owed counts double, and nothing counts more than double. The ranking
// stays shortest worst trip either way: the ledger tilts whose minutes weigh
// more, it does not become a different objective wearing the same name.
// Unbounded weighting, which is what the old debt score did, let one person's
// history decide the venue on its own.
const OWED_CAP_SEC = 3600
export const ledgerWeight = (owedSec = 0) => 1 + Math.min(Math.max(owedSec, 0), OWED_CAP_SEC) / OWED_CAP_SEC

export function rankCandidates(
  candidates: Venue[],
  durations: (number | null)[][],
  objective: Objective,
  debts: Record<string, number>,
  friendIds: string[],
  source: SuggestedVenue['source'],
): SuggestedVenue[] {
  return candidates.flatMap((candidate, index) => {
    const times = durations.map((row) => row[index])
    if (times.some((time) => typeof time !== 'number')) return []
    const known = times as number[]
    // The score is a ranking quantity, not a duration. Nothing displays it:
    // what the interface shows is the worst real trip out of durationsSec.
    const score = objective === 'ledger'
      ? Math.max(...known.map((time, friendIndex) => time * ledgerWeight(debts[friendIds[friendIndex]])))
      : Math.max(...known)
    return [{ ...candidate, score, durationsSec: known, source: candidate.saved ? 'saved' as const : source }]
  }).sort((left, right) => left.score - right.score)
}
