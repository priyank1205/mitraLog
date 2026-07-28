import { describe, expect, it } from 'vitest'
import { contrastRatio, deltaE2000, parseHex, relativeLuminance, rgbToLab, simulate } from './colour'

// This module is the judge for the palette and token gates, so it gets checked
// against published reference values first. A gate nobody has verified is
// decoration: it would pass everything, including the things it exists to stop.

describe('contrastRatio', () => {
  it('matches the extremes defined by WCAG', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5)
    expect(contrastRatio('#ffffff', '#ffffff')).toBeCloseTo(1, 5)
  })

  it('is symmetric, because a ratio has no foreground', () => {
    expect(contrastRatio('#1a2118', '#f2f5e3')).toBeCloseTo(contrastRatio('#f2f5e3', '#1a2118'), 10)
  })

  // #767676 on white is the canonical boundary case: the darkest grey that
  // still clears 4.5:1, quoted throughout the WCAG techniques.
  it('places the known 4.5:1 boundary grey just above the threshold', () => {
    const ratio = contrastRatio('#767676', '#ffffff')
    expect(ratio).toBeGreaterThan(4.5)
    expect(ratio).toBeLessThan(4.6)
  })
})

describe('rgbToLab', () => {
  it('puts white and black at the ends of the lightness axis', () => {
    const white = rgbToLab('#ffffff')
    expect(white.l).toBeCloseTo(100, 3)
    expect(white.a).toBeCloseTo(0, 2)
    expect(white.b).toBeCloseTo(0, 2)
    expect(rgbToLab('#000000').l).toBeCloseTo(0, 5)
  })

  it('reads mid grey as neutral and near L* 53', () => {
    const grey = rgbToLab('#808080')
    expect(grey.l).toBeCloseTo(53.585, 2)
    expect(Math.hypot(grey.a, grey.b)).toBeLessThan(0.01)
  })
})

describe('deltaE2000', () => {
  // Pairs from the CIEDE2000 test data of Sharma, Wu and Dalal (2005), which is
  // the set specifically built to catch the discontinuities most naive
  // implementations get wrong, particularly around the hue wrap.
  const cases: [number[], number[], number][] = [
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, 3.1571, -77.2803], [50, 0, -82.7485], 2.8615],
    [[50, -1.3802, -84.2814], [50, 0, -82.7485], 1.0],
    [[50, 0, 0], [50, -1, 2], 2.3669],
    [[50, 2.49, -0.001], [50, -2.49, 0.0009], 7.1792],
    [[50, 2.49, -0.001], [50, -2.49, 0.0011], 7.2195],
    [[50, -0.001, 2.49], [50, 0.0009, -2.49], 4.8045],
    [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
    [[22.7233, 20.0904, -46.694], [23.0331, 14.973, -42.5619], 2.0373],
    [[90.8027, -2.0831, 1.441], [91.1528, -1.6435, 0.0447], 1.4441],
    [[2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514], 0.9082],
  ]

  it.each(cases)('scores %j against %j as %f', (first, second, expected) => {
    const one = { l: first[0], a: first[1], b: first[2] }
    const two = { l: second[0], a: second[1], b: second[2] }
    expect(deltaE2000(one, two)).toBeCloseTo(expected, 4)
  })

  it('is zero for a colour against itself', () => {
    expect(deltaE2000('#c95172', '#c95172')).toBeCloseTo(0, 10)
  })

  it('is symmetric', () => {
    expect(deltaE2000('#3976c3', '#b450a5')).toBeCloseTo(deltaE2000('#b450a5', '#3976c3'), 10)
  })
})

describe('simulate', () => {
  it('leaves colour alone for normal vision', () => {
    expect(simulate('#c95172', 'normal')).toEqual(parseHex('#c95172'))
  })

  it('leaves the greys alone, since they carry no red or green to lose', () => {
    for (const grey of ['#000000', '#808080', '#ffffff']) {
      for (const vision of ['protanopia', 'deuteranopia'] as const) {
        const result = simulate(grey, vision)
        const original = parseHex(grey)
        expect(result.r).toBeCloseTo(original.r, 0)
        expect(result.g).toBeCloseTo(original.g, 0)
        expect(result.b).toBeCloseTo(original.b, 0)
      }
    }
  })

  // The defining property of the Vienot projection: with one cone class
  // missing, the surviving response reconstructs the lost one, which collapses
  // every simulated colour onto a plane where the red and green channels agree
  // in linear light. If this held only approximately the simulation would be
  // some other transform wearing its name.
  it('collapses red and green onto one axis', () => {
    const samples = ['#c95172', '#7f9824', '#3976c3', '#d6822d', '#168f87', '#b2493b']
    const linear = (channel: number) => {
      const unit = channel / 255
      return unit <= 0.04045 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4
    }
    for (const sample of samples) {
      for (const vision of ['protanopia', 'deuteranopia'] as const) {
        const seen = simulate(sample, vision)
        expect(linear(seen.r)).toBeCloseTo(linear(seen.g), 4)
      }
    }
  })

  // Red against green is the classic confusion, but only once brightness is
  // taken out of it: full red is markedly darker than full green, so a
  // dichromat separates that particular pair on lightness alone. #009400 is
  // matched to #ff0000 in relative luminance, which removes the remaining cue
  // and leaves exactly the confusion these viewers actually report. The
  // simulation has to reproduce it or the palette gate proves nothing.
  it('brings luminance-matched red and green together for both dichromacies', () => {
    expect(relativeLuminance(parseHex('#ff0000'))).toBeCloseTo(relativeLuminance(parseHex('#009400')), 2)
    const apart = deltaE2000('#ff0000', '#009400')
    expect(apart).toBeGreaterThan(70)
    for (const vision of ['protanopia', 'deuteranopia'] as const) {
      const together = deltaE2000(rgbToLab(simulate('#ff0000', vision)), rgbToLab(simulate('#009400', vision)))
      expect(together).toBeLessThan(apart / 3)
    }
  })

  it('keeps blue and yellow apart, the axis a dichromat still has', () => {
    for (const vision of ['protanopia', 'deuteranopia'] as const) {
      const seen = deltaE2000(rgbToLab(simulate('#0000ff', vision)), rgbToLab(simulate('#ffff00', vision)))
      expect(seen).toBeGreaterThan(50)
    }
  })

  it('stays inside the displayable range', () => {
    for (const sample of ['#ff0000', '#00ff00', '#0000ff', '#ffffff', '#000000', '#c7e870']) {
      for (const vision of ['protanopia', 'deuteranopia'] as const) {
        const seen = simulate(sample, vision)
        for (const channel of [seen.r, seen.g, seen.b]) {
          expect(channel).toBeGreaterThanOrEqual(0)
          expect(channel).toBeLessThanOrEqual(255)
        }
      }
    }
  })
})
