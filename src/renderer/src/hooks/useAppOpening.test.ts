import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BIN_PLACE } from '@shared/binPlace'
import { resetSay, toastStore } from '../lib/say'
import { fakeWindow, mountHook } from '../lib/testHook'
import { useAppOpening } from './useAppOpening'

vi.mock('prism-term-core/renderer/lib/diag', () => ({ crumb: vi.fn(), diag: vi.fn(), log: vi.fn() }))

const listing = { files: [], folders: [], unreadable: false }
beforeEach(() => resetSay())
afterEach(() => {
  resetSay()
  vi.unstubAllGlobals()
})

async function opening(prism: Record<string, unknown>) {
  vi.stubGlobal(
    'window',
    fakeWindow({
      onOpenFile: () => () => {},
      browseLocations: async () => [{ name: 'Home', path: 'C:\\me', group: 'quick' }],
      statFile: async () => ({ isFolder: true }),
      browseDirectory: async (_id: string, path: string) => ({ path, listing }),
      ...prism
    })
  )
  const setTabState = vi.fn()
  const h = await mountHook(
    () =>
      useAppOpening({
        setTabState,
        setHasNavigated: () => {},
        setRestoring: () => {},
        tabsRef: { current: [] },
        arriveInExplorer: () => {}
      }),
    null
  )
  const open = async (path: string, known?: boolean): Promise<string | undefined> => {
    h.now().openInNewTab(path, known)
    await new Promise((r) => setTimeout(r, 0))
    return toastStore.get()?.text
  }
  return { open, setTabState }
}

describe('Open in new tab says when it cannot', () => {
  it('a folder that is gone, refused by main or by a failed call', async () => {
    for (const prism of [
      { browseDirectory: async () => null },
      { browseDirectory: async () => Promise.reject(new Error('gone')) }
    ]) {
      const { open, setTabState } = await opening(prism)
      expect(await open('E:\\films', true)).toMatch(/^E:\\films cannot be opened/)
      expect(setTabState).not.toHaveBeenCalled()
      resetSay()
    }
  })
  it('a path that is no longer there, and a file its folder no longer gives', async () => {
    expect(await (await opening({ statFile: async () => null })).open('E:\\a.jpg')).toMatch(/^E:\\a.jpg cannot be opened/)
    resetSay()
    const gone = await opening({ statFile: async () => ({ isFolder: false }), openWithin: async () => null })
    expect(await gone.open('E:\\a.jpg')).toMatch(/^E:\\a.jpg cannot be opened/)
  })
  it('the Recycle Bin when Home does not answer', async () => {
    const { open } = await opening({ browseDirectory: async () => null })
    expect(await open(BIN_PLACE)).toBe('The Recycle Bin could not be opened.')
  })
  it('says nothing when the tab opens', async () => {
    const { open, setTabState } = await opening({})
    expect(await open('C:\\ok', true)).toBeUndefined()
    expect(setTabState).toHaveBeenCalledTimes(1)
  })
})
