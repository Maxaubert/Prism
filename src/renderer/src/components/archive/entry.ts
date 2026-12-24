// A member row of the archive panel, and the columns its header and rows
// share (out of ArchiveView.tsx, structure cleanup 2026-10-12).

import type { Listing } from './useArchiveListing'

export type Entry = {
  path: string
  name: string
  dir: boolean
  size: number
  /** What the member occupies inside the container; folders have none. */
  packed?: number
  /** The entry's own modified time, epoch ms, as the container recorded it. */
  mtime?: number
  encrypted?: boolean
}

// The columns, Explorer-shaped. The widths live in one place because the
// header row and every member row have to agree to the pixel, and the narrow
// ones step out of the way on a small window rather than crushing the name:
// the name is the column you cannot do without.
export const COL_TYPE = 'hidden w-[140px] shrink-0 truncate md:block'
export const COL_SIZE = 'w-[86px] shrink-0 text-right tabular-nums'
export const COL_PACKED = 'hidden w-[128px] shrink-0 text-right tabular-nums xl:block'
export const COL_WHEN = 'hidden w-[150px] shrink-0 text-right tabular-nums lg:block'

/** How many entries each folder holds, all the way down, in ONE pass: asked per
 *  folder row it read the whole listing each time, seconds in a big archive. */
export function countsUnder(entries: Listing): Map<string, number> {
  const counts = new Map<string, number>()
  for (const { path } of rowsOf(entries))
    for (let i = path.indexOf('/'); i >= 0; i = path.indexOf('/', i + 1)) {
      const folder = path.slice(0, i)
      counts.set(folder, (counts.get(folder) ?? 0) + 1)
    }
  return counts
}

/** The members a listing holds: none while it loads, failed or is locked. */
export function rowsOf(entries: Listing): Entry[] {
  return !entries || entries === 'error' || entries === 'locked' ? [] : entries
}
