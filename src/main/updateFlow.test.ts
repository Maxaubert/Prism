import { beforeEach, describe, expect, it, vi } from 'vitest'

// The close question is pre-answered for the quit that ends an install, and
// for nothing before it: text typed while the installer downloads still asks.

type Handler = (e: unknown, ...args: unknown[]) => unknown
const handlers = new Map<string, Handler>()
const records = [
  { dirty: false, closeConfirmed: false },
  { dirty: false, closeConfirmed: false }
]
const appState = { installingUpdate: false }
let finish: (ok: boolean) => void = () => {}

vi.mock('electron', () => ({
  app: { isPackaged: true },
  ipcMain: {
    on: (ch: string, fn: Handler) => void handlers.set(ch, fn),
    handle: (ch: string, fn: Handler) => void handlers.set(ch, fn)
  }
}))
vi.mock('./appState', () => ({
  E2E: true,
  appState,
  windows: {
    all: () => records,
    anyDirty: () => records.some((r) => r.dirty),
    sendToAll: () => {}
  }
}))
vi.mock('./update', () => ({
  installUpdate: vi.fn(() => new Promise<boolean>((done) => (finish = done))),
  updateCalls: () => ({ checks: 0, installs: 0 }),
  watchForUpdates: () => {}
}))

const { startUpdates } = await import('./updateFlow')
const { CALL } = await import('@shared/channels')
const install = (): Promise<unknown> => Promise.resolve(handlers.get(CALL.updateInstall)?.({}, 'https://x.test/a.exe'))

describe('the close question while an update installs', () => {
  beforeEach(() => {
    records.length = 2
    for (const r of records) Object.assign(r, { dirty: false, closeConfirmed: false })
    appState.installingUpdate = false
    startUpdates()
  })

  it('stays open for the whole download, and is answered once the installer runs', async () => {
    const done = install()
    await vi.waitFor(() => expect(appState.installingUpdate).toBe(true))
    expect(records.map((r) => r.closeConfirmed)).toEqual([false, false])
    // A window opened during the download is part of the quit too.
    records.push({ dirty: false, closeConfirmed: false })
    finish(true)
    expect(await done).toBe(true)
    expect(records.map((r) => r.closeConfirmed)).toEqual([true, true, true])
  })

  it('is never answered by an install that did not happen, and leaves another answer alone', async () => {
    records[1].closeConfirmed = true
    const done = install()
    await vi.waitFor(() => expect(appState.installingUpdate).toBe(true))
    finish(false)
    expect(await done).toBe(false)
    expect(records.map((r) => r.closeConfirmed)).toEqual([false, true])
    expect(appState.installingUpdate).toBe(false)
  })
})
