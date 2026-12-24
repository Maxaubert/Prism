import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// A move to another drive: the rename is refused, so the file is copied and
// the source removed. Here either half can be made to fail.
const fault = vi.hoisted(() => ({ locked: '', copy: '' }))
vi.mock('./userFs', async (orig) => {
  const real = await orig<typeof import('./userFs')>()
  return {
    ...real,
    rename: vi.fn(async () => {
      throw Object.assign(new Error('cross device'), { code: 'EXDEV' })
    }),
    rm: vi.fn(async (p: string, o?: object) => {
      if (fault.locked && String(p).endsWith(fault.locked)) throw Object.assign(new Error('busy'), { code: 'EBUSY' })
      return real.rm(p, o as never)
    })
  }
})
vi.mock('./copyCounted', async (orig) => {
  const real = await orig<typeof import('./copyCounted')>()
  return {
    ...real,
    copyCounted: async (src: string, target: string, ...rest: [() => void, object]) => {
      if (fault.copy) {
        // The disk fills part way: some of it is there, under its own name.
        if (fault.copy !== 'EEXIST') writeFileSync(target, 'par')
        throw Object.assign(new Error(fault.copy), { code: fault.copy })
      }
      return real.copyCounted(src, target, ...rest)
    }
  }
})
const { moveEntries } = await import('./moveOps')

let from: string
let to: string
const trash = async (): Promise<void> => {}
beforeEach(() => {
  fault.locked = ''
  fault.copy = ''
  const root = mkdtempSync(join(tmpdir(), 'prism-across-'))
  from = join(root, 'from')
  to = join(root, 'to')
  mkdirSync(join(from, 'stuff'), { recursive: true })
  mkdirSync(to)
  writeFileSync(join(from, 'film.bin'), 'film')
  writeFileSync(join(from, 'stuff', 'deep.txt'), 'deep')
})

describe('a move to another drive', () => {
  it('whose source is held lands once and says what was left, not that it failed', async () => {
    fault.locked = 'film.bin'
    const film = join(from, 'film.bin')
    const r = await moveEntries([film], to, 'keep-both', trash)
    expect(r).toMatchObject({ moved: [{ from: film, to: join(to, 'film.bin') }], failed: [], busy: [], left: [film] })
    expect(readdirSync(to)).toEqual(['film.bin'])
  })

  it('says it for a file inside a merged folder too', async () => {
    fault.locked = 'deep.txt'
    mkdirSync(join(to, 'stuff'))
    const r = await moveEntries([join(from, 'stuff')], to, 'keep-both', trash)
    expect(r).toMatchObject({ failed: [], busy: [], left: [join(from, 'stuff', 'deep.txt')] })
    expect(readFileSync(join(to, 'stuff', 'deep.txt'), 'utf8')).toBe('deep')
    expect(existsSync(join(from, 'stuff', 'deep.txt'))).toBe(true)
  })

  it('that fails part way leaves nothing under the file’s name, and the source whole', async () => {
    fault.copy = 'ENOSPC'
    const film = join(from, 'film.bin')
    const r = await moveEntries([film], to, 'ask', trash)
    expect(r).toMatchObject({ moved: [], failed: [film] })
    expect(readdirSync(to)).toEqual([])
    expect(readFileSync(film, 'utf8')).toBe('film')
  })

  it('never removes a file that took the name first', async () => {
    fault.copy = 'EEXIST'
    const film = join(from, 'film.bin')
    const { rm } = await import('./userFs')
    vi.mocked(rm).mockClear()
    const r = await moveEntries([film], to, 'ask', trash)
    expect(r.failed).toEqual([film])
    expect(rm).not.toHaveBeenCalled()
  })
})

describe('a Replace whose bin refuses', () => {
  it('does not claim the old file is in the bin', async () => {
    writeFileSync(join(to, 'film.bin'), 'old')
    const r = await moveEntries([join(from, 'film.bin')], to, 'replace', async () => {
      throw new Error('no bin on this drive')
    })
    expect(r).toMatchObject({ moved: [], replaced: [], failed: [join(from, 'film.bin')] })
    expect(readFileSync(join(to, 'film.bin'), 'utf8')).toBe('old')
  })
})
