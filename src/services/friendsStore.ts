import { friends as seedFriends } from '../config/friends'
import type { Friend } from '../types'

export const FRIENDS_KEY = 'weekend-meetup-friends'

export const FRIEND_COLOURS = ['#c95172', '#d6822d', '#8b65c7', '#168f87', '#3976c3', '#b450a5', '#7f9824', '#b2493b', '#4b8eaf', '#8a653f']

export function loadFriends() {
  try {
    const stored = localStorage.getItem(FRIENDS_KEY)
    return stored === null ? structuredClone(seedFriends) : JSON.parse(stored) as Friend[]
  } catch {
    return structuredClone(seedFriends)
  }
}

export function saveFriends(friends: Friend[]) {
  localStorage.setItem(FRIENDS_KEY, JSON.stringify(friends))
}

export function isBengaluru(point: { lat: number; lng: number }) {
  return point.lat >= 12.7 && point.lat <= 13.25 && point.lng >= 77.35 && point.lng <= 77.9
}
