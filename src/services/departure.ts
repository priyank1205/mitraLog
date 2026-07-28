import { parseLocalDateTime } from './when'

// The plan's wall clock time, turned into the instant a routing service can be
// asked about.
//
// This is the join that did not exist before. `when` used to reach the share
// message and the log and nothing else, because the only router the app had
// served free flow and had nowhere to put a departure time. A traffic-aware
// router has somewhere to put it, and the hour chosen is the whole difference
// between a number that is true on the evening and a number that is true at 4am.
//
// Wall clock is read in the browser's zone, which is the same assumption the
// rest of the app makes: the group is in one city and so is the device planning
// the trip.

/**
 * How finely departures are told apart, in minutes.
 *
 * Traffic does not turn on a sixpence, and every distinct value here is a
 * separate paid request that a second look cannot reuse. Fifteen minutes is
 * close enough that no prediction inside one bucket differs in a way anybody
 * would plan around.
 */
export const BUCKET_MINUTES = 15
const BUCKET_MS = BUCKET_MINUTES * 60_000

/**
 * The instant to route for: the plan's time when it is still ahead, otherwise
 * now.
 *
 * Google rejects a departure in the past for driving, and a plan whose hour has
 * already gone is one being looked at after the fact rather than one being made.
 * Both mean the same thing here, so both ask about leaving now rather than
 * failing.
 */
export function departureInstant(when: string, now: Date): Date {
  const planned = parseLocalDateTime(when)
  return planned && planned.getTime() > now.getTime() ? planned : now
}

/** The bucket an instant falls in, as epoch milliseconds. Sorts, so it can be aged out of the cache. */
export function departureBucket(instant: Date): number {
  return Math.floor(instant.getTime() / BUCKET_MS) * BUCKET_MS
}

/** Both at once, which is what every caller actually wants. */
export function departureFor(when: string, now: Date) {
  const instant = departureInstant(when, now)
  return { instant, bucket: departureBucket(instant) }
}
