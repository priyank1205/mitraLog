import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { INK_DARK, INK_LIGHT } from '../services/contrast'
import { contrastRatio } from './colour'

// The stylesheet that actually ships, read off disk. A ?raw import would have
// been tidier but Vitest stubs CSS imports to an empty string, and a gate whose
// input is silently empty passes everything.
const source = readFileSync(new URL('../styles/tokens.css', import.meta.url), 'utf8')

// The contrast gate. It reads the stylesheet that actually ships and resolves
// the same var() chains the browser will, rather than checking a copy of the
// values kept alongside it. A gate that tests its own duplicate of the data
// passes forever, including on the day someone edits the real file.

function block(selector: string): Record<string, string> {
  const start = source.indexOf(selector)
  expect(start, `${selector} is missing from tokens.css`).toBeGreaterThan(-1)
  const open = source.indexOf('{', start)
  const end = source.indexOf('\n  }', open)
  const declarations: Record<string, string> = {}
  for (const [, name, value] of source.slice(open, end).matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
    declarations[name] = value.trim()
  }
  return declarations
}

const root = block(':root')
const paper = block("[data-surface='paper']")

/** Follow var() references the way the cascade would, within a given context. */
function resolve(name: string, context: Record<string, string>): string {
  let value = context[name] ?? root[name]
  expect(value, `${name} is not defined`).toBeDefined()
  for (let hops = 0; hops < 10 && value.startsWith('var('); hops += 1) {
    const referenced = value.slice(4, value.indexOf(')')).trim()
    value = context[referenced] ?? root[referenced]
    expect(value, `${referenced} is not defined`).toBeDefined()
  }
  return value
}

describe('colour tokens', () => {
  // Every ink on every ground, rather than the fifteen pairs somebody could
  // point at in the interface on the day this was written.
  //
  // The list version of this passed while four real combinations went
  // unchecked, because a token pairing is created by writing one class next to
  // another and nothing makes anybody come back here. The cross product is
  // sixteen assertions per context and covers the ones nobody has thought of
  // yet, which is the only kind a gate is any use against.
  const inks = ['--text', '--text-muted', '--accent', '--danger-ink']
  const grounds = ['--surface', '--surface-raised', '--surface-inset']
  const textPairs = [...['night', 'paper'].flatMap((material) => {
    const context = material === 'night' ? root : paper
    return inks.flatMap((ink) => grounds.map((ground) => [material, ink, ground, context] as const))
  })]

  it.each(textPairs)('reads %s %s on %s', (_material, foreground, background, context) => {
    const ratio = contrastRatio(resolve(foreground, context), resolve(background, context))
    expect(ratio, `${resolve(foreground, context)} on ${resolve(background, context)}`).toBeGreaterThanOrEqual(4.5)
  })

  it('puts legible ink on the accent, which is a button before it is a colour', () => {
    expect(contrastRatio(resolve('--accent-ink', root), resolve('--accent', root))).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(resolve('--accent-ink', paper), resolve('--accent', paper))).toBeGreaterThanOrEqual(4.5)
  })

  it('puts legible ink on the danger colour', () => {
    expect(contrastRatio('#fbfcf2', resolve('--danger-600', root))).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(resolve('--paper-900', root), resolve('--danger-100', root))).toBeGreaterThanOrEqual(4.5)
  })

  // Two lines doing two jobs, and only one of them owes anybody anything.
  //
  // --line groups content: the rule under a sheet subhead, the divider between
  // rows. Nothing is lost if it is quiet, so it is held to a floor that only
  // catches a line which has vanished entirely.
  //
  // --line-strong is the border of every input, every secondary button and
  // every chip. Those fills sit about 1.06:1 from the surface behind them, so
  // the border is the whole of what says where the control is, and WCAG 1.4.11
  // asks 3:1 of exactly that. It was held to 2:1 here on the grounds that a
  // border is not text, which is true and beside the point.
  it('keeps grouping lines visible', () => {
    for (const context of [root, paper]) {
      expect(contrastRatio(resolve('--line', context), resolve('--surface', context))).toBeGreaterThanOrEqual(1.2)
    }
  })

  it.each(['--surface', '--surface-raised', '--surface-inset'])('draws a findable control boundary on %s', (ground) => {
    for (const context of [root, paper]) {
      const ratio = contrastRatio(resolve('--line-strong', context), resolve(ground, context))
      expect(ratio, `${resolve('--line-strong', context)} on ${resolve(ground, context)}`).toBeGreaterThanOrEqual(3)
    }
  })

  // The ring itself, and the ground it is drawn against. Half the focusable
  // interface floats over map tiles, where the 2px offset would otherwise show
  // a pale road through the gap, so the ring carries its own dark inner edge in
  // the shape of --surface. That only works if the two are far enough apart.
  it('keeps the focus ring visible on both materials', () => {
    for (const context of [root, paper]) {
      expect(contrastRatio(resolve('--focus', context), resolve('--surface', context))).toBeGreaterThanOrEqual(3)
    }
  })

  // The plan's floor, stated as a rule rather than a hope: 12px exists for
  // attribution, and everything a person reads to make a decision is 15 or more.
  it('holds the type scale floor', () => {
    const size = (name: string) => Number.parseInt(resolve(name, root), 10)
    expect(size('--t-fine')).toBe(12)
    for (const name of ['--t-body', '--t-lead', '--t-title', '--t-figure', '--t-hero']) {
      expect(size(name), name).toBeGreaterThanOrEqual(15)
    }
    const scale = ['--t-fine', '--t-sm', '--t-body', '--t-lead', '--t-title', '--t-figure', '--t-hero'].map(size)
    expect(scale).toEqual([...scale].sort((a, b) => a - b))
    // iOS Safari zooms the viewport when a focused control is under 16px.
    expect(size('--t-control')).toBeGreaterThanOrEqual(16)
  })

  it('keeps every interactive target at 44px', () => {
    expect(Number.parseInt(resolve('--target', root), 10)).toBeGreaterThanOrEqual(44)
  })

  // Two colour values have to exist in JavaScript as well, because the ink on a
  // friend's swatch is picked at runtime from the friend's own colour and CSS
  // cannot do that calculation. Duplicated constants drift, so they are pinned
  // to the stylesheet here rather than trusted.
  it('keeps the runtime ink constants identical to the tokens', () => {
    expect(INK_DARK).toBe(resolve('--night-900', root))
    expect(INK_LIGHT).toBe(resolve('--paper-050', root))
  })

  it('has retired monospace as the interface face', () => {
    expect(resolve('--font-ui', root)).not.toMatch(/mono/i)
    expect(resolve('--font-figure', root)).toMatch(/Fraunces/)
  })
})
