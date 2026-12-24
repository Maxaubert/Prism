import { open } from './userFs'
import { extname } from 'path'
import { createLru } from './lru'

/**
 * Camera raw files, shown as the preview the camera itself embedded.
 *
 * A raw file is sensor data, not a picture: turning one into an image means
 * demosaicing, white balance and a colour pipeline - LibRaw's job, and a
 * native module Prism does not have. But every camera writes a full-size JPEG
 * preview into the file, which is exactly what Explorer, Lightroom's grid and
 * every other fast viewer actually show you. Prism shows that.
 *
 * So this is honest but limited: it is the camera's rendering, not a
 * development of the raw data, and edits made in another program are not in
 * it. For a viewer whose whole promise is "open it now", that is the right
 * trade.
 */

const RAW_EXTS = new Set([
  '.cr2', '.cr3', '.nef', '.nrw', '.arw', '.srf', '.sr2', '.raf', '.orf',
  '.rw2', '.pef', '.dng', '.raw', '.dcr', '.kdc', '.mrw', '.x3f', '.3fr', '.erf'
])

export function isRaw(path: string): boolean {
  return RAW_EXTS.has(extname(path).toLowerCase())
}

export const rawExtensions = (): string[] => [...RAW_EXTS]

/** How much of a file to scan for previews. Even a 100MB raw puts its JPEGs
 *  near the front; reading the whole thing to find them would cost more than
 *  it saves. */
const SCAN_BYTES = 40 << 20

/**
 * The largest embedded JPEG in a buffer that Chromium can draw, or null.
 *
 * Raw files are TIFF-shaped, and the previews sit in IFDs whose offsets vary
 * by maker and model - Canon, Nikon, Sony and Fuji all differ, and Fuji does
 * not even use TIFF. Rather than a parser per manufacturer, this scans for
 * JPEG start markers and keeps the biggest picture, which is the full-size
 * preview in every format tried. A thumbnail is 160px and would be useless;
 * taking the LARGEST is what makes this work.
 *
 * Each start is read as a JPEG header (`jpegEnd`), not paired with the first
 * end marker. MEASURED on real files (2026-12-24): a Fuji RAF preview carries
 * its own EXIF thumbnail, whose end marker cut the preview down to the 160px
 * thumbnail; and a CR2's or a camera DNG's sensor data is itself a lossless
 * JPEG, larger than any preview, which Chromium cannot draw.
 */
export function findJpeg(buf: Buffer): Buffer | null {
  let best: { start: number; end: number } | null = null
  // buf.indexOf, not a byte-by-byte JS loop (review, 2026-10-16): the loop
  // cost 40-50 ms of main's one thread per 40 MB scan, every step through a
  // folder of raws and every neighbour preload. Same markers, native search.
  const budget = { steps: MAX_SEGMENTS }
  let i = buf.indexOf(SOI)
  while (i >= 0 && budget.steps > 0) {
    const end = jpegEnd(buf, i, budget)
    if (end && (!best || end - i > best.end - best.start)) best = { start: i, end }
    // Past a picture, or just past a start that is not one: what it holds (a
    // thumbnail in a cut-off preview) is still worth finding.
    i = buf.indexOf(SOI, end ?? i + 2)
  }
  if (!best) return null
  // A few hundred bytes is a corrupt fragment, not a picture.
  if (best.end - best.start <= 4096) return null
  // A COPY, not a subarray (review, 2026-10-16): a subarray kept the whole
  // 25-40 MB scan buffer alive behind every cached preview, four of them.
  // allocUnsafeSlow: its own memory, exactly this size, never a pool slab.
  const out = Buffer.allocUnsafeSlow(best.end - best.start)
  buf.copy(out, 0, best.start, best.end)
  return out
}

const SOI = Buffer.from([0xff, 0xd8, 0xff])
const EOI = Buffer.from([0xff, 0xd9])
/** Header segments read per file, over every start found: real files need a
 *  few hundred, and a made-up one must not hold main's thread. */
const MAX_SEGMENTS = 20_000

/**
 * Where the JPEG starting at `start` ends (just past its end marker), or null
 * when it is not a whole picture Chromium can draw: baseline, extended or
 * progressive (SOF0 to SOF2), 8 bits a sample. The header is walked segment by
 * segment, so a thumbnail inside one is stepped over. In the picture data an
 * FF is always followed by 00 or a restart marker, so the first end marker
 * after the first scan's header is the real one.
 */
function jpegEnd(buf: Buffer, start: number, budget: { steps: number; lastEnd?: number }): number | null {
  let p = start + 2
  let drawable = false
  while (p + 4 <= buf.length && budget.steps-- > 0) {
    if (buf[p] !== 0xff) return null
    const marker = buf[p + 1]
    if (marker === 0xff) {
      p += 1 // padding before a marker
      continue
    }
    // Only segments with a length belong in a header.
    if (marker < 0xc0 || (marker >= 0xd0 && marker <= 0xd9)) return null
    const length = buf.readUInt16BE(p + 2)
    if (length < 2) return null
    const isFrame = marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
    if (isFrame) {
      if (marker > 0xc2 || buf[p + 4] !== 8) return null
      drawable = true
    }
    p += 2 + length
    if (marker === 0xda) {
      if (!drawable) return null
      // The file's last end marker, looked up once: a scan that starts past it
      // never ends, and must not cost a search of the whole buffer to say so.
      budget.lastEnd ??= buf.lastIndexOf(EOI)
      return p > budget.lastEnd ? null : buf.indexOf(EOI, p) + 2
    }
  }
  return null
}

const cache = createLru<string, Buffer>(4)

/** The embedded preview of a raw file, as JPEG bytes. Throws if there is none.
 *
 *  The read is ASYNC (2026-08-26): up to 40MB off disk with readSync stopped
 *  the whole main process - every window, every IPC reply - for as long as the
 *  disk took, which on a card reader or a network share is not a moment. */
export async function rawPreview(path: string, mtimeMs: number): Promise<Buffer> {
  const key = `${path}|${mtimeMs}`
  const hit = cache.get(key) // a hit is a use: the newest again
  if (hit) return hit
  const jpeg = await readRawPreview(path)
  cache.set(key, jpeg)
  return jpeg
}

/** The embedded preview, read now and NOT cached: Save copies as (#474;
 *  review, 2026-11-01) reads each raw once, and a batch through the cache
 *  pushed the viewer's four previews out of it. */
export async function readRawPreview(path: string): Promise<Buffer> {
  // The size from the open handle, not a statSync first (owner, 2026-10-12,
  // main never waits on the disk). A missing file still throws, at the open.
  const fd = await open(path, 'r')
  let buf: Buffer
  try {
    const want = Math.min((await fd.stat()).size, SCAN_BYTES)
    buf = Buffer.alloc(want)
    await fd.read(buf, 0, want, 0)
  } finally {
    await fd.close()
  }
  const jpeg = findJpeg(buf)
  if (!jpeg) throw new Error('no embedded preview in this raw file')
  return jpeg
}
