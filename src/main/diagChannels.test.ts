import { mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { tmpdir } from 'node:os'
import { describe, expect, it, vi } from 'vitest'
import { CALL } from '@shared/channels'
import { startDiagnostics } from 'prism-term-core/main/diagnostics'
import { LONG_WAIT_CHANNELS, OPAQUE_CHANNELS } from './diagChannels'

// A renamed channel must not leave a stale long-wait entry behind (#322): the
// new name would be timed again and the old one would excuse nothing.
describe('the long-wait channels', () => {
  // Every main source, not only index.ts: since the structure cleanup
  // (2026-10-12) the handlers live in ipc/, windowChrome.ts, phone/ and others.
  const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory()
        ? sources(join(dir, e.name))
        : e.name.endsWith('.ts') && !e.name.endsWith('.test.ts')
          ? [join(dir, e.name)]
          : []
    )
  const main = sources(__dirname)
    .map((f) => readFileSync(f, 'utf8'))
    .join('\n')
  // Main registers each through the shared table (`CALL.x`, 2026-10-12).
  const registered = new Set<string>(
    [...main.matchAll(/(?:ipcMain\.(?:handle|on)|\b(?:handle|on))\(\s*CALL\.(\w+)/g)].map(
      (m) => CALL[m[1] as keyof typeof CALL]
    )
  )

  it('are each registered in main', () => {
    expect(registered.size).toBeGreaterThan(50)
    expect(LONG_WAIT_CHANNELS.filter((ch) => !registered.has(ch))).toEqual([])
  })

  it('leave the in-process work timed', () => {
    for (const ch of [
      'archive:delete',
      'archive:add',
      'archive:move-members',
      'doc:html',
      'folder:sizes-cached',
      'archive:list',
      'archive:extract',
      'archive:member'
    ])
      expect(LONG_WAIT_CHANNELS, ch).not.toContain(ch)
  })

  it('are listed once', () => {
    expect(new Set(LONG_WAIT_CHANNELS).size).toBe(LONG_WAIT_CHANNELS.length)
  })
})

describe('the channels logged by size only', () => {
  it('cover every preload call that passes a password, and the save', () => {
    const preload = readFileSync(join(__dirname, '../preload/index.ts'), 'utf8')
    const calls = [...preload.matchAll(/\b(?:invoke|send|sendSync)\(\s*CALL\.(\w+)([^)]*)\)/g)]
    const carry = calls.filter((m) => /\bpassword\b/.test(m[2])).map((m) => CALL[m[1] as keyof typeof CALL])
    expect(carry.length).toBeGreaterThanOrEqual(9)
    expect([...carry, CALL.fileWrite].filter((ch) => !OPAQUE_CHANNELS.includes(ch))).toEqual([])
  })

  it('reach the log the app starts', () => {
    const index = readFileSync(join(__dirname, 'index.ts'), 'utf8')
    expect(index).toMatch(/startDiagnostics\(\{[\s\S]*?\n\s*opaqueChannels: OPAQUE_CHANNELS,/)
  })

  it('write a slow call down without its arguments', async () => {
    const handlers = new Map<string, (e: unknown, ...a: unknown[]) => unknown>()
    const ipcMain = Object.assign(new EventEmitter(), {
      handle: (ch: string, fn: (e: unknown, ...a: unknown[]) => unknown) => void handlers.set(ch, fn)
    })
    const dir = join(mkdtempSync(join(tmpdir(), 'diag-')), 'logs')
    let t = 1000
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => t)
    const diag = startDiagnostics({
      diagLogDir: dir,
      ipcMain: ipcMain as never,
      process: new EventEmitter() as never,
      app: new EventEmitter() as never,
      appInfo: { name: 'test', version: '0' },
      openFolder: () => {},
      longWaitChannels: LONG_WAIT_CHANNELS,
      opaqueChannels: OPAQUE_CHANNELS
    })
    try {
      for (const ch of OPAQUE_CHANNELS) {
        ipcMain.handle(ch, async () => {
          t += 900
        })
        await handlers.get(ch)?.({}, 'C:\\a.7z', 'sample words')
      }
    } finally {
      clock.mockRestore()
      diag.stop()
    }
    const log = readdirSync(dir).map((f) => readFileSync(join(dir, f), 'utf8')).join('')
    expect(log).toContain('string:12')
    expect(log.match(/"ipc-slow"/g)?.length).toBe(OPAQUE_CHANNELS.filter((ch) => !LONG_WAIT_CHANNELS.includes(ch)).length)
    expect(log).not.toContain('sample words')
  })
})
