import { beforeEach, describe, expect, it } from 'vitest'
import { fakeCopyFiles, fakeFiles, fakeFormats, installFakeClipboard, resetFakeClipboard } from './e2eClipboard'
import { PRISM_COPY_FORMAT, rawFormat } from './ownClipboard'

interface Item {
  types: string[]
  getType(type: string): Promise<Blob>
}

/** A constructed ClipboardItem, as far as a write reads one. */
const item = (data: Record<string, string>): Item => ({
  types: Object.keys(data),
  getType: async (type) => new Blob([data[type]])
})

describe('the e2e clipboard (#356)', () => {
  let cb: {
    readText(): Promise<string>
    writeText(t: string): Promise<void>
    read(): Promise<Item[]>
    write(items: Item[]): Promise<void>
    has(type: string): Promise<boolean>
    clear(): void
  }
  beforeEach(() => {
    resetFakeClipboard()
    const target: Record<string, unknown> = { readText: async () => 'REAL', writeText: async () => {} }
    installFakeClipboard(target)
    cb = target as unknown as typeof cb
  })

  it('replaces the methods, so nothing reaches the real one', async () => {
    expect(await cb.readText()).toBe('')
    await cb.writeText('fixture paths')
    expect(await cb.readText()).toBe('fixture paths')
  })

  it('a write replaces what was there, as the real clipboard does', async () => {
    await cb.writeText('a')
    await cb.write([item({ 'image/png': 'pixels' })])
    expect(await cb.readText()).toBe('')
    const [held] = await cb.read()
    expect(held.types).toEqual(['image/png'])
    expect(await (await held.getType('image/png')).text()).toBe('pixels')
    cb.clear()
    expect(fakeFormats()).toEqual([])
  })

  it('holds a file copy, with its text for Copy address and its token', async () => {
    fakeCopyFiles(['C:\\a.txt'], true, 'C:\\a.txt', { format: PRISM_COPY_FORMAT, id: 'abc' })
    expect(fakeFiles()).toEqual({ paths: ['C:\\a.txt'], cut: true })
    expect(await cb.readText()).toBe('C:\\a.txt')
    expect(await cb.has('text/uri-list')).toBe(true)
    const [held] = await cb.read()
    expect(await (await held.getType('text/uri-list')).text()).toBe('file:///C:/a.txt')
    expect(await (await held.getType(rawFormat(PRISM_COPY_FORMAT))).text()).toBe('abc')
    await expect(held.getType('image/png')).rejects.toThrow()
    await cb.writeText('x')
    expect(fakeFiles()).toBeNull()
  })
})
