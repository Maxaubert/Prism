import {
  useCallback,
  useEffect,
  useRef,
  type Dispatch,
  type RefObject,
  type SetStateAction
} from 'react'
import { newTabMode, newTabFolder } from '../lib/prefs/newTabPrefs'
import { nextTabId } from '../lib/sessionIds'
import { visitedDirectories } from '../lib/visitedDirectories'
import type { OpenPayload } from '@shared/types'
import {
  addExplorerTab,
  closeTab,
  type Tab,
  reorderTabs,
  type TabState
} from '../lib/tabs/tabs'
import { FOLDER_LIMIT_MS, useWinEOpen } from './useWinEOpen'
import { inTime } from '../lib/inTime'
import { sayFolderFailed } from '../lib/openFailed'
import { readableDirectory } from '../lib/readableDirectory'
import type { useFolderBrowsing } from './useFolderBrowsing'
import { forgetTabVolume } from '../lib/tabs/tabVolume'
import { baseName } from '@shared/path'
import { rememberRoot, forgetRoot } from '@renderer/lib/recentRoots'
import type { Ask } from '../dialogs/asks'

// THE TABS (out of App.tsx, structure cleanup 2026-10-12, unchanged): a new
// tab, closing one (asking first when it strands unsaved text), opening a
// picked folder, the recent folders, and picking and reordering. App holds the tab state.

export interface TabOpsDeps {
  setTabState: Dispatch<SetStateAction<TabState>>
  setHasNavigated: Dispatch<SetStateAction<boolean>>
  tabState: TabState
  browsing: ReturnType<typeof useFolderBrowsing>
  setup: boolean
  fullscreen: boolean
  setFs: (on: boolean) => void
  bufferOwners: RefObject<Map<string, Set<string>>>
  buffers: RefObject<Map<string, { path: string; text: string }>>
  tabs: Tab[]
  syncDirty: () => void
  activeId: string | null
  setAsk: Dispatch<SetStateAction<Ask | null>>
}

export interface TabOps {
  newTab: () => void
  closeActiveTab: () => void
  reorderTab: (id: string, toIndex: number) => void
  openRecent: (path: string) => void
  pickTab: (id: string) => void
  closeOneTab: (id: string) => void
  discardTabBuffers: (id: string) => void
  /** Is this file's unsaved text this tab's? */
  tabHolds: (id: string, path: string) => boolean
  forceCloseTab: (id: string) => void
  openFolderTab: () => void
}

export function useTabOps({
  setTabState,
  setHasNavigated,
  tabState,
  browsing,
  setup,
  fullscreen,
  setFs,
  bufferOwners,
  buffers,
  tabs,
  syncDirty,
  activeId,
  setAsk
}: TabOpsDeps): TabOps {
  /**
   * A new tab, immediately. No dialog: the + and Ctrl+T are meant to be instant,
   * so a tab arrives rooted at the user's own folder and you browse from there.
   *
   * It spawns unconditionally, unlike an arriving file: pressing + and watching
   * nothing happen because that root was already open would be worse than two
   * tabs on one folder.
   */
  const newTab = useCallback(() => {
    void (async () => {
      const mode = newTabMode()
      const home = (await window.prism.browseLocations()).find(
        (place) => place.name === 'Home'
      )?.path
      const path =
        mode === 'ask' ? await window.prism.pickFolder() : mode === 'folder' ? newTabFolder() : home
      if (!path) return
      const id = nextTabId()
      // Bounded as Win+E's read of the same setting is: a share that is asleep
      // would leave the + doing nothing until Windows gives up on it.
      const asked = readableDirectory(await inTime(window.prism.browseDirectory(id, path), FOLDER_LIMIT_MS))
      // Home instead of the folder that was asked for: say why.
      if (!asked) sayFolderFailed(path)
      const directory = asked ?? (home ? await window.prism.browseDirectory(id, home) : null)
      if (!directory) return
      visitedDirectories.remember(directory)
      const p: OpenPayload = { root: directory.path, files: directory.listing.files, index: -1 }
      setTabState((s) => addExplorerTab(s.tabs, p, id))
      setHasNavigated(false)
    })()
  }, [setHasNavigated, setTabState])

  useWinEOpen(tabState, setTabState, browsing.folder && !setup && !fullscreen, nextTabId, () => {
    if (fullscreen) setFs(false)
  })

  /** Close one tab, any tab. Closing the LAST one closes the window, as File
   *  Explorer does (owner, 2026-10-28: "if you close the last it closes prism
   *  just like file explorer"); the strip is kept, so the next launch restores
   *  that tab. Unsaved text was asked about before this runs. */
  const forceCloseTab = useCallback(
    (id: string) => {
      if (tabs.length === 1 && tabs[0].id === id) {
        window.prism.close()
        return
      }
      setTabState((s) => {
        // The level the tab was playing at goes with it: the id never comes back.
        forgetTabVolume(id)
        window.prism.browseRelease(id)
        bufferOwners.current.delete(id)
        return closeTab(s.tabs, id, s.activeId)
      })
    },
    [bufferOwners, setTabState, tabs]
  )
  const bufferBelongsTo = useCallback(
    (tab: Tab, path: string): boolean => {
      const key = path.toLowerCase()
      return (
        !!bufferOwners.current.get(tab.id)?.has(key) ||
        tab.files[tab.index]?.path.toLowerCase() === key
      )
    },
    [bufferOwners]
  )
  const tabHolds = useCallback(
    (id: string, path: string): boolean => {
      const tab = tabs.find((t) => t.id === id)
      return !!tab && bufferBelongsTo(tab, path)
    },
    [tabs, bufferBelongsTo]
  )
  /** Throw away the unsaved text a tab holds (its answer was Discard). */
  const discardTabBuffers = useCallback(
    (id: string): void => {
      const tab = tabs.find((t) => t.id === id)
      if (!tab) return
      for (const key of [...buffers.current.keys()]) {
        if (bufferBelongsTo(tab, key)) buffers.current.delete(key)
      }
      syncDirty()
    },
    [tabs, bufferBelongsTo, syncDirty, buffers]
  )
  /**
   * Open a folder the user picks in a tab of its own (the empty window's
   * button). Tabs no longer re-root: a folder is a place to walk to, and the
   * Explorer does that.
   */
  const openFolderTab = useCallback(() => {
    void window.prism.pickFolder().then((path) => {
      if (!path) return
      const id = nextTabId()
      void window.prism.browseDirectory(id, path).then((directory) => {
        if (!directory) return sayFolderFailed(path)
        visitedDirectories.remember(directory)
        setTabState((s) =>
          addExplorerTab(s.tabs, { root: directory.path, files: directory.listing.files, index: -1 }, id)
        )
        setHasNavigated(false)
      })
    })
  }, [setHasNavigated, setTabState])
  /** Close a tab, asking first when that would strand unsaved text. */
  const closeOneTab = useCallback(
    (id: string) => {
      const tab = tabs.find((t) => t.id === id)
      if (!tab) return
      if (tab.kind === 'settings') {
        forceCloseTab(id)
        return
      }
      // Unsaved text asks first; anything else closes at once.
      const names = [...buffers.current.values()]
        .filter((b) => bufferBelongsTo(tab, b.path))
        .map((b) => baseName(b.path))
      if (names.length) setAsk({ kind: 'close-tab', id, names })
      else forceCloseTab(id)
    },
    [bufferBelongsTo, forceCloseTab, tabs, buffers, setAsk]
  )
  const closeActiveTab = useCallback(() => {
    if (activeId) closeOneTab(activeId)
  }, [activeId, closeOneTab])
  /* The folders Prism has been opened in (2026-08-23): the strip's + offers
     the last few on a right-click. Every root a tab holds is remembered as it
     appears, so the list is what actually happened rather than a curated
     thing to maintain. */
  // Writing only: the menu reads the list when it opens, so there is no
  // second copy of it to keep in step.
  // By TAB, not by folder: a folder opened again is a new tab, and moves to the
  // front (or comes back, after it was dropped as missing).
  const seenTabs = useRef<ReadonlySet<string>>(new Set())
  useEffect(() => {
    for (const t of tabs) {
      if (t.kind !== 'settings' && t.root && !seenTabs.current.has(t.id)) rememberRoot(t.root)
    }
    seenTabs.current = new Set(tabs.map((t) => t.id))
  }, [tabs])
  /** A folder from that menu: a tab rooted there, exactly like the + makes.
   *  One that has since been moved or deleted drops out of the list. */
  const openRecent = useCallback(
    (path: string) => {
      const id = nextTabId()
      void window.prism.browseDirectory(id, path).then((directory) => {
        if (!directory) {
          forgetRoot(path)
          setAsk({ kind: 'failed', message: 'That folder is not there any more.', op: 'open-folder' })
          return
        }
        visitedDirectories.remember(directory)
        setTabState((s) =>
          addExplorerTab(
            s.tabs,
            {
              root: directory.path,
              files: directory.listing.files,
              index: -1
            },
            id
          )
        )
        setHasNavigated(false)
      })
    },
    [setAsk, setHasNavigated, setTabState]
  )

  const pickTab = useCallback(
    (id: string) => {
      setTabState((s) => ({ ...s, activeId: id }))
    },
    [setTabState]
  )
  /** The strip's own drag: a tab lands in front of `toIndex` (#70). */
  const reorderTab = useCallback(
    (id: string, toIndex: number) =>
      // Focus is the strip's business: it puts back whatever the drag
      // interrupted - a tree row, the search box.
      setTabState((s) => ({ ...s, tabs: reorderTabs(s.tabs, id, toIndex) })),
    [setTabState]
  )
  return {
    newTab,
    closeActiveTab,
    reorderTab,
    openRecent,
    pickTab,
    closeOneTab,
    discardTabBuffers,
    tabHolds,
    forceCloseTab,
    openFolderTab
  }
}
