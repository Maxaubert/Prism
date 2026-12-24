import { history } from '@codemirror/commands'
import { Compartment, type Extension, type TransactionSpec } from '@codemirror/state'

/**
 * The undo history of ONE file (2026-12-24).
 *
 * One editor shows every file in turn, and its history went along: open A, step
 * to B, Ctrl+Z, and the editor held A's text while everything else said B, so
 * the next Ctrl+S wrote A over B. Keeping the load itself out of the history is
 * not enough, since A's own edits are still on the stack and undo into B. So a
 * file that is loaded starts a new history.
 */
const historyComp = new Compartment()

export const fileHistory = (): Extension => historyComp.of(history())

/** Put another file's document in the editor, with nothing to undo. */
export function loadFile(view: { dispatch: (spec: TransactionSpec) => void }, spec: TransactionSpec): void {
  const effects = spec.effects === undefined ? [] : [spec.effects].flat()
  // Taking the extension out drops its stack; putting it back starts one.
  view.dispatch({ ...spec, effects: [...effects, historyComp.reconfigure([])] })
  view.dispatch({ effects: historyComp.reconfigure(history()) })
}
