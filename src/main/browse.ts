import { stat } from './userFs'
import { basename, dirname, isAbsolute, resolve } from 'path'
import { containerCandidates } from '@shared/archivePlace'
import { container } from './archiveBrowse'
import type { BrowseDirectory, BrowseShortcut } from '@shared/browse'
import { listDir, listNames } from './dirList'
import {
  desktopClosed,
  desktopRevision,
  grantDesktopDirectory,
  ownsDesktopDirectory
} from './desktopAccess'
import { closeBrowseWatch, setBrowseWatch } from './browseWatch'
import type { DirChange } from '@shared/types'
import { isBinPlace } from '@shared/binPlace'
import { binDirs } from './binRoots'
import { closeBinWatch, setBinWatch } from './binWatch'

/** Each tab's newest watch ask: an older one still waiting on its archive
 *  check must not land over it. */
const watchTurns = new Map<string, number>()

/**
 * Watch the folder a tab shows. The archive check is an awaited stat
 * (owner, 2026-10-12: main never waits on the disk), taken only for a path
 * with an archive's name in it, and a newer ask for the same tab wins
 * whatever order the stats finish in: the older one sets nothing up.
 */
export async function browseWatch(
  tabId: string,
  path: string | null,
  emit: (change: DirChange) => void
): Promise<boolean> {
  if (typeof tabId !== 'string' || !tabId) return false
  const turn = (watchTurns.get(tabId) ?? 0) + 1
  watchTurns.set(tabId, turn)
  if (path === null) {
    closeBrowseWatch(tabId)
    closeBinWatch(tabId)
    return true
  }
  // The Recycle Bin (D9): its own watch on the bin folders, ahead of the
  // ownership check (the sentinel is no folder and nothing is granted for it).
  // Not for a closed tab, as no other watch is.
  if (isBinPlace(path)) {
    if (desktopClosed(tabId)) return false
    closeBrowseWatch(tabId)
    const dirs = await binDirs()
    if (watchTurns.get(tabId) !== turn) return true
    return setBinWatch(tabId, dirs, emit)
  }
  if (typeof path !== 'string' || !isAbsolute(path)) return false
  closeBinWatch(tabId)
  // Inside an archive (#300): the folder holding the zip is watched, and only
  // a change to the zip itself reports the place on screen.
  const outer = containerCandidates(path).length ? await container(path) : null
  if (watchTurns.get(tabId) !== turn) return true // a newer ask for this tab decides
  if (outer) {
    if (!ownsDesktopDirectory(tabId, dirname(outer))) return false
    return setBrowseWatch(tabId, dirname(outer), emit, { only: basename(outer), report: path })
  }
  if (!ownsDesktopDirectory(tabId, path)) return false
  return setBrowseWatch(tabId, path, emit)
}

/** A read for the Explorer, with the folder's own modified time beside it so
 *  the listing cache can tell a changed folder from an unchanged one. */
export type BrowseRead = BrowseDirectory & { folderMtimeMs: number }

/**
 * `phase` 'names' is the Explorer's names-first read (#271): rows without size
 * or date, which `statDetails` fills afterwards. 'full' stats every file first,
 * as every read did before, for the callers that need sizes in the answer.
 */
export async function browseDirectory(
  tabId: string,
  path: string,
  phase: 'full' | 'names' = 'full'
): Promise<BrowseRead | null> {
  if (
    typeof tabId !== 'string' ||
    !tabId ||
    desktopClosed(tabId) ||
    typeof path !== 'string' ||
    !isAbsolute(path)
  )
    return null
  const dir = resolve(path)
  const revision = desktopRevision(tabId)
  try {
    const info = await stat(dir)
    if (!info.isDirectory()) return null
    const listing = phase === 'names' ? await listNames(dir) : await listDir(dir, true)
    if (desktopRevision(tabId) !== revision) return null
    if (!listing.unreadable) grantDesktopDirectory(tabId, dir)
    return { path: dir, listing, folderMtimeMs: info.mtimeMs }
  } catch {
    return null
  }
}

type CommonPath = 'home' | 'desktop' | 'downloads' | 'documents' | 'pictures' | 'music' | 'videos'

/** How long one place may take to answer before it is left out. */
const PLACE_STAT_MS = 1500

/** A stat that gives up: a hung mapped or network drive never answers in time. */
function within<T>(work: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((done) => {
    const timer = setTimeout(() => done(null), ms)
    work.then(
      (value) => {
        clearTimeout(timer)
        done(value)
      },
      () => {
        clearTimeout(timer)
        done(null)
      }
    )
  })
}

interface PlaceInfo {
  isDirectory(): boolean
}

/** The looks still out, one per place. Places asks again on focus and after
 *  every file operation, and a stat that hangs holds one of the few threads
 *  every file call in main shares: a drive that does not answer holds one,
 *  however often it is asked for. */
const looking = new Map<string, Promise<PlaceInfo>>()
export function lookOnce(path: string, look: (p: string) => Promise<PlaceInfo> = (p) => stat(p)): Promise<PlaceInfo> {
  const out = looking.get(path)
  if (out) return out
  const run = look(path).finally(() => looking.delete(path))
  looking.set(path, run)
  return run
}

/**
 * The Places list. Each place is probed with its own time limit, and Home is
 * given without one (2026-10-16): all 26 drive letters were stat'ed with no
 * limit, so one hung mapped or network drive held Places, and New Tab (which
 * asks only to find Home), for as long as the SMB timeout.
 */
export async function browseLocations(
  getPath: (key: CommonPath) => string,
  probe: (path: string) => Promise<PlaceInfo> = (p) => lookOnce(p),
  ms = PLACE_STAT_MS
): Promise<BrowseShortcut[]> {
  const common: Array<[CommonPath, string]> = [
    ['home', 'Home'],
    ['desktop', 'Desktop'],
    ['downloads', 'Downloads'],
    ['documents', 'Documents'],
    ['pictures', 'Pictures'],
    ['music', 'Music'],
    ['videos', 'Videos']
  ]
  const shortcuts: BrowseShortcut[] = common.map(([key, name]) => ({
    name,
    path: getPath(key),
    group: 'quick',
    // Which Known Folder it is (#285): the page finds Downloads by this,
    // never by a folder's name.
    known: key
  }))
  // Check drive roots without spawning a shell or scanning their contents.
  // A missing/removable drive simply has no shortcut until it is available.
  if (process.platform === 'win32') {
    for (let code = 65; code <= 90; code++) {
      const letter = String.fromCharCode(code)
      shortcuts.push({ name: `${letter}:`, path: `${letter}:\\`, group: 'drive' })
    }
  }
  const found = await Promise.all(
    shortcuts.map(async (entry) => {
      // The user's own folder exists; it is what New Tab waits for.
      if (entry.known === 'home') return entry
      const info = await within(probe(entry.path), ms)
      return info?.isDirectory() ? entry : null
    })
  )
  return found.filter((entry): entry is BrowseShortcut => entry !== null)
}
