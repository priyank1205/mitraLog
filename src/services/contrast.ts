// The parts of the colour maths the running app needs, kept apart from the
// perceptual machinery in src/design/colour.ts so that importing "what ink goes
// on this swatch" does not pull CIEDE2000 and a cone response model into the
// bundle.

export type Rgb = { r: number; g: number; b: number }

export const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

export function parseHex(hex: string): Rgb {
  const value = hex.trim().replace(/^#/, '')
  const full = value.length === 3 ? value.replace(/./g, (character) => character + character) : value
  if (!/^[0-9a-fA-F]{6}$/.test(full)) throw new Error(`Not a colour: ${hex}`)
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
  }
}

const toHexPair = (value: number) => Math.round(clamp(value, 0, 255)).toString(16).padStart(2, '0')
export const formatHex = ({ r, g, b }: Rgb) => `#${toHexPair(r)}${toHexPair(g)}${toHexPair(b)}`

// sRGB transfer function. Everything downstream works in light-linear values;
// applying any of it to the gamma-encoded bytes is the usual way these get wrong.
export const toLinear = (channel: number) => {
  const unit = channel / 255
  return unit <= 0.04045 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4
}
export const toEncoded = (linear: number) => {
  const unit = clamp(linear, 0, 1)
  return 255 * (unit <= 0.0031308 ? unit * 12.92 : 1.055 * unit ** (1 / 2.4) - 0.055)
}

/** WCAG 2.1 relative luminance. */
export function relativeLuminance(rgb: Rgb): number {
  return 0.2126 * toLinear(rgb.r) + 0.7152 * toLinear(rgb.g) + 0.0722 * toLinear(rgb.b)
}

export function contrastRatio(foreground: string | Rgb, background: string | Rgb): number {
  const one = relativeLuminance(typeof foreground === 'string' ? parseHex(foreground) : foreground)
  const two = relativeLuminance(typeof background === 'string' ? parseHex(background) : background)
  const [light, dark] = one >= two ? [one, two] : [two, one]
  return (light + 0.05) / (dark + 0.05)
}

// Mirrors --night-900 and --paper-050. src/design/tokens.test.ts asserts these
// still match the stylesheet, because a duplicated constant that drifts is worse
// than no constant at all.
export const INK_DARK = '#0e140f'
export const INK_LIGHT = '#fbfcf2'

// Friend colours span a wide lightness range on purpose: lightness is the one
// channel that survives for a viewer who cannot separate red from green, so the
// palette spends it. That means no single ink is readable on all of them, and
// the label on a swatch has to be chosen per colour rather than assumed.
export function readableInk(background: string): string {
  return contrastRatio(INK_DARK, background) >= contrastRatio(INK_LIGHT, background) ? INK_DARK : INK_LIGHT
}
