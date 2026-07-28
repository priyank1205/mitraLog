import { beforeEach, describe, expect, it } from 'vitest'
import { routeKey, writeCache } from './cache'
import { loadFriends } from './friendsStore'
import { loadSavedPlaces } from './placesStore'
import { loadHistory } from './historyStore'
import { OWNED_KEYS, resetLocalData } from './reset'

describe('resetLocalData', () => {
  beforeEach(() => localStorage.clear())

  it('clears everything this app has stored, including cached routes', () => {
    for (const key of OWNED_KEYS) localStorage.setItem(key, '[]')
    writeCache(routeKey({ lat: 12.97, lng: 77.59 }, { lat: 12.93, lng: 77.61 }), { durationSec: 1200 })

    resetLocalData()

    for (const key of OWNED_KEYS) expect(localStorage.getItem(key)).toBeNull()
    expect(localStorage.length).toBe(0)
  })

  it('leaves keys it does not own alone', () => {
    localStorage.setItem('some-other-site-key', 'not ours')
    resetLocalData()
    expect(localStorage.getItem('some-other-site-key')).toBe('not ours')
  })

  // A reset that emptied the app would leave somebody looking at a blank map
  // with no route into it. The stores seed themselves when their key is gone.
  it('leaves the app back on its sample group rather than empty', () => {
    localStorage.setItem(OWNED_KEYS[0], '[]')
    resetLocalData()
    expect(loadFriends().length).toBeGreaterThan(0)
    expect(loadSavedPlaces().length).toBeGreaterThan(0)
    expect(loadHistory()).toEqual([])
  })
})
