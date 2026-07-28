import { beforeEach, describe, expect, it } from 'vitest'
import { friends as seedFriends } from '../config/friends'
import { FRIENDS_KEY, friendInitials, loadFriends, nextFreeColour, sampleFriendIds } from './friendsStore'
import type { Friend } from '../types'

beforeEach(() => localStorage.clear())

const stored = (value: unknown) => localStorage.setItem(FRIENDS_KEY, JSON.stringify(value))

describe('loadFriends', () => {
  it('opens on the sample group when the device has never been used', () => {
    expect(loadFriends().map((friend) => friend.id)).toEqual(seedFriends.map((friend) => friend.id))
  })

  // The bug this replaces: an empty list fell back to the seed, so clearing the
  // sample out and reloading put all five fictional people back.
  it('honours an emptied list rather than putting the sample back', () => {
    stored([])
    expect(loadFriends()).toEqual([])
  })

  it('still falls back when the stored value is not a list at all', () => {
    stored({ friends: 'yes' })
    expect(loadFriends()).toHaveLength(seedFriends.length)
    localStorage.setItem(FRIENDS_KEY, 'not json')
    expect(loadFriends()).toHaveLength(seedFriends.length)
  })
})

describe('sampleFriendIds', () => {
  it('names everybody still shipped exactly as they came', () => {
    expect(sampleFriendIds(seedFriends)).toEqual(seedFriends.map((friend) => friend.id))
  })

  it('keeps labelling the sample after a real person is added alongside it', () => {
    const mine: Friend = { id: 'mine', name: 'Priya', color: '#123456', home: { lat: 12.9, lng: 77.6, label: 'Home' }, active: true }
    expect(sampleFriendIds([...seedFriends, mine])).toEqual(seedFriends.map((friend) => friend.id))
  })

  it('lets go of anybody who has been edited into a real person', () => {
    const renamed = seedFriends.map((friend, index) => index === 0 ? { ...friend, name: 'Priya' } : friend)
    const moved = seedFriends.map((friend, index) => index === 1 ? { ...friend, home: { ...friend.home, lat: 12.5 } } : friend)
    expect(sampleFriendIds(renamed)).not.toContain(seedFriends[0].id)
    expect(sampleFriendIds(moved)).not.toContain(seedFriends[1].id)
  })

  // Somebody who is not coming this weekend is still a made up person.
  it('does not treat switching a sample person off as adopting them', () => {
    const resting = seedFriends.map((friend) => ({ ...friend, active: false }))
    expect(sampleFriendIds(resting)).toHaveLength(seedFriends.length)
  })

  it('says nothing about a group with none of the sample left', () => {
    expect(sampleFriendIds([])).toEqual([])
  })
})

describe('nextFreeColour', () => {
  it('starts at the top of the palette for an empty group', () => {
    expect(nextFreeColour([])).toBe(seedFriends[0].color)
  })
})

describe('friendInitials', () => {
  it('gives two letters only where one would collide', () => {
    const initials = friendInitials([
      { id: 'a', name: 'Aditi', color: '#111', home: { lat: 0, lng: 0, label: '' }, active: true },
      { id: 'b', name: 'Arjun', color: '#222', home: { lat: 0, lng: 0, label: '' }, active: true },
      { id: 'c', name: 'Rohan', color: '#333', home: { lat: 0, lng: 0, label: '' }, active: true },
    ])
    expect(initials).toEqual({ a: 'Ad', b: 'Ar', c: 'R' })
  })
})
