import { spawnSync } from 'child_process'
import { existsSync, mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { beforeAll, describe, expect, it } from 'vitest'
import { hlsArgs } from './hls'

/**
 * HOW BRIGHT AN HDR FILM COMES OUT ON THE GPU ROUTE (2026-12-24). The filter
 * is the one `hlsArgs` writes, on a picture of 16 greys from black to the
 * scene's peak, evenly spaced in PQ. The numbers are what ffmpeg 9.0.1 (before
 * libplacebo's dynamic target) made of the same picture. Skipped without
 * `vendor/ffmpeg` or a Vulkan device.
 */
const FFMPEG = resolve(__dirname, '../../../vendor/ffmpeg/ffmpeg.exe')
const VULKAN = ['-init_hw_device', 'vulkan=vk', '-filter_hw_device', 'vk']
const run = (args: string[]): { ok: boolean; out: Buffer; err: string } => {
  const r = spawnSync(FFMPEG, ['-v', 'error', '-nostdin', ...args], { windowsHide: true, maxBuffer: 64 << 20 })
  return { ok: r.status === 0, out: r.stdout, err: String(r.stderr) }
}
const HAS =
  existsSync(FFMPEG) &&
  run([...VULKAN, '-f', 'lavfi', '-i', 'color=s=64x64', '-vf', 'format=p010,hwupload,libplacebo,hwdownload,format=p010', '-frames:v', '1', '-f', 'null', '-']).ok

const W = 640
const H = 360
const STEPS = 16
const FRAMES = 12

/** SMPTE ST 2084: a brightness in nits as a signal from 0 to 1. */
const pq = (nits: number): number => {
  const y = Math.pow(nits / 10000, 0.1593017578125)
  return Math.pow((0.8359375 + 18.8515625 * y) / (1 + 18.6875 * y), 78.84375)
}

let dir: string
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'hls-hdr-'))
})

const filter = (rotation?: number): string => {
  const a = hlsArgs({
    ffmpeg: FFMPEG,
    file: 'C:\\f\\a.mkv',
    plan: { mode: 'hls', copyVideo: false, copyAudio: false, tonemap: true, height: H, audioOnly: false, hevcCopy: false, rotation },
    startSegment: 0,
    outDir: 'C:\\o',
    encoder: { video: 'nvenc' },
    audioIndex: null
  })
  return a[a.indexOf('-vf') + 1]
}

/** The 16 greys as the filter leaves them, 0 to 255. */
function greys(peak: number, vf: string, rotation?: number): number[] {
  const luma = Buffer.alloc(W * H * 2)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const step = Math.floor((x * STEPS) / W)
      luma.writeUInt16LE(Math.round(64 + (876 * pq(peak) * step) / (STEPS - 1)), (y * W + x) * 2)
    }
  const chroma = Buffer.alloc(W * H)
  for (let i = 0; i < chroma.length; i += 2) chroma.writeUInt16LE(512, i)
  const file = join(dir, `grey-${peak}.yuv`)
  writeFileSync(file, Buffer.concat([luma, chroma]))
  const r = run([
    ...VULKAN,
    ...(rotation ? ['-display_rotation:v:0', String(rotation)] : []),
    ...['-f', 'rawvideo', '-pix_fmt', 'yuv420p10le', '-s', `${W}x${H}`, '-r', '24', '-i', file],
    '-vf',
    `loop=${FRAMES - 1}:1:0,setparams=range=tv:color_trc=smpte2084:color_primaries=bt2020:colorspace=bt2020nc,${vf}`,
    ...['-f', 'rawvideo', '-pix_fmt', 'gray', '-']
  ])
  expect(r.err).toBe('')
  const w = rotation ? H : W
  const h = rotation ? W : H
  expect(r.out.length).toBe(w * h * FRAMES)
  const last = r.out.subarray(w * h * (FRAMES - 1))
  const steps = Array.from({ length: STEPS }, (_, i) => {
    const at = Math.floor(((i + 0.5) * W) / STEPS)
    return rotation ? last[at * w + (w >> 1)] : last[(h >> 1) * w + at]
  })
  return steps[0] > steps[STEPS - 1] ? steps.reverse() : steps
}

/** What ffmpeg 9.0.1 (libplacebo 22ee762e) gave, by the scene's peak in nits.
 *  100 is a dim scene, under the 203 nits of SDR white. */
const BEFORE: Record<number, number[]> = {
  100: [0, 2, 5, 10, 17, 23, 31, 40, 52, 64, 79, 95, 115, 136, 158, 185],
  1000: [0, 5, 13, 22, 34, 50, 66, 87, 112, 142, 171, 197, 222, 239, 250, 255],
  4000: [0, 8, 18, 31, 48, 68, 90, 115, 140, 165, 188, 210, 230, 243, 251, 255],
  10000: [0, 9, 22, 37, 55, 76, 97, 122, 146, 171, 193, 213, 231, 244, 252, 253]
}

const far = (a: number[], b: number[]): number => Math.max(...a.map((v, i) => Math.abs(v - b[i])))

describe.skipIf(!HAS)('HDR film on the GPU route, with the bundled ffmpeg', () => {
  it('keeps the brightness it had, for a dim scene and for bright ones', () => {
    for (const [peak, before] of Object.entries(BEFORE)) {
      const now = greys(Number(peak), filter())
      expect(far(now, before), `${peak} nits: ${now.join(' ')}`).toBeLessThanOrEqual(3)
    }
  }, 120_000)

  it('keeps it for a turned film too', () => {
    for (const peak of [1000, 10000]) {
      const now = greys(peak, filter(-90), -90)
      expect(far(now, BEFORE[peak]), `${peak} nits: ${now.join(' ')}`).toBeLessThanOrEqual(4)
    }
  }, 120_000)

  // The control: when this fails, libplacebo no longer darkens by itself and
  // the option in hls.ts can be looked at again.
  it('needs its option: without it the bright scene comes out darker', () => {
    const vf = filter()
    const without = vf.replace('inverse_tonemapping=1:', '')
    expect(without).not.toBe(vf)
    expect(far(greys(10000, without), BEFORE[10000])).toBeGreaterThan(20)
  }, 120_000)
})
