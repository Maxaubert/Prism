import { afterEach, describe, expect, it, vi } from 'vitest'
import { encodeCopy, pngFromBlob } from './copyImage'

/** Chromium's halves: its bitmap decoder refuses SVG, its <img> takes it. */
function browser(imgDecodes = true): { drawn: unknown[]; srcs: string[] } {
  const drawn: unknown[] = []
  const srcs: string[] = []
  vi.stubGlobal('createImageBitmap', async (blob: Blob) => {
    if (blob.type === 'image/svg+xml') throw new DOMException('refused', 'InvalidStateError')
    return { width: 4, height: 3, close: () => {} }
  })
  vi.stubGlobal(
    'Image',
    class {
      set src(v: string) {
        srcs.push(v)
      }
      naturalWidth = 80
      naturalHeight = 60
      decode = async (): Promise<void> => {
        if (!imgDecodes) throw new DOMException('refused', 'EncodingError')
      }
    }
  )
  vi.stubGlobal(
    'FileReader',
    class {
      result = 'data:image/svg+xml;base64,'
      onload = (): void => {}
      readAsDataURL(): void {
        this.onload()
      }
    }
  )
  // vitest.setup's `document` cannot be replaced, only added to.
  const makeCanvas = (): unknown => {
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({ fillRect: () => {}, drawImage: () => drawn.push([canvas.width, canvas.height]) }),
      toBlob: (done: (b: Blob) => void, type: string) => done(new Blob(['x'], { type }))
    }
    return canvas
  }
  Object.assign(document, { createElement: makeCanvas })
  return { drawn, srcs }
}
afterEach(() => {
  vi.unstubAllGlobals()
  Reflect.deleteProperty(document, 'createElement')
})
const svg = new Blob(['<svg/>'], { type: 'image/svg+xml' })

describe('the pixels of a picture', () => {
  it('come from an SVG as from any other, at its own size', async () => {
    const { drawn, srcs } = browser()
    expect((await pngFromBlob(svg))?.byteLength).toBe(1)
    expect((await encodeCopy(svg, 'jpeg'))?.byteLength).toBe(1)
    expect((await pngFromBlob(new Blob(['x'], { type: 'image/png' })))?.byteLength).toBe(1)
    expect(drawn).toEqual([[80, 60], [80, 60], [4, 3]])
    // From a blob: URL, an SVG with HTML text in it leaves a canvas nothing can read.
    expect(srcs.every((s) => s.startsWith('data:'))).toBe(true)
  })

  it('rejects for a picture nothing decodes, for the viewer to say', async () => {
    browser(false)
    await expect(pngFromBlob(svg)).rejects.toThrow()
    await expect(encodeCopy(svg, 'png')).rejects.toThrow()
  })
})
