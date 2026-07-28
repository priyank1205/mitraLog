import { describe, expect, it } from 'vitest'
import { computeBalances, describeStanding, mostOwed, offsetFigure, owedSeconds, standingOf } from './ledger'
import type { Meetup } from '../types'

const meetup = (id: string, durationsSec: Record<string, number>): Meetup => ({
  id,
  dateISO: '2026-07-25T12:00:00.000Z',
  venueId: `venue-${id}`,
  venueName: `Venue ${id}`,
  venue: { lat: 12.97, lng: 77.59 },
  attendeeIds: Object.keys(durationsSec),
  durationsSec,
})

describe('computeBalances', () => {
  it('splits a meetup against the people who actually went', () => {
    const balances = computeBalances([meetup('a', { far: 1800, near: 600 })])
    // Mean is 1200, so one is 600 over and the other 600 under.
    expect(balances.far.balanceSec).toBe(600)
    expect(balances.near.balanceSec).toBe(-600)
  })

  // The bug this function replaces: totals were compared against the mean over
  // every friend, seeded at zero, so a friend who had never come out looked like
  // the person who had it easiest, and adding a friend moved everyone's balance.
  it('leaves somebody who has never attended out of the ledger entirely', () => {
    const balances = computeBalances([meetup('a', { aditi: 1800, rohan: 600 })])
    expect(balances.karthik).toBeUndefined()
    expect(Object.keys(balances).sort()).toEqual(['aditi', 'rohan'])
  })

  it('keeps the group balanced, so every gain is a matching loss', () => {
    const balances = computeBalances([
      meetup('a', { aditi: 1800, rohan: 600, karthik: 900 }),
      meetup('b', { aditi: 300, sahana: 2400 }),
      meetup('c', { rohan: 1200, karthik: 1200, sahana: 1200 }),
    ])
    const total = Object.values(balances).reduce((sum, balance) => sum + balance.balanceSec, 0)
    expect(total).toBeCloseTo(0, 6)
  })

  it('accumulates what each person actually travelled', () => {
    const balances = computeBalances([
      meetup('a', { aditi: 1800, rohan: 600 }),
      meetup('b', { aditi: 300, rohan: 900 }),
    ])
    expect(balances.aditi.travelledSec).toBe(2100)
    expect(balances.aditi.meetups).toBe(2)
  })

  it('scores a solo meetup as neutral rather than as a debt', () => {
    const balances = computeBalances([meetup('a', { aditi: 1800 })])
    expect(balances.aditi.balanceSec).toBe(0)
    expect(balances.aditi.travelledSec).toBe(1800)
  })

  it('ignores entries with no usable durations', () => {
    const broken = { ...meetup('a', {}), durationsSec: { aditi: Number.NaN } as Record<string, number> }
    expect(computeBalances([broken])).toEqual({})
    expect(computeBalances([])).toEqual({})
  })
})

describe('owedSeconds', () => {
  it('flattens to the shape rankCandidates weights by', () => {
    const balances = computeBalances([meetup('a', { far: 1800, near: 600 })])
    expect(owedSeconds(balances)).toEqual({ far: 600, near: -600 })
  })
})

describe('standingOf', () => {
  const balances = computeBalances([meetup('a', { far: 3600, near: 600, middling: 2100 })])

  it('separates never having come out from having come out and broken even', () => {
    expect(standingOf(balances.middling)).toBe('level')
    expect(standingOf(undefined)).toBe('absent')
    // The distinction the interface acts on: one of these gets a figure on
    // their chip, the other gets told they have not been yet.
    expect(offsetFigure(balances.middling)).toBeNull()
    expect(describeStanding(undefined)).toBe('not been to a logged meetup yet')
  })

  it('holds the noise band the ranking uses, so the two cannot disagree', () => {
    const quiet = computeBalances([meetup('a', { aditi: 1000, rohan: 880 })])
    // 60 seconds each way. mostOwed stays silent here, so nothing on screen may
    // claim somebody is behind.
    expect(standingOf(quiet.aditi)).toBe('level')
    expect(mostOwed(quiet)).toBeNull()
  })

  it('names both directions and prints the figure with its sign', () => {
    expect(standingOf(balances.far)).toBe('due')
    expect(standingOf(balances.near)).toBe('short')
    expect(offsetFigure(balances.far)).toBe('+25')
    expect(offsetFigure(balances.near)).toBe('-25')
  })

  it('describes the gap without putting anybody in debt', () => {
    expect(describeStanding(balances.far)).toBe('25 min above an even share, so the next one is theirs')
    expect(describeStanding(balances.near)).toBe('25 min below an even share')
    expect(describeStanding(balances.middling)).toBe('level with the group')
  })
})

describe('mostOwed', () => {
  it('names the person the group owes the most travel to', () => {
    const balances = computeBalances([
      meetup('a', { aditi: 3600, rohan: 600, karthik: 600 }),
      meetup('b', { aditi: 600, rohan: 1800, karthik: 600 }),
    ])
    expect(mostOwed(balances)?.friendId).toBe('aditi')
  })

  it('stays quiet when nobody is meaningfully behind', () => {
    expect(mostOwed(computeBalances([]))).toBeNull()
    // A four minute gap is not worth putting somebody's name on screen for.
    expect(mostOwed(computeBalances([meetup('a', { aditi: 1000, rohan: 880 })]))).toBeNull()
  })
})
