import { describe, expect, it } from 'vitest'
import { BUCKET_MINUTES, departureBucket, departureFor, departureInstant } from './departure'
import { toLocalDateTime } from './when'

const at = (...parts: [number, number, number, number, number]) => new Date(parts[0], parts[1], parts[2], parts[3], parts[4])

describe('departureInstant', () => {
  it('routes for the planned time when it is still ahead', () => {
    const now = at(2026, 6, 28, 10, 0)
    const planned = at(2026, 7, 1, 19, 0)
    expect(departureInstant(toLocalDateTime(planned), now).getTime()).toBe(planned.getTime())
  })

  // Google rejects a departure in the past for driving, so a plan being looked
  // at after the fact has to become a question about leaving now rather than a
  // request that fails and drops the whole panel back to free flow.
  it('falls back to now for a time that has already gone', () => {
    const now = at(2026, 6, 28, 10, 0)
    const passed = at(2026, 6, 27, 19, 0)
    expect(departureInstant(toLocalDateTime(passed), now).getTime()).toBe(now.getTime())
  })

  it('treats a plan for this very moment as leaving now', () => {
    const now = at(2026, 6, 28, 10, 0)
    expect(departureInstant(toLocalDateTime(now), now).getTime()).toBe(now.getTime())
  })

  it('falls back to now when the plan has no readable time in it', () => {
    const now = at(2026, 6, 28, 10, 0)
    expect(departureInstant('not a time', now).getTime()).toBe(now.getTime())
    expect(departureInstant('2026-02-31T19:00', now).getTime()).toBe(now.getTime())
  })
})

describe('departureBucket', () => {
  it('rounds down, so two departures in the same quarter hour share one answer', () => {
    expect(departureBucket(at(2026, 7, 1, 19, 0))).toBe(departureBucket(at(2026, 7, 1, 19, 14)))
  })

  it('separates departures either side of a boundary', () => {
    expect(departureBucket(at(2026, 7, 1, 19, 14))).not.toBe(departureBucket(at(2026, 7, 1, 19, 15)))
  })

  // The bucket is a cache key and an expiry date at once, so it has to compare
  // as a number rather than only as a string.
  it('sorts, so an elapsed departure is less than a coming one', () => {
    expect(departureBucket(at(2026, 6, 28, 19, 0))).toBeLessThan(departureBucket(at(2026, 7, 1, 19, 0)))
  })

  it('steps by the advertised interval', () => {
    const start = departureBucket(at(2026, 7, 1, 19, 0))
    const next = departureBucket(at(2026, 7, 1, 19, 15))
    expect(next - start).toBe(BUCKET_MINUTES * 60_000)
  })
})

describe('departureFor', () => {
  it('hands back an instant and the bucket that instant belongs to', () => {
    const now = at(2026, 6, 28, 10, 0)
    const planned = at(2026, 7, 1, 19, 7)
    const { instant, bucket } = departureFor(toLocalDateTime(planned), now)
    expect(instant.getTime()).toBe(planned.getTime())
    expect(bucket).toBe(departureBucket(planned))
  })
})
