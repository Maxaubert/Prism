import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ViewerFile } from '@shared/types'
import { newBrowse } from '../lib/browse'
import { fakeWindow, mountHook } from '../lib/testHook'
import { newTab } from '../lib/tabs/tabs'
import { useAppSelection, type AppSelection, type AppSelectionDeps } from './useAppSelection'

afterEach(() => vi.unstubAllGlobals())

const file = (name: string, kind: ViewerFile['kind']): ViewerFile => ({
  path: `C:\\f\\${name}`,
  name,
  ext: name.slice(name.lastIndexOf('.')),
  kind,
  size: 1,
  mtimeMs: 1
})
const files = [file('a.mp4', 'video'), file('b.txt', 'text'), file('c.mp4', 'video')]

async function at(surface: 'folder' | 'viewer', preview: boolean, listed = files, selected = files[0].path) {
  vi.stubGlobal('window', fakeWindow({ mediaUrl: (p: string) => `fsmedia://${p}` }))
  const browse = newBrowse('C:\\f', surface)
  browse.preview = preview
  browse.history[0].selected = selected
  const active = newTab({ root: 'C:\\f', files, index: 0, browse }, 't')
  const select = vi.fn()
  const setRawIndex = vi.fn()
  const browsing = {
    folder: surface === 'folder',
    listing: { files: listed, folders: [] },
    sort: { key: 'name', direction: 'asc' },
    select
  } as unknown as AppSelectionDeps['browsing']
  const h = await mountHook<null, AppSelection>(
    () => useAppSelection({ active, rawIndex: 0, browsing, setRawIndex, setHasNavigated: () => {} }),
    null
  )
  return { h, select, setRawIndex }
}

describe('the next file of the same kind', () => {
  it('moves the list row along with the preview pane, as the arrows do', async () => {
    const { h, select, setRawIndex } = await at('folder', true)
    h.now().advanceSameKind()
    expect(select).toHaveBeenCalledWith('C:\\f\\c.mp4', false, false)
    expect(setRawIndex).not.toHaveBeenCalled()
  })
  it('leaves rows marked while the film ran alone', async () => {
    const { h, select, setRawIndex } = await at('folder', true, files, files[1].path)
    h.now().advanceSameKind()
    expect(select).not.toHaveBeenCalled()
    expect(setRawIndex).toHaveBeenCalledWith(2)
  })
  it('steps the viewer itself in full view, with the pane shut, or for a file the list does not hold', async () => {
    for (const [surface, preview, listed] of [
      ['viewer', true, files],
      ['folder', false, files],
      ['folder', true, []]
    ] as const) {
      const { h, select, setRawIndex } = await at(surface, preview, [...listed])
      h.now().stepSameKind(1)
      expect(setRawIndex).toHaveBeenCalledWith(2)
      expect(select).not.toHaveBeenCalled()
    }
  })
})
