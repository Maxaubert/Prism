import { EventEmitter } from 'events'
import { existsSync, mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { expect, it, vi } from 'vitest'

/** ffmpeg's stand-in: writes 100 bytes to the output it was given and
 *  ends well. */
vi.mock('child_process', async (original) => ({
  ...(await original<typeof import('child_process')>()),
  spawn: (_exe: string, args: string[]) => {
    const stream = (): EventEmitter => Object.assign(new EventEmitter(), { setEncoding: () => undefined })
    const proc = Object.assign(new EventEmitter(), { stdout: stream(), stderr: stream(), kill: () => true })
    writeFileSync(args.find((a) => a.endsWith('.part')) ?? '', Buffer.alloc(100, 1))
    setTimeout(() => proc.emit('close', 0), 5)
    return proc
  }
}))
import { convertVideo } from './videoConvert'

it('a film just converted stays, even when it is over the ceiling by itself', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'prism-convert-'))
  const film = join(mkdtempSync(join(tmpdir(), 'prism-film-')), 'film.m2ts')
  writeFileSync(film, 'x')
  const old = join(dir, 'old.mp4')
  writeFileSync(old, 'x')
  const plan = { needed: true, copyVideo: true, copyAudio: true, reason: 'container' as const }
  const made = await (await convertVideo('ffmpeg', film, dir, plan, 10, () => {}, 50)).done
  await vi.waitFor(() => expect(existsSync(old)).toBe(false))
  await new Promise((r) => setTimeout(r, 50))
  expect(existsSync(made)).toBe(true)
})
