import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { recentRoots } from '../lib/recentRoots'
import { resetSay, toastStore } from '../lib/say'
import { act, fakeWindow, mountHook } from '../lib/testHook'
import { newTab, type Tab, type TabState } from '../lib/tabs/tabs'
vi.mock('prism-term-core/renderer/lib/diag', () => ({ crumb: vi.fn(), diag: vi.fn(), log: vi.fn() }))
import { useTabOps, type TabOps, type TabOpsDeps } from './useTabOps'

const listing = { files: [], folders: [], unreadable: false }
beforeEach(() => localStorage.clear())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
  resetSay()
})

async function ops(prism: Record<string, unknown>) {
  vi.stubGlobal(
    'window',
    fakeWindow({
      onWinEOpen: () => () => {},
      browseLocations: async () => [{ name: 'Home', path: 'C:\\me', group: 'quick' }],
      browseDirectory: async (_id: string, path: string) => ({ path, listing }),
      ...prism
    })
  )
  let state: TabState = { tabs: [], activeId: null }
  const setAsk = vi.fn()
  const deps = (): TabOpsDeps =>
    ({
      setTabState: (next: TabState | ((s: TabState) => TabState)) => {
        state = typeof next === 'function' ? next(state) : next
      },
      setHasNavigated: () => {},
      tabState: state,
      browsing: { folder: true },
      setup: false,
      fullscreen: false,
      setFs: () => {},
      bufferOwners: { current: new Map() },
      buffers: { current: new Map() },
      tabs: state.tabs,
      syncDirty: () => {},
      activeId: state.activeId,
      setAsk
    }) as unknown as TabOpsDeps
  const h = await mountHook<TabOpsDeps, TabOps>((d) => useTabOps(d), deps())
  return {
    now: h.now,
    tabs: () => state.tabs,
    show: async (tabs: Tab[]) => {
      state = { tabs, activeId: tabs[0]?.id ?? null }
      await h.render(deps())
    },
    settle: () => h.render(deps())
  }
}
const tab = (root: string, id = root): Tab => newTab({ root, files: [], index: -1 }, id)

describe('a new tab on the folder set for new tabs', () => {
  beforeEach(() => {
    localStorage.setItem('prism.newtab.mode', 'folder')
    localStorage.setItem('prism.newtab.folder', '\\\\nas\\films')
  })
  it('lands on Home when that folder does not answer within five seconds', async () => {
    vi.useFakeTimers()
    const h = await ops({
      browseDirectory: (_id: string, path: string) =>
        path.startsWith('\\\\') ? new Promise(() => {}) : Promise.resolve({ path, listing })
    })
    h.now().newTab()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4900)
    })
    expect(h.tabs()).toHaveLength(0)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200)
    })
    expect(h.tabs().map((t) => t.root)).toEqual(['C:\\me'])
    expect(toastStore.get()?.text).toMatch(/^\\\\nas\\films cannot be opened/)
  })
  it('lands on Home when Windows refuses the folder', async () => {
    const h = await ops({
      browseDirectory: async (_id: string, path: string) => ({
        path,
        listing: { ...listing, unreadable: path.startsWith('\\\\') }
      })
    })
    await act(async () => h.now().newTab())
    await vi.waitFor(() => expect(h.tabs().map((t) => t.root)).toEqual(['C:\\me']))
  })
})

describe('the recent folders', () => {
  it('a folder opened again after its tab closed moves to the front', async () => {
    const h = await ops({})
    await h.show([tab('C:\\x')])
    await h.show([tab('C:\\a'), tab('C:\\b')])
    expect(recentRoots()).toEqual(['C:\\b', 'C:\\a', 'C:\\x'])
    await h.show([tab('C:\\a'), tab('C:\\b'), tab('C:\\x', 'again')])
    expect(recentRoots()).toEqual(['C:\\x', 'C:\\b', 'C:\\a'])
  })
  it('a render with the same tabs writes nothing', async () => {
    const h = await ops({})
    await h.show([tab('C:\\a'), tab('C:\\b')])
    await h.show([tab('C:\\a'), tab('C:\\b')])
    expect(recentRoots()).toEqual(['C:\\b', 'C:\\a'])
  })
  it('one dropped as missing is listed again when it opens again', async () => {
    let there = true
    const h = await ops({
      browseDirectory: async (_id: string, path: string) => (there ? { path, listing } : null)
    })
    await h.show([tab('E:\\films')])
    there = false
    await act(async () => h.now().openRecent('E:\\films'))
    expect(recentRoots()).toEqual([])
    there = true
    await act(async () => h.now().openRecent('E:\\films'))
    await h.settle()
    expect(recentRoots()).toEqual(['E:\\films'])
  })
})
