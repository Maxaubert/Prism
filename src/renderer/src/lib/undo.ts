// Undo and redo for the things Prism WRITES (2026-08-22). The viewer's own
// undo (CodeMirror's, inside a text file) is untouched: this stack is for file
// operations - moving, renaming, binning, duplicating - which until now had no
// way back except Explorer.
//
// Pure on purpose: the stack is bookkeeping, App owns the effects. Every entry
// carries what an inverse needs, so undo never has to guess.

import { baseName, parentDir } from '@shared/path'
import type { MovedIn } from './binAway'

export type UndoEntry =
  /** Files and folders that landed somewhere new: undo moves each back. */
  | { kind: 'move'; items: Array<{ from: string; to: string }>; replaced?: string[] }
  | { kind: 'rename'; from: string; to: string; replaced?: string }
  /** Sent to the Recycle Bin: undo asks Windows for them back. */
  | { kind: 'trash'; paths: string[] }
  /** A copy made beside the original: undo bins the copy, redo asks the
   *  SOURCE for another one (reconstructing it from the copy's name guessed
   *  wrong the moment a name was taken). */
  | { kind: 'duplicate'; source: string; path: string }
  /** Files MOVED into an archive: the members went in and the originals went
   *  to the bin, so undo takes both halves back, each member WITH its original:
   *  a member leaves the zip only when its original is on disk. */
  | { kind: 'archive-in'; zip: string; dest: string; items: MovedIn[] }
  /** Members MOVED to another folder of the same zip (#70 D8; owner approved
   *  the spec "as recommended", 2026-11-01): each dragged member's old and
   *  new name inside the zip. Undo moves each back under its old name; redo
   *  moves it again. Only moves: a rename or a delete inside a zip stays off
   *  the stack (a delete is permanent anyway). `base` is the zip as the
   *  Explorer spells it, for the landing marks. */
  | { kind: 'archive-move'; zip: string; base?: string; items: Array<{ from: string; to: string }> }
  /** A NEW FOLDER (#330, Ctrl+Shift+N): undo bins it, and only while it is
   *  still empty; redo makes one of the same name in the same place. */
  | { kind: 'mkdir'; path: string }
  /** RESTORED FROM THE RECYCLE BIN VIEW (Recycle Bin, D18): `paths` are the
   *  places the items were put back TO (after any "name (2)"). The exact
   *  mirror of `trash`: undo sends them back to the bin, redo restores them.
   *  `replaced` are those of them that took the place of a file (Replace): undo
   *  and redo swap the two (`swapFromBin`). */
  | { kind: 'unbin'; paths: string[]; replaced?: string[] }

export interface UndoState {
  past: readonly UndoEntry[]
  future: readonly UndoEntry[]
}

export const emptyUndo: UndoState = { past: [], future: [] }

/** How deep the history goes. Deliberately shallow: this is a viewer, and a
 *  stack older than the session's memory of it would undo a surprise. */
const CAP = 40

/** A new action happened: it becomes the thing undo will reverse, and the
 *  redo branch it diverged from is gone (the way every editor does it). */
export function remember(state: UndoState, entry: UndoEntry): UndoState {
  return { past: [...state.past, entry].slice(-CAP), future: [] }
}

/**
 * A RENAME THAT FINISHES A NEW FOLDER (#330). Ctrl+Shift+N makes "New folder"
 * and puts it straight into a rename, Explorer's way, and Explorer's Undo then
 * takes the folder away in one step, under whatever name it was given. So a
 * rename of the folder the newest entry just made folds into that entry
 * rather than stacking a second one; any other rename is remembered as usual.
 */
export function rememberRename(
  state: UndoState,
  entry: Extract<UndoEntry, { kind: 'rename' }>
): UndoState {
  const top = state.past[state.past.length - 1]
  if (top?.kind === 'mkdir' && !entry.replaced && top.path.toLowerCase() === entry.from.toLowerCase())
    return { past: [...state.past.slice(0, -1), { kind: 'mkdir', path: entry.to }], future: [] }
  return remember(state, entry)
}

/** Take the newest action off the past; the caller reverses it, then it waits
 *  in the future for a redo. Null when there is nothing to undo. */
export function undone(state: UndoState): { state: UndoState; entry: UndoEntry } | null {
  const entry = state.past[state.past.length - 1]
  if (!entry) return null
  return {
    entry,
    state: { past: state.past.slice(0, -1), future: [entry, ...state.future].slice(0, CAP) }
  }
}

/** Take the newest undone action off the future; the caller re-applies it. */
export function redone(state: UndoState): { state: UndoState; entry: UndoEntry } | null {
  const [entry, ...rest] = state.future
  if (!entry) return null
  return { entry, state: { past: [...state.past, entry].slice(-CAP), future: rest } }
}

/**
 * CANCEL PARTWAY THROUGH AN UNDO OR REDO (the loading bar, owner 2026-11-09).
 * The step put part of the entry back. What went through (`done`) waits on the
 * other side of the stack, what did not (`rest`) stays where a press of the
 * same key finishes it; either may be null. So the stack describes exactly
 * what really happened.
 */
export function stoppedStep(
  state: UndoState,
  was: UndoEntry,
  done: UndoEntry | null,
  rest: UndoEntry | null,
  direction: 'undo' | 'redo'
): UndoState {
  const swap = (list: readonly UndoEntry[]): UndoEntry[] =>
    list.flatMap((e) => (e === was ? (done ? [done] : []) : [e]))
  return direction === 'undo'
    ? {
        past: rest ? [...state.past, rest].slice(-CAP) : state.past,
        future: swap(state.future)
      }
    : {
        past: swap(state.past),
        future: rest ? [rest, ...state.future].slice(0, CAP) : state.future
      }
}

/** How many items a step works through, for the loading bar's count. */
export function entrySize(entry: UndoEntry): number {
  switch (entry.kind) {
    case 'move':
    case 'archive-move':
    case 'archive-in':
      return entry.items.length
    case 'trash':
    case 'unbin':
      return entry.paths.length
    default:
      return 1
  }
}

/** The folders a step changes, for the loading bar's hold. */
export function entryPlaces(entry: UndoEntry): { dirs: string[]; under: string[] } {
  switch (entry.kind) {
    case 'move':
      return {
        dirs: [...new Set(entry.items.flatMap((i) => [parentDir(i.from), parentDir(i.to)]))],
        under: entry.items.flatMap((i) => [i.from, i.to])
      }
    case 'trash':
    case 'unbin':
      return { dirs: [...new Set(entry.paths.map(parentDir))], under: entry.paths }
    case 'rename':
      return { dirs: [parentDir(entry.from)], under: [entry.from, entry.to] }
    case 'duplicate':
      return { dirs: [parentDir(entry.path)], under: [entry.path] }
    case 'mkdir':
      return { dirs: [parentDir(entry.path)], under: [entry.path] }
    case 'archive-move':
      return { dirs: [], under: [entry.zip] }
    case 'archive-in':
      return { dirs: [...new Set(entry.items.map((i) => parentDir(i.src)))], under: [entry.zip] }
  }
}

/** What the loading bar says a step is doing. */
export function entryVerb(entry: UndoEntry, direction: 'undo' | 'redo'): string {
  const undoing = direction === 'undo'
  switch (entry.kind) {
    case 'move':
      return 'Moving'
    case 'rename':
      return 'Renaming'
    case 'trash':
      return undoing ? 'Restoring' : 'Deleting'
    case 'unbin':
      return undoing ? 'Deleting' : 'Restoring'
    case 'duplicate':
      return undoing ? 'Deleting' : 'Duplicating'
    case 'mkdir':
      return undoing ? 'Removing' : 'Making'
    case 'archive-move':
      return 'Moving'
    case 'archive-in':
      return undoing ? 'Restoring' : 'Adding'
  }
}

/** A zip's rewrite cannot be stopped partway; every other step can. */
export const entryStoppable = (entry: UndoEntry): boolean =>
  entry.kind !== 'archive-move' && entry.kind !== 'archive-in'

/** What the action was, for the message that says it was undone. */
export function describe(entry: UndoEntry): string {
  switch (entry.kind) {
    case 'move':
      return entry.items.length > 1 ? `moving ${entry.items.length} items` : `moving ${baseName(entry.items[0]?.to ?? '')}`
    case 'rename':
      return `renaming ${baseName(entry.from)}`
    case 'trash':
      return entry.paths.length > 1 ? `deleting ${entry.paths.length} items` : `deleting ${baseName(entry.paths[0] ?? '')}`
    case 'unbin':
      return entry.paths.length > 1
        ? `restoring ${entry.paths.length} items`
        : `restoring ${baseName(entry.paths[0] ?? '')}`
    case 'duplicate':
      return `duplicating ${baseName(entry.path)}`
    case 'mkdir':
      return `making ${baseName(entry.path)}`
    case 'archive-move':
      return entry.items.length > 1
        ? `moving ${entry.items.length} items inside ${baseName(entry.zip)}`
        : `moving ${baseName(entry.items[0]?.to ?? '')} inside ${baseName(entry.zip)}`
    case 'archive-in':
      return entry.items.length > 1
        ? `moving ${entry.items.length} items into ${baseName(entry.zip)}`
        : `moving ${baseName(entry.items[0]?.entry ?? '')} into ${baseName(entry.zip)}`
  }
}
