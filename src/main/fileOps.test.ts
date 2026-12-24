import { describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { binIfEmpty, makeFolder, nameError, renameFile, uniqueNameAsync } from './fileOps'

function folder(...names: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'prism-ops-'))
  names.forEach((n) => writeFileSync(join(dir, n), n))
  return dir
}

describe('nameError', () => {
  it('accepts ordinary names, spaces and hyphens included', () => {
    for (const n of ['a.jpg', 'Holiday photo 2.png', 'my-file_v2.mp4', 'no extension']) {
      expect(nameError(n)).toBeNull()
    }
  })

  it('rejects the characters Windows forbids', () => {
    for (const n of ['a/b.jpg', 'a\\b.jpg', 'a:b.jpg', 'a*b.jpg', 'a?b.jpg', 'a"b.jpg', 'a<b.jpg', 'a>b.jpg', 'a|b.jpg']) {
      expect(nameError(n)).not.toBeNull()
    }
  })

  it('rejects empty, dot names, reserved names and trailing stops', () => {
    expect(nameError('')).not.toBeNull()
    expect(nameError('   ')).not.toBeNull()
    expect(nameError('..')).not.toBeNull()
    expect(nameError('CON')).not.toBeNull()
    expect(nameError('nul.txt')).not.toBeNull()
    expect(nameError('name.')).not.toBeNull()
    expect(nameError('x'.repeat(256))).not.toBeNull()
  })
})

describe('uniqueNameAsync (2026-10-12, off the main thread)', () => {
  it('returns the name when nothing holds it', async () => {
    expect(await uniqueNameAsync(folder(), 'a.jpg')).toBe('a.jpg')
  })

  it('counts up past every taken name, suffixing before the extension', async () => {
    const dir = folder('a.jpg', 'a (2).jpg', 'a (3).jpg')
    expect(await uniqueNameAsync(dir, 'a.jpg')).toBe('a (4).jpg')
  })

  it('handles names with no extension', async () => {
    expect(await uniqueNameAsync(folder('README'), 'README')).toBe('README (2)')
  })

  it('treats a folder of the same name as taken', async () => {
    const dir = folder()
    mkdirSync(join(dir, 'Photos'))
    expect(await uniqueNameAsync(dir, 'Photos')).toBe('Photos (2)')
  })

  it('counts names a caller has already handed out as taken, in any case (review, 2026-10-28)', async () => {
    const dir = folder('a.jpg')
    expect(await uniqueNameAsync(dir, 'a.jpg', new Set(['a (2).jpg']))).toBe('a (3).jpg')
    expect(await uniqueNameAsync(folder(), 'B.md', new Set(['b.md']))).toBe('B (2).md')
  })
})

describe('renameFile', () => {
  const noTrash = vi.fn(async () => {})

  it('renames a file', async () => {
    const dir = folder('a.jpg')
    const r = await renameFile(join(dir, 'a.jpg'), 'b.jpg', 'ask', noTrash)
    expect(r).toEqual({ ok: true, path: join(dir, 'b.jpg') })
    expect(existsSync(join(dir, 'b.jpg'))).toBe(true)
    expect(existsSync(join(dir, 'a.jpg'))).toBe(false)
  })

  it('reports a clash and suggests the keep-both name, changing nothing', async () => {
    const dir = folder('a.jpg', 'b.jpg')
    const r = await renameFile(join(dir, 'a.jpg'), 'b.jpg', 'ask', noTrash)
    expect(r).toEqual({ ok: false, reason: 'clash', suggestion: 'b (2).jpg' })
    expect(existsSync(join(dir, 'a.jpg'))).toBe(true)
  })

  it('keeps both by taking the next free name', async () => {
    const dir = folder('a.jpg', 'b.jpg')
    const r = await renameFile(join(dir, 'a.jpg'), 'b.jpg', 'keep-both', noTrash)
    expect(r).toEqual({ ok: true, path: join(dir, 'b (2).jpg') })
    expect(existsSync(join(dir, 'b.jpg'))).toBe(true) // the original is untouched
  })

  it('bins the file it overwrites rather than destroying it', async () => {
    const dir = folder('a.jpg', 'b.jpg')
    const binned: string[] = []
    const r = await renameFile(join(dir, 'a.jpg'), 'b.jpg', 'overwrite', async (p) => {
      binned.push(p)
      const { rmSync } = await import('fs')
      rmSync(p)
    })
    // `replaced` is what undo needs to bring the overwritten file back.
    expect(r).toEqual({ ok: true, path: join(dir, 'b.jpg'), replaced: join(dir, 'b.jpg') })
    expect(binned).toEqual([join(dir, 'b.jpg')])
  })

  it('names what it binned when the rename then fails, so it can come back', async () => {
    const dir = folder('a.jpg', 'b.jpg')
    // The source goes while the old file is being binned: the rename fails.
    const r = await renameFile(join(dir, 'a.jpg'), 'b.jpg', 'overwrite', async () => rmSync(join(dir, 'a.jpg')))
    expect(r).toMatchObject({ ok: false, reason: 'failed', replaced: join(dir, 'b.jpg') })
  })

  it('answers when the bin refuses, and touches neither file', async () => {
    const dir = folder('a.jpg', 'b.jpg')
    const r = await renameFile(join(dir, 'a.jpg'), 'b.jpg', 'overwrite', async () => {
      throw new Error('no bin')
    })
    expect(r).toEqual({ ok: false, reason: 'failed', message: 'no bin', replaced: undefined })
    expect(existsSync(join(dir, 'a.jpg')) && existsSync(join(dir, 'b.jpg'))).toBe(true)
  })

  it('treats a capitalisation-only change as the same file, not a clash', async () => {
    const dir = folder('photo.jpg')
    const r = await renameFile(join(dir, 'photo.jpg'), 'Photo.jpg', 'ask', noTrash)
    expect(r).toEqual({ ok: true, path: join(dir, 'Photo.jpg') })
  })

  it('refuses an invalid name without touching the file', async () => {
    const dir = folder('a.jpg')
    const r = await renameFile(join(dir, 'a.jpg'), 'sub/b.jpg', 'ask', noTrash)
    expect(r.ok).toBe(false)
    expect(existsSync(join(dir, 'a.jpg'))).toBe(true)
  })

  it('refuses to move the file out of its folder', async () => {
    const dir = folder('a.jpg')
    const r = await renameFile(join(dir, 'a.jpg'), '..\\escaped.jpg', 'ask', noTrash)
    expect(r.ok).toBe(false)
    expect(existsSync(join(dir, 'a.jpg'))).toBe(true)
  })

  it('reports a missing source', async () => {
    const r = await renameFile(join(folder(), 'nope.jpg'), 'b.jpg', 'ask', noTrash)
    expect(r).toEqual({ ok: false, reason: 'missing' })
  })
})

describe('makeFolder (#330)', () => {
  it('makes "New folder", then "New folder (2)" and on', async () => {
    const dir = folder()
    expect(await makeFolder(dir)).toBe(join(dir, 'New folder'))
    expect(await makeFolder(dir)).toBe(join(dir, 'New folder (2)'))
    expect(await makeFolder(dir)).toBe(join(dir, 'New folder (3)'))
    expect(existsSync(join(dir, 'New folder (3)'))).toBe(true)
  })

  it('counts a FILE of that name as taken', async () => {
    const dir = folder('New folder')
    expect(await makeFolder(dir)).toBe(join(dir, 'New folder (2)'))
  })

  it('makes a name it is given again, for a redo', async () => {
    const dir = folder()
    expect(await makeFolder(dir, 'Renamed')).toBe(join(dir, 'Renamed'))
  })

  it('refuses a missing folder, a file, and a name that is a path', async () => {
    const dir = folder('a.txt')
    expect(await makeFolder(join(dir, 'nope'))).toBeNull()
    expect(existsSync(join(dir, 'nope'))).toBe(false)
    expect(await makeFolder(join(dir, 'a.txt'))).toBeNull()
    expect(await makeFolder(dir, '..\\out')).toBeNull()
  })
})

describe('binIfEmpty (#330)', () => {
  it('bins an empty folder', async () => {
    const dir = folder()
    const made = join(dir, 'New folder')
    mkdirSync(made)
    const trash = vi.fn(async () => {})
    expect(await binIfEmpty(made, trash)).toBe('binned')
    expect(trash).toHaveBeenCalledWith(made)
  })

  it('never bins a folder something was put in', async () => {
    const dir = folder()
    const made = join(dir, 'New folder')
    mkdirSync(made)
    writeFileSync(join(made, 'keep.txt'), 'mine')
    const trash = vi.fn(async () => {})
    expect(await binIfEmpty(made, trash)).toBe('not-empty')
    expect(trash).not.toHaveBeenCalled()
  })

  it('says missing for a folder already gone, and failed for a file', async () => {
    const dir = folder('a.txt')
    const trash = vi.fn(async () => {})
    expect(await binIfEmpty(join(dir, 'gone'), trash)).toBe('missing')
    expect(await binIfEmpty(join(dir, 'a.txt'), trash)).toBe('failed')
    expect(trash).not.toHaveBeenCalled()
  })
})
