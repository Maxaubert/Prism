import { afterEach, describe, expect, it, vi } from 'vitest'

const { write, copyWindowsFiles } = vi.hoisted(() => ({
  write: vi.fn<(items: unknown[]) => Promise<void>>(async () => {}),
  copyWindowsFiles: vi.fn(async () => ({ ok: true, via: 'test' }))
}))
vi.mock('electron', () => ({
  clipboard: { write },
  ClipboardItem: class {
    constructor(public data: Record<string, Blob>) {}
  }
}))
vi.mock('./fileClipboard', () => ({ copyWindowsFiles }))
const { clipWriter, copyPicture } = await import('./clipCopy')

afterEach(() => vi.clearAllMocks())

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0))
const copy = (token: string, before: Promise<unknown>): Parameters<typeof clipWriter.write>[0] => ({
  paths: [`C:\\${token}.txt`],
  cut: false,
  token,
  before
})

describe("Prism's clipboard writes since Electron 44 (its reads are promises)", () => {
  it('files are written only once Prism has seen the clipboard as it was', async () => {
    let seen = (): void => {}
    const done = clipWriter.write(copy('a', new Promise<void>((r) => (seen = r))))
    await tick()
    expect(copyWindowsFiles).not.toHaveBeenCalled()
    seen()
    expect(await done).toMatchObject({ ok: true })
    expect(copyWindowsFiles).toHaveBeenCalledTimes(1)
  })

  it('a copy overtaken while it waited for that is never written', async () => {
    let seen = (): void => {}
    const first = clipWriter.write(copy('old', new Promise<void>((r) => (seen = r))))
    await tick()
    const second = clipWriter.write(copy('new', Promise.resolve()))
    seen()
    expect(await first).toMatchObject({ ok: false, superseded: true })
    expect(await second).toMatchObject({ ok: true })
    expect(copyWindowsFiles.mock.calls).toEqual([[['C:\\new.txt'], false, undefined, 'new', expect.anything()]])
  })

  it('Copy image writes the PNG, and says when it could not', async () => {
    expect(await copyPicture(new Uint8Array([1, 2, 3]).buffer)).toBe(true)
    const [item] = write.mock.calls[0][0] as { data: Record<string, Blob> }[]
    expect(Object.keys(item.data)).toEqual(['image/png'])
    expect(item.data['image/png'].size).toBe(3)
    write.mockRejectedValueOnce(new Error('no'))
    expect(await copyPicture(new ArrayBuffer(3))).toBe(false)
    expect(await copyPicture('not bytes')).toBe(false)
  })
})
