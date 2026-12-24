import { isFormField } from './focusGuards'

/**
 * Which keys are the player's (audit 2026-12-24). It listens on the whole
 * window, so it has to leave alone what somebody else is about to use:
 *
 * - a text field, and a key the app already claimed;
 * - a chord. Ctrl+0 is a zoom, not "go to 0:00". Shift stays: `<` and `>`;
 * - everything while a dialog or a menu is up, whether or not it took the
 *   focus (a right-click does not move it);
 * - Space on a button the KEYBOARD reached: Space presses it. A button that
 *   was clicked keeps the focus too, and there Space still plays and pauses.
 */
export function playerLeavesKey(e: KeyboardEvent, keyboardFocus: boolean): boolean {
  const el = e.target as HTMLElement | null
  if (e.defaultPrevented || isFormField(el)) return true
  if (e.ctrlKey || e.altKey || e.metaKey) return true
  // The key's own document: the preview window's is not this page's.
  const doc = el?.ownerDocument ?? (el as unknown as Document | null)
  if (doc?.querySelector?.('[aria-modal="true"],[role="menu"]')) return true
  return e.key === ' ' && keyboardFocus && !!el?.closest?.('button,summary,[role="button"]')
}

/** Does this key move the focus from control to control? Tab does; Ctrl+Tab
 *  steps the app's tabs and leaves the focus on whatever was clicked. */
export const tabMovesFocus = (e: KeyboardEvent): boolean =>
  e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey
