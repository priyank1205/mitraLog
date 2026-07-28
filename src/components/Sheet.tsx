import { useEffect, useId, useRef, type PointerEvent, type ReactNode } from 'react'
import { tabTarget } from '../services/focusTrap'
import { Button } from './ui/Button'

type Props = {
  title: string
  intro?: string
  className?: string
  onClose: () => void
  children: ReactNode
}

// Everything inside the sheet that a Tab key can reach. Written as a query
// rather than a list of refs because the sheets hold arbitrary content, and
// filtered on `tabIndex` rather than on the selector so that anything deliberately
// taken out of the order, such as the hidden file input behind Import, stays
// out of it.
const FOCUSABLE = 'a[href],button,input,select,textarea,[tabindex]'
const focusableIn = (root: HTMLElement) =>
  Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((node) => !node.hasAttribute('disabled') && node.tabIndex >= 0)

// A modal sheet, and now actually modal.
//
// It has claimed `aria-modal` since it was written, which is a promise to a
// screen reader that the rest of the page is unreachable. Nothing was keeping
// that promise: focus stayed on whatever button opened the sheet, Tab walked
// straight out into the map behind it, and closing left focus on an element that
// had been unmounted, which drops it to the body and ends keyboard navigation.
export function Sheet({ title, intro, className = '', onClose, children }: Props) {
  const headingId = useId()
  const sheet = useRef<HTMLElement>(null)
  // Where focus came from, so it can be given back. Read at mount, before
  // anything in here has taken it.
  const opener = useRef<HTMLElement | null>(null)
  // Whether the gesture that is ending on the backdrop also started there.
  const fromBackdrop = useRef(false)

  useEffect(() => {
    const previous = document.activeElement
    opener.current = previous instanceof HTMLElement ? previous : null
    // The sheet itself, not its first button: a dialog that opens with the
    // Close button focused is read out as "Close", and the title, the intro and
    // whatever it is asking are never announced.
    //
    // Skipped when a form inside has already claimed focus with autoFocus,
    // which runs before this and is the more specific intent.
    const root = sheet.current
    if (root && !root.contains(document.activeElement)) root.focus({ preventScroll: true })

    return () => {
      const target = opener.current
      // Only if it is still on screen. The Group sheet's own buttons open it and
      // some of them do not survive the trip, and focusing a detached node is
      // the same as focusing nothing.
      if (target?.isConnected) target.focus({ preventScroll: true })
    }
  }, [])

  // Escape and the tab trap in one listener, on the document rather than on the
  // sheet, because focus can end up outside it: switching the Group sheet from
  // the list to the editor unmounts the row that was focused, and a keystroke
  // arriving at the body would otherwise walk into the browser chrome.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { onClose(); return }
      if (event.key !== 'Tab') return
      const root = sheet.current
      if (!root) return
      const stops = focusableIn(root)
      if (!stops.length) { event.preventDefault(); root.focus({ preventScroll: true }); return }
      const target = tabTarget(stops.length, stops.indexOf(document.activeElement as HTMLElement), event.shiftKey)
      if (target === null) return
      event.preventDefault()
      stops[target].focus()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  // Dismissal used to be a mousedown on the backdrop. A touch that begins on a
  // scrollable list inside the sheet and ends past its edge is delivered as a
  // click on the nearest common ancestor, which is the backdrop, so flicking
  // through saved places closed the sheet under your thumb. Both ends of the
  // gesture have to land on the backdrop for it to count as a dismissal.
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    fromBackdrop.current = event.target === event.currentTarget
  }

  return <div className="sheet-backdrop" onPointerDown={onPointerDown} onClick={(event) => {
    if (fromBackdrop.current && event.target === event.currentTarget) onClose()
  }}>
    <section
      ref={sheet}
      className={`sheet ${className}`}
      data-surface="paper"
      role="dialog"
      aria-modal="true"
      aria-labelledby={headingId}
      // Focusable by script only, so the dialog can be the thing that is
      // announced without adding a stop to the tab order.
      tabIndex={-1}
    >
      {/* Just "Close". It was briefly `Close ${title}`, on the theory that
          several sheets offering the same word is a list of identical choices,
          which is wrong twice over: only one sheet is ever open, and aria-modal
          means the others are not in the tree to be confused with. What it
          actually produced was "Close Edit Aditi". */}
      <Button className="close" variant="ghost" size="sm" onClick={onClose}>Close</Button>
      <h2 id={headingId}>{title}</h2>
      {intro && <p>{intro}</p>}
      {children}
    </section>
  </div>
}
