import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync, utimesSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./spawnWorker', () => ({ execFile: vi.fn() }))
import { renderMidi } from './midi'
import { execFile } from './spawnWorker'

const fluid = { exe: 'fluidsynth.exe', soundfont: 'bank.sf3' }

/** The synthesiser's stand-in: writes `bytes` to the name it was given, then ends as told. */
function renders(bytes: number, err: Error | null = null, stderr = ''): void {
  vi.mocked(execFile).mockImplementationOnce(((_exe: string, args: string[], _opts: object, cb: (...a: unknown[]) => void) => {
    writeFileSync(args[args.indexOf('-F') + 1], Buffer.alloc(bytes, 1))
    setTimeout(() => cb(err, '', stderr), 5)
  }) as never)
}

let dir = ''
let song = ''
beforeEach(() => {
  vi.mocked(execFile).mockReset()
  dir = mkdtempSync(join(tmpdir(), 'prism-midi-'))
  song = join(mkdtempSync(join(tmpdir(), 'prism-song-')), 'song.mid')
  writeFileSync(song, 'MThd')
})

describe('renderMidi', () => {
  it('two callers share one render, and the next open reuses it', async () => {
    renders(100)
    const [a, b] = await Promise.all([renderMidi(fluid, song, dir), renderMidi(fluid, song, dir)])
    expect(a).toBe(b)
    expect(readFileSync(a)).toHaveLength(100)
    expect(readdirSync(dir)).toHaveLength(1) // no .part left
    expect(await renderMidi(fluid, song, dir)).toBe(a)
    expect(execFile).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['the synthesiser failed or was stopped', new Error('killed'), ''],
    ['the disk filled up, which is only said on stderr', null, 'fluidsynth: error: Audio file write error: No space left']
  ])('half a song is never reused: %s', async (_why, err, stderr) => {
    renders(40, err, stderr)
    await expect(renderMidi(fluid, song, dir)).rejects.toThrow('could not synthesise')
    expect(readdirSync(dir)).toEqual([])
    renders(100)
    expect(readFileSync(await renderMidi(fluid, song, dir))).toHaveLength(100)
  })

  it('the render just made stays, even when it is over the ceiling by itself', async () => {
    const old = join(dir, 'old.wav')
    writeFileSync(old, 'x')
    renders(100)
    const made = await renderMidi(fluid, song, dir, 50)
    await vi.waitFor(() => expect(existsSync(old)).toBe(false))
    await new Promise((r) => setTimeout(r, 50))
    expect(existsSync(made)).toBe(true)
  })

  it('old renders go once the folder is over its ceiling, a played one counts as new', async () => {
    const old = join(dir, 'old.wav')
    const film = join(dir, 'film.mp4')
    writeFileSync(old, Buffer.alloc(100))
    writeFileSync(film, 'x')
    const before = new Date(Date.now() - 60_000)
    utimesSync(old, before, before)
    renders(100)
    const made = await renderMidi(fluid, song, dir, 150)
    await vi.waitFor(() => expect(existsSync(old)).toBe(false))
    expect(existsSync(made)).toBe(true)
    expect(existsSync(film)).toBe(true)
    utimesSync(made, before, before)
    await renderMidi(fluid, song, dir)
    await vi.waitFor(() => expect(statSync(made).mtimeMs).toBeGreaterThan(before.getTime() + 30_000))
  })
})
