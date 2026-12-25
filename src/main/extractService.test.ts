import AdmZip from 'adm-zip'
import { EventEmitter } from 'events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExtractEvent } from '@shared/extraction'
import { setZipFork } from './archive'
import { ExtractJobs } from './extractJob'
import { createExtractService, type ExtractService } from './extractService'
import { MemberTemp } from './memberTemp'
import { extractAllSeven, extractSevenSubtree, listSeven, type SevenWatch } from './sevenZip'
import type { ZipProc } from './zipClient'
import { runZipJob, type ZipReply, type ZipRequest } from './zipOps'

// What an extraction leaves on disk when it is cancelled or fails (audit
// #143, 2026-12-24): real zips, real folders and the real job register. Only
// 7-Zip is a stand-in, since the runner has none; its fake writes real files.

// The service is handed what it needs, so it must not reach for Electron.
vi.mock('electron', () => {
  throw new Error('extractService.ts must not load Electron')
})
vi.mock('./sevenZip', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./sevenZip')>()),
  listSeven: vi.fn(),
  extractAllSeven: vi.fn(),
  extractSevenSubtree: vi.fn()
}))

/** A zip worker that runs the real zipOps in this process. */
class InProcess extends EventEmitter implements ZipProc {
  postMessage(m: ZipRequest): void {
    void runZipJob(m).then((r: ZipReply) => this.emit('message', r))
  }
  kill(): boolean {
    return this.emit('exit', 0)
  }
}

/** 7-Zip as the job sees it: killed, it closes a moment later. */
class FakeSeven extends EventEmitter {
  exitCode: number | null = null
  kill(): boolean {
    setImmediate(() => {
      this.exitCode = 1
      this.emit('close')
    })
    return true
  }
}

/** Every file and folder under `dir`, as sorted relative paths. */
const tree = (dir: string): string[] =>
  (readdirSync(dir, { recursive: true }) as string[]).map((p) => p.replace(/\\/g, '/')).sort()

let box: string
let home: string
let zip: string
let temp: MemberTemp
let events: ExtractEvent[]
/** What the archive's folder held at the moment the window was told the end. */
let atEnd: string[]
let onEvent: (e: ExtractEvent) => void
let jobs: ExtractJobs
let exe: string | null
let granted: string[]
let mayRead: boolean
let passwords: Map<string, string>
let service: ExtractService

/** Press Cancel at the first progress, and remember what it answered. */
function cancelAtFirstProgress(): { answer: Promise<boolean> | null } {
  const pressed: { answer: Promise<boolean> | null } = { answer: null }
  onEvent = (e) => {
    if (e.type === 'progress' && !pressed.answer) pressed.answer = jobs.cancel(e.id)
  }
  return pressed
}
const kinds = (): string[] => events.filter((e) => e.type !== 'progress').map((e) => e.type)
const ending = (): ExtractEvent | undefined => events.find((e) => e.type === 'end')

function writeZip(files: Record<string, string>): void {
  const z = new AdmZip()
  for (const [name, text] of Object.entries(files)) z.addFile(name, Buffer.from(text))
  z.writeZip(zip)
}

/** Break the packed bytes of one member, so it cannot be inflated. */
function spoil(member: string): void {
  const raw = readFileSync(zip)
  const at = raw.indexOf(member) + Buffer.byteLength(member)
  raw.fill(0xff, at, at + 12)
  writeFileSync(zip, raw)
}

beforeAll(() => setZipFork(() => new InProcess()))

beforeEach(() => {
  vi.mocked(listSeven).mockReset().mockResolvedValue({ ok: true, entries: [] })
  vi.mocked(extractAllSeven).mockReset()
  vi.mocked(extractSevenSubtree).mockReset()
  box = mkdtempSync(join(tmpdir(), 'prism-extract-'))
  home = join(box, 'home')
  mkdirSync(home)
  zip = join(home, 'pack.zip')
  temp = new MemberTemp(join(box, 'prism-members'), 42, 7)
  events = []
  atEnd = []
  onEvent = () => {}
  exe = null
  granted = []
  mayRead = true
  passwords = new Map()
  jobs = new ExtractJobs((e) => {
    events.push(e)
    if (e.type === 'end') atEnd = tree(home)
    onEvent(e)
  })
  service = createExtractService({
    beginJob: (info) => jobs.begin(info),
    refused: () => {
      jobs.begin({ archive: 'refused', dest: '' })?.end('failed', 'failed')
      return { ok: false, reason: 'failed' }
    },
    seven: async () => exe,
    archivePasswords: passwords,
    memberTemp: temp,
    mayRead: () => mayRead,
    grantExtracted: (p) => granted.push(p)
  })
})

const LONG = 'the same line again and again\n'.repeat(200)

describe('extract all', () => {
  it('lands in a folder named after the archive, and says start and done once', async () => {
    writeZip({ 'a.txt': 'a', 'b.txt': 'b' })
    expect(await service.extractAll(zip, home, null)).toEqual({ ok: true, dest: join(home, 'pack') })
    expect(tree(home)).toEqual(['pack', 'pack.zip', 'pack/a.txt', 'pack/b.txt'])
    expect(kinds()).toEqual(['start', 'end'])
    expect(events[0]).toMatchObject({ archive: 'pack.zip', dest: home })
    expect(ending()).toMatchObject({ result: 'done' })
  })

  it('hands a single folder up, before the window hears the end', async () => {
    writeZip({ 'Album/a.txt': 'a' })
    expect(await service.extractAll(zip, home, null)).toEqual({ ok: true, dest: join(home, 'Album') })
    expect(atEnd).toEqual(['Album', 'Album/a.txt', 'pack.zip'])
  })

  it('cancelled half way, removes only what this job made, then ends', async () => {
    writeZip({ 'a.txt': 'new', 'b.txt': 'new', 'c.txt': 'new' })
    mkdirSync(join(home, 'pack'))
    writeFileSync(join(home, 'pack', 'a.txt'), 'mine')
    const before = tree(home)
    const pressed = cancelAtFirstProgress()
    expect(await service.extractAll(zip, home, null)).toEqual({ ok: false, reason: 'cancelled' })
    expect(await pressed.answer).toBe(true)
    expect(atEnd).toEqual(before)
    expect(tree(home)).toEqual(before)
    expect(readFileSync(join(home, 'pack', 'a.txt'), 'utf8')).toBe('mine')
    expect(kinds()).toEqual(['start', 'end'])
    expect(ending()).toMatchObject({ result: 'cancelled' })
  })

  it('cancelled while 7-Zip writes, removes the landing folder whole once it has closed', async () => {
    writeFileSync(zip, 'not read by the stand-in')
    exe = '7z.exe'
    let closed = false
    vi.mocked(extractAllSeven).mockImplementation(async (_exe, _p, into, _pw, watch) => {
      const child = new FakeSeven()
      const gone = new Promise<void>((r) => child.once('close', () => r()))
      mkdirSync(join(into, 'deep'))
      writeFileSync(join(into, 'deep', 'half.bin'), 'half')
      watch?.onChild?.(child as unknown as Parameters<NonNullable<SevenWatch['onChild']>>[0])
      watch?.onProgress?.(40, 'deep/half.bin')
      await gone
      closed = true
      // A killed 7-Zip answers exactly as a failed one does.
      return { ok: false, reason: 'failed', message: 'ERROR: broken' }
    })
    const pressed = cancelAtFirstProgress()
    expect(await service.extractAll(zip, home, null)).toEqual({ ok: false, reason: 'cancelled' })
    expect(await pressed.answer).toBe(true)
    expect(closed).toBe(true)
    expect(atEnd).toEqual(['pack.zip'])
    expect(ending()).toEqual({ type: 'end', id: 'extract-1', result: 'cancelled' })
  })

  it('failing half way, keeps the good files and the ones that were there before', async () => {
    writeZip({ 'a.txt': 'good', 'b.txt': LONG })
    spoil('b.txt')
    mkdirSync(join(home, 'pack'))
    writeFileSync(join(home, 'pack', 'a.txt'), 'mine')
    expect(await service.extractAll(zip, home, null)).toMatchObject({ ok: false, reason: 'failed' })
    expect(tree(home)).toEqual(['pack', 'pack (2)', 'pack (2)/a.txt', 'pack.zip', 'pack/a.txt'])
    expect(readFileSync(join(home, 'pack', 'a.txt'), 'utf8')).toBe('mine')
    expect(readFileSync(join(home, 'pack (2)', 'a.txt'), 'utf8')).toBe('good')
    expect(ending()).toMatchObject({ result: 'failed', reason: 'failed' })
  })

  it('failing with nothing written, leaves no empty folder, and passes on 7-Zip\'s reason', async () => {
    writeFileSync(zip, 'not read by the stand-in')
    exe = '7z.exe'
    vi.mocked(extractAllSeven).mockImplementation(async (_exe, _p, into) => {
      mkdirSync(join(into, 'empty'))
      return { ok: false, reason: 'password', message: 'ERROR: Wrong password' }
    })
    const out = await service.extractAll(zip, home, null)
    expect(out).toEqual({ ok: false, reason: 'password', message: 'ERROR: Wrong password' })
    expect(atEnd).toEqual(['pack.zip'])
    expect(ending()).toMatchObject({ result: 'failed', reason: 'password', message: 'ERROR: Wrong password' })
  })

  it('with every name taken, refuses and touches nothing', async () => {
    writeZip({ 'a.txt': 'a' })
    mkdirSync(join(home, 'pack'))
    for (let n = 2; n <= 99; n += 1) mkdirSync(join(home, `pack (${n})`))
    writeFileSync(join(home, 'pack (99)', 'mine.txt'), 'mine')
    const before = tree(home)
    expect(await service.extractAll(zip, home, null)).toEqual({ ok: false, reason: 'failed' })
    expect(tree(home)).toEqual(before)
    expect(events[0]).toMatchObject({ archive: 'refused' })
  })

  it('is refused as busy while another job is up, and makes no folder', async () => {
    writeZip({ 'a.txt': 'a' })
    jobs.begin({ archive: 'other.zip', dest: home })
    expect(await service.extractAll(zip, home, null)).toEqual({ ok: false, reason: 'busy' })
    expect(await service.extractDir(null, zip, 'a.txt', true)).toEqual({ ok: false, reason: 'busy' })
    expect(tree(home)).toEqual(['pack.zip'])
  })
})

describe('a folder of an archive, beside it', () => {
  /** A folder of the same name with a file of the user's in it. */
  function taken(): string[] {
    mkdirSync(join(home, 'docs'))
    writeFileSync(join(home, 'docs', 'a.txt'), 'mine')
    return tree(home)
  }

  it('lands under a free name, with no staging folder left', async () => {
    writeZip({ 'x/docs/a.txt': 'new', 'x/other.txt': 'no' })
    taken()
    const out = await service.extractDir(null, zip, 'x\\docs/', true)
    expect(out).toEqual({ ok: true, path: join(home, 'docs (2)') })
    expect(tree(home)).toEqual(['docs', 'docs (2)', 'docs (2)/a.txt', 'docs/a.txt', 'pack.zip'])
    expect(readFileSync(join(home, 'docs', 'a.txt'), 'utf8')).toBe('mine')
    expect(kinds()).toEqual(['start', 'end'])
    expect(granted).toEqual([])
  })

  it('cancelled half way, removes only its staging folder, then ends', async () => {
    writeZip({ 'docs/a.txt': 'new', 'docs/b.txt': 'new', 'docs/c.txt': 'new' })
    const before = taken()
    const pressed = cancelAtFirstProgress()
    expect(await service.extractDir(null, zip, 'docs', true)).toEqual({ ok: false, reason: 'cancelled' })
    expect(await pressed.answer).toBe(true)
    expect(atEnd).toEqual(before)
    expect(readFileSync(join(home, 'docs', 'a.txt'), 'utf8')).toBe('mine')
    expect(ending()).toMatchObject({ result: 'cancelled' })
  })

  it('failing half way, leaves the folder as it was before', async () => {
    writeZip({ 'docs/a.txt': 'new', 'docs/b.txt': LONG })
    spoil('docs/b.txt')
    const before = taken()
    expect(await service.extractDir(null, zip, 'docs', true)).toMatchObject({ ok: false, reason: 'failed' })
    expect(atEnd).toEqual(before)
    expect(readFileSync(join(home, 'docs', 'a.txt'), 'utf8')).toBe('mine')
  })

  it('takes a killed and a failed 7-Zip apart, and cleans up after both', async () => {
    writeFileSync(zip, 'not read by the stand-in')
    exe = '7z.exe'
    vi.mocked(extractSevenSubtree).mockImplementation(async (_exe, _p, entry, dir, _pw, watch) => {
      mkdirSync(join(dir, entry))
      writeFileSync(join(dir, entry, 'half.bin'), 'half')
      watch?.onProgress?.(40, 'half.bin')
      return { ok: false, reason: 'failed', message: 'ERROR: disk' }
    })
    const before = taken()
    expect(await service.extractDir(null, zip, 'docs', true)).toEqual({
      ok: false,
      reason: 'failed',
      message: 'ERROR: disk'
    })
    expect(atEnd).toEqual(before)
    cancelAtFirstProgress()
    expect(await service.extractDir(null, zip, 'docs', true)).toEqual({ ok: false, reason: 'cancelled' })
    expect(atEnd).toEqual(before)
  })
})

describe('a remembered password', () => {
  it('reaches 7-Zip on both routes, and one typed after the service was made counts', async () => {
    writeFileSync(zip, 'not read by the stand-in')
    exe = '7z.exe'
    passwords.set(zip, 'secret')
    vi.mocked(extractAllSeven).mockResolvedValue({ ok: false, reason: 'failed', message: '' })
    vi.mocked(extractSevenSubtree).mockResolvedValue({ ok: false, reason: 'failed', message: '' })
    await service.extractAll(zip, home, null)
    await service.extractDir(null, zip, 'docs', true)
    expect(vi.mocked(listSeven).mock.calls.map((c) => c[2])).toEqual(['secret', 'secret'])
    expect(vi.mocked(extractAllSeven).mock.calls[0][3]).toBe('secret')
    expect(vi.mocked(extractSevenSubtree).mock.calls[0][4]).toBe('secret')
  })
})

describe('a folder of an archive, as a temp copy', () => {
  it('opens no window, and grants the copy it made in the run folder', async () => {
    writeZip({ 'docs/a.txt': 'a' })
    const out = await service.extractDir(null, zip, 'docs')
    if (!out.ok) throw new Error(out.reason)
    expect(temp.owns(out.path)).toBe(true)
    expect(tree(out.path)).toEqual(['a.txt'])
    expect(granted).toEqual([out.path])
    expect(events).toEqual([])
    expect(tree(home)).toEqual(['pack.zip'])
  })

  it('for a drag, uses one slot of the member folder again and grants nothing', async () => {
    writeZip({ 'docs/a.txt': 'a' })
    const first = await service.extractDirTemp(zip, 'docs/', 1)
    expect(first && readFileSync(join(first, 'a.txt'), 'utf8')).toBe('a')
    expect(await service.extractDirTemp(zip, 'docs', 1)).toBe(first)
    expect(granted).toEqual([])
    expect(events).toEqual([])
  })

  it('asks the wall: an archive that may not be read gives nothing', async () => {
    writeZip({ 'docs/a.txt': 'a' })
    mayRead = false
    expect(await service.extractDirTemp(zip, 'docs', 1)).toBeNull()
    expect(existsSync(temp.dir) ? tree(temp.dir).filter((p) => p.endsWith('a.txt')) : []).toEqual([])
    mayRead = true
    expect(await service.extractDirTemp(zip, '/', 1)).toBeNull()
  })
})
