import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { askAnswersFor, useAppDialogs, type AppDialogs, type AskAnswerSources } from './useAppDialogs'
import { useTextBuffers } from './useTextBuffers'

// Closing one tab and answering Save wrote every unsaved file, other tabs'
// included, which its question never named (2026-12-24).

afterEach(() => vi.unstubAllGlobals())

const writes = vi.fn<(path: string, text: string) => Promise<{ ok: boolean }>>(async () => ({ ok: true }))

function held(): { buffers: ReturnType<typeof useTextBuffers>; dialogs: AppDialogs } {
  writes.mockClear()
  vi.stubGlobal('window', { prism: { writeText: writes, setDirty: vi.fn() } })
  let got!: { buffers: ReturnType<typeof useTextBuffers>; dialogs: AppDialogs }
  function Probe(): null {
    const buffers = useTextBuffers({ current: 't1' })
    got = { buffers, dialogs: useAppDialogs(buffers.saveAll) }
    return null
  }
  renderToStaticMarkup(createElement(Probe))
  got.buffers.buffers.current.set('c:\\a\\mine.txt', { path: 'C:\\a\\Mine.txt', text: 'mine' })
  got.buffers.buffers.current.set('c:\\b\\other.txt', { path: 'C:\\b\\Other.txt', text: 'other' })
  return got
}

describe('saving unsaved text', () => {
  it("a closing tab's Save writes its own files and keeps the rest unsaved", async () => {
    const { buffers, dialogs } = held()
    const answers = askAnswersFor({
      dialogs,
      tabHolds: (id: string, path: string) => id === 't1' && path === 'C:\\a\\Mine.txt'
    } as unknown as AskAnswerSources)
    await new Promise<void>((done) => answers.saveTabThen('t1', done))
    expect(writes.mock.calls).toEqual([['C:\\a\\Mine.txt', 'mine']])
    expect([...buffers.buffers.current.keys()]).toEqual(['c:\\b\\other.txt'])
  })

  it("the window close's Save writes every one", async () => {
    const { buffers, dialogs } = held()
    const answers = askAnswersFor({ dialogs } as unknown as AskAnswerSources)
    await new Promise<void>((done) => answers.saveAllThen(done))
    expect(writes).toHaveBeenCalledTimes(2)
    expect(buffers.buffers.current.size).toBe(0)
  })
})
