// The bottom panel exists to explain the map, so it must never cover the map by
// default. It used to be pinned at a flat 52dvh, which is exactly the wrong
// height for both of the things it does: too tall when all you want is the worst
// trip, too short to read five routes without scrolling inside a box that is
// already scrolling the page.
//
// Three heights instead. Peek is the verdict on its own, half is the verdict
// with the first trips under it, full is the whole list.

export type Detent = 'peek' | 'half' | 'full'

export const DETENTS: Detent[] = ['peek', 'half', 'full']

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max)

// Kept clear above the panel at its tallest: the chip row and the gap either
// side of it. Toggling who is coming is the one control that has to stay
// reachable no matter how much of the screen the results have taken.
const CHIPS_CLEARANCE = 68

// Never smaller than this, whatever the viewport claims to be.
const MIN_PANEL = 160

// Peek has to hold the handle, the hero figure and the venue name. Below about
// 196px it starts cutting the venue off, and above about 248px it stops being a
// peek at anything.
const PEEK_MIN = 196
const PEEK_MAX = 248

// The action buttons ride on top of the panel, so they are measured rather than
// assumed: the row is one line with nothing chosen and two once a venue brings
// Log meetup and Copy links out, and a fixed guess put the second line straight
// over the chips.
//
// Ordering is guaranteed by construction rather than assumed. On a short
// viewport, or a phone turned sideways, the arithmetic for peek and full crosses
// over, and a "half" taller than "full" would let a drag snap upwards into a
// shorter panel.
export function detentHeights(viewport: number, actionsHeight = 0): Record<Detent, number> {
  const height = Number.isFinite(viewport) ? Math.round(viewport) : 0
  const actions = Number.isFinite(actionsHeight) ? Math.max(Math.round(actionsHeight), 0) : 0
  const full = Math.max(height - CHIPS_CLEARANCE - actions, MIN_PANEL)
  const peek = Math.min(clamp(Math.round(height * 0.26), PEEK_MIN, PEEK_MAX), full)
  const half = clamp(Math.round(height * 0.5), peek, full)
  return { peek, half, full }
}

// Where a drag lands. Ties go to the shorter detent, because the panel covering
// less of the map is the safer place to be wrong.
export function nearestDetent(height: number, sizes: Record<Detent, number>): Detent {
  return DETENTS.reduce((best, name) =>
    Math.abs(sizes[name] - height) < Math.abs(sizes[best] - height) ? name : best, DETENTS[0])
}

// Tapping the handle cycles rather than toggles, so one thumb can reach every
// height without ever needing a drag.
export const nextDetent = (detent: Detent): Detent =>
  DETENTS[(DETENTS.indexOf(detent) + 1) % DETENTS.length]

// Arrow keys move one step and stop at the ends, which is what a slider does and
// what a keyboard user expects. Cycling on a key press would be disorienting.
export const stepDetent = (detent: Detent, step: number): Detent =>
  DETENTS[clamp(DETENTS.indexOf(detent) + step, 0, DETENTS.length - 1)]
