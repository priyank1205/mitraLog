import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent, PointerEvent, ReactNode } from 'react'
import { detentHeights, nearestDetent, nextDetent, stepDetent, type Detent } from '../services/detents'

const LABELS: Record<Detent, string> = { peek: 'peek', half: 'half open', full: 'open' }

// Under this, a drag was a tap. The browser's own click event handles it, which
// keeps the pointer path and the keyboard path on the same line of code.
const TAP_SLOP = 6

type Props = {
  /** Buttons that ride on top of the panel and move with it. */
  actions: ReactNode
  /**
   * Where the panel sits when the plan changes under it: peek while there is
   * nothing to explain, half once there is. A drag or a tap after that wins.
   */
  resting?: Detent
  children: ReactNode
}

// The verdict panel, at one of three heights.
//
// No dependency and no gesture library: the whole interaction is a pointer
// capture on a handle that is also a real button, so it works by drag, by tap
// and by arrow key without three separate implementations.
export function DetentPanel({ actions, resting = 'half', children }: Props) {
  const [detent, setDetent] = useState<Detent>(resting)
  const [viewport, setViewport] = useState(() => window.innerHeight)
  const [actionsHeight, setActionsHeight] = useState(0)
  const [dragHeight, setDragHeight] = useState<number | null>(null)
  const actionsRef = useRef<HTMLDivElement>(null)
  const drag = useRef<{ startY: number; startHeight: number; moved: number; height: number } | null>(null)
  const suppressClick = useRef(false)
  const lastResting = useRef(resting)

  // The detents are pixel heights, so they have to be recomputed when the
  // viewport is not what it was: a rotation, a desktop resize, or a mobile
  // browser collapsing its own address bar mid scroll.
  useEffect(() => {
    const onResize = () => setViewport(window.innerHeight)
    window.addEventListener('resize', onResize)
    window.addEventListener('orientationchange', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      window.removeEventListener('orientationchange', onResize)
    }
  }, [])

  // The buttons ride on top of the panel and wrap onto a second line as soon as
  // a venue brings Log meetup and Copy links out, so how much room they need is
  // measured rather than guessed. Guessing put that second line over the chips
  // whenever the panel was fully open.
  //
  // Measured after every render rather than through a ResizeObserver: the row
  // only changes height when something rendered differently or the viewport
  // moved, both of which land here anyway, and reading one offsetHeight is
  // cheaper than the observer that would tell us the same thing later.
  useLayoutEffect(() => {
    const measured = actionsRef.current?.offsetHeight ?? 0
    setActionsHeight((current) => current === measured ? current : measured)
  })

  // Following the plan rather than obeying it: the panel moves when the thing it
  // describes changes, and stays wherever it was put in between. Watching the
  // value change rather than reading it every render is what leaves a drag
  // standing.
  useEffect(() => {
    if (lastResting.current === resting) return
    lastResting.current = resting
    setDetent(resting)
  }, [resting])

  const sizes = detentHeights(viewport, actionsHeight)
  const height = dragHeight ?? sizes[detent]

  // How much of the screen the dock is holding, published for the shell above
  // it. The plan card has to stop before it reaches these buttons, and this is
  // the only place that knows where their top edge is. A layout fact rather than
  // state, so it goes on the root instead of through three levels of props.
  useLayoutEffect(() => {
    document.documentElement.style.setProperty('--dock-h', `${Math.round(height + actionsHeight)}px`)
    return () => { document.documentElement.style.removeProperty('--dock-h') }
  }, [height, actionsHeight])

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    // Cleared at the start of every gesture rather than only when a click
    // arrives: a drag whose click never lands would otherwise leave the flag
    // set and swallow the next tap.
    suppressClick.current = false
    // Capture, so a fast drag that outruns the handle keeps sending us moves
    // instead of dropping the gesture over the map.
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { startY: event.clientY, startHeight: sizes[detent], moved: 0, height: sizes[detent] }
    setDragHeight(sizes[detent])
  }

  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const state = drag.current
    if (!state) return
    // Upwards is taller: the panel grows from the bottom edge of the screen.
    const delta = state.startY - event.clientY
    state.moved = Math.max(state.moved, Math.abs(delta))
    state.height = Math.min(Math.max(state.startHeight + delta, sizes.peek), sizes.full)
    setDragHeight(state.height)
  }

  const endDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const state = drag.current
    if (!state) return
    drag.current = null
    setDragHeight(null)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    if (state.moved < TAP_SLOP) return
    // A real drag already chose a height, so the click that follows it must not
    // then cycle to the next one.
    suppressClick.current = true
    setDetent(nearestDetent(state.height, sizes))
  }

  const onClick = () => {
    if (suppressClick.current) { suppressClick.current = false; return }
    setDetent(nextDetent(detent))
  }

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const step = event.key === 'ArrowUp' ? 1 : event.key === 'ArrowDown' ? -1 : 0
    if (!step) return
    event.preventDefault()
    setDetent(stepDetent(detent, step))
  }

  return <div
    className="bottom-dock"
    data-detent={detent}
    data-dragging={dragHeight === null ? undefined : ''}
    style={{ '--detent-h': `${height}px` } as CSSProperties}
  >
    <div className="dock-actions" ref={actionsRef}>{actions}</div>

    {/* Not a live region. It held aria-live="polite" over the whole panel,
        which is the metric row, the ranking sentence, a comparison table and a
        row per person: five routes arriving one at a time re-announced pieces
        of all of it, and switching candidates re-read the table. What is worth
        saying out loud is one sentence, and the panel's contents say it. */}
    <section className="results-panel" data-surface="paper">
      {/* A real control rather than a decorative bar. It is the only thing on the
          panel that can be dragged, so it needs a name, a focus ring and a
          keyboard path, and it stays put while the list scrolls under it. */}
      <button
        className="detent-handle"
        aria-label={`Trip details, ${LABELS[detent]}. Activate to ${detent === 'full' ? 'collapse' : 'expand'}, or drag to resize.`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClick={onClick}
        onKeyDown={onKeyDown}
      ><span aria-hidden="true" /></button>

      {children}
    </section>
  </div>
}
