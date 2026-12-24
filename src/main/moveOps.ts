import { mkdir, readdir, rename, rm, rmdir, stat, type Dirent } from './userFs'
import { basename, dirname, join, resolve } from 'path'
import { isInside, pathKey } from '@shared/path'
import type { MoveClash, MoveOnClash, MoveResult } from '@shared/ipcTypes'
import { uniqueNameAsync } from './fileOps'
import { exists, isBusyError } from './fsUtil'
import { copyCounted, dropPartial, isAborted } from './copyCounted'

// Moving files and folders between real folders - the "move" verb docs/features.md
// reserved, decided 2026-08-22 and reachable only by dragging. Deliberately
// free of electron imports so it can be unit-tested; binning what an overwrite
// replaces is passed in, exactly as renameFile does it.

export type { MoveClash, MoveResult }

const lower = (p: string): string => pathKey(resolve(p))

/** True when `dest` is `src` itself or lives inside it: moving a folder into
 *  its own subtree would eat it, and the OS error for it is inscrutable. */
export function insideSelf(src: string, dest: string): boolean {
  return isInside(resolve(src), resolve(dest), { orEqual: true })
}

/**
 * The selected paths that no OTHER selected path contains: a folder and
 * something inside it can both be selected, and moving the folder already
 * carries the child. Each path walks up its own ancestors against a set of
 * keys, O(n x depth). It used to ask every other path in turn, about four
 * `resolve`s a pair with no await between them: 4.6 s of frozen main for a
 * 2,000-item drag, minutes at 10k (2026-10-16).
 */
export function outermost(paths: readonly string[]): string[] {
  const keys = new Set(paths.map(lower))
  return paths.filter((p) => {
    let k = lower(p)
    for (let i = k.lastIndexOf('\\'); i > 0; i = k.lastIndexOf('\\')) {
      k = k.slice(0, i)
      if (keys.has(k)) return false
    }
    return true
  })
}

/**
 * One move, rename first: a rename is atomic on the same volume. Only a
 * CROSS-VOLUME move falls back to copy-then-remove. All of it is async: copying
 * a folder from one disk to another with cpSync blocked the whole main process
 * (2026-08-28) - every window, every IPC reply, the terminals and the Range
 * handler a playing film depends on - for as long as the copy took, and even
 * the rename can stall on a busy or network disk (2026-10-12).
 *
 * Answers false when the copy landed whole but its source could not be (fully)
 * removed: that is a move with something left behind, never a failed one. As a
 * failure it was tried again, and each try landed one more copy.
 */
async function moveOne(src: string, target: string, signal?: AbortSignal): Promise<boolean> {
  try {
    // The parent may not exist: undoing a MERGE puts files back into a folder
    // that was emptied and removed on the way in.
    await mkdir(dirname(target), { recursive: true })
    await rename(src, target)
    return true
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EXDEV') throw e
    // CANCEL (owner, 2026-11-09): the copy across drives stops mid-file, its
    // partial goes, and the source is only removed once the copy is whole.
    try {
      await copyCounted(src, target, () => {}, { signal, keep: true })
    } catch (err) {
      // A copy that did not finish never stays under the file's own name.
      // EEXIST is the one error that says the name was not this copy's.
      if ((err as NodeJS.ErrnoException)?.code !== 'EEXIST') await dropPartial(target)
      throw err
    }
    // Retried for a moment: a player that just let go can still hold it.
    return rm(src, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }).then(
      () => true,
      () => false
    )
  }
}

/** Are both of these folders? Then landing one on the other is a MERGE. */
async function bothFolders(src: string, target: string): Promise<boolean> {
  try {
    return (await stat(src)).isDirectory() && (await stat(target)).isDirectory()
  } catch {
    return false
  }
}

/**
 * Every FILE clash a merge of `src` into `target` would hit, however deep.
 *
 * Two folders of the same name are not a clash - they are one folder with
 * more in it - so the question is only ever about the files inside them, and
 * only about the ones whose names are actually taken. Walked before anything
 * moves, so 'ask' can report the lot and leave the disk untouched.
 */
async function mergeClashes(src: string, target: string): Promise<MoveClash[]> {
  const out: MoveClash[] = []
  let entries: Dirent[]
  try {
    entries = await readdir(src, { withFileTypes: true })
  } catch {
    return out
  }
  for (const e of entries) {
    const s = join(src, e.name)
    const dst = join(target, e.name)
    if (!(await exists(dst))) continue
    if (await bothFolders(s, dst)) out.push(...(await mergeClashes(s, dst)))
    else out.push({ path: s, name: e.name })
  }
  return out
}

/**
 * Pour `src` into `target`, which already exists and is also a folder.
 *
 * Recursive, because a merge can meet another same-named folder one level
 * down and the same rule applies there. Only genuine FILE collisions consult
 * `onClash`. The emptied source is removed non-recursively on the way out, so
 * anything that could not be moved keeps its folder rather than being deleted
 * along with it.
 */
async function mergeInto(
  src: string,
  target: string,
  onClash: MoveOnClash,
  trash: (p: string) => Promise<void>,
  out: MoveResult,
  signal?: AbortSignal
): Promise<void> {
  for (const e of await readdir(src, { withFileTypes: true })) {
    if (signal?.aborted) {
      out.cancelled = true
      return
    }
    const from = join(src, e.name)
    let to = join(target, e.name)
    try {
      if (await exists(to)) {
        if (await bothFolders(from, to)) {
          await mergeInto(from, to, onClash, trash, out, signal)
          continue
        }
        if (onClash === 'replace') {
          await trash(to)
          out.replaced.push(to)
        } else to = join(target, await uniqueNameAsync(target, e.name))
      }
      if (!(await moveOne(from, to, signal))) (out.left ??= []).push(from)
      out.moved.push({ from, to })
    } catch (e) {
      if (isAborted(e, signal)) {
        out.cancelled = true
        return
      }
      out.failed.push(from)
      if (isBusyError(e)) out.busy.push(from)
    }
  }
  // Empty now, unless something above failed - in which case it stays, with
  // whatever is left in it. `rmdir` and not `rm`: rm refuses a directory
  // without `recursive`, and `recursive` would delete exactly the leftovers
  // this is trying to preserve.
  await rmdir(src).catch(() => {})
}

/**
 * Move every path into `destDir`. Files and folders alike.
 *
 * `onClash` decides what a taken name does, mirroring renameFile: 'ask' reports
 * the clashes and moves NOTHING (so the user answers before anything happens),
 * 'keep-both' lands them as "name (2)", 'replace' bins what it replaces first.
 *
 * `opts` (the loading bar, owner 2026-11-09): `signal` stops the move between
 * items, and mid-file on a move across drives; `tick` says each item done.
 * What came through is `moved`, exactly what undo can reverse, and `cancelled`
 * says it was stopped.
 */
export async function moveEntries(
  paths: readonly string[],
  destDir: string,
  onClash: MoveOnClash,
  trash: (p: string) => Promise<void>,
  opts: { signal?: AbortSignal; tick?: (done: number, total: number) => void } = {}
): Promise<MoveResult> {
  const { signal, tick } = opts
  const out: MoveResult = { moved: [], clashes: [], failed: [], replaced: [], busy: [] }
  const dest = await stat(destDir).catch(() => null)
  if (!dest?.isDirectory()) {
    return { moved: [], clashes: [], failed: [...paths], replaced: [], busy: [] }
  }
  const candidates: string[] = []
  const destKey = lower(destDir)
  // A folder and something inside it can both be selected; moving the
  // folder already carries the child, so the child is not a failure - it
  // simply has nothing left to do.
  for (const p of outermost(paths)) {
    // A folder dropped on itself (or into its own subtree), or anything
    // dropped where it already lives: the gesture asks for nothing, so
    // nothing happens - and nothing is reported either. Only a path that has
    // GONE is a failure worth a word.
    if (insideSelf(p, destDir) || lower(dirname(p)) === destKey) continue
    candidates.push(p)
  }
  // Probed together (a multi-select drag can be hundreds), reported in order.
  const present = await Promise.all(candidates.map(exists))
  const usable: string[] = []
  candidates.forEach((p, i) => {
    if (present[i]) usable.push(p)
    else out.failed.push(p)
  })
  // The clash pass counts names the BATCH itself claims, not just what is
  // already on disk: two files called photo.jpg from different folders are a
  // clash with each other, and silently overwriting one was data loss.
  const claimed = new Set<string>()
  for (const p of usable) {
    const name = basename(p)
    const target = join(destDir, name)
    // TWO FOLDERS OF THE SAME NAME ARE NOT A CLASH (2026-08-31). They are one
    // folder with more in it, which is what every file manager does and what
    // anybody dragging one expects; asking "keep both or replace" there
    // offered a second copy of a tree or the destruction of one. The question
    // survives for the FILES inside, and only for the names actually taken.
    const taken = await exists(target)
    if (taken && (await bothFolders(p, target))) {
      out.clashes.push(...(await mergeClashes(p, target)))
      claimed.add(name.toLowerCase())
      continue
    }
    if (taken || claimed.has(name.toLowerCase())) out.clashes.push({ path: p, name })
    claimed.add(name.toLowerCase())
  }
  if (onClash === 'ask' && out.clashes.length) return out

  // Names this batch has already landed: a twin from another folder must not
  // bin the copy that just arrived (audit #2), it keeps both.
  const landed = new Set<string>()
  for (const [i, p] of usable.entries()) {
    if (signal?.aborted) {
      out.cancelled = true
      break
    }
    // One item has no count to say, and an undo moves one at a time: its
    // "0 of 1" overwrote the step's own count and pinned the bar at 0%.
    if (usable.length > 1) tick?.(i, usable.length)
    const name = basename(p)
    let target = join(destDir, name)
    try {
      const twin = landed.has(name.toLowerCase())
      if (await exists(target)) {
        // Same name, both folders: pour one into the other rather than
        // landing a second copy beside it.
        if (await bothFolders(p, target)) {
          await mergeInto(p, target, onClash, trash, out, signal)
          continue
        }
        // Only an explicit 'replace' may destroy; everything else lands beside
        // what is there. 'ask' must never reach a write it did not ask about.
        if (onClash === 'replace' && !twin) {
          await trash(target)
          out.replaced.push(target)
        } else target = join(destDir, await uniqueNameAsync(destDir, name))
      }
      if (!(await moveOne(p, target, signal))) (out.left ??= []).push(p)
      landed.add(name.toLowerCase())
      out.moved.push({ from: p, to: target })
    } catch (e) {
      if (isAborted(e, signal)) {
        out.cancelled = true
        break
      }
      out.failed.push(p)
      if (isBusyError(e)) out.busy.push(p)
    }
  }
  return out
}
