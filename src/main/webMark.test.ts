import AdmZip from 'adm-zip'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, utimesSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { beforeEach, describe, expect, it } from 'vitest'
import { extractTo, unpackMember } from './archive'
import { copyCounted } from './copyCounted'
import { replaceFile } from './replaceFile'
import { readWebMark, writeWebMark } from './webMark'
import { renameMember } from './zipOps'

// A file Prism writes keeps the download record of the one it was made from,
// as File Explorer's own copy and extract do. 7-Zip's half is in
// sevenZip.real.test.ts.

const MARK = '[ZoneTransfer]\r\nZoneId=3\r\n'
const markOf = async (p: string): Promise<string | undefined> => (await readWebMark(p))?.toString()

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'prism-mark-'))
})

function zipFile(): string {
  const zip = new AdmZip()
  zip.addFile('a.txt', Buffer.from('A'))
  zip.addFile('sub/b.txt', Buffer.from('B'))
  const p = join(dir, 'a.zip')
  zip.writeZip(p)
  return p
}

describe('the download record goes with the file', () => {
  it('through a copy, a folder of them, and the kept times stay kept', async () => {
    mkdirSync(join(dir, 'from'))
    const src = join(dir, 'from', 'a.txt')
    writeFileSync(src, 'A')
    writeFileSync(join(dir, 'from', 'plain.txt'), 'P')
    await writeWebMark(src, Buffer.from(MARK))
    utimesSync(src, new Date(1000000), new Date(2000000))
    await copyCounted(join(dir, 'from'), join(dir, 'to'), () => {}, { keep: true })
    expect(await markOf(join(dir, 'to', 'a.txt'))).toBe(MARK)
    expect(statSync(join(dir, 'to', 'a.txt')).mtimeMs).toBe(2000000)
    expect(await readWebMark(join(dir, 'to', 'plain.txt'))).toBeNull()
  })

  it('out of a zip, to a folder and to the viewer’s temp copy', async () => {
    const zip = zipFile()
    await writeWebMark(zip, Buffer.from(MARK))
    const out = join(dir, 'out')
    mkdirSync(out)
    expect(await extractTo(zip, ['a.txt', 'sub'], out)).toMatchObject({ ok: true, written: 2 })
    expect(await markOf(join(out, 'a.txt'))).toBe(MARK)
    expect(await markOf(join(out, 'sub', 'b.txt'))).toBe(MARK)
    const seen = await unpackMember(zip, 'sub/b.txt', dir)
    expect(seen.ok && (await markOf(seen.path))).toBe(MARK)
  })

  it('through a save, and an edit inside the zip', async () => {
    const zip = zipFile()
    await writeWebMark(zip, Buffer.from(MARK))
    expect(await renameMember(zip, 'a.txt', 'c.txt')).toBe('ok')
    expect(await markOf(zip)).toBe(MARK)
    const text = join(dir, 'run.bat')
    writeFileSync(text, 'old')
    await writeWebMark(text, Buffer.from(MARK))
    await replaceFile(text, Buffer.from('new'))
    expect(readFileSync(text, 'utf8')).toBe('new')
    expect(await markOf(text)).toBe(MARK)
  })

  it('and a file with none gets none', async () => {
    const zip = zipFile()
    const out = join(dir, 'out')
    mkdirSync(out)
    await extractTo(zip, ['a.txt'], out)
    expect(existsSync(join(out, 'a.txt'))).toBe(true)
    expect(await readWebMark(join(out, 'a.txt'))).toBeNull()
  })
})
