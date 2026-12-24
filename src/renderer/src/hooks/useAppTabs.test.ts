import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, fakeWindow, mountHook } from '../lib/testHook'
import { newTab, type Tab } from '../lib/tabs/tabs'
import { useAppTabs } from './useAppTabs'

vi.mock('prism-term-core/renderer/lib/diag', () => ({ crumb: vi.fn() }))

afterEach(() => vi.unstubAllGlobals())

const tab = (id: string): Tab => newTab({ root: `C:\\${id}`, files: [], index: -1 }, id)

describe('the tab main is told is in front', () => {
  it('stays the folder tab last used while Settings is in front', async () => {
    const tabsChanged = vi.fn()
    vi.stubGlobal('window', fakeWindow({ tabsChanged }))
    const h = await mountHook(() => useAppTabs(), null)
    await act(async () => h.now().setTabState({ tabs: [tab('a'), tab('b'), tab('c')], activeId: 'c' }))
    expect(tabsChanged.mock.lastCall?.[1]).toBe(2)
    await act(async () => h.now().toggleSettings())
    expect(h.now().settingsOpen).toBe(true)
    expect(tabsChanged.mock.lastCall?.[0]).toHaveLength(3)
    expect(tabsChanged.mock.lastCall?.[1]).toBe(2)
    // That tab closed behind Settings: the first one, as before.
    await act(async () => h.now().setTabState((s) => ({ ...s, tabs: s.tabs.filter((t) => t.id !== 'c') })))
    expect(tabsChanged.mock.lastCall?.[1]).toBe(0)
    await h.unmount()
  })
})
