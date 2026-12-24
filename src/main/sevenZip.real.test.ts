import { execFileSync } from 'child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { beforeEach, describe, expect, it } from 'vitest'
import { extractAllSeven, extractSeven, extractSevenSubtree, extractSevenTo, listSeven, sevenDirs } from './sevenZip'
import { readWebMark, writeWebMark } from './webMark'
import { unpackMember } from './archive'
import { setSevenExe } from './zipShared'

// With the real 7-Zip, where there is one (vendor/7zip after `npm run
// fetch:7zip`, or an installed copy); sevenZip.test.ts holds the pure half.
const exe = [...sevenDirs(false, '', process.cwd()), 'C:\\Program Files\\7-Zip']
  .map((d) => join(d, '7z.exe'))
  .find((p) => existsSync(p)) as string

const NAMES = ['blåbær.txt', 'plain.txt', '日本.txt']
const MARK = '[ZoneTransfer]\r\nZoneId=3\r\n'
let dir: string
let archive: string
let out: string

describe.skipIf(!exe)('7-Zip itself', () => {
  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'prism-seven-'))
    out = join(dir, 'out')
    archive = join(dir, 'a.7z')
    mkdirSync(join(dir, 'in', 'mappe ø'), { recursive: true })
    mkdirSync(out)
    for (const n of NAMES) writeFileSync(join(dir, 'in', 'mappe ø', n), n)
    execFileSync(exe, ['a', archive, './in/*'], { cwd: dir, windowsHide: true, stdio: 'ignore' })
    await writeWebMark(archive, Buffer.from(MARK))
  })

  it('lists names outside the console code page as they are', async () => {
    const r = await listSeven(exe, archive)
    expect(r.ok && r.entries.filter((e) => !e.dir).map((e) => e.name).sort()).toEqual(NAMES)
  })

  it('takes such members out by the names it listed, with and without a watcher', async () => {
    const wanted = NAMES.map((n) => `mappe ø/${n}`)
    expect(await extractSevenTo(exe, archive, wanted, out)).toMatchObject({ ok: true, written: 3 })
    expect(readdirSync(out).sort()).toEqual(NAMES)
    const said: string[] = []
    const r = await extractSevenTo(exe, archive, ['mappe ø'], out, '', {
      onProgress: (_p, file) => void (file && said.push(file))
    })
    expect(r).toMatchObject({ ok: true, written: 1 })
    expect(said.at(-1)).toMatch(/^mappe ø\//)
    expect(readFileSync(join(out, 'mappe ø', '日本.txt'), 'utf8')).toBe('日本.txt')
  })

  it('says it failed when no member came out, instead of ending well', async () => {
    expect(await extractSevenTo(exe, archive, ['not there.txt'], out)).toMatchObject({ ok: false, reason: 'failed' })
    expect(await extractSevenTo(exe, archive, ['../x'], out)).toMatchObject({ ok: false, reason: 'failed' })
    expect(readdirSync(out)).toEqual([])
  })

  it('gives every file the archive’s download record, on every route', async () => {
    const one = await extractSeven(exe, archive, 'mappe ø/plain.txt', '', join(dir, 'one'))
    await extractAllSeven(exe, archive, join(dir, 'all'))
    await extractSevenSubtree(exe, archive, 'mappe ø', join(dir, 'sub'))
    await extractSevenTo(exe, archive, ['mappe ø'], out)
    const files = [one.ok ? one.path : '', ...['all', 'sub', 'out'].map((d) => join(dir, d, 'mappe ø', 'plain.txt'))]
    for (const f of files) expect((await readWebMark(f))?.toString(), f).toBe(MARK)
  })

  it('and so does a member of an AES zip, opened with its password', async () => {
    const zip = join(dir, 'a.zip')
    execFileSync(exe, ['a', '-tzip', '-mcu=on', '-mem=AES256', '-psecret', zip, './in/*'], { cwd: dir, windowsHide: true, stdio: 'ignore' })
    await writeWebMark(zip, Buffer.from(MARK))
    setSevenExe(exe)
    const r = await unpackMember(zip, 'mappe ø/plain.txt', out, 'secret')
    expect(r.ok && (await readWebMark(r.path))?.toString()).toBe(MARK)
  })
})
