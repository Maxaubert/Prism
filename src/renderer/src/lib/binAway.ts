/**
 * TAKING FILES AWAY, the parts every verb shares: ask more than once, because a
 * player or another program may hold the file for a moment, and know what stayed.
 */

const TRIES = 4
const PAUSE_MS = 300
/** How long a viewer that let go of a file takes to close its stream. */
export const LET_GO_MS = 350

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** True once `remove` took the path; false after the last try, or on a stop. */
export async function removeWithRetry(
  remove: (path: string) => Promise<boolean>,
  path: string,
  stopped: () => boolean = () => false
): Promise<boolean> {
  for (let i = 0; i < TRIES; i += 1) {
    if (i) await wait(PAUSE_MS)
    if (stopped()) return false
    if (await remove(path).catch(() => false)) return true
  }
  return false
}

/** Every tab showing one of these files steps off it. `held`: one did.
 *  `putBack` shows the files that stayed again, where they were. */
export type ReleaseFiles = (paths: string[]) => {
  held: boolean
  putBack: (stayed: readonly string[]) => void
}

/** One file moved into a zip: where it was, its name inside, and whether the
 *  original went to the bin. */
export interface MovedIn {
  src: string
  entry: string
  binned: boolean
}

/** The second half of a move into a zip: the originals go to the bin. */
export async function binOriginals(
  trash: (path: string) => Promise<boolean>,
  added: ReadonlyArray<{ src: string; entry: string }>,
  release?: ReleaseFiles
): Promise<MovedIn[]> {
  const held = release?.(added.map((a) => a.src))
  if (held?.held) await wait(LET_GO_MS)
  const items: MovedIn[] = []
  for (const { src, entry } of added)
    items.push({ src, entry, binned: await removeWithRetry(trash, src) })
  held?.putBack(items.filter((i) => !i.binned).map((i) => i.src))
  return items
}

/** What is said when `n` originals would not go. */
export const originalsStayed = (n: number): string =>
  n === 1
    ? 'Added to the archive, but the original could not be moved to the Recycle Bin. It is still in its folder.'
    : `Added to the archive, but ${n} originals could not be moved to the Recycle Bin. They are still in their folders.`
