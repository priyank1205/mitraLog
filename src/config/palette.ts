// Colour is identity in this app: one hue drives a person's pin, route, chip and
// result row, and it is the only thing mapping a route on the map back to a
// person. A collision is a correctness bug, not a cosmetic one.
//
// This list is the single source of truth. Seed friends in ./friends.ts must
// draw from it, otherwise the editor cannot render an existing friend's colour
// as selected and the uniqueness check has nothing to compare against.
//
// The set was chosen by search, not by eye, against the gate in
// src/design/palette.test.ts: hue targets fixed by design so the ten read as a
// considered family, lightness and chroma then solved to maximise the weakest
// pair under normal vision, protanopia and deuteranopia together. The palette it
// replaced had two pairs at deltaE 2.8, which is to say two friends drawn in the
// same colour for a red-green dichromat. This one holds 12.7 across all ten,
// against 11.7 for the Okabe-Ito reference set at seven.
//
// Lightness varies as widely as it does on purpose. It is the one channel that
// survives when red and green collapse into each other, so the palette spends
// it, and the cost is that no single ink is readable on all ten. That is what
// readableInk in src/services/contrast.ts is for.
//
// The order matters and is not decorative. Colours are handed out by index, and
// this order is built so that every prefix is itself a well separated palette:
// a group of five gets deltaE 15.9 where the full ten hold 12.7. Smaller groups
// are commoner and get the better set for free.
export const FRIEND_COLOURS = [
  '#c2799e',
  '#9e790c',
  '#18e7ff',
  '#92559e',
  '#79b692',
  '#9e556d',
  '#3df3db',
  '#c26161',
  '#00b6ff',
  '#1886e7',
]

// The same ten, in words, because the swatch grid in the friend editor is ten
// buttons whose only content is a background colour. Ten controls all called
// "Choose this colour" is a menu with one item repeated, and for anybody who
// cannot see the difference it is exactly that.
//
// Approximate on purpose. These are names a person would use across a table,
// not colorimetry: nobody has ever asked which friend is #9e790c.
export const FRIEND_COLOUR_NAMES = [
  'Rose',
  'Olive',
  'Cyan',
  'Purple',
  'Sage',
  'Wine',
  'Aqua',
  'Brick',
  'Azure',
  'Blue',
]

// Colour is never the only channel. Every route carries the friend's initial at
// its midpoint and every chip names its person, because ten colours cannot be
// made safe for every viewer and a palette that pretends otherwise is worse than
// one that admits it.
