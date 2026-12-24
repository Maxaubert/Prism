import { mkdir, readdir, rename, stat } from './userFs'
import { dirname, extname, join } from 'path'
import type { OnClash, RenameResult } from '@shared/types'
import type { BinIfEmptyResult } from '@shared/ipcTypes'
import { exists } from './fsUtil'

// Renaming files. Deliberately free of electron imports so it can be unit-tested;
// the one thing it can't do alone is bin a file, which main passes in as `trash`.

// What Windows refuses in a filename: these characters, and control characters.
// eslint-disable-next-line no-control-regex
const INVALID = new RegExp('[<>:"/\\\\|?*\x00-\x1f]')
// Reserved device names, with or without an extension.
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i

/** Why Windows would refuse this name, or null if it's fine. */
export function nameError(name: string): string | null {
  const n = name.trim()
  if (!n) return 'Give the file a name.'
  if (n === '.' || n === '..') return 'That name is reserved.'
  if (INVALID.test(n)) return 'A name cannot contain \\ / : * ? " < > |'
  if (RESERVED.test(n)) return `"${n}" is a name Windows reserves.`
  if (n.endsWith('.')) return 'A name cannot end with a full stop.'
  if (n.length > 255) return 'That name is too long.'
  return null
}

/** Two paths that differ only in capitalisation are the same file on Windows. */
const sameFile = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

/**
 * "photo.jpg" -> "photo (2).jpg", counting up until the folder has no such file.
 * The suffix goes before the extension, the way Explorer does it.
 *
 * Awaited, never synchronous (owner, 2026-10-12, the 3.9 s tabs.json freeze:
 * main never waits on the disk while the user works); the synchronous
 * `uniqueName` went with its last caller. The name is free when looked at, not when used: a
 * caller that makes it should still take EEXIST as "try again".
 *
 * `taken` (lower-cased names) counts as there too: a paste that names all its
 * items before copying any keeps two same-named sources apart (review,
 * 2026-10-28).
 */
export async function uniqueNameAsync(
  dir: string,
  name: string,
  taken?: ReadonlySet<string>
): Promise<string> {
  const free = async (n: string): Promise<boolean> =>
    !taken?.has(n.toLowerCase()) && !(await exists(join(dir, n)))
  if (await free(name)) return name
  const ext = extname(name)
  const stem = ext ? name.slice(0, -ext.length) : name
  for (let i = 2; i < 1000; i += 1) {
    const candidate = `${stem} (${i})${ext}`
    if (await free(candidate)) return candidate
  }
  return `${stem} (${Date.now()})${ext}`
}

/**
 * Rename a file within its folder. With `ask` (the default) a name that's taken
 * comes back as a clash plus the name "keep both" would use, so the caller can
 * put the choice to the user rather than guessing. Overwriting bins the file it
 * replaces rather than destroying it, and a rename that then fails still names
 * that file in `replaced`, so it can be brought back.
 */
export async function renameFile(
  path: string,
  name: string,
  onClash: OnClash,
  trash: (p: string) => Promise<void>
): Promise<RenameResult> {
  const bad = nameError(name)
  if (bad) return { ok: false, reason: 'invalid', message: bad }
  if (!(await exists(path))) return { ok: false, reason: 'missing' }

  const dir = dirname(path)
  const wanted = name.trim()
  let target = join(dir, wanted)
  // A name is a name, never a route: whatever it contains, the file stays in the
  // folder it was in. The character check above should already forbid this.
  if (dirname(target) !== dir) return { ok: false, reason: 'invalid', message: 'A name cannot contain a folder path.' }

  // Changing only the capitalisation of the same file isn't a clash.
  let replaced: string | undefined
  let overwrite = false
  if ((await exists(target)) && !sameFile(target, path)) {
    if (onClash === 'ask')
      return { ok: false, reason: 'clash', suggestion: await uniqueNameAsync(dir, wanted) }
    if (onClash === 'keep-both') target = join(dir, await uniqueNameAsync(dir, wanted))
    else overwrite = true
  }

  try {
    if (overwrite) {
      await trash(target)
      replaced = target
    }
    await rename(path, target)
    return { ok: true, path: target, replaced }
  } catch (e) {
    return { ok: false, reason: 'failed', message: e instanceof Error ? e.message : String(e), replaced }
  }
}

/**
 * NEW FOLDER (#330; owner, 2026-10-07, Ctrl+Shift+N: the explicit yes to the
 * "new folder is a fresh decision" rule). Makes "New folder" in `dir`, or
 * "New folder (2)" and on when that is taken, Explorer's naming. `mkdir` is
 * never recursive, so it cannot make a parent nobody asked for, and a name
 * taken between the look and the make (EEXIST) just tries the next one.
 * Null when `dir` is not a folder or the folder cannot be made.
 */
export async function makeFolder(dir: string, name = 'New folder'): Promise<string | null> {
  if (nameError(name)) return null
  try {
    if (!(await stat(dir)).isDirectory()) return null
  } catch {
    return null
  }
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const target = join(dir, await uniqueNameAsync(dir, name))
    try {
      await mkdir(target)
      return target
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') return null
    }
  }
  return null
}

/**
 * Undoing a new folder (#330): it goes to the Recycle Bin, and ONLY while it
 * is still empty. Something put in it since is the user's, and undo never
 * takes what it did not make ('not-empty' says so). A folder already gone is
 * 'missing', which undo treats as done.
 */
export async function binIfEmpty(
  path: string,
  trash: (p: string) => Promise<void>
): Promise<BinIfEmptyResult> {
  try {
    if (!(await stat(path)).isDirectory()) return 'failed'
  } catch {
    return 'missing'
  }
  try {
    if ((await readdir(path)).length) return 'not-empty'
    await trash(path)
    return 'binned'
  } catch {
    return 'failed'
  }
}
