import { findPois, matchesActivity, matrix, rankCandidates } from './api'
import { formatMinutes } from './format'
import { OWED_THRESHOLD_SEC } from './ledger'
import type { Activity, LatLng, Objective, SuggestedVenue, Venue } from '../types'

// Suggest is the product, so this is the part of the app that most needed to
// stop being a black box.
//
// What it did before: disable a button, make three network round trips over
// about twenty five seconds, and then produce five names with no account of
// where they came from. Twenty five seconds of nothing is indistinguishable from
// broken, and a list with no working shown asks to be trusted rather than read.
//
// It is the same three steps, said out loud. The first one produces the middle,
// which goes on the map about two seconds in, and from that point the wait is
// watching the app reason rather than watching a spinner.

export type SuggestPhase = 'middle' | 'venues' | 'timing'

export const SUGGEST_PHASES: SuggestPhase[] = ['middle', 'venues', 'timing']

// How many middle zones we search around, and how many places come back. Three
// zones is what one Overpass union can cover without asking a free server for a
// city; five results is what fits in a table you can read across.
export const MIDDLE_ZONES = 3
export const CANDIDATE_LIMIT = 5

// What we are actually looking for, in the words somebody would use for it.
// "POI" and "leisure=pitch" stay on this side of the interface.
const ACTIVITY_NOUNS: Record<Activity, string> = {
  sports: 'pitches and sports centres',
  food: 'food and drinks',
  outdoors: 'parks and gardens',
}

export function stageLabel(phase: SuggestPhase, activity: Activity): string {
  if (phase === 'middle') return 'Measuring the middle ground'
  if (phase === 'venues') return `Looking for ${ACTIVITY_NOUNS[activity]} near the middle`
  return "Timing everyone's trip"
}

// Nobody picks a scoring function. Ranking is shortest worst trip, and once
// there is history it tilts towards whoever has been carrying the travel. The
// threshold is the ledger's own, so the ranking and the sentence describing it
// are the same decision.
export const rankingObjective = (owed: Record<string, number>): Objective =>
  Object.values(owed).some((seconds) => seconds >= OWED_THRESHOLD_SEC) ? 'ledger' : 'fairest'

// The panel says which of the two is happening, in words. This is the whole
// replacement for the objective dropdown: the app decides, and then tells you
// what it decided and why.
//
// Not "who is owed". Nobody in a group of friends is in debt to anybody over a
// drive, and the sentence has to survive being read out loud to the person it
// names. What is true is the arithmetic: they have driven further than an even
// share, so the next place leans their way.
export const rankingNote = (favours: { name: string; owedSec: number } | null): string =>
  favours
    ? `Ranked by shortest worst trip, favouring ${favours.name}, ${formatMinutes(favours.owedSec)} above an even share so far.`
    : 'Ranked by shortest worst trip.'

// A six by six lattice over the group's homes, plus a margin, clamped to
// Bengaluru. Thirty six points cost one table request, which is the cheapest
// honest way to find the middle of an arbitrary set of homes by road rather than
// by straight line.
const GRID_SIDE = 6
const MARGIN_DEG = 0.015
const CITY = { minLat: 12.83, maxLat: 13.14, minLng: 77.46, maxLng: 77.78 }

export function candidateGrid(homes: LatLng[]): Venue[] {
  const latitudes = homes.map((home) => home.lat)
  const longitudes = homes.map((home) => home.lng)
  const minLat = Math.max(CITY.minLat, Math.min(...latitudes) - MARGIN_DEG)
  const maxLat = Math.min(CITY.maxLat, Math.max(...latitudes) + MARGIN_DEG)
  const minLng = Math.max(CITY.minLng, Math.min(...longitudes) - MARGIN_DEG)
  const maxLng = Math.min(CITY.maxLng, Math.max(...longitudes) + MARGIN_DEG)
  const last = GRID_SIDE - 1
  return Array.from({ length: GRID_SIDE * GRID_SIDE }, (_, index) => {
    const row = Math.floor(index / GRID_SIDE)
    const column = index % GRID_SIDE
    return {
      id: `grid-${row}-${column}`,
      name: 'The middle',
      lat: minLat + (maxLat - minLat) * row / last,
      lng: minLng + (maxLng - minLng) * column / last,
      kind: 'other' as const,
      saved: false,
    }
  })
}

export type SuggestInput = {
  /** In the same order as `homes`: every duration row is read positionally. */
  friendIds: string[]
  homes: LatLng[]
  activity: Activity
  savedPlaces: Venue[]
  /** Seconds each friend is owed, from the ledger. Empty until something is logged. */
  owed: Record<string, number>
  /**
   * When the group is setting off. Only the second pass uses it: see the split
   * described on `matrix`. Absent means rank on free flow, which is what happens
   * with no routing key configured.
   */
  departAt?: Date | null
}

/** Emitted as each step starts. `middle` is empty until pass one has measured it. */
export type SuggestProgress = { phase: SuggestPhase; middle: Venue[] }

export type SuggestResult = { middle: Venue[]; candidates: SuggestedVenue[] }

export async function suggestVenues(
  { friendIds, homes, activity, savedPlaces, owed, departAt }: SuggestInput,
  onProgress: (progress: SuggestProgress) => void,
): Promise<SuggestResult> {
  const objective = rankingObjective(owed)

  onProgress({ phase: 'middle', middle: [] })
  const grid = candidateGrid(homes)
  // No departure time on purpose. Thirty six points per person is several times
  // Google's traffic-aware matrix cap, and this pass only has to answer "roughly
  // whereabouts is the middle" - a question free flow answers about as well, and
  // whose output never reaches the screen as a number of minutes.
  const firstPass = await matrix(homes, grid)
  const middle: Venue[] = rankCandidates(grid, firstPass, objective, owed, friendIds, 'grid')
    .slice(0, MIDDLE_ZONES)
    .map((zone) => ({ id: zone.id, name: zone.name, lat: zone.lat, lng: zone.lng, kind: 'other', saved: false }))
  if (!middle.length) throw new Error('No point between these homes has a reachable driving route.')

  // Published before the slowest step rather than after it, which is the whole
  // point: the map has something true on it while Overpass is still thinking.
  onProgress({ phase: 'venues', middle })
  // A busy Overpass and an empty neighbourhood are not the same thing, and the
  // advice for them is opposite: one says wait, the other says look for
  // something else. Collapsing both into "nothing listed", which is what
  // swallowing the error did, sent people off changing the activity because a
  // free server was rate limiting them.
  let pois: Venue[] = []
  let lookupFailed = false
  try { pois = await findPois(middle, activity) } catch { lookupFailed = true }
  // Saved places only compete for the activity they were saved under, so a
  // restaurant is never ranked as a sports venue.
  const eligibleSaved = savedPlaces.filter((place) => matchesActivity(place, activity))
  const unique = [...new Map([...pois, ...eligibleSaved].map((candidate) => [candidate.id, candidate])).values()]
  if (!unique.length) throw new Error(lookupFailed
    ? 'The venue list server is busy. Wait a minute and try again, or pick a place you already know from the map.'
    : 'Nothing matching that activity is listed near the middle. Try another activity, or save the place yourself.')

  onProgress({ phase: 'timing', middle })
  // This one does carry the departure time. Every number it produces is shown in
  // the compare table and planned around, so it is the pass that has to be true
  // for the evening rather than true for an empty road.
  const venueTimes = await matrix(homes, unique, departAt)
  const candidates = rankCandidates(unique, venueTimes, objective, owed, friendIds, 'poi').slice(0, CANDIDATE_LIMIT)
  if (!candidates.length) throw new Error('No listed venue near the middle has a reachable driving route.')

  // Every candidate carries everyone's time already, so comparing them costs
  // nothing further. Only the drawn geometry of the one being looked at needs a
  // request, and the cache has no expiry, so the second look is free.
  return { middle, candidates }
}
