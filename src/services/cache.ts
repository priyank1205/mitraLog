import type { LatLng } from '../types'

const round = (value: number) => value.toFixed(5)
export const routeKey = (origin: LatLng, destination: LatLng) =>
  `route:${round(origin.lat)},${round(origin.lng)}->${round(destination.lat)},${round(destination.lng)}`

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

export function clearRoutingCache() {
  for (let index = localStorage.length - 1; index >= 0; index -= 1) {
    const key = localStorage.key(index)
    if (key?.startsWith('route:') || key?.startsWith('matrix:')) localStorage.removeItem(key)
  }
}

export function clearRoutesFromOrigin(origin: LatLng) {
  const prefix = `route:${round(origin.lat)},${round(origin.lng)}->`
  for (let index = localStorage.length - 1; index >= 0; index -= 1) {
    const key = localStorage.key(index)
    if (key?.startsWith(prefix)) localStorage.removeItem(key)
  }
}

export function routingCacheSize() {
  let bytes = 0
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index)
    if (key?.startsWith('route:') || key?.startsWith('matrix:')) bytes += (key.length + (localStorage.getItem(key)?.length ?? 0)) * 2
  }
  return bytes
}

export const matrixKey = (origins: LatLng[], candidates: LatLng[]) =>
  `matrix:${origins.map((point) => `${round(point.lat)},${round(point.lng)}`).sort().join('|')}::${candidates.map((point) => `${round(point.lat)},${round(point.lng)}`).join('|')}`
