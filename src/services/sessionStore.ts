import type { Venue } from '../types'
import { readVenue } from './venue'
import { comingSaturdayEvening, isLocalDateTime, type LocalDateTime } from './when'

export const SESSION_KEY = 'weekend-meetup-session'

// What the organiser is in the middle of deciding.
//
// This used to live in the URL hash, written on every change and read at boot,
// which made the address bar mean two incompatible things at once: the plan you
// are working on, and the invite you are handing to four other people. Those
// have opposite requirements. A working plan changes on every tap and belongs to
// one device; an invite is fixed, is read by strangers, and must not carry
// anybody's home.
//
// So the plan comes here and the URL carries the invite and nothing else.
// Attendees are not in this record: a friend's `active` flag is already part of
// the friend, and the friends store already persists it.

export type Session = {
  venue: Venue | null
  when: LocalDateTime
}

export function loadSession(now = new Date()): Session {
  const fallback: Session = { venue: null, when: comingSaturdayEvening(now) }
  try {
    const stored = localStorage.getItem(SESSION_KEY)
    if (stored === null) return fallback
    const parsed = JSON.parse(stored) as unknown
    if (!parsed || typeof parsed !== 'object') return fallback
    const record = parsed as { venue?: unknown; when?: unknown }
    return {
      // Read through the same validator as every other venue, because
      // localStorage is hand editable and the name ends up on the map.
      venue: readVenue(record.venue),
      // A stale plan is worth restoring; a stale time is not, and a date that
      // has been sitting in storage since March is not what anybody means by
      // "the plan I was working on".
      when: typeof record.when === 'string' && isLocalDateTime(record.when) ? record.when : fallback.when,
    }
  } catch {
    return fallback
  }
}

export function saveSession(session: Session) {
  try { localStorage.setItem(SESSION_KEY, JSON.stringify(session)) } catch { /* storage is optional */ }
}
