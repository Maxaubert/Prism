import { redo, undo } from '@codemirror/commands'
import { EditorState, type Transaction, type TransactionSpec } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { fileHistory, loadFile } from './fileHistory'

/** An editor without a page: the state, and dispatch. */
function editor(): {
  state: EditorState
  dispatch: (spec: TransactionSpec | Transaction) => void
  text: () => string
  type: (from: number, to: number, insert: string) => void
} {
  const ed = {
    state: EditorState.create({ extensions: [fileHistory()] }),
    dispatch: (spec: TransactionSpec | Transaction): void => {
      ed.state = ('state' in spec ? (spec as Transaction) : ed.state.update(spec as TransactionSpec)).state
    },
    text: () => ed.state.doc.toString(),
    type: (from: number, to: number, insert: string) => ed.dispatch({ changes: { from, to, insert }, userEvent: 'input' })
  }
  return ed
}
const load = (ed: ReturnType<typeof editor>, text: string): void =>
  loadFile(ed, { changes: { from: 0, to: ed.state.doc.length, insert: text }, selection: { anchor: 0 } })

describe('undo stays in its own file', () => {
  it('cannot bring back the file shown before, or an empty document', () => {
    const ed = editor()
    load(ed, 'file A')
    undo(ed)
    expect(ed.text()).toBe('file A')
    load(ed, 'file B')
    undo(ed)
    expect(ed.text()).toBe('file B')
  })

  it("cannot undo or redo the last file's edits into this one", () => {
    const ed = editor()
    load(ed, 'file A')
    ed.type(0, 5, '')
    undo(ed)
    ed.type(5, 6, 'X')
    load(ed, 'file B')
    undo(ed)
    redo(ed)
    expect(ed.text()).toBe('file B')
  })

  it('still undoes what was typed in this file', () => {
    const ed = editor()
    load(ed, 'file A')
    load(ed, 'file B')
    ed.type(6, 6, '!')
    expect(ed.text()).toBe('file B!')
    undo(ed)
    expect(ed.text()).toBe('file B')
    undo(ed)
    expect(ed.text()).toBe('file B')
  })
})
