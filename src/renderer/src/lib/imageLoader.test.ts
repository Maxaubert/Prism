import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ABORT_GRACE_MS, loadImage, preloadImage, resetImageCache } from './imageLoader'

/** A fetch the test answers by hand, and the signal each call was given. */
function fakeFetch(): { calls: { url: string; signal: AbortSignal; answer: () => void }[] } {
  const calls: { url: string; signal: AbortSignal; answer: () => void }[] = []
  vi.stubGlobal(
    'fetch',
    (url: string, init: { signal: AbortSignal }) =>
      new Promise<Response>((resolve, reject) => {
        const signal = init.signal
        signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
        calls.push({ url, signal, answer: () => resolve(new Response(new Blob([new Uint8Array(16)]))) })
      })
  )
  return { calls }
}

describe('image reads nobody wants are given up (perf review, 2026-10-28)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    resetImageCache()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('aborts the read once its only caller has stepped past, after the grace', async () => {
    const { calls } = fakeFetch()
    const stop = new AbortController()
    const p = loadImage('fsmedia://a.jpg', stop.signal)
    stop.abort()
    await expect(p).rejects.toThrow()
    expect(calls[0].signal.aborted).toBe(false)
    vi.advanceTimersByTime(ABORT_GRACE_MS)
    expect(calls[0].signal.aborted).toBe(true)
    // Nothing was cached: asking again reads again.
    void loadImage('fsmedia://a.jpg').catch(() => {})
    expect(calls).toHaveLength(2)
  })

  it('hands a warming neighbour to the viewer that steps onto it in the same commit', async () => {
    const { calls } = fakeFetch()
    const warm = new AbortController()
    preloadImage('fsmedia://b.jpg', warm.signal)
    // The warm-up's cleanup runs first, then the viewer's effect joins.
    warm.abort()
    const view = new AbortController()
    const p = loadImage('fsmedia://b.jpg', view.signal)
    vi.advanceTimersByTime(ABORT_GRACE_MS * 2)
    expect(calls).toHaveLength(1)
    expect(calls[0].signal.aborted).toBe(false)
    calls[0].answer()
    await vi.advanceTimersByTimeAsync(0)
    const img = await p
    expect(img.blob.size).toBe(16)
  })

  it('keeps a read that a caller without a signal is waiting for', () => {
    const { calls } = fakeFetch()
    const held = loadImage('fsmedia://c.jpg')
    const stop = new AbortController()
    void loadImage('fsmedia://c.jpg', stop.signal).catch(() => {})
    stop.abort()
    vi.advanceTimersByTime(ABORT_GRACE_MS * 2)
    expect(calls).toHaveLength(1)
    expect(calls[0].signal.aborted).toBe(false)
    void held.catch(() => {})
  })

  it('never starts a read for a caller that has already gone', async () => {
    const { calls } = fakeFetch()
    const stop = new AbortController()
    stop.abort()
    await expect(loadImage('fsmedia://d.jpg', stop.signal)).rejects.toThrow()
    expect(calls).toHaveLength(0)
  })
})

/** The start of an EXIF block whose one tag is the orientation. */
function exifTiff(turn: number, le = true): Buffer {
  const t = Buffer.alloc(26)
  t.write(le ? 'II' : 'MM', 0, 'latin1')
  const u16 = (v: number, at: number): number => (le ? t.writeUInt16LE(v, at) : t.writeUInt16BE(v, at))
  const u32 = (v: number, at: number): number => (le ? t.writeUInt32LE(v, at) : t.writeUInt32BE(v, at))
  u16(42, 2)
  u32(8, 4)
  u16(1, 8)
  u16(0x112, 10)
  u16(3, 12)
  u32(1, 14)
  u16(turn, 18)
  return t
}
const seg = (marker: number, data: Buffer): Buffer => {
  const head = Buffer.from([0xff, marker, 0, 0])
  head.writeUInt16BE(data.length + 2, 2)
  return Buffer.concat([head, data])
}
/** A JPEG header 4032 wide and 3024 tall as stored. */
const jpeg = (...before: Buffer[]): Buffer =>
  Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    ...before,
    seg(0xc0, Buffer.from([8, 0x0b, 0xd0, 0x0f, 0xc0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0]))
  ])
const app1 = (turn: number, le = true): Buffer =>
  seg(0xe1, Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), exifTiff(turn, le)]))
/** A PNG 400 wide and 300 tall as stored. */
const png = (turn?: number): Buffer => {
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    return Buffer.concat([len, Buffer.from(type), data, Buffer.alloc(4)])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(400, 0)
  ihdr.writeUInt32BE(300, 4)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    ...(turn ? [chunk('eXIf', exifTiff(turn))] : []),
    chunk('IDAT', Buffer.alloc(8))
  ])
}

describe('the size read from a header is the size shown', () => {
  afterEach(() => {
    resetImageCache()
    vi.unstubAllGlobals()
  })
  const sizeOf = async (bytes: Buffer): Promise<[number, number]> => {
    vi.stubGlobal('fetch', async () => new Response(new Blob([new Uint8Array(bytes)])))
    resetImageCache()
    const r = await loadImage('fsmedia://turned')
    return [r.width, r.height]
  }

  it('swaps a JPEG its EXIF stands on its side, in either byte order', async () => {
    for (const turn of [5, 6, 7, 8]) expect(await sizeOf(jpeg(app1(turn))), `${turn}`).toEqual([3024, 4032])
    expect(await sizeOf(jpeg(app1(6, false)))).toEqual([3024, 4032])
  })

  it('leaves the others as stored', async () => {
    expect(await sizeOf(jpeg())).toEqual([4032, 3024])
    for (const turn of [0, 1, 2, 3, 4, 9]) expect(await sizeOf(jpeg(app1(turn))), `${turn}`).toEqual([4032, 3024])
  })

  it('finds the EXIF after another APP1, and survives a broken one', async () => {
    const xmp = seg(0xe1, Buffer.from('http://ns.adobe.com/xap/1.0/\0<x/>', 'latin1'))
    expect(await sizeOf(jpeg(xmp, app1(6)))).toEqual([3024, 4032])
    const broken = app1(6)
    broken.writeUInt32LE(0xffffff00, 14) // the IFD's offset, far past the end
    expect(await sizeOf(jpeg(broken))).toEqual([4032, 3024])
  })

  it('does the same for a PNG, which Chromium turns too', async () => {
    expect(await sizeOf(png())).toEqual([400, 300])
    expect(await sizeOf(png(1))).toEqual([400, 300])
    expect(await sizeOf(png(8))).toEqual([300, 400])
  })
})
