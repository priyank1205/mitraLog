import type { CSSProperties } from 'react'
import { readableInk } from '../../services/contrast'

type Props = {
  name: string
  initial: string
  colour: string
  active: boolean
  /**
   * Minutes above or below an even share, signed, at chip width. Null while
   * nothing has been logged, and for anybody inside the ledger's noise band.
   */
  offset?: string | null
  /** The same standing in words, for the accessible name. */
  standing?: string
  onToggle: () => void
}

// A friend's identity, in three channels at once: colour, initial and name.
//
// The colour rides on a swatch rather than on the label. The palette spends its
// lightness range to stay separable for a viewer who cannot tell red from green,
// which leaves the darker entries clearing 3:1 as a shape but not 4.5:1 as type,
// so colouring the text would have quietly made several friends unreadable.
//
// The name is hidden below 640px but always in the accessible name, because the
// visible content of the chip on a phone is a single letter and a dot.
//
// Once meetups have been logged the chip also carries the running figure. The
// sign does the work rather than a colour, because the active chip is already
// filled with the friend's own colour and a second colour on top of it would be
// both unreadable and a claim the palette cannot make. The bare "+12" is only
// ever a headline: the full sentence is in the accessible name, and the group
// sheet spells all of it out.
export function Chip({ name, initial, colour, active, offset, standing, onToggle }: Props) {
  const style = { '--friend': colour, '--friend-ink': readableInk(colour) } as CSSProperties
  return <button
    className={`chip ${active ? 'is-active' : ''}`}
    style={style}
    onClick={onToggle}
    aria-pressed={active}
    aria-label={`${name}, ${active ? 'coming' : 'not coming'}${standing ? `, ${standing}` : ''}`}
  >
    <span className="chip-swatch" aria-hidden="true" />
    <span className="chip-initial" aria-hidden="true">{initial}</span>
    <span className="chip-name" aria-hidden="true">{name}</span>
    {offset && <span className="chip-offset" aria-hidden="true">{offset}</span>}
  </button>
}
