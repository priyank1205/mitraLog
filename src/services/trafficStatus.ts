// Why the numbers are free flow, when a key says they should not be.
//
// The failure this exists for is the quiet one. A key with Routes API not
// enabled on it, or a referrer restriction that does not list the site, fails
// every request; the app falls back to OSRM and carries on showing times that
// look exactly like the ones it showed before. That is the same wrong number
// this whole change is about, wearing a fresh coat of paint, so the fallback
// says out loud that it happened and what Google said about it.

let reason = ''
const listeners = new Set<(reason: string) => void>()

const emit = () => listeners.forEach((listener) => listener(reason))

export function noteTrafficFallback(error: unknown) {
  const next = error instanceof Error ? error.message : 'Traffic-aware routing is unavailable'
  if (next === reason) return
  reason = next
  emit()
}

/** Cleared by the first request that works, so a fixed key stops nagging without a reload. */
export function noteTrafficSuccess() {
  if (!reason) return
  reason = ''
  emit()
}

export const trafficFallbackReason = () => reason

export function onTrafficStatus(listener: (reason: string) => void) {
  listeners.add(listener)
  listener(reason)
  return () => { listeners.delete(listener) }
}
