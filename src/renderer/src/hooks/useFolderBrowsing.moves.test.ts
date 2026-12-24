import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowseDirectory } from '@shared/browse'
import type { DirListing, ViewerFile } from '@shared/types'
import { browseLocation, newBrowse } from '../lib/browse'
import { resetSay, toastStore } from '../lib/say'
import { act, fakeWindow, mountHook } from '../lib/testHook'
import { newTab, type TabState } from '../lib/tabs/tabs'
import { visitedDirectories } from '../lib/visitedDirectories'
import { useFolderBrowsing } from './useFolderBrowsing'

vi.mock('prism-term-core/renderer/lib/diag', () => ({ crumb: vi.fn(), diag: vi.fn(), log: vi.fn() }))

const row = (dir: string, name: string): ViewerFile => ({
  path: `${dir}\\${name}`,
  name,
  ext: '.txt',
  kind: 'text',
  size: 1,
  mtimeMs: 1
})
const listingOf = (dir: string, n: number): DirListing =>
  ({ folders: [], files: Array.from({ length: n }, (_, i) => row(dir, `${i}.txt`)), unreadable: false }) as unknown as DirListing

beforeEach(() => {
  resetSay()
  visitedDirectories.clear()
  ;(document as unknown as { querySelectorAll: () => never[] }).querySelectorAll = () => []
})
afterEach(() => {
  vi.unstubAllGlobals()
  resetSay()
})

async function browsing(over: Record<string, unknown> = {}, surface: 'folder' | 'viewer' = 'folder') {
  const browseDirectory = vi.fn(
    async (_tab: string, path: string): Promise<BrowseDirectory | null> =>
      path === 'C:\\good' || path === 'C:\\other' ? ({ path, listing: listingOf(path, 8) } as BrowseDirectory) : null
  )
  vi.stubGlobal(
    'window',
    fakeWindow({
      browseLocations: async () => [],
      weekStart: async () => 1,
      onBrowseDetails: () => () => {},
      onDirChanged: () => () => {},
      browseWatch: async () => true,
      browseCached: () => null,
      browseSearch: () => new Promise(() => {}),
      onBrowseSearchProgress: () => () => {},
      cancelBrowseSearch: () => {},
      browseSearchCancel: () => {},
      openWithin: async () => null,
      mediaUrl: (p: string) => p,
      browseDirectory,
      ...over
    })
  )
  let state: TabState = {
    tabs: [newTab({ root: 'C:\\good', files: [], index: -1, browse: newBrowse('C:\\good', surface) }, 't')],
    activeId: 't'
  }
  const set = (next: TabState | ((s: TabState) => TabState)): void => {
    state = typeof next === 'function' ? next(state) : next
  }
  const h = await mountHook(({ s }: { s: TabState }) => useFolderBrowsing(s.tabs[0], set, 0), { s: state })
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) await h.render({ s: state })
  }
  await settle()
  return { h, settle, browseDirectory, path: () => browseLocation(state.tabs[0].browse).path }
}

describe('a place that does not open', () => {
  it('leaves the list and the address alone, names the path, and says it did not move', async () => {
    const b = await browsing()
    expect(b.h.now().listing?.files).toHaveLength(8)
    let moved: unknown
    await act(async () => {
      moved = await b.h.now().navigate('C:\\godo', undefined, true)
    })
    await b.settle()
    expect(moved).toBe(false)
    expect(b.path()).toBe('C:\\good')
    expect(b.h.now().listing?.files).toHaveLength(8)
    expect(b.h.now().error).toBeUndefined()
    expect(b.h.now().pending).toBe('none')
    expect(toastStore.get()?.text).toBe('C:\\godo cannot be opened. Check the path or choose another location.')
  })
  it('a file that has gone leaves the list alone too', async () => {
    const b = await browsing()
    await act(async () => void (await b.h.now().openFile(row('C:\\good', '3.txt'))))
    await b.settle()
    expect(b.h.now().error).toBeUndefined()
    expect(b.h.now().listing?.files).toHaveLength(8)
    expect(toastStore.get()?.text).toMatch(/^C:\\good\\3\.txt cannot be opened/)
  })
  it('over an open file it stays a line under the address, with the path', async () => {
    const b = await browsing({}, 'viewer')
    await act(async () => void (await b.h.now().navigate('C:\\godo', undefined, true)))
    await b.settle()
    expect(b.h.now().error).toMatch(/^C:\\godo cannot be opened/)
    expect(toastStore.get()).toBeNull()
  })
  it('a folder that opens still moves the tab', async () => {
    const b = await browsing()
    let moved: unknown
    await act(async () => {
      moved = await b.h.now().navigate('C:\\other')
    })
    await b.settle()
    expect(moved).not.toBe(false)
    expect(b.path()).toBe('C:\\other')
  })
})

describe('Back from a search to its own folder', () => {
  const searchThenBack = async (b: Awaited<ReturnType<typeof browsing>>): Promise<void> => {
    await act(async () => b.h.now().searchFor('x'))
    await b.settle()
    // What a big folder, or one pushed out by others, looks like.
    visitedDirectories.clear()
    await act(async () => b.h.now().travel(-1))
    await b.settle()
  }
  it('keeps every row when only the cut listing on disk is left', async () => {
    const b = await browsing({ browseCached: (path: string) => ({ path, listing: listingOf(path, 2) }) })
    expect(b.h.now().listing?.files).toHaveLength(8)
    await searchThenBack(b)
    expect(b.h.now().listing?.files).toHaveLength(8)
  })
  it('a second Back before the folder has answered still ends the wait', async () => {
    let answer: (() => void) | undefined
    let slow = false
    const b = await browsing({
      browseDirectory: (_tab: string, path: string) => {
        const done = { path, listing: listingOf(path, path === 'C:\\good' ? 8 : 3) } as BrowseDirectory
        return slow ? new Promise((r) => (answer = () => r(done))) : Promise.resolve(done)
      }
    })
    await act(async () => b.h.now().searchFor('x'))
    await b.settle()
    await act(async () => void (await b.h.now().navigate('C:\\other')))
    await b.settle()
    expect(b.path()).toBe('C:\\other')
    visitedDirectories.clear()
    slow = true
    await act(async () => b.h.now().travel(-1))
    await b.settle()
    await act(async () => b.h.now().travel(-1))
    await b.settle()
    await act(async () => answer!())
    await b.settle()
    expect(b.h.now().listing?.files).toHaveLength(8)
    expect(b.h.now().pendingPath).toBeNull()
    expect(b.h.now().pending).toBe('none')
  })
  it('does not wait for a read nobody starts', async () => {
    const b = await browsing()
    await searchThenBack(b)
    expect(b.h.now().pending).toBe('none')
    expect(b.h.now().pendingPath).toBeNull()
  })
})
