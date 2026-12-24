import { lstat, readFile, readdir, rename, unlink } from './userFs'
import { extname, join } from 'path'
import { exists } from './fsUtil'
import { shellBinAllowed } from './binRoots'
import { PUSH } from '@shared/channels'
import type { RestoreOutcome } from '@shared/ipcTypes'
import { execFile } from './spawnWorker'
import { powershellExe } from './systemBin'
import { endCopies, startCopies } from './copyJobs'
import { PASTE_TICK_MS } from './pasteJob'
import { pctOf } from './pasteCopy'
import { binDirsFor, ownSid, sidOf } from './binRoots'

export { ownSid, sidOf }

/**
 * UNDO'S RESTORE READS THE BIN ITSELF (2026-11-06). Undoing a delete used to
 * start a PowerShell that walked the whole Recycle Bin through the shell
 * (`Shell.Application`, every item of every drive, 1.0 to 2.2 s with ~1,800
 * items) and now and then took 10.4 s: the hotkeys e2e saw the file come back
 * after its 10 s wait (the `restore` op line said `ms: 10391`, `ok: true`).
 *
 * A file Windows bins on a drive lands in `<drive>\$Recycle.Bin\<user SID>\`
 * as two entries: `$R<id><ext>`, the file itself, and `$I<id><ext>`, a few
 * bytes saying where it came from and when. Restoring is moving the `$R` back
 * and dropping its `$I`, which is what Explorer's Restore does. Only the `$I`
 * files with the path's extension and a `$R` beside them are read, so this is
 * a handful of small reads, no process and no shell.
 *
 * Anything it cannot do (a drive with no such folder, the name taken again,
 * a move refused) is left to the caller's shell path, so it never does less
 * than that path did.
 */

/** What an `$I` file says: the path the item was deleted from, and when
 *  (a FILETIME, larger is later) and its size in bytes (a folder's total on Windows 10 and later). Version 1 (Vista, 7) has a fixed 260-char
 *  path at 24; version 2 (8 and later) a char count at 24 and the path at 28. */
export function parseInfo(buf: Buffer): { path: string; deletedAt: bigint; size: bigint } | null {
  if (buf.length < 24) return null
  const version = buf.readBigInt64LE(0)
  const size = buf.readBigInt64LE(8)
  const deletedAt = buf.readBigInt64LE(16)
  let raw: string
  if (version === 1n) {
    if (buf.length < 24 + 520) return null
    raw = buf.toString('utf16le', 24, 24 + 520)
  } else if (version === 2n) {
    if (buf.length < 28) return null
    const chars = buf.readInt32LE(24)
    if (chars <= 0 || buf.length < 28 + chars * 2) return null
    raw = buf.toString('utf16le', 28, 28 + chars * 2)
  } else return null
  const end = raw.indexOf('\0')
  const path = end < 0 ? raw : raw.slice(0, end)
  return path ? { path, deletedAt, size } : null
}

/** THIS USER'S bin on the path's drive, never another user's: a folder
 *  another account could read (a FAT drive, loose ACLs) must not hand its
 *  file back in place of ours. */
function binsOf(path: string): Promise<string[]> {
  return binDirsFor(path)
}

/** What the bin holds for a set of paths, read once (below). */
export interface BinIndex {
  find(path: string): { dir: string; id: string; deletedAt: bigint } | null
}

/**
 * ONE READ OF THE BIN FOR A WHOLE RESTORE (the loading bar, owner 2026-11-09:
 * "restore with ctrl z"). `restoreFromBin` reads the bin's folder and every
 * record with the path's extension for EACH path: a 500-file undo in a bin of
 * thousands of .txt was tens of thousands of reads, MEASURED past 120 s in the
 * e2e. This reads each record once and answers every path from it.
 */
export async function binIndex(paths: readonly string[], bins?: string[]): Promise<BinIndex> {
  const wanted = new Set(paths.map((p) => p.toLowerCase()))
  const best = new Map<string, { dir: string; id: string; deletedAt: bigint }>()
  const dirs = new Set(bins ?? (await Promise.all(paths.map(binsOf))).flat())
  for (const dir of dirs) {
    const names = await readdir(dir).catch(() => [] as string[])
    const there = new Set(names.map((n) => n.toLowerCase()))
    const records = names.filter(
      (n) => n.startsWith('$I') && there.has(`$r${n.slice(2)}`.toLowerCase())
    )
    // A handful at a time: a worker's read is cheap and the bin can be thousands.
    for (let i = 0; i < records.length; i += 32) {
      await Promise.all(
        records.slice(i, i + 32).map(async (n) => {
          const info = parseInfo(await readFile(join(dir, n)).catch(() => Buffer.alloc(0)))
          if (!info) return
          const key = info.path.toLowerCase()
          if (!wanted.has(key)) return
          const had = best.get(key)
          if (!had || info.deletedAt > had.deletedAt) best.set(key, { dir, id: n.slice(2), deletedAt: info.deletedAt })
        })
      )
    }
  }
  return { find: (path) => best.get(path.toLowerCase()) ?? null }
}

/** Put one path back through an index (`binIndex`): the same steps as
 *  `restoreFromBin`, its record already found. */
export async function restoreIndexed(path: string, index: BinIndex): Promise<boolean> {
  if (await exists(path)) return false
  const best = index.find(path)
  if (!best) return false
  return moveBack(path, best)
}

/**
 * Put `path` back from the Recycle Bin: the latest copy binned from exactly
 * there. True when it is back; false when the bin had none this could move
 * (the caller then asks the shell). `bins` is the tests' own folders.
 */
export async function restoreFromBin(path: string, bins?: string[]): Promise<boolean> {
  if (await exists(path)) return false
  const ext = extname(path).toLowerCase()
  const want = path.toLowerCase()
  let best: { dir: string; id: string; deletedAt: bigint } | null = null
  for (const dir of bins ?? (await binsOf(path))) {
    const names = await readdir(dir).catch(() => [] as string[])
    const there = new Set(names.map((n) => n.toLowerCase()))
    for (const n of names) {
      if (!n.startsWith('$I') || extname(n).toLowerCase() !== ext) continue
      const id = n.slice(2)
      if (!there.has(`$r${id}`.toLowerCase())) continue
      const info = parseInfo(await readFile(join(dir, n)).catch(() => Buffer.alloc(0)))
      if (!info || info.path.toLowerCase() !== want) continue
      if (!best || info.deletedAt > best.deletedAt) best = { dir, id, deletedAt: info.deletedAt }
    }
  }
  if (!best) return false
  return moveBack(path, best)
}

/** The move itself, and its record (the path and its `$R`/`$I` pair, found). */
async function moveBack(path: string, best: { dir: string; id: string }): Promise<boolean> {
  const item = join(best.dir, `$R${best.id}`)
  // A link (or junction) in the bin is not a binned file: leave it alone.
  if ((await lstat(item).catch(() => null))?.isSymbolicLink() !== false) return false
  try {
    await rename(item, path)
  } catch {
    return false
  }
  // Its record goes too, or Explorer's bin would list a ghost.
  await unlink(join(best.dir, `$I${best.id}`)).catch(() => {})
  return true
}

/**
 * SWAP a path with what the bin holds from it: the file there goes to the bin,
 * the latest one binned from there before comes back. This is undo and redo of
 * a Restore that REPLACED a file. Both files were binned from the same path, so
 * "restore this path" would bring back the one just sent away; the record is
 * therefore found BEFORE anything moves. Nothing found: nothing is touched.
 */
export async function swapFromBin(
  path: string,
  trash: (path: string) => Promise<void>,
  bins?: string[]
): Promise<boolean> {
  const found = (await binIndex([path], bins)).find(path)
  if (!found) return false
  try {
    await trash(path)
  } catch {
    return false
  }
  if (await moveBack(path, found)) return true
  // The other one would not come: this one goes back where it was.
  await restoreIndexed(path, await binIndex([path], bins))
  return false
}

/** The shell restore's script. It holds NO path: the paths arrive as JSON on
 *  stdin (`restoreInput`), so no character of a file name is ever PowerShell
 *  source (audit #1; the curly quotes U+2018 to U+201B end a string there). */
export const restoreScript = [
  '$ErrorActionPreference = "SilentlyContinue"',
  '[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)',
  '$request = [Console]::In.ReadToEnd() | ConvertFrom-Json',
  '$missing = $false',
  '$sh = New-Object -ComObject Shell.Application',
  '$bin = $sh.Namespace(0xA)',
  'foreach ($p in @($request.paths)) {',
  '  $dir = Split-Path $p -Parent; $name = Split-Path $p -Leaf',
  '  $item = @($bin.Items() | Where-Object {',
  '    $_.Name -eq $name -and $_.ExtendedProperty("System.Recycle.DeletedFrom") -eq $dir',
  '  })[-1]',
  '  if ($item) { $sh.Namespace($dir).MoveHere($item) } else { $missing = $true }',
  '}',
  // Nothing came back: say so, or undo would claim a restore that never
  // happened (an emptied Recycle Bin is the common case).
  'if ($missing) { exit 1 }'
].join('; ')

/** The paths as the script reads them. */
export function restoreInput(paths: string[]): string {
  return JSON.stringify({ paths })
}

/**
 * Undo's half of a delete, the part only the shell can do: ask Windows to move
 * the items back out of its Recycle Bin (`Shell.Application`). MoveHere rather
 * than InvokeVerb, because the Restore verb's NAME is localised and the
 * namespace move is not. True when every path came back.
 */
export function shellRestore(paths: string[]): Promise<boolean> {
  return new Promise<boolean>((done) => {
    execFile(
      powershellExe(),
      ['-NoProfile', '-NonInteractive', '-Command', restoreScript],
      { windowsHide: true, timeout: 20000, encoding: 'utf8', input: restoreInput(paths) },
      (err) => done(!err)
    )
  })
}
/** What the restore job needs from the IPC layer (#538 item 15). */
export interface RestoreDeps {
  send: (channel: typeof PUSH.pasteProgress, payload: unknown) => void
  written: (...paths: string[]) => Promise<unknown>
}

/**
 * Undo's half of a delete: the bin's own folder first (binRestore.ts, a few
 * small reads), and only what that could not move from the shell. Best effort:
 * an item the user has since emptied simply is not there any more. With a job
 * id (the loading bar, owner 2026-11-09) it says how far it has got, stops
 * between paths on Cancel, and answers what came back.
 */
export async function runRestore(
  deps: RestoreDeps,
  all: string[],
  job: string
): Promise<boolean | RestoreOutcome> {
  const stop = job ? startCopies(job) : null
  const paths: string[] = []
  const direct: string[] = []
  let cancelled = false
  let lastSent = 0
  const index = await binIndex(all)
  for (const [i, p] of all.entries()) {
    if (stop?.signal.aborted) {
      cancelled = true
      break
    }
    if (await restoreIndexed(p, index).catch(() => false)) direct.push(p)
    else paths.push(p)
    if (job && Date.now() - lastSent > PASTE_TICK_MS) {
      lastSent = Date.now()
      deps.send(PUSH.pasteProgress, {
        jobId: job,
        pct: pctOf(i + 1, all.length),
        count: { done: i + 1, total: all.length }
      })
    }
  }
  if (job) endCopies(job)
  if (cancelled) {
    await deps.written(...all)
    return { ok: false, restored: direct, left: all.filter((p) => !direct.includes(p)), cancelled: true }
  }
  if (!paths.length) {
    await deps.written(...all)
    return job ? { ok: true, restored: all, left: [], cancelled: false } : true
  }
  // Under the e2e seam the shell is not asked: its walk would read the owner's
  // REAL bin. What the fake bin does not hold is simply not there.
  if (!shellBinAllowed()) {
    await deps.written(...all)
    return job ? { ok: false, restored: direct, left: paths, cancelled: false } : false
  }
  const asked = shellRestore(paths).finally(() => deps.written(...all))
  if (!job) return asked
  const back = await asked
  return { ok: back, restored: back ? all : direct, left: back ? [] : paths, cancelled: false }
}