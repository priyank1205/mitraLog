import { describe, expect, it } from 'vitest'
import { FRIEND_COLOURS, FRIEND_COLOUR_NAMES } from '../config/palette'
import { readableInk } from '../services/contrast'
import { contrastRatio, deltaE2000, minimumSeparation, rgbToLab, simulate, type Vision } from './colour'

// The permanent gate on the friend palette. Changing a swatch by eye and
// shipping it is the failure mode this exists to stop: the set it replaced had
// two pairs a dichromat sees as one colour, and nothing caught it for the life
// of the project.
//
// Thresholds sit just under what the chosen set achieves, so a nudge that
// materially weakens separation fails here rather than in someone's group chat.

const VISIONS: Vision[] = ['normal', 'protanopia', 'deuteranopia']
const NIGHT_900 = '#0E140F'

describe('friend palette', () => {
  it('offers ten colours and no duplicates', () => {
    expect(FRIEND_COLOURS).toHaveLength(10)
    expect(new Set(FRIEND_COLOURS).size).toBe(10)
    for (const colour of FRIEND_COLOURS) expect(colour).toMatch(/^#[0-9a-f]{6}$/)
  })

  // The swatch grid in the friend editor is ten buttons whose only content is a
  // background colour, so the name is the entire label. A colour added without
  // one would ship a button called "#9e790c", or nothing at all.
  it('has a word for each of them', () => {
    expect(FRIEND_COLOUR_NAMES).toHaveLength(FRIEND_COLOURS.length)
    expect(new Set(FRIEND_COLOUR_NAMES).size).toBe(FRIEND_COLOUR_NAMES.length)
    for (const name of FRIEND_COLOUR_NAMES) expect(name.trim()).not.toBe('')
  })

  it.each(VISIONS)('keeps every pair apart under %s', (vision) => {
    const { deltaE, pair } = minimumSeparation(FRIEND_COLOURS, vision)
    expect(deltaE, `closest pair under ${vision}: ${pair.join(' and ')}`).toBeGreaterThan(12)
  })

  // Colours are handed out by index, so the first N are the palette a group of
  // N actually sees. Building the order this way means the common case gets far
  // better separation than a flat set of ten would give it, and this test is
  // what stops a reordering from quietly throwing that away.
  it('gives smaller groups better separation, since the order is a nesting', () => {
    const floors: Record<number, number> = { 3: 20, 4: 16, 5: 15, 6: 14, 8: 12.5 }
    for (const [size, floor] of Object.entries(floors)) {
      const prefix = FRIEND_COLOURS.slice(0, Number(size))
      const worst = Math.min(...VISIONS.map((vision) => minimumSeparation(prefix, vision).deltaE))
      expect(worst, `first ${size} colours`).toBeGreaterThan(floor)
    }
  })

  it('stays visible as a line or a dot on the night chrome', () => {
    for (const colour of FRIEND_COLOURS) {
      // WCAG 1.4.11: a graphical object carrying meaning needs 3:1, and a route
      // whose colour is the only thing naming its owner is exactly that.
      expect(contrastRatio(colour, NIGHT_900), colour).toBeGreaterThanOrEqual(3)
    }
  })

  it('never lets a person be mistaken for the accent or for an error', () => {
    // The accent shares the map with friend markers, so it gets a wide berth.
    // The danger colour only appears as error text on the paper panel, never as
    // a person, so context carries most of that separation and a smaller margin
    // is honest rather than generous.
    const reserved: [string, string, number][] = [['accent', '#c7e870', 18], ['danger', '#a8402f', 9]]
    for (const [name, colour, berth] of reserved) {
      for (const friend of FRIEND_COLOURS) {
        for (const vision of VISIONS) {
          const seen = deltaE2000(rgbToLab(simulate(friend, vision)), rgbToLab(simulate(colour, vision)))
          expect(seen, `${friend} against ${name} under ${vision}`).toBeGreaterThanOrEqual(berth)
        }
      }
    }
  })

  // A friend colour is a background as often as it is a shape: the map pin, the
  // route label and the selected chip all put a letter on top of it. No single
  // ink works across a palette that deliberately spans L* 45 to 88, so the ink
  // is chosen per colour, and this is what proves the choice is always right.
  it('always has a readable ink for the letter on top of it', () => {
    for (const colour of FRIEND_COLOURS) {
      const ink = readableInk(colour)
      expect(contrastRatio(ink, colour), `${ink} on ${colour}`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('holds the chroma band that makes the ten read as one family', () => {
    // Without this, the search buys separation by mixing neon with dusty, and a
    // set where some people glow and others recede says something about those
    // people that is not true.
    for (const colour of FRIEND_COLOURS) {
      const lab = rgbToLab(colour)
      const chroma = Math.hypot(lab.a, lab.b)
      expect(chroma, `${colour} chroma`).toBeGreaterThanOrEqual(29)
      expect(chroma, `${colour} chroma`).toBeLessThanOrEqual(59)
      expect(lab.l, `${colour} lightness`).toBeGreaterThanOrEqual(45)
      expect(lab.l, `${colour} lightness`).toBeLessThanOrEqual(88)
    }
  })
})
