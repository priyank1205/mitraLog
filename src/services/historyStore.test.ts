import { beforeEach, describe, expect, it } from 'vitest'
import { HISTORY_KEY, findLogged, forgetFriends, loadHistory } from './historyStore'
import { computeBalances } from './ledger'
import type { Meetup } from '../types'

beforeEach(() => localStorage.clear())

const meetup = (id: string, when: string, durationsSec: Record<string, number>): Meetup => ({
  id,
  dateISO: '2026-07-25T12:00:00.000Z',
  whenISO: when,
  venueId: `venue-${id}`,
  venueName: `Venue ${id}`,
  venue: { lat: 12.97, lng: 77.59 },
  attendeeIds: Object.keys(durationsSec),
  durationsSec,
})

describe('findLogged', () => {
  const history = [meetup('a', '2026-08-01T19:00', { aditi: 1200, rohan: 900 })]

  it('recognises the plan that is already in the book', () => {
    expect(findLogged(history, 'venue-a', '2026-08-01T19:00')?.id).toBe('a')
  })

  // The same place on a different evening is a different meetup, and a log
  // button that refused it would be wrong about the group's favourite bar.
  it('treats the same place at another hour as a new one', () => {
    expect(findLogged(history, 'venue-a', '2026-08-08T19:00')).toBeUndefined()
    expect(findLogged(history, 'venue-b', '2026-08-01T19:00')).toBeUndefined()
  })
})

describe('forgetFriends', () => {
  const history = [
    meetup('a', '2026-08-01T19:00', { aditi: 1800, rohan: 600 }),
    meetup('b', '2026-08-08T19:00', { aditi: 1200 }),
  ]

  it('takes a departing friend out of the meetups they were in', () => {
    const [first, ...rest] = forgetFriends(history, ['aditi'])
    expect(first.durationsSec).toEqual({ rohan: 600 })
    expect(first.attendeeIds).toEqual(['rohan'])
    // The one they attended alone has nobody left in it.
    expect(rest).toEqual([])
  })

  // The reason this exists: a mean computed over somebody who is no longer on
  // screen moves the remaining balances by an amount nobody can account for.
  it('leaves the people who stayed measured against each other', () => {
    const balances = computeBalances(forgetFriends(history, ['aditi']))
    expect(balances.rohan.balanceSec).toBe(0)
    expect(balances.aditi).toBeUndefined()
  })

  it('hands back the same history when nobody has left', () => {
    expect(forgetFriends(history, [])).toBe(history)
  })
})

describe('loadHistory', () => {
  it('drops an unreadable entry rather than losing the ledger with it', () => {
    localStorage.setItem(HISTORY_KEY, JSON.stringify([
      meetup('good', '2026-08-01T19:00', { aditi: 1200 }),
      { id: 'bad', dateISO: '2026-07-25T12:00:00.000Z', venue: { lat: 200, lng: 77.59 }, durationsSec: { aditi: 1200 } },
      { id: 'empty', dateISO: '2026-07-25T12:00:00.000Z', venue: { lat: 12.97, lng: 77.59 }, durationsSec: {} },
    ]))
    expect(loadHistory().map((entry) => entry.id)).toEqual(['good'])
  })

  it('names a place the group would recognise even when the record does not', () => {
    localStorage.setItem(HISTORY_KEY, JSON.stringify([
      { ...meetup('a', '2026-08-01T19:00', { aditi: 1200 }), venueName: '  ' },
    ]))
    expect(loadHistory()[0].venueName).toBe('Unnamed place')
  })
})
