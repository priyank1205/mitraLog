import { friends as seedFriends } from '../config/friends'
import { FRIEND_COLOURS } from '../config/palette'
import type { Friend } from '../types'

export const FRIENDS_KEY = 'weekend-meetup-friends'
export { FRIEND_COLOURS }

// Absent and empty are different answers. No key at all means this device has
// never been used, and the sample group is the right thing to show. A stored
// empty list means somebody has just cleared the sample out to enter their own
// people, and putting five fictional strangers back over that decision, which is
// what falling back on an empty array did, is worse than showing an empty group
// with an invitation to fill it.
export function loadFriends(): Friend[] {
  try {
    const stored = localStorage.getItem(FRIENDS_KEY)
    if (stored === null) return structuredClone(seedFriends)
    const parsed = JSON.parse(stored) as unknown
    if (!Array.isArray(parsed)) return structuredClone(seedFriends)
    return parsed as Friend[]
  } catch {
    return structuredClone(seedFriends)
  }
}

// The sample group is fictional and the app opens on it, so it has to be
// labelled wherever it still is. That label cannot be a flag written once at
// first run: adding one real person would clear the flag and leave five made-up
// people on screen unmarked. So it is derived from the list itself, and a
// person counts as sample only while they are still exactly as shipped.
//
// Attendance is deliberately not part of the comparison. Switching a sample
// person off does not make them real.
export function sampleFriendIds(friends: Friend[]): string[] {
  const seeds = new Map(seedFriends.map((friend) => [friend.id, friend]))
  return friends.flatMap((friend) => {
    const seed = seeds.get(friend.id)
    const untouched = seed
      && seed.name === friend.name
      && seed.color === friend.color
      && seed.home.lat === friend.home.lat
      && seed.home.lng === friend.home.lng
      && seed.home.label === friend.home.label
    return untouched ? [friend.id] : []
  })
}

// The way back, for somebody who cleared the sample out and then wanted the demo
// again. Reading the seed rather than reconstructing it keeps one definition of
// what this app looks like before anybody has used it.
export const sampleFriends = (): Friend[] => structuredClone(seedFriends)

export function saveFriends(friends: Friend[]) {
  try { localStorage.setItem(FRIENDS_KEY, JSON.stringify(friends)) } catch { /* storage is optional */ }
}

export function isBengaluru(point: { lat: number; lng: number }) {
  return point.lat >= 12.7 && point.lat <= 13.25 && point.lng >= 77.35 && point.lng <= 77.9
}

// The first palette colour not already spoken for, so adding a friend does not
// open the editor on a colour that is guaranteed to fail validation.
export function nextFreeColour(friends: Friend[]) {
  const taken = new Set(friends.map((friend) => friend.color))
  return FRIEND_COLOURS.find((colour) => !taken.has(colour)) ?? FRIEND_COLOURS[0]
}

// Chips and map markers are too small for a full name on a phone. A single
// letter is enough until two people share one, at which point both get two.
export function friendInitials(friends: Friend[]): Record<string, string> {
  const counts = new Map<string, number>()
  friends.forEach((friend) => {
    const first = friend.name.trim().slice(0, 1).toUpperCase()
    counts.set(first, (counts.get(first) ?? 0) + 1)
  })
  return Object.fromEntries(friends.map((friend) => {
    const name = friend.name.trim()
    const first = name.slice(0, 1).toUpperCase()
    return [friend.id, (counts.get(first) ?? 0) > 1 ? name.slice(0, 2) : first || '?']
  }))
}
