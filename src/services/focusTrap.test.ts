import { describe, expect, it } from 'vitest'
import { tabTarget } from './focusTrap'

describe('tabTarget', () => {
  it('leaves an ordinary move between two stops to the browser', () => {
    expect(tabTarget(4, 1, false)).toBeNull()
    expect(tabTarget(4, 2, true)).toBeNull()
  })

  it('wraps forward off the last stop and back off the first', () => {
    expect(tabTarget(4, 3, false)).toBe(0)
    expect(tabTarget(4, 0, true)).toBe(3)
  })

  it('pulls focus back in when it is not on a stop at all', () => {
    // The case the sheet actually hits: a friend row opens the editor and
    // unmounts itself, dropping focus to the body.
    expect(tabTarget(4, -1, false)).toBe(0)
    expect(tabTarget(4, -1, true)).toBe(3)
  })

  it('has nowhere to send anybody in a dialog with no controls', () => {
    expect(tabTarget(0, -1, false)).toBeNull()
    expect(tabTarget(0, -1, true)).toBeNull()
  })

  it('holds focus on the only control there is', () => {
    expect(tabTarget(1, 0, false)).toBe(0)
    expect(tabTarget(1, 0, true)).toBe(0)
  })
})
