import AdmZip from 'adm-zip'
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// A disk that fills part way through any write.
vi.mock('./userFs', async (orig) => {
  const real = await orig<typeof import('./userFs')>()
  const full = (): never => {
    throw Object.assign(new Error('disk full'), { code: 'ENOSPC' })
  }
  return {
    ...real,
    userFs: {
      ...real.userFs,
      writeSync: (fd: number) => {
        real.userFs.writeSync(fd, 'PK')
        full()
      }
    },
    writeFile: async (p: string) => {
      await real.writeFile(p, 'PK')
      full()
    }
  }
})
const { addToArchive, deleteMember, moveMembers, renameMember } = await import('./zipOps')

let dir: string
let zipPath: string
let before: Buffer
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'prism-zipsafe-'))
  zipPath = join(dir, 'a.zip')
  const zip = new AdmZip()
  zip.addFile('readme.txt', Buffer.from('hello'))
  zip.addFile('docs/guide.md', Buffer.from('# guide'))
  writeFileSync(zipPath, zip.toBuffer())
  before = readFileSync(zipPath)
})

describe('an edit inside a zip that cannot be written', () => {
  const edits: Array<[string, () => Promise<unknown>]> = [
    ['rename', () => renameMember(zipPath, 'readme.txt', 'new.txt')],
    ['delete a file', () => deleteMember(zipPath, 'readme.txt')],
    ['delete a folder', () => deleteMember(zipPath, 'docs')],
    ['add', () => addToArchive(zipPath, [__filename], '')],
    ['move', () => moveMembers(zipPath, ['readme.txt'], 'docs')]
  ]
  it.each(edits)('%s: says so, and the archive is as it was', async (_name, edit) => {
    expect(await edit().catch(() => 'failed')).toBe('failed')
    expect(readFileSync(zipPath).equals(before)).toBe(true)
    expect(readdirSync(dir)).toEqual(['a.zip'])
  })
})
