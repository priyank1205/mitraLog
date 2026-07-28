import { beforeEach, describe, expect, it } from 'vitest'
import { clearRoutesFromOrigin, clearRoutingCache, matrixKey, purgeElapsedTrafficCache, purgeLegacyMatrixCache, routeKey, routingCacheSize, trafficMatrixKey, trafficRouteKey, writeCache } from './cache'

const HOME_A = { lat: 12.9719, lng: 77.6412 }
const HOME_B = { lat: 13.0345, lng: 77.5971 }
const VENUE = { lat: 12.9763, lng: 77.5929 }

beforeEach(() => { localStorage.clear() })

describe('matrixKey', () => {
  // matrix() returns rows in caller order and rankCandidates indexes them
  // positionally, so the key has to be order sensitive. It used to sort the
  // origin coordinates, which meant the same friends in a different order hit a
  // cached matrix whose rows belonged to different people. With a permanent
  // cache, one such write is wrong forever.
  it('distinguishes the same origins given in a different order', () => {
    expect(matrixKey([HOME_A, HOME_B], [VENUE])).not.toBe(matrixKey([HOME_B, HOME_A], [VENUE]))
  })

  it('is stable for the same order', () => {
    expect(matrixKey([HOME_A, HOME_B], [VENUE])).toBe(matrixKey([HOME_A, HOME_B], [VENUE]))
  })

  it('distinguishes candidate order too', () => {
    expect(matrixKey([HOME_A], [VENUE, HOME_B])).not.toBe(matrixKey([HOME_A], [HOME_B, VENUE]))
  })

  it('names the offending value instead of throwing a TypeError', () => {
    const broken = { lat: 12.97 } as { lat: number; lng: number }
    expect(() => matrixKey([HOME_A], [broken])).toThrow(/cache key from coordinate/i)
  })
})

describe('clearRoutesFromOrigin', () => {
  it('removes routes from that origin and leaves other origins alone', () => {
    writeCache(routeKey(HOME_A, VENUE), { durationSec: 1 })
    writeCache(routeKey(HOME_B, VENUE), { durationSec: 2 })
    clearRoutesFromOrigin(HOME_A)
    expect(localStorage.getItem(routeKey(HOME_A, VENUE))).toBeNull()
    expect(localStorage.getItem(routeKey(HOME_B, VENUE))).not.toBeNull()
  })

  it('also removes matrices that involved the moved home', () => {
    const key = matrixKey([HOME_A, HOME_B], [VENUE])
    writeCache(key, [[1], [2]])
    clearRoutesFromOrigin(HOME_A)
    expect(localStorage.getItem(key)).toBeNull()
  })

  it('leaves unrelated matrices in place', () => {
    const key = matrixKey([HOME_B], [VENUE])
    writeCache(key, [[1]])
    clearRoutesFromOrigin(HOME_A)
    expect(localStorage.getItem(key)).not.toBeNull()
  })
})

describe('traffic-aware keys', () => {
  const SEVEN = Date.parse('2026-08-01T19:00:00+05:30')
  const NINE = Date.parse('2026-08-03T09:00:00+05:30')

  // The whole reason these exist. A drive timed for Saturday evening is not an
  // answer about Monday morning, and sharing a key would serve one as the other
  // for as long as the entry survived.
  it('separate the same drive at two departure times', () => {
    expect(trafficRouteKey(HOME_A, VENUE, SEVEN)).not.toBe(trafficRouteKey(HOME_A, VENUE, NINE))
    expect(trafficMatrixKey([HOME_A], [VENUE], SEVEN)).not.toBe(trafficMatrixKey([HOME_A], [VENUE], NINE))
  })

  it('never collide with the permanent free-flow key for the same drive', () => {
    expect(trafficRouteKey(HOME_A, VENUE, SEVEN)).not.toBe(routeKey(HOME_A, VENUE))
    expect(trafficMatrixKey([HOME_A], [VENUE], SEVEN)).not.toBe(matrixKey([HOME_A], [VENUE]))
  })

  it('are stable for the same drive in the same bucket', () => {
    expect(trafficRouteKey(HOME_A, VENUE, SEVEN)).toBe(trafficRouteKey(HOME_A, VENUE, SEVEN))
  })

  it('count towards the cached routes total and are cleared with it', () => {
    writeCache(trafficRouteKey(HOME_A, VENUE, SEVEN), { durationSec: 1 })
    expect(routingCacheSize()).toBeGreaterThan(0)
    clearRoutingCache()
    expect(routingCacheSize()).toBe(0)
  })

  // The bucket sits between the prefix and the origin, so a match on the leading
  // prefix alone would leave every traffic entry for a home behind after it
  // moved: stale times for an address nobody lives at.
  it('are cleared when the home they start from moves', () => {
    writeCache(trafficRouteKey(HOME_A, VENUE, SEVEN), { durationSec: 1 })
    writeCache(trafficRouteKey(HOME_B, VENUE, SEVEN), { durationSec: 2 })
    clearRoutesFromOrigin(HOME_A)
    expect(localStorage.getItem(trafficRouteKey(HOME_A, VENUE, SEVEN))).toBeNull()
    expect(localStorage.getItem(trafficRouteKey(HOME_B, VENUE, SEVEN))).not.toBeNull()
  })

  it('are not cleared when some other home merely appears as the destination', () => {
    writeCache(trafficRouteKey(HOME_B, HOME_A, SEVEN), { durationSec: 1 })
    clearRoutesFromOrigin(HOME_A)
    expect(localStorage.getItem(trafficRouteKey(HOME_B, HOME_A, SEVEN))).not.toBeNull()
  })
})

describe('purgeElapsedTrafficCache', () => {
  const PAST = Date.parse('2026-07-01T19:00:00Z')
  const FUTURE = Date.parse('2026-09-01T19:00:00Z')
  const NOW = Date.parse('2026-08-01T12:00:00Z')

  it('drops departures that have been and gone', () => {
    writeCache(trafficRouteKey(HOME_A, VENUE, PAST), { durationSec: 1 })
    writeCache(trafficMatrixKey([HOME_A], [VENUE], PAST), [[1]])
    purgeElapsedTrafficCache(NOW)
    expect(localStorage.getItem(trafficRouteKey(HOME_A, VENUE, PAST))).toBeNull()
    expect(localStorage.getItem(trafficMatrixKey([HOME_A], [VENUE], PAST))).toBeNull()
  })

  it('keeps departures still to come', () => {
    writeCache(trafficRouteKey(HOME_A, VENUE, FUTURE), { durationSec: 1 })
    purgeElapsedTrafficCache(NOW)
    expect(localStorage.getItem(trafficRouteKey(HOME_A, VENUE, FUTURE))).not.toBeNull()
  })

  // Free-flow entries have no departure in them and never expire. Ageing them
  // out would throw away the cache that makes toggling people instant, to fix a
  // staleness they cannot have.
  it('leaves free-flow routes and matrices alone', () => {
    writeCache(routeKey(HOME_A, VENUE), { durationSec: 1 })
    writeCache(matrixKey([HOME_A], [VENUE]), [[1]])
    purgeElapsedTrafficCache(NOW)
    expect(localStorage.getItem(routeKey(HOME_A, VENUE))).not.toBeNull()
    expect(localStorage.getItem(matrixKey([HOME_A], [VENUE]))).not.toBeNull()
  })

  it('leaves storage that is not the routing cache alone', () => {
    localStorage.setItem('weekend-meetup-friends', '[]')
    purgeElapsedTrafficCache(NOW)
    expect(localStorage.getItem('weekend-meetup-friends')).toBe('[]')
  })
})

describe('cache housekeeping', () => {
  it('purges pre-v2 matrix entries but keeps current ones', () => {
    localStorage.setItem('matrix:12.00000,77.00000::13.00000,78.00000', '[[1]]')
    const current = matrixKey([HOME_A], [VENUE])
    writeCache(current, [[1]])
    purgeLegacyMatrixCache()
    expect(localStorage.getItem('matrix:12.00000,77.00000::13.00000,78.00000')).toBeNull()
    expect(localStorage.getItem(current)).not.toBeNull()
  })

  it('counts and clears routing keys without touching unrelated storage', () => {
    writeCache(routeKey(HOME_A, VENUE), { durationSec: 1 })
    writeCache(matrixKey([HOME_A], [VENUE]), [[1]])
    localStorage.setItem('weekend-meetup-friends', '[]')
    expect(routingCacheSize()).toBeGreaterThan(0)
    clearRoutingCache()
    expect(routingCacheSize()).toBe(0)
    expect(localStorage.getItem('weekend-meetup-friends')).toBe('[]')
  })
})
