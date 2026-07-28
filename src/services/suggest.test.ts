import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { matrixKey, writeCache } from './cache'
import {
  CANDIDATE_LIMIT,
  candidateGrid,
  rankingNote,
  rankingObjective,
  stageLabel,
  suggestVenues,
  type SuggestProgress,
} from './suggest'
import type { Venue } from '../types'

const HOMES = [{ lat: 12.93, lng: 77.62 }, { lat: 13.01, lng: 77.57 }]
const FRIEND_IDS = ['karthik', 'aditi']

// Column c costs 600 + 10c for everyone, so the first three grid points are the
// middle and the ranking is not a coin flip between equals.
const gridDurations = (columns: number) =>
  HOMES.map(() => Array.from({ length: columns }, (_, column) => 600 + column * 10))

const poi = (id: number, name: string) => ({ type: 'node', id, lat: 12.96 + id / 1000, lon: 77.6, tags: { name } })

// The first pass is seeded rather than fetched: it is a plain matrix call, it is
// covered on its own, and every request in this app pays an enforced 1100ms gap.
// What is left going over the stub is the part this file is about.
function seedFirstPass() {
  writeCache(matrixKey(HOMES, candidateGrid(HOMES)), gridDurations(36))
}

function stubNetwork(elements: unknown[], onOverpass?: () => void) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo) => {
    const url = String(input)
    if (url.includes('/table/v1/driving/')) {
      const params = new URL(url).searchParams
      const rows = params.get('sources')!.split(';').length
      const columns = params.get('destinations')!.split(';').length
      // Ascending across the columns again, so the ranked order is the order the
      // candidates went in and the test can name a winner.
      const durations = Array.from({ length: rows }, () => Array.from({ length: columns }, (_, column) => 900 + column * 60))
      return new Response(JSON.stringify({ code: 'Ok', durations }), { status: 200 })
    }
    onOverpass?.()
    return new Response(JSON.stringify({ elements }), { status: 200 })
  }))
}

const run = (progress: SuggestProgress[], savedPlaces: Venue[] = []) => suggestVenues(
  { friendIds: FRIEND_IDS, homes: HOMES, activity: 'sports', savedPlaces, owed: {} },
  (event) => progress.push(event),
)

beforeEach(() => { localStorage.clear() })
afterEach(() => { vi.unstubAllGlobals() })

describe('candidateGrid', () => {
  it('lays 36 points over the homes with a margin', () => {
    const grid = candidateGrid(HOMES)
    expect(grid).toHaveLength(36)
    expect(grid[0].lat).toBeCloseTo(12.915, 6)
    expect(grid[0].lng).toBeCloseTo(77.555, 6)
    expect(grid[35].lat).toBeCloseTo(13.025, 6)
    expect(grid[35].lng).toBeCloseTo(77.635, 6)
  })

  it('contains every home it was built from', () => {
    const grid = candidateGrid(HOMES)
    const lats = grid.map((point) => point.lat)
    const lngs = grid.map((point) => point.lng)
    for (const home of HOMES) {
      expect(home.lat).toBeGreaterThanOrEqual(Math.min(...lats))
      expect(home.lat).toBeLessThanOrEqual(Math.max(...lats))
      expect(home.lng).toBeGreaterThanOrEqual(Math.min(...lngs))
      expect(home.lng).toBeLessThanOrEqual(Math.max(...lngs))
    }
  })

  // A home typed in wrong, or imported from another city, must not send a table
  // request for a lattice spanning half of India.
  it('clamps to the city whatever it is handed', () => {
    const grid = candidateGrid([{ lat: 20, lng: 60 }, { lat: 12.9, lng: 77.6 }])
    for (const point of grid) {
      expect(point.lat).toBeGreaterThanOrEqual(12.83)
      expect(point.lat).toBeLessThanOrEqual(13.14)
      expect(point.lng).toBeGreaterThanOrEqual(77.46)
      expect(point.lng).toBeLessThanOrEqual(77.78)
    }
  })

  // "Fair zone 14" was an internal name for a lattice point that reached the map
  // and the error copy.
  it('calls every zone the middle', () => {
    expect(new Set(candidateGrid(HOMES).map((point) => point.name))).toEqual(new Set(['The middle']))
  })
})

describe('rankingObjective', () => {
  it('is shortest worst trip until there is history', () => {
    expect(rankingObjective({})).toBe('fairest')
  })

  it('ignores a gap too small to be worth a sentence', () => {
    expect(rankingObjective({ karthik: 120, aditi: -120 })).toBe('fairest')
  })

  it('tilts once somebody is meaningfully above an even share', () => {
    expect(rankingObjective({ karthik: 1860, aditi: -1860 })).toBe('ledger')
  })
})

describe('rankingNote', () => {
  it('states the ranking when nobody is meaningfully behind', () => {
    expect(rankingNote(null)).toBe('Ranked by shortest worst trip.')
  })

  // The sentence has to survive being read out to the person it names, which
  // rules out telling the group that Karthik is owed something.
  it('names the person it is favouring and the arithmetic behind it', () => {
    expect(rankingNote({ name: 'Karthik', owedSec: 1860 }))
      .toBe('Ranked by shortest worst trip, favouring Karthik, 31 min above an even share so far.')
  })
})

describe('stageLabel', () => {
  it('names what is being looked for, in the activity', () => {
    expect(stageLabel('middle', 'sports')).toBe('Measuring the middle ground')
    expect(stageLabel('venues', 'food')).toBe('Looking for food and drinks near the middle')
    expect(stageLabel('venues', 'outdoors')).toBe('Looking for parks and gardens near the middle')
    expect(stageLabel('timing', 'sports')).toBe("Timing everyone's trip")
  })
})

describe('suggestVenues', () => {
  it('reports its three stages in order', { timeout: 15000 }, async () => {
    seedFirstPass()
    stubNetwork([poi(1, 'Domlur Club'), poi(2, 'Koramangala Indoor')])
    const progress: SuggestProgress[] = []

    const result = await run(progress)

    expect(progress.map((event) => event.phase)).toEqual(['middle', 'venues', 'timing'])
    expect(result.candidates.map((candidate) => candidate.name)).toEqual(['Domlur Club', 'Koramangala Indoor'])
    // Zero further network to compare them: every candidate already carries
    // everyone's time.
    for (const candidate of result.candidates) expect(candidate.durationsSec).toHaveLength(HOMES.length)
  })

  // The claim the staging exists to make. The middle is on the map while the
  // slowest step is still running, not after it.
  it('publishes the middle before it goes looking for venues', { timeout: 15000 }, async () => {
    seedFirstPass()
    const progress: SuggestProgress[] = []
    let middleAtLookup: Venue[] = []
    stubNetwork([poi(1, 'Domlur Club')], () => { middleAtLookup = progress.at(-1)?.middle ?? [] })

    await run(progress)

    expect(middleAtLookup).toHaveLength(3)
    expect(progress[0].middle).toEqual([])
    expect(progress[1].middle.map((zone) => zone.id)).toEqual(['grid-0-0', 'grid-0-1', 'grid-0-2'])
  })

  it('keeps the five best and drops the rest', { timeout: 15000 }, async () => {
    seedFirstPass()
    stubNetwork(Array.from({ length: 8 }, (_, index) => poi(index + 1, `Venue ${index + 1}`)))
    const progress: SuggestProgress[] = []

    const result = await run(progress)

    expect(result.candidates).toHaveLength(CANDIDATE_LIMIT)
    expect(result.candidates[0].name).toBe('Venue 1')
  })

  it('lets a saved place of the right kind compete, and not one of the wrong kind', { timeout: 15000 }, async () => {
    seedFirstPass()
    stubNetwork([poi(1, 'Domlur Club')])
    const saved: Venue[] = [
      { id: 'saved-pitch', name: 'Our usual pitch', lat: 12.96, lng: 77.61, kind: 'sports', saved: true },
      { id: 'saved-cafe', name: 'Third Wave', lat: 12.97, lng: 77.63, kind: 'cafe', saved: true },
    ]
    const progress: SuggestProgress[] = []

    const result = await run(progress, saved)

    expect(result.candidates.map((candidate) => candidate.name)).toEqual(['Domlur Club', 'Our usual pitch'])
    expect(result.candidates[1].source).toBe('saved')
  })

  // Stated in the words the interface uses. "Fair zone" was ours, not theirs.
  it('fails with something a person can act on when nothing is listed', { timeout: 15000 }, async () => {
    seedFirstPass()
    stubNetwork([])
    const progress: SuggestProgress[] = []

    await expect(run(progress)).rejects.toThrow(/Nothing matching that activity is listed near the middle/)
    expect(progress.map((event) => event.phase)).toEqual(['middle', 'venues'])
  })

  // A rate limited server and an empty neighbourhood used to produce the same
  // sentence, and the advice in it is the opposite of what a busy server needs.
  it('tells a busy venue server apart from a neighbourhood with nothing in it', { timeout: 15000 }, async () => {
    seedFirstPass()
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo) => {
      if (String(input).includes('/table/v1/driving/')) return new Response(JSON.stringify({ code: 'Ok', durations: [[900], [900]] }), { status: 200 })
      return new Response('rate limited', { status: 429 })
    }))

    await expect(run([])).rejects.toThrow(/The venue list server is busy/)
  })

  it('says so when the middle itself has no reachable route', { timeout: 15000 }, async () => {
    writeCache(matrixKey(HOMES, candidateGrid(HOMES)), HOMES.map(() => Array.from({ length: 36 }, () => null)))
    stubNetwork([poi(1, 'Domlur Club')])

    await expect(run([])).rejects.toThrow(/No point between these homes has a reachable driving route/)
    expect(vi.mocked(fetch)).not.toHaveBeenCalled()
  })
})
