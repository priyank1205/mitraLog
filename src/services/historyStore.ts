import type { Meetup } from '../types'
import { toLatLng } from './coords'

export const HISTORY_KEY = 'weekend-meetup-history'

// A logged meetup is the only record the ledger has, and it used to be read back
// with a bare JSON.parse. One malformed entry, from a half written write or a
// hand edited value, took the whole ledger down. Entries are validated on the
// way in and anything unreadable is dropped rather than trusted.
export function loadHistory(): Meetup[] {
  try {
    const stored = localStorage.getItem(HISTORY_KEY)
    if (stored === null) return []
    const parsed = JSON.parse(stored) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.flatMap((entry) => {
      const record = entry as Partial<Meetup>
      if (typeof record.id !== 'string' || typeof record.dateISO !== 'string') return []
      const venue = toLatLng(record.venue)
      if (!venue) return []
      const durations = Object.entries(record.durationsSec ?? {})
        .filter(([, seconds]) => typeof seconds === 'number' && Number.isFinite(seconds))
      if (!durations.length) return []
      return [{
        id: record.id,
        dateISO: record.dateISO,
        whenISO: typeof record.whenISO === 'string' ? record.whenISO : undefined,
        venueId: typeof record.venueId === 'string' ? record.venueId : record.id,
        // Stored alongside the id because a POI id is "poi-12345", which can
        // never be turned back into a name the group would recognise.
        venueName: typeof record.venueName === 'string' && record.venueName.trim() ? record.venueName : 'Unnamed place',
        venue,
        attendeeIds: Array.isArray(record.attendeeIds) ? record.attendeeIds.filter((id): id is string => typeof id === 'string') : durations.map(([id]) => id),
        durationsSec: Object.fromEntries(durations) as Record<string, number>,
      }]
    })
  } catch {
    return []
  }
}

export function saveHistory(history: Meetup[]) {
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(history)) } catch { /* storage is optional */ }
}

// A one tap log button needs to know whether this exact plan is already in the
// book. Without it the second tap silently writes a second meetup, and since
// nothing on screen changes when it does, the way you find out is a ledger that
// counts an evening twice.
//
// A plan is the place and the hour, which is what the group agreed. Logging the
// same venue again for a different evening is a different meetup.
export function findLogged(history: Meetup[], venueId: string, whenISO: string): Meetup | undefined {
  return history.find((meetup) => meetup.venueId === venueId && meetup.whenISO === whenISO)
}

// Somebody leaving the group takes their minutes with them.
//
// The ledger's claim is that a share is measured against the people who were
// actually there, and it is read off the names on screen. Leaving a departed
// friend's duration in the record keeps them in every mean they were part of,
// which moves balances by an amount nobody left in the group can account for.
// A meetup with nobody remaining is dropped rather than kept as an empty shell.
export function forgetFriends(history: Meetup[], friendIds: string[]): Meetup[] {
  const gone = new Set(friendIds)
  if (!gone.size) return history
  return history.flatMap((meetup) => {
    const durations = Object.entries(meetup.durationsSec).filter(([id]) => !gone.has(id))
    if (!durations.length) return []
    return [{
      ...meetup,
      attendeeIds: meetup.attendeeIds.filter((id) => !gone.has(id)),
      durationsSec: Object.fromEntries(durations),
    }]
  })
}
