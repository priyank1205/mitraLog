import { describe, expect, it } from 'vitest'
import { detentHeights, nearestDetent, nextDetent, stepDetent } from './detents'

// Every viewport the app can plausibly meet: a small phone, the common phones,
// a tablet, a laptop, and a phone held sideways.
const VIEWPORTS = [568, 640, 667, 736, 812, 844, 932, 1024, 1180, 1440, 375, 320]

// No buttons, one row of them, and the wrapped two rows a 360px phone gets once
// a venue brings Log meetup and Copy links out.
const ACTION_ROWS = [0, 56, 112]

describe('detentHeights', () => {
  it('keeps peek, half and full in that order at every viewport', () => {
    for (const viewport of VIEWPORTS) {
      for (const actions of ACTION_ROWS) {
        const { peek, half, full } = detentHeights(viewport, actions)
        expect(peek, `peek at ${viewport}/${actions}`).toBeLessThanOrEqual(half)
        expect(half, `half at ${viewport}/${actions}`).toBeLessThanOrEqual(full)
      }
    }
  })

  // Whoever is coming has to stay togglable, so the panel plus the buttons
  // riding on it never reach the chips. A fixed reserve was wrong the moment the
  // buttons wrapped onto a second line.
  it('leaves the chip row clear when the panel is fully open', () => {
    for (const viewport of VIEWPORTS.filter((height) => height >= 568)) {
      for (const actions of ACTION_ROWS) {
        const dock = detentHeights(viewport, actions).full + actions
        expect(dock, `dock at ${viewport}/${actions}`).toBeLessThanOrEqual(viewport - 56)
      }
    }
  })

  it('keeps peek a peek on a phone', () => {
    expect(detentHeights(812).peek).toBeLessThan(812 / 3)
  })

  it('survives a viewport that is not a number', () => {
    const sizes = detentHeights(Number.NaN, Number.NaN)
    expect(sizes.peek).toBeGreaterThan(0)
    expect(sizes.peek).toBeLessThanOrEqual(sizes.full)
  })
})

describe('nearestDetent', () => {
  const sizes = { peek: 200, half: 400, full: 660 }

  it('snaps a drag to the height it ended closest to', () => {
    expect(nearestDetent(210, sizes)).toBe('peek')
    expect(nearestDetent(380, sizes)).toBe('half')
    expect(nearestDetent(640, sizes)).toBe('full')
  })

  it('gives a tie to the shorter detent, which covers less of the map', () => {
    expect(nearestDetent(300, sizes)).toBe('peek')
    expect(nearestDetent(530, sizes)).toBe('half')
  })
})

describe('nextDetent', () => {
  it('cycles back to peek, so one thumb reaches every height', () => {
    expect(nextDetent('peek')).toBe('half')
    expect(nextDetent('half')).toBe('full')
    expect(nextDetent('full')).toBe('peek')
  })
})

describe('stepDetent', () => {
  it('moves one step and stops at the ends', () => {
    expect(stepDetent('peek', 1)).toBe('half')
    expect(stepDetent('full', 1)).toBe('full')
    expect(stepDetent('peek', -1)).toBe('peek')
    expect(stepDetent('half', -1)).toBe('peek')
  })
})
