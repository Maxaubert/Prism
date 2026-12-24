import { execFile as nodeExecFile, execFileSync } from 'child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { inputArgs, probeArgs } from './ffmpegInput'

/**
 * A JPEG opens as its plain main picture, whatever its name and its index of
 * more pictures say (ffmpegRun.ts). The second half runs the bundled ffmpeg
 * and is skipped where `vendor/ffmpeg` is not fetched.
 */
const started = vi.fn()
vi.mock('./spawnWorker', () => ({
  execFile: (exe: string, args: string[], opts: object, cb: () => void) => {
    started(exe, args)
    return nodeExecFile(exe, args, opts, cb)
  }
}))
/** Set by a test that wants a file whose close it decides. */
let opened: object | null = null
vi.mock('./userFs', async (actual) => {
  const real = await actual<typeof import('./userFs')>()
  return { ...real, open: (...a: Parameters<typeof real.open>) => (opened ? Promise.resolve(opened) : real.open(...a)) }
})

const { execFile, plainJpeg } = await import('./ffmpegRun')
const { decodeIconPng } = await import('./imageDecode')
const { encodeImage } = await import('./imageEncode')
const { Thumbs } = await import('./thumbs')

const VENDOR = resolve(__dirname, '../../vendor/ffmpeg')
const FFMPEG = join(VENDOR, 'ffmpeg.exe')
const FFPROBE = join(VENDOR, 'ffprobe.exe')
const HAS = existsSync(FFMPEG) && existsSync(FFPROBE)

let dir: string
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'ffmpeg-run-'))
})
beforeEach(() => started.mockClear())

const file = (name: string, bytes: Buffer): string => {
  const p = join(dir, name)
  writeFileSync(p, bytes)
  return p
}

describe('the look at the first bytes', () => {
  it('names the plain JPEG reader for a JPEG, whatever the file is called', async () => {
    const p = file('really-a-jpeg.png', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))
    const run = ['-y', ...inputArgs(p), '-frames:v', '1', 'o.png']
    const at = run.indexOf('-i')
    const reader = ['-fflags', '+noparse+nofillin', '-f', 'jpeg_pipe']
    expect(await plainJpeg(run)).toEqual([...run.slice(0, at), ...reader, ...run.slice(at)])
    const probe = ['-show_streams', ...probeArgs(p)]
    expect(await plainJpeg(probe)).toEqual([...probe.slice(0, -1), ...reader, p])
  })

  it('leaves every other file as it is: another kind, JPEG-LS, a short one, none at all', async () => {
    const paths = [
      file('png.jpg', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d])),
      file('ls.jpg', Buffer.from([0xff, 0xd8, 0xff, 0xf7, 0])),
      file('short.jpg', Buffer.from([0xff, 0xd8, 0xff])),
      file('empty.jpg', Buffer.alloc(0)),
      join(dir, 'missing.jpg')
    ]
    for (const p of paths) {
      expect(await plainJpeg(inputArgs(p)), p).toEqual(inputArgs(p))
      expect(await plainJpeg(probeArgs(p)), p).toEqual(probeArgs(p))
    }
  })

  it('starts nothing after a kill or an abort, and still answers once', async () => {
    const p = file('stopped.jpg', Buffer.from([0xff, 0xd8, 0xff, 0xe0]))
    const answers: unknown[] = []
    const ask = (signal?: AbortSignal): { kill(): void } =>
      execFile('no-such-ffmpeg', inputArgs(p), { signal }, (err) => void answers.push(err))
    ask().kill()
    const during = new AbortController()
    ask(during.signal)
    during.abort()
    ask(AbortSignal.abort())
    await vi.waitFor(() => expect(answers).toHaveLength(3))
    await plainJpeg(inputArgs(p))
    expect(answers).toHaveLength(3)
    expect(answers.every((e) => e instanceof Error)).toBe(true)
    expect(started).not.toHaveBeenCalled()
  })
})

describe('a kill during the look', () => {
  it('is answered only once the file is closed, so a move can follow', async () => {
    const order: string[] = []
    let letGo: (() => void) | null = null
    opened = {
      read: () => Promise.resolve({ buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0]), bytesRead: 4 }),
      close: () => new Promise<void>((done) => (letGo = done))
    }
    try {
      execFile('no-such-ffmpeg', inputArgs('held.jpg'), {}, () => void order.push('answered')).kill()
      await vi.waitFor(() => expect(letGo).not.toBeNull())
      order.push('closed')
      letGo!()
      await vi.waitFor(() => expect(order).toContain('answered'))
      expect(order).toEqual(['closed', 'answered'])
      expect(started).not.toHaveBeenCalled()
    } finally {
      opened = null
    }
  })
})

/** `main` with an index (CIPA DC-007, an APP2 "MPF" segment) that also names
 *  `second`, which follows it. `size` is what the index says of the main one. */
function withIndex(main: Buffer, second: Buffer, o: { size?: number; damaged?: boolean; turn?: number } = {}): Buffer {
  const tiff = Buffer.alloc(82)
  tiff.write('MM\0*', 0, 'latin1')
  tiff.writeUInt32BE(8, 4)
  tiff.writeUInt16BE(3, 8)
  const entry = (at: number, tag: number, type: number, count: number): void => {
    tiff.writeUInt16BE(tag, at)
    tiff.writeUInt16BE(type, at + 2)
    tiff.writeUInt32BE(count, at + 4)
  }
  entry(10, 0xb000, 7, 4)
  tiff.write('0100', 18, 'latin1')
  entry(22, 0xb001, 4, 1)
  tiff.writeUInt32BE(2, 30)
  entry(34, o.damaged ? 0xb0ff : 0xb002, 7, 32)
  tiff.writeUInt32BE(50, 42)
  const exif = o.turn
    ? Buffer.from([0xff, 0xe1, 0, 34, ...Buffer.from('Exif\0\0MM\0*', 'latin1'), 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, o.turn, 0, 0, 0, 0, 0, 0])
    : Buffer.alloc(0)
  const whole = main.length + exif.length + 8 + tiff.length
  tiff.writeUInt32BE(0x20030000, 50)
  tiff.writeUInt32BE(o.size ?? whole, 54)
  tiff.writeUInt32BE(0x00010001, 66)
  tiff.writeUInt32BE(second.length, 70)
  // Offsets count from the segment's own TIFF header.
  tiff.writeUInt32BE(whole - exif.length - 10, 74)
  const head = Buffer.from([0xff, 0xe2, 0, 6 + tiff.length, 0x4d, 0x50, 0x46, 0])
  return Buffer.concat([main.subarray(0, 2), exif, head, tiff, main.subarray(2), second])
}

describe.skipIf(!HAS)('a JPEG that holds more pictures, with the bundled ffmpeg', () => {
  const RAW = ['-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-']
  const ff = (...args: string[]): Buffer =>
    execFileSync(FFMPEG, ['-v', 'error', '-y', ...args], { windowsHide: true, cwd: dir, stdio: 'pipe', maxBuffer: 64 << 20 })
  const pixels = async (p: string): Promise<Buffer> => ff(...(await plainJpeg([...inputArgs(p), ...RAW])))
  const formatOf = (args: string[]): string =>
    execFileSync(FFPROBE, ['-v', 'error', '-show_entries', 'format=format_name', '-of', 'csv=p=0', ...args], { windowsHide: true, stdio: 'pipe' })
      .toString()
      .trim()
  let main: Buffer
  let second: Buffer
  let plain: string
  let want: Buffer
  const photos: Record<string, string> = {}

  beforeAll(() => {
    // Detail all over, so a cut picture differs; bigger than ffmpeg's first look.
    ff('-f', 'lavfi', '-i', 'testsrc2=s=800x600,noise=alls=40', '-frames:v', '1', '-q:v', '2', 'main.jpg')
    ff('-f', 'lavfi', '-i', 'testsrc=s=320x240', '-frames:v', '1', 'second.jpg')
    plain = join(dir, 'main.jpg')
    main = readFileSync(plain)
    second = readFileSync(join(dir, 'second.jpg'))
    want = ff('-i', plain, ...RAW)
    expect(want.length).toBe(800 * 600 * 1.5)
    photos.good = file('good.jpg', withIndex(main, second))
    photos.small = file('small.jpg', withIndex(main, second, { size: 9000 }))
    photos.damaged = file('damaged.jpg', withIndex(main, second, { damaged: true }))
    photos.renamed = file('renamed.png', withIndex(main, second, { size: 9000 }))
  }, 60_000)

  it('is the trap it was: by itself ffmpeg follows the index', () => {
    expect(formatOf(probeArgs(photos.good))).toBe('jpeg_mpf')
    expect(() => formatOf(probeArgs(photos.damaged))).toThrow()
    let cut: Buffer | null = null
    try {
      cut = ff(...inputArgs(photos.small), ...RAW)
    } catch {
      /* refused is a loss too */
    }
    expect(cut?.equals(want) ?? false).toBe(false)
  }, 60_000)

  it('opens as its plain main picture, whatever the index and the name say', async () => {
    for (const [name, p] of Object.entries(photos)) {
      expect((await pixels(p)).equals(want), name).toBe(true)
      expect(formatOf(await plainJpeg(probeArgs(p))), name).toBe('jpeg_pipe')
    }
    expect((await pixels(plain)).equals(want)).toBe(true)
  }, 60_000)

  it('is never the small preview in its header, nor the next picture when the main one is damaged', async () => {
    // A big EXIF segment with a whole JPEG in it, as cameras write one.
    const preview = Buffer.alloc(0xf802)
    preview.writeUInt32BE(0xffe1f800)
    preview.write('Exif\0\0', 4, 'latin1')
    second.copy(preview, 60)
    const photo = Buffer.concat([main.subarray(0, 2), preview, main.subarray(2)])
    expect((await pixels(file('preview.jpg', photo))).equals(want)).toBe(true)
    // Its first quantisation table made unreadable: refused, as before.
    const broken = withIndex(main, second)
    broken[broken.indexOf(Buffer.from([0xff, 0xdb])) + 4] = 0xf0
    await expect(pixels(file('broken.jpg', broken))).rejects.toThrow()
  }, 60_000)

  it('still stands the way its EXIF says', async () => {
    const turned = file('turned.jpg', withIndex(main, second, { turn: 6 }))
    const png = join(dir, 'turned.png')
    expect(await encodeImage({ ffmpeg: FFMPEG, ffprobe: FFPROBE }, turned, png, 'png')).toBe(true)
    const head = readFileSync(png)
    expect([head.readUInt32BE(16), head.readUInt32BE(20)]).toEqual([600, 800])
  }, 60_000)

  it('gives a whole thumbnail, icon and saved copy when the index is wrong', async () => {
    const thumbs = new Thumbs(FFMPEG, join(dir, 'cache'))
    const tools = { ffmpeg: FFMPEG, ffprobe: FFPROBE }
    const thumb = async (p: string): Promise<Buffer> => readFileSync((await thumbs.get(p, 'image'))!)
    const copy = async (p: string, out: string): Promise<Buffer> => {
      expect(await encodeImage(tools, p, join(dir, out), 'png')).toBe(true)
      return readFileSync(join(dir, out))
    }
    const icon = await decodeIconPng(FFMPEG, plain, 256)
    const small = await thumb(plain)
    const saved = await copy(plain, 'plain-copy.png')
    for (const name of ['small', 'damaged']) {
      expect((await decodeIconPng(FFMPEG, photos[name], 256)).equals(icon), name).toBe(true)
      expect((await thumb(photos[name])).equals(small), name).toBe(true)
      expect((await copy(photos[name], `${name}-copy.png`)).equals(saved), name).toBe(true)
    }
  }, 120_000)

  it('leaves a wrongly named picture of another kind to ffmpeg, which opens it', async () => {
    ff('-i', plain, '-frames:v', '1', 'a.png')
    ff('-i', plain, '-vf', 'format=yuv420p', '-frames:v', '1', '-c:v', 'libaom-av1', '-still-picture', '1', '-cpu-used', '8', 'a.avif')
    ff('-i', plain, '-frames:v', '1', 'a.webp')
    for (const ext of ['png', 'avif', 'webp']) {
      const p = file(`${ext}-inside.jpg`, readFileSync(join(dir, `a.${ext}`)))
      expect((await pixels(p)).length, ext).toBe(want.length)
    }
  }, 60_000)
})
