/** THE TAB STRIP SCROLLS SIDEWAYS WITH ITS BAR HIDDEN, so it has to bring the
 *  tab you are on into view itself, and answer a plain wheel. Pure. */

interface Span {
  left: number
  right: number
}

/** The strip's scrollLeft with `tab` in view, moved as little as it takes. The
 *  last tab scrolls to the very end, so the + after it is on screen too. */
export function revealTab(a: { tab: Span; view: Span; scrollLeft: number; max: number; last: boolean }): number {
  if (a.last) return a.max
  const before = a.tab.left - a.view.left
  const past = a.tab.right - a.view.right
  if (before < 0) return a.scrollLeft + before
  if (past > 0) return a.scrollLeft + Math.min(past, before)
  return a.scrollLeft
}

/** How far a wheel turn moves the strip. 0 leaves the event alone: a sideways
 *  wheel scrolls it natively, and Ctrl+wheel is zoom. */
export function wheelStep(e: { deltaX: number; deltaY: number; deltaMode: number; ctrlKey: boolean }): number {
  if (e.ctrlKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return 0
  return e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
}

interface Shown {
  activeId: string | null
  count: number
  width: string
}

/** Whether a change of the strip has to bring the active tab into view: another
 *  tab picked, one added, the tabs resized. A closed tab does not. */
export const tabNeedsReveal = (was: Shown, now: Shown): boolean =>
  was.activeId !== now.activeId || now.count > was.count || was.width !== now.width
