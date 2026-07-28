// The arithmetic behind a modal's tab trap, kept away from the DOM so it can be
// tested without one.
//
// Everything a trap gets wrong is in here: the two wraps, and the case nobody
// writes on the first attempt, where focus is not in the dialog at all. That
// happens whenever the thing holding focus is unmounted by its own click, which
// the Group sheet does every time a row in the friend list opens the editor.
// Focus falls to the body, and from the body the next Tab goes to the browser's
// address bar rather than back into a dialog claiming aria-modal.

/**
 * Where a Tab keystroke should send focus.
 *
 * `index` is the active element's position among the trapped stops, or -1 for
 * anything else: the dialog container itself, or somewhere outside it. Returns
 * null when the keystroke is an ordinary move between two stops, which is the
 * browser's job and better left to it.
 */
export function tabTarget(count: number, index: number, shiftKey: boolean): number | null {
  if (count <= 0) return null
  // Not on a stop. Either end is a defensible answer; taking the end the key
  // was heading for means Shift+Tab out of a dialog arrives at its last
  // control rather than jumping to the top.
  if (index < 0) return shiftKey ? count - 1 : 0
  if (shiftKey) return index === 0 ? count - 1 : null
  return index === count - 1 ? 0 : null
}
