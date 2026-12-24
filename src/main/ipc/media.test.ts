import { mkdirSync, mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const handlers: Record<string, (e: unknown, ...a: unknown[]) => unknown> = {}
const at = vi.hoisted(() => ({ films: '', chosen: '', cancelled: [] as string[], fail: [] as (() => void)[] }))
vi.mock('electron', () => ({
  ipcMain: {
    handle: (c: string, fn: (e: unknown, ...a: unknown[]) => unknown) => void (handlers[c] = fn),
    on: (c: string, fn: (e: unknown, ...a: unknown[]) => unknown) => void (handlers[c] = fn)
  }
}))
vi.mock('../desktopAccess', () => ({
  insideDesktop: (p: string) => p.startsWith(at.films),
  extendDesktopDirectories: vi.fn()
}))
vi.mock('../paths', () => ({ userPaths: { converted: () => 'converted' } }))
vi.mock('../bundledTools', () => ({ ffmpegTools: () => ({ ffmpeg: 'f', ffprobe: 'p' }), fluidTools: async () => null }))
vi.mock('../appState', () => ({ windows: { sendToAll: () => {} }, E2E: false }))
vi.mock('../dialogs', () => ({ openDialog: async () => ({ canceled: false, filePaths: [at.chosen] }) }))
vi.mock('../videoConvert', async (orig) => ({
  ...(await orig<typeof import('../videoConvert')>()),
  planConversion: () => ({ needed: true, copyVideo: true, copyAudio: true, reason: 'container' }),
  convertVideo: async () => ({ out: 'copy.mp4', done: new Promise((_ok, no) => at.fail.push(() => no(new Error('stopped')))) }),
  cancelConversion: (out: string) => void at.cancelled.push(out)
}))

import { CALL } from '@shared/channels'
import { extendDesktopDirectories } from '../desktopAccess'
import { Positions } from '../positions'
import { registerMediaIpc } from './media'

let store = ''
/** Main started: nothing remembered but what is on disk. */
function start(): Positions {
  const positions = new Positions(store)
  registerMediaIpc(
    { pickedSubs: new Set<string>(), readable: () => true, wall: {} } as never,
    { positions, probeCached: async () => null, live: null } as never
  )
  return positions
}
const call = (c: string, ...a: unknown[]): unknown => handlers[c]({ sender: { id: 1, once: () => {} } }, ...a)

let film = ''
let elsewhere = ''
beforeEach(() => {
  const root = mkdtempSync(join(tmpdir(), 'prism-media-ipc-'))
  at.films = join(root, 'films')
  elsewhere = join(root, 'elsewhere')
  mkdirSync(at.films)
  mkdirSync(elsewhere)
  store = join(root, 'positions.json')
  film = join(at.films, 'film.mkv')
  writeFileSync(film, '')
  at.chosen = join(elsewhere, 'mine.srt')
  writeFileSync(at.chosen, '1\n00:00:01,000 --> 00:00:02,000\nHi\n')
  at.cancelled = []
  at.fail = []
  vi.mocked(extendDesktopDirectories).mockClear()
})

describe('a subtitle file chosen by hand', () => {
  it('is offered again, and readable, after a restart', async () => {
    const first = start()
    await call(CALL.subsPick, film)
    await first.flush()

    start()
    expect(await call(CALL.subsFor, film)).toEqual([{ path: at.chosen, label: 'mine.srt' }])
    expect(await call(CALL.subsRead, at.chosen)).toContain('Hi')
    // The file, not its folder.
    expect(vi.mocked(extendDesktopDirectories).mock.calls.flatMap((c) => c[1] as string[])).not.toContain(elsewhere)
  })

  it('counts only when the dialog chose it: a page naming a path opens nothing', async () => {
    const positions = start()
    positions.set(film, { subs: at.chosen })
    expect(await call(CALL.subsFor, film)).toEqual([])
    expect(await call(CALL.subsRead, at.chosen)).toBeNull()
  })
})

describe('a conversion cancelled by a page', () => {
  it('stops only for a page that asked for it', async () => {
    start()
    const page = (id: number): unknown => ({ sender: { id, once: () => {} } })
    void handlers[CALL.videoConvert](page(1), film)
    await new Promise((r) => setTimeout(r, 20))
    handlers[CALL.videoCancel](page(2), film)
    expect(at.cancelled).toEqual([])
    handlers[CALL.videoCancel](page(1), film)
    expect(at.cancelled).toEqual(['copy.mp4'])
  })

  it('still stops the second ask when the first one, cancelled, ends late', async () => {
    start()
    const page = { sender: { id: 1, once: () => {} } }
    const turn = (): Promise<void> => new Promise((r) => setTimeout(r, 20))
    void handlers[CALL.videoConvert](page, film)
    await turn()
    handlers[CALL.videoCancel](page, film)
    void handlers[CALL.videoConvert](page, film) // the user came straight back
    await turn()
    at.fail[0]() // the stopped ffmpeg is gone only now
    await turn()
    handlers[CALL.videoCancel](page, film)
    expect(at.cancelled).toEqual(['copy.mp4', 'copy.mp4'])
  })
})
