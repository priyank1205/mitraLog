import type { LatLng } from '../types'

// Free-flow keys are permanent by design: homes do not move, and a route with no
// traffic model in it computed once stays valid forever. Entries are removed
// only when a friend's home changes, a friend is deleted, or the user clears the
// cache from Settings.
//
// Traffic-aware keys cannot work that way, and this is the one place where that
// difference has to be spelled out. A drive timed for Saturday at seven is not
// an answer about Monday at nine, so the departure bucket is part of the key.
// That makes these entries disposable in a way free-flow ones are not: a bucket
// whose moment has passed can never be asked for again, so it is purged on
// startup rather than left to fill the browser's storage a fortnight at a time.

const ROUTE_PREFIX = 'route:'
// `route:t<epoch ms>:origin->destination`. The bucket sits in the key rather
// than in the value so it can be read back without parsing every entry.
const TRAFFIC_MARK = 't'
const TRAFFIC_KEY = /^(?:route:|matrix:v2:)t(\d+):/
// v2 dropped the sort() that used to be applied to origin coordinates. Matrix
// rows come back in caller order, so an order-insensitive key could replay a
// cached matrix with rows attributed to the wrong people. Legacy `matrix:`
// entries are purged rather than trusted.
const MATRIX_PREFIX = 'matrix:v2:'
const LEGACY_MATRIX_PREFIX = 'matrix:'

const round = (value: number) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Cannot build a cache key from coordinate ${String(value)}`)
  }
  return value.toFixed(5)
}

const coordKey = (point: LatLng) => `${round(point.lat)},${round(point.lng)}`

const isRoutingKey = (key: string) => key.startsWith(ROUTE_PREFIX) || key.startsWith(LEGACY_MATRIX_PREFIX)

export const routeKey = (origin: LatLng, destination: LatLng) =>
  `${ROUTE_PREFIX}${coordKey(origin)}->${coordKey(destination)}`

export const matrixKey = (origins: LatLng[], candidates: LatLng[]) =>
  `${MATRIX_PREFIX}${origins.map(coordKey).join('|')}::${candidates.map(coordKey).join('|')}`

/** Same route, but only an answer about the departure bucket it was measured for. */
export const trafficRouteKey = (origin: LatLng, destination: LatLng, bucket: number) =>
  `${ROUTE_PREFIX}${TRAFFIC_MARK}${bucket}:${coordKey(origin)}->${coordKey(destination)}`

export const trafficMatrixKey = (origins: LatLng[], candidates: LatLng[], bucket: number) =>
  `${MATRIX_PREFIX}${TRAFFIC_MARK}${bucket}:${origins.map(coordKey).join('|')}::${candidates.map(coordKey).join('|')}`

export function readCache<T>(key: string): T | null {
  try {
    const data = localStorage.getItem(key)
    return data ? (JSON.parse(data) as T) : null
  } catch {
    return null
  }
}

export function writeCache<T>(key: string, data: T) {
  try { localStorage.setItem(key, JSON.stringify(data)) } catch { /* storage is optional */ }
}

function removeMatching(predicate: (key: string) => boolean) {
  for (let index = localStorage.length - 1; index >= 0; index -= 1) {
    const key = localStorage.key(index)
    if (key && predicate(key)) localStorage.removeItem(key)
  }
}

export function clearRoutingCache() {
  removeMatching(isRoutingKey)
}

// Matrix keys embed every origin and candidate coordinate, so a substring match
// catches any matrix this home took part in. Over-invalidating is the safe
// direction for a cache with no expiry.
//
// Route keys are matched on `coord->` rather than on a leading prefix, because a
// traffic-aware key carries its departure bucket between the prefix and the
// origin. The arrow is what keeps this to origins: a destination is never
// followed by one.
export function clearRoutesFromOrigin(origin: LatLng) {
  const coord = coordKey(origin)
  removeMatching((key) =>
    (key.startsWith(ROUTE_PREFIX) && key.includes(`${coord}->`)) ||
    (key.startsWith(LEGACY_MATRIX_PREFIX) && key.includes(coord)))
}

export function purgeLegacyMatrixCache() {
  removeMatching((key) => key.startsWith(LEGACY_MATRIX_PREFIX) && !key.startsWith(MATRIX_PREFIX))
}

/**
 * Drops traffic-aware entries whose departure has been and gone.
 *
 * These are the only entries in here that expire, and they expire for a reason
 * that needs no clock of its own: nobody can plan a trip for last Tuesday, so
 * nothing will ever read them again. Free-flow entries are untouched, because
 * the thing that made them permanent has not changed.
 */
export function purgeElapsedTrafficCache(now = Date.now()) {
  removeMatching((key) => {
    const bucket = TRAFFIC_KEY.exec(key)
    return bucket !== null && Number(bucket[1]) < now
  })
}

export function routingCacheSize() {
  let bytes = 0
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index)
    if (key && isRoutingKey(key)) bytes += (key.length + (localStorage.getItem(key)?.length ?? 0)) * 2
  }
  return bytes
}
