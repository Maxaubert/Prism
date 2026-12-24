// THE INVERSE TABLE (out of App.tsx, structure cleanup 2026-10-12, unchanged):
// what undoing and redoing each kind of `UndoEntry` does. `undo.ts` stays the
// pure stack; this is the half with effects, which it reaches only through
// `UndoOps`, so a test can drive it with fakes.

import { placeOf } from '@shared/archivePlace'
import { baseName, parentDir } from '@shared/path'
import type { UndoEntry } from './undo'
import { binOriginals, originalsStayed, type ReleaseFiles } from './binAway'
import type { RestoreOutcome } from '@shared/ipcTypes'

export interface UndoOps {
  /** Move without asking (keep both) and without remembering it. */
  move: (paths: string[], dest: string) => Promise<Array<{ from: string; to: string }>>
  /** Rename without asking (keep both) and without remembering it; the new
   *  path, or null when it failed (the rename has said why). */
  rename: (path: string, name: string) => Promise<string | null>
  /** The listings changed under Prism's own write. */
  refresh: () => void
  /** Say that something did not work ("That didn't work"). */
  fail: (message: string) => void
  /** What the step put back or made again, for the list to mark (#101). */
  land?: (paths: readonly string[]) => void
  /** The loading bar (owner, 2026-11-09). Cancel between items; each item
   *  done counts; a step cut short says what went through and what did not
   *  (either may be null). A job's own runner, so an undo can run without. */
  signal?: AbortSignal
  progress?: (done: number, total: number) => void
  stopped?: (done: UndoEntry | null, rest: UndoEntry | null) => void
  jobId?: string
  /** Restore as a job: progress, Cancel between paths, and what came back. */
  restoreJob?: (paths: string[]) => Promise<RestoreOutcome>
  /** Tabs step off files about to go to the bin. */
  release?: ReleaseFiles
  prism: Pick<
    typeof window.prism,
    | 'restoreFromBin'
    | 'swapFromBin'
    | 'trashFile'
    | 'binIfEmpty'
    | 'archiveDelete'
    | 'duplicateFile'
    | 'newFolder'
    | 'archiveAdd'
    | 'archiveMoveMembers'
  >
}

const EMPTIED =
  'Windows would not give those back. They may have been emptied from the Recycle Bin.'

type Unbin = Extract<UndoEntry, { kind: 'unbin' }>

/** The part of a restore that went through, or did not. */
function unbinOf(entry: Unbin, paths: string[]): Unbin {
  const replaced = entry.replaced?.filter((p) => paths.includes(p))
  return { kind: 'unbin', paths, ...(replaced?.length ? { replaced } : {}) }
}

/** Ask the bin for these paths; the ones that are back. */
async function restored(paths: string[], ops: UndoOps): Promise<string[]> {
  if (!paths.length) return []
  if (ops.restoreJob) return (await ops.restoreJob(paths)).restored
  return (await ops.prism.restoreFromBin(paths)) ? paths : []
}

type ZipMove = Extract<UndoEntry, { kind: 'archive-move' }>

/** The folder a name inside a zip is in, '' at its root. */
const innerParent = (p: string): string => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')

/**
 * Move each member of a zip move one way (#70 D8): `back` from where it went
 * to where it was, else again. One call per destination folder, each member
 * under the name it had there; a taken name lands as "name (2)" (undo never
 * asks). The entry comes back naming where each member really is, and what
 * moved is marked where the Explorer shows it.
 */
async function zipMoves(entry: ZipMove, ops: UndoOps, back: boolean): Promise<ZipMove> {
  const groups = new Map<string, number[]>()
  entry.items.forEach((it, i) => {
    const dest = innerParent(back ? it.from : it.to)
    groups.set(dest, [...(groups.get(dest) ?? []), i])
  })
  const items = entry.items.map((it) => ({ ...it }))
  const landed: string[] = []
  let stuck = 0
  for (const [dest, indexes] of groups) {
    const r = await ops.prism.archiveMoveMembers(
      entry.zip,
      indexes.map((i) => (back ? entry.items[i].to : entry.items[i].from)),
      dest,
      true,
      indexes.map((i) => baseName(back ? entry.items[i].from : entry.items[i].to))
    )
    const moved = typeof r === 'object' ? r.moved : []
    for (const i of indexes) {
      const it = entry.items[i]
      const done = moved.find((m) => m.from === (back ? it.to : it.from))
      if (!done) {
        stuck += 1
        continue
      }
      items[i] = back ? { from: done.to, to: it.to } : { from: it.from, to: done.to }
      landed.push(done.to)
    }
  }
  ops.refresh()
  if (entry.base && landed.length) ops.land?.(landed.map((p) => placeOf(entry.base as string, p)))
  if (stuck)
    ops.fail(
      `${stuck} of ${entry.items.length} could not be moved ${back ? 'back' : 'again'} inside the archive.`
    )
  return { ...entry, items }
}

/** Reverse one action. Undo never asks: it puts things back beside whatever
 *  has appeared in the meantime rather than overwriting it. The entry comes
 *  back corrected when the inverse landed somewhere else (a taken name). */
export async function undoEntry(entry: UndoEntry, ops: UndoOps): Promise<UndoEntry | void> {
  const { prism } = ops
  switch (entry.kind) {
    case 'move': {
      // Undo lands beside whatever appeared meanwhile, so the file may now
      // sit under a "(2)" name. The entry is corrected to where it REALLY
      // is, or a redo would move a stranger.
      // Only what really came back is marked: a stuck item has no row to wait for.
      const items: Array<{ from: string; to: string }> = []
      const landed: string[] = []
      let done = 0
      for (const [i, it] of entry.items.entries()) {
        if (ops.signal?.aborted) break
        const [back] = await ops.move([it.to], parentDir(it.from))
        // Cancel caught this one in flight: it never moved, and stays to undo.
        if (!back && ops.signal?.aborted) break
        items.push(back ? { from: back.to, to: it.to } : it)
        if (back) landed.push(back.to)
        done = i + 1
        ops.progress?.(done, entry.items.length)
      }
      if (done < entry.items.length) {
        // Cancel: the items that came back wait in the redo, the rest stay
        // on the undo with whatever they replaced.
        ops.stopped?.(
          done ? { ...entry, items: items.filter((_, k) => k < done), replaced: undefined } : null,
          { ...entry, items: entry.items.slice(done) }
        )
        ops.refresh()
        ops.land?.(landed)
        return
      }
      // The name is free again only now, so the replaced file comes back
      // after the mover has left, not before.
      if (entry.replaced?.length && !(await prism.restoreFromBin(entry.replaced))) ops.fail(EMPTIED)
      ops.refresh()
      ops.land?.(landed)
      return { ...entry, items, replaced: undefined }
    }
    case 'rename': {
      const back = await ops.rename(entry.to, baseName(entry.from))
      if (entry.replaced && !(await prism.restoreFromBin([entry.replaced]))) ops.fail(EMPTIED)
      ops.refresh()
      if (back) ops.land?.([back])
      return back ? { ...entry, from: back, replaced: undefined } : entry
    }
    case 'trash': {
      if (ops.restoreJob) {
        const r = await ops.restoreJob(entry.paths)
        ops.refresh()
        if (r.restored.length) ops.land?.(r.restored)
        if (r.cancelled) {
          ops.stopped?.(
            r.restored.length ? { kind: 'trash', paths: r.restored } : null,
            r.left.length ? { kind: 'trash', paths: r.left } : null
          )
          break
        }
        if (!r.ok)
          ops.fail(
            'Windows would not give those back. They may have been emptied from the Recycle Bin.'
          )
        break
      }
      const ok = await prism.restoreFromBin(entry.paths)
      ops.refresh()
      if (ok) ops.land?.(entry.paths)
      if (!ok)
        ops.fail(
          'Windows would not give those back. They may have been emptied from the Recycle Bin.'
        )
      break
    }
    case 'unbin': {
      // Restored from the bin view: back into the bin (D18), the mirror of
      // `trash`'s redo, with Cancel between items. An item the bin refuses is
      // counted and left out of the entry, so a redo restores what really went.
      // One that replaced a file swaps with it, so that file is back.
      const swaps = new Set(entry.replaced)
      const binned: string[] = []
      let done = 0
      let unswapped = 0
      for (const p of entry.paths) {
        if (ops.signal?.aborted) break
        if (await (swaps.has(p) ? prism.swapFromBin(p) : prism.trashFile(p))) binned.push(p)
        else if (swaps.has(p)) unswapped += 1
        done += 1
        ops.progress?.(done, entry.paths.length)
      }
      ops.refresh()
      const back = binned.filter((p) => swaps.has(p))
      if (back.length) ops.land?.(back)
      if (done < entry.paths.length) {
        ops.stopped?.(
          binned.length ? unbinOf(entry, binned) : null,
          unbinOf(entry, entry.paths.slice(done))
        )
        break
      }
      const total = entry.paths.length
      const stuck = total - binned.length - unswapped
      const said: string[] = []
      if (stuck) said.push(`${stuck} of ${total} could not be moved back to the Recycle Bin.`)
      if (unswapped)
        said.push(`${unswapped} of ${total} could not be swapped back with the file it replaced, so it was left as it is.`)
      if (said.length) ops.fail(said.join(' '))
      return binned.length && binned.length < entry.paths.length ? unbinOf(entry, binned) : undefined
    }
    case 'duplicate':
      if (!(await prism.trashFile(entry.path)))
        ops.fail('That copy could not be moved to the Recycle Bin.')
      ops.refresh()
      break
    case 'mkdir': {
      // Only while it is still empty: what was put in it since is yours.
      const r = await prism.binIfEmpty(entry.path)
      ops.refresh()
      if (r === 'not-empty')
        ops.fail('That folder has something in it now, so it was left where it is.')
      else if (r === 'failed') ops.fail('That folder could not be moved to the Recycle Bin.')
      break
    }
    case 'archive-move':
      return zipMoves(entry, ops, true)
    case 'archive-in': {
      // Both halves, the originals FIRST: a delete inside a zip is for good,
      // so a member goes only once its original is on disk again (or never
      // left; main looks before it deletes). One the bin no longer has stays
      // in the archive, and that is said.
      // A folder member has no entry of its own, which deleteMember now
      // handles by taking its subtree; a refusal is worth saying out loud
      // rather than leaving a copy behind silently.
      const total = entry.items.length
      const back = await restored(entry.items.filter((i) => i.binned).map((i) => i.src), ops)
      const there = new Set(back)
      const out = entry.items.filter((i) => !i.binned || there.has(i.src))
      let stuck = 0
      for (const i of out) {
        if (!(await prism.archiveDelete(entry.zip, i.entry, i.src))) stuck += 1
      }
      ops.refresh()
      if (back.length) ops.land?.(back)
      const said: string[] = []
      if (out.length < total)
        said.push(
          `${total - out.length} of ${total} could not be put back from the Recycle Bin, so they are still in the archive.`
        )
      if (stuck) said.push(`${stuck} of ${total} could not be taken back out of the archive.`)
      if (said.length) ops.fail(said.join(' '))
      return out.length && out.length < total ? { ...entry, items: out } : undefined
    }
  }
}

/** Do one again, after it was undone. */
export async function redoEntry(entry: UndoEntry, ops: UndoOps): Promise<UndoEntry | void> {
  const { prism } = ops
  switch (entry.kind) {
    case 'move': {
      const items: Array<{ from: string; to: string }> = []
      const landed: string[] = []
      let done = 0
      for (const [i, it] of entry.items.entries()) {
        if (ops.signal?.aborted) break
        const [again] = await ops.move([it.from], parentDir(it.to))
        if (!again && ops.signal?.aborted) break
        items.push(again ? { from: it.from, to: again.to } : it)
        if (again) landed.push(again.to)
        done = i + 1
        ops.progress?.(done, entry.items.length)
      }
      ops.land?.(landed)
      if (done < entry.items.length) {
        ops.stopped?.(done ? { ...entry, items: items.filter((_, k) => k < done) } : null, {
          ...entry,
          items: entry.items.slice(done)
        })
        return
      }
      return { ...entry, items }
    }
    case 'rename': {
      const again = await ops.rename(entry.from, baseName(entry.to))
      if (again) ops.land?.([again])
      return again ? { ...entry, to: again } : entry
    }
    case 'trash': {
      // Only what the bin really took stays in the entry (audit #35): a locked
      // file is said, and an undo then asks the bin for what it holds.
      const binned: string[] = []
      let done = 0
      for (const p of entry.paths) {
        if (ops.signal?.aborted) break
        if (await prism.trashFile(p)) binned.push(p)
        done += 1
        ops.progress?.(done, entry.paths.length)
      }
      ops.refresh()
      if (done < entry.paths.length) {
        ops.stopped?.(
          binned.length ? { ...entry, paths: binned } : null,
          { ...entry, paths: entry.paths.slice(done) }
        )
        break
      }
      if (binned.length < entry.paths.length)
        ops.fail(`${entry.paths.length - binned.length} of ${entry.paths.length} could not be moved to the Recycle Bin.`)
      return binned.length && binned.length < entry.paths.length ? { ...entry, paths: binned } : undefined
    }
    case 'unbin': {
      // Restore them again, exactly what `trash`'s undo does (D18).
      const emptied =
        'Windows would not give those back. They may have been emptied from the Recycle Bin.'
      // The ones that replaced a file swap with it again, first.
      const swaps = (entry.replaced ?? []).filter((p) => entry.paths.includes(p))
      const plain = entry.paths.filter((p) => !swaps.includes(p))
      const back: string[] = []
      let tried = 0
      for (const p of swaps) {
        if (ops.signal?.aborted) break
        if (await prism.swapFromBin(p)) back.push(p)
        tried += 1
        ops.progress?.(tried, entry.paths.length)
      }
      let left: string[] = [...swaps.slice(tried), ...plain]
      let cancelled = tried < swaps.length
      if (!cancelled && plain.length) {
        if (ops.restoreJob) {
          const r = await ops.restoreJob(plain)
          back.push(...r.restored)
          left = r.left
          cancelled = r.cancelled
        } else {
          const ok = await prism.restoreFromBin(plain)
          if (ok) back.push(...plain)
        }
      }
      ops.refresh()
      if (back.length) ops.land?.(back)
      if (cancelled) {
        ops.stopped?.(back.length ? unbinOf(entry, back) : null, left.length ? unbinOf(entry, left) : null)
        break
      }
      if (back.length === entry.paths.length) break
      ops.fail(emptied)
      return back.length ? unbinOf(entry, back) : undefined
    }
    case 'duplicate': {
      // Ask the SOURCE for another copy and remember the one it made: the
      // name is chosen by the folder, not by us.
      const copy = await prism.duplicateFile(entry.source, ...(ops.jobId ? [ops.jobId] : []))
      ops.refresh()
      if (!copy) {
        if (ops.signal?.aborted) {
          ops.stopped?.(null, entry)
          break
        }
        ops.fail('That could not be duplicated again.')
        break
      }
      ops.land?.([copy])
      return { ...entry, path: copy }
    }
    case 'mkdir': {
      // The same name in the same place, or "(2)" when it was taken since.
      const made = await prism.newFolder(parentDir(entry.path), baseName(entry.path))
      ops.refresh()
      if (!made) {
        ops.fail('That folder could not be made again.')
        break
      }
      ops.land?.([made])
      return { ...entry, path: made }
    }
    case 'archive-move':
      return zipMoves(entry, ops, false)
    case 'archive-in': {
      const r = await prism.archiveAdd(entry.zip, entry.items.map((i) => i.src), entry.dest, true)
      if (r === 'encrypted' || r === 'failed') {
        ops.fail('That archive could not be written, so nothing was moved into it.')
        break
      }
      const missed = entry.items.length - r.added.length
      const said = missed
        ? [`${missed} of ${entry.items.length} could not be added to the archive again.`]
        : []
      if (!r.added.length) {
        ops.fail(said[0])
        break
      }
      // Bin only what actually landed - never the whole wish list - and
      // remember the member names keep-both actually used, and what the bin took.
      const items = await binOriginals(prism.trashFile, r.added, ops.release)
      ops.refresh()
      const stayed = items.filter((i) => !i.binned).length
      if (stayed) said.push(originalsStayed(stayed))
      if (said.length) ops.fail(said.join(' '))
      return { ...entry, items }
    }
  }
}
