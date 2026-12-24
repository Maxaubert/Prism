import { execFile as nodeExecFile, execFileSync } from 'child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { PlayPlan } from './phone/decide'

/**
 * THE PROBE, THE DECODED SOUND AND THE SEGMENTS, FOR REAL (2026-12-24): what
 * the argv in ffmpeg.ts and phone/hls.ts makes the bundled ffmpeg do. Skipped
 * where `vendor/ffmpeg` is not fetched. The process worker is node's own
 * execFile here, as in imageDecode.ffmpeg.test.ts.
 */
vi.mock('./spawnWorker', () => ({ execFile: nodeExecFile }))

const { BYTES_PER_SEC, probeMedia, sidecarArgs, sidecarSize, wavHeader, WAV_HEADER_BYTES } = await import('./ffmpeg')
const { convertArgs, planConversion } = await import('./videoConvert')
const { hlsArgs } = await import('./phone/hls')

const VENDOR = resolve(__dirname, '../../vendor/ffmpeg')
const FFMPEG = join(VENDOR, 'ffmpeg.exe')
const FFPROBE = join(VENDOR, 'ffprobe.exe')
const HAS = existsSync(FFMPEG) && existsSync(FFPROBE)
const run = (exe: string, args: string[]): Buffer =>
  execFileSync(exe, args, { windowsHide: true, stdio: 'pipe', maxBuffer: 64 << 20 })
const ff = (...args: string[]): Buffer => run(FFMPEG, ['-v', 'error', '-y', ...args])

describe.skipIf(!HAS)('with the bundled ffmpeg', () => {
  let dir: string
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'ffmpeg-real-'))
  })

  it('a cover is not a film: the sound alone decides, and the cover is not converted', async () => {
    const cover = join(dir, 'cover.png')
    ff('-f', 'lavfi', '-i', 'testsrc=size=96x96', '-frames:v', '1', cover)
    for (const [name, codec, cover2] of [
      ['alac.m4a', 'alac', 'mjpeg'],
      ['song.mp3', 'libmp3lame', 'mjpeg'],
      ['song.flac', 'flac', 'png']
    ]) {
      const song = join(dir, name)
      ff('-f', 'lavfi', '-i', 'sine=duration=1', '-i', cover, '-map', '0:a', '-map', '1:v', '-c:a', codec, '-c:v', cover2, '-disposition:v', 'attached_pic', song)
      const info = await probeMedia(FFPROBE, song)
      expect(info?.audio, name).not.toBeNull()
      expect(info?.videoCodec, name).toBeNull()
      expect(info?.video, name).toBeNull()
      expect(planConversion(info, name.slice(name.indexOf('.'))).needed, name).toBe(false)
    }
    const film = join(dir, 'film.mp4')
    ff('-f', 'lavfi', '-i', 'testsrc=duration=1:size=160x120:rate=10', '-i', cover, '-map', '0', '-map', '1', '-c:v:0', 'libopenh264', '-c:v:1', 'mjpeg', '-disposition:v:1', 'attached_pic', film)
    expect((await probeMedia(FFPROBE, film))?.videoCodec).toBe('h264')
  }, 60_000)

  it('a cover stored before the film is left alone: the film is what is converted and sent', async () => {
    const cover = join(dir, 'c.png')
    ff('-f', 'lavfi', '-i', 'testsrc=size=96x96', '-frames:v', '1', cover)
    const made = join(dir, 'made.mp4')
    ff('-f', 'lavfi', '-i', 'testsrc=duration=2:size=160x120:rate=10', '-i', cover, '-map', '0', '-map', '1', '-c:v:0', 'libopenh264', '-c:v:1', 'mjpeg', '-disposition:v:1', 'attached_pic', made)
    // Move `udta` (the cover) ahead of the film's `trak` inside `moov`.
    const b = readFileSync(made)
    const boxes = (from: number, to: number): Array<{ type: string; at: number; end: number }> => {
      const out = []
      for (let at = from; at < to; at += b.readUInt32BE(at)) out.push({ type: b.toString('latin1', at + 4, at + 8), at, end: at + b.readUInt32BE(at) })
      return out
    }
    const moov = boxes(0, b.length).find((x) => x.type === 'moov')!
    const inner = boxes(moov.at + 8, moov.end).sort((x, y) => Number(y.type === 'udta') - Number(x.type === 'udta'))
    const film = join(dir, 'cover-first.mp4')
    writeFileSync(film, Buffer.concat([b.subarray(0, moov.at + 8), ...inner.map((x) => b.subarray(x.at, x.end)), b.subarray(moov.end)]))
    const codecs = (f: string): string =>
      run(FFPROBE, ['-v', 'error', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', f]).toString().trim().split(/\s+/).join(' ')
    expect(codecs(film)).toBe('mjpeg h264')
    const info = await probeMedia(FFPROBE, film)
    expect(info?.videoCodec).toBe('h264')

    const out = join(dir, 'converted.mp4')
    run(FFMPEG, convertArgs(film, out, { needed: true, copyVideo: true, copyAudio: false, reason: 'container' }))
    expect(codecs(out)).toBe('h264')
    const outDir = join(dir, 'hls-cover')
    mkdirSync(outDir)
    const plan: PlayPlan & { mode: 'hls' } = {
      mode: 'hls', copyVideo: true, copyAudio: false, tonemap: false, height: null, audioOnly: false, hevcCopy: false
    }
    run(FFMPEG, hlsArgs({ ffmpeg: FFMPEG, file: film, plan, startSegment: 0, outDir, encoder: { video: 'openh264' }, audioIndex: null }))
    expect(codecs(join(outDir, 'init.mp4'))).toBe('h264')
  }, 60_000)

  it('sound that starts two seconds in is decoded two seconds in, from wherever the range starts', () => {
    const late = join(dir, 'late.mkv')
    ff('-f', 'lavfi', '-i', 'testsrc=duration=6:size=160x120:rate=10', '-itsoffset', '2', '-f', 'lavfi', '-i', 'sine=duration=4:sample_rate=48000', '-map', '0:v', '-map', '1:a', '-c:v', 'libopenh264', '-c:a', 'ac3', late)
    for (const [at, sound] of [[0, 2], [1, 1], [3, 0]]) {
      const pcm = run(FFMPEG, sidecarArgs(late, 1, at))
      let first = 0
      while (first < pcm.length && Math.abs(pcm.readInt16LE(first)) < 200) first += 2
      expect(first / BYTES_PER_SEC, `from ${at}`).toBeCloseTo(sound, 1)
      expect(pcm.length / BYTES_PER_SEC, `from ${at}`).toBeCloseTo(6 - at, 1)
    }
  }, 60_000)

  it('a header past 4 GiB still reads as sound of the length that follows', () => {
    const wav = join(dir, 'long.wav')
    const head = wavHeader(sidecarSize(30_000) - WAV_HEADER_BYTES)
    writeFileSync(wav, Buffer.concat([head, Buffer.alloc(BYTES_PER_SEC * 3)]))
    const seconds = run(FFPROBE, ['-v', 'fatal', '-show_entries', 'format=duration', '-of', 'csv=p=0', wav])
    expect(Number(seconds.toString())).toBeCloseTo(3, 2)
  })

  it('a restart in the middle cuts the segments the playlist promises, at their own time', () => {
    const film = join(dir, 'long.mp4')
    ff('-f', 'lavfi', '-i', 'testsrc=duration=40:size=320x180:rate=25', '-c:v', 'libopenh264', '-b:v', '300k', film)
    const plan: PlayPlan & { mode: 'hls' } = {
      mode: 'hls', copyVideo: false, copyAudio: false, tonemap: false, height: null, audioOnly: false, hevcCopy: false
    }
    for (const startSegment of [0, 5]) {
      const outDir = join(dir, `hls-${startSegment}`)
      mkdirSync(outDir)
      run(FFMPEG, hlsArgs({ ffmpeg: FFMPEG, file: film, plan, startSegment, outDir, encoder: { video: 'openh264' }, audioIndex: null }))
      const made = readFileSync(join(outDir, 'ffmpeg.m3u8'), 'utf8').match(/#EXTINF:[\d.]+/g) ?? []
      expect(made.map((l) => Number(l.slice(8)))).toEqual(new Array(10 - startSegment).fill(4))
      // The segment asked for, whole, says where in the film it is.
      const whole = join(dir, `first-${startSegment}.mp4`)
      writeFileSync(whole, Buffer.concat([readFileSync(join(outDir, 'init.mp4')), readFileSync(join(outDir, `${startSegment}.m4s`))]))
      const pts = run(FFPROBE, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', whole])
      expect(parseFloat(pts.toString())).toBeCloseTo(startSegment * 4, 1)
    }
  }, 120_000)
})
