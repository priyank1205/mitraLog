// Colour science for the design system's two gates: WCAG contrast for text
// tokens, and colour-vision-deficiency separation for the friend palette.
//
// Nothing in the running app imports this module, so it never reaches the
// bundle. It exists so colour decisions are checked by a machine instead of by
// eye, and so a future change to a token fails a test rather than quietly
// making something unreadable.
//
// Implementations follow published sources rather than approximations:
// WCAG 2.1 relative luminance, CIEDE2000 as specified by Sharma, Wu and Dalal
// (2005), and the dichromat simulation of Vienot, Brettel and Mollon (1999).

import { parseHex, toEncoded, toLinear, type Rgb } from '../services/contrast'

export { contrastRatio, formatHex, parseHex, relativeLuminance, type Rgb } from '../services/contrast'

export type Lab = { l: number; a: number; b: number }

// sRGB primaries against the D65 white point.
const D65 = { x: 0.95047, y: 1, z: 1.08883 }

export function rgbToLab(input: string | Rgb): Lab {
  const rgb = typeof input === 'string' ? parseHex(input) : input
  const r = toLinear(rgb.r)
  const g = toLinear(rgb.g)
  const b = toLinear(rgb.b)

  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / D65.x
  const y = (0.2126729 * r + 0.7151522 * g + 0.072175 * b) / D65.y
  const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / D65.z

  const epsilon = (6 / 29) ** 3
  const f = (t: number) => (t > epsilon ? Math.cbrt(t) : t / (3 * (6 / 29) ** 2) + 4 / 29)
  const fx = f(x)
  const fy = f(y)
  const fz = f(z)

  return { l: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) }
}

const degrees = (radians: number) => (radians * 180) / Math.PI
const radians = (deg: number) => (deg * Math.PI) / 180
const positiveDegrees = (deg: number) => (deg % 360 + 360) % 360

// CIEDE2000. Perceptual difference rather than plain Euclidean distance in Lab,
// which matters here because Lab badly overstates differences in the blue
// region and understates them in the neutrals: a palette tuned on plain deltaE
// would look far more separated on paper than it does on screen.
export function deltaE2000(first: string | Lab, second: string | Lab): number {
  const one = typeof first === 'string' ? rgbToLab(first) : first
  const two = typeof second === 'string' ? rgbToLab(second) : second

  const c1 = Math.hypot(one.a, one.b)
  const c2 = Math.hypot(two.a, two.b)
  const cBar = (c1 + c2) / 2
  const g = 0.5 * (1 - Math.sqrt(cBar ** 7 / (cBar ** 7 + 25 ** 7)))

  const a1 = (1 + g) * one.a
  const a2 = (1 + g) * two.a
  const c1p = Math.hypot(a1, one.b)
  const c2p = Math.hypot(a2, two.b)

  const h1p = a1 === 0 && one.b === 0 ? 0 : positiveDegrees(degrees(Math.atan2(one.b, a1)))
  const h2p = a2 === 0 && two.b === 0 ? 0 : positiveDegrees(degrees(Math.atan2(two.b, a2)))

  const deltaL = two.l - one.l
  const deltaC = c2p - c1p

  let deltaSmallH = 0
  if (c1p * c2p !== 0) {
    const difference = h2p - h1p
    if (Math.abs(difference) <= 180) deltaSmallH = difference
    else if (difference > 180) deltaSmallH = difference - 360
    else deltaSmallH = difference + 360
  }
  const deltaH = 2 * Math.sqrt(c1p * c2p) * Math.sin(radians(deltaSmallH) / 2)

  const lBar = (one.l + two.l) / 2
  const cBarP = (c1p + c2p) / 2

  let hBar = h1p + h2p
  if (c1p * c2p !== 0) {
    const difference = Math.abs(h1p - h2p)
    if (difference <= 180) hBar = (h1p + h2p) / 2
    else if (h1p + h2p < 360) hBar = (h1p + h2p + 360) / 2
    else hBar = (h1p + h2p - 360) / 2
  }

  const t = 1
    - 0.17 * Math.cos(radians(hBar - 30))
    + 0.24 * Math.cos(radians(2 * hBar))
    + 0.32 * Math.cos(radians(3 * hBar + 6))
    - 0.2 * Math.cos(radians(4 * hBar - 63))

  const deltaTheta = 30 * Math.exp(-(((hBar - 275) / 25) ** 2))
  const rc = 2 * Math.sqrt(cBarP ** 7 / (cBarP ** 7 + 25 ** 7))
  const sl = 1 + (0.015 * (lBar - 50) ** 2) / Math.sqrt(20 + (lBar - 50) ** 2)
  const sc = 1 + 0.045 * cBarP
  const sh = 1 + 0.015 * cBarP * t
  const rt = -Math.sin(radians(2 * deltaTheta)) * rc

  const lTerm = deltaL / sl
  const cTerm = deltaC / sc
  const hTerm = deltaH / sh

  return Math.sqrt(lTerm ** 2 + cTerm ** 2 + hTerm ** 2 + rt * cTerm * hTerm)
}

export type Vision = 'normal' | 'protanopia' | 'deuteranopia'

// Vienot, Brettel and Mollon (1999). Linear RGB to LMS cone responses, project
// onto the plane the missing cone cannot distinguish, then back. Written out
// through LMS rather than as one pre-multiplied matrix so the step that
// actually models the missing cone is visible.
const RGB_TO_LMS = [
  [17.8824, 43.5161, 4.11935],
  [3.45565, 27.1554, 3.86714],
  [0.0299566, 0.184309, 1.46709],
]
const LMS_TO_RGB = [
  [0.080944, -0.130504, 0.116721],
  [-0.0102485, 0.0540194, -0.113615],
  [-0.000365294, -0.00412163, 0.693513],
]

const apply = (matrix: number[][], vector: number[]) =>
  matrix.map((row) => row[0] * vector[0] + row[1] * vector[1] + row[2] * vector[2])

export function simulate(input: string | Rgb, vision: Vision): Rgb {
  const rgb = typeof input === 'string' ? parseHex(input) : input
  if (vision === 'normal') return rgb

  const linear = [toLinear(rgb.r), toLinear(rgb.g), toLinear(rgb.b)]
  const [l, m, s] = apply(RGB_TO_LMS, linear)

  // The missing cone's response is reconstructed from the two that remain, so
  // every simulated colour collapses onto a single surface. That collapse is
  // the whole point: two hues that land on the same spot are the same colour to
  // this viewer.
  const projected = vision === 'protanopia'
    ? [2.02344 * m - 2.52581 * s, m, s]
    : [l, 0.494207 * l + 1.24827 * s, s]

  const [r, g, b] = apply(LMS_TO_RGB, projected)
  return { r: toEncoded(r), g: toEncoded(g), b: toEncoded(b) }
}

/** The smallest perceptual gap between any two colours in the set, under one vision type. */
export function minimumSeparation(colours: string[], vision: Vision): { deltaE: number; pair: [string, string] } {
  let worst = Infinity
  let pair: [string, string] = [colours[0], colours[1] ?? colours[0]]
  for (let i = 0; i < colours.length; i += 1) {
    for (let j = i + 1; j < colours.length; j += 1) {
      const difference = deltaE2000(
        rgbToLab(simulate(colours[i], vision)),
        rgbToLab(simulate(colours[j], vision)),
      )
      if (difference < worst) {
        worst = difference
        pair = [colours[i], colours[j]]
      }
    }
  }
  return { deltaE: worst, pair }
}
