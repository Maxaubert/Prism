import { mkdirSync, mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { sleep } from './fsUtil'

// 7-Zip is faked: ten pages, one every few ms, as a real unpack writes them.
const runs = vi.hoisted(() => ({ n: 0, needs: '' }))
vi.mock('./sevenZip', () => ({
  extractAllSeven: async (_exe: string, _file: string, dir: string, password: string) => {
    runs.n += 1
    for (let i = 0; i < 10; i += 1) {
      await sleep(5)
      try {
        writeFileSync(join(dir, `p${i}.jpg`), 'x')
      } catch {
        return { ok: false, reason: 'failed' }
      }
    }
    return password === runs.needs ? { ok: true } : { ok: false, reason: 'password' }
  }
}))
import { openComic } from './comic'

let book: string
let root: string
beforeEach(() => {
  runs.n = 0
  runs.needs = ''
  const dir = mkdtempSync(join(tmpdir(), 'prism-comic-'))
  book = join(dir, 'book.cbz')
  root = join(dir, 'cache')
  mkdirSync(root)
  writeFileSync(book, 'zip')
})
const pages = (r: Awaited<ReturnType<typeof openComic>>): number | string => ('error' in r ? r.error : r.pages.length)

describe('a book opened again while it is unpacking', () => {
  it('waits for the one unpack: every open gets every page, and so do later ones', async () => {
    const first = openComic('7z', book, root)
    await sleep(25)
    const second = openComic('7z', book, root)
    expect([pages(await first), pages(await second)]).toEqual([10, 10])
    expect(pages(await openComic('7z', book, root))).toBe(10)
    expect(runs.n).toBe(1)
  })

  it('an open with the right password is not refused for one that had none', async () => {
    runs.needs = 'letmein'
    const first = openComic('7z', book, root)
    await sleep(25)
    const second = openComic('7z', book, root, 'letmein')
    expect([pages(await first), pages(await second)]).toEqual(['password', 10])
  })
})
