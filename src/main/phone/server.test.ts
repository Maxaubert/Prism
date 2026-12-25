import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'fs'
import { request } from 'http'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import type { MediaInfo } from '../ffmpeg'
import type { ArchiveListing, TextRead } from '@shared/types'
import { matchesQuery, parseQuery } from '@shared/searchQuery'
import type { ComicOpen } from '../comic'
import { HlsJobs } from './jobs'
import { emptyState, forget } from './pairing'
import { PhoneServer, type PhoneDeps } from './server'
import { fakeFfmpeg } from './testing/fakeFfmpeg'

/** Every file stream opened through fs, so a test can see each one closed. */
const streams = vi.hoisted(() => [] as Array<{ destroyed: boolean }>)
vi.mock('fs', async (original) => {
  const fs = await original<typeof import('fs')>()
  const createReadStream = ((...a: Parameters<typeof fs.createReadStream>) => {
    const s = fs.createReadStream(...a)
    streams.push(s)
    return s
  }) as typeof fs.createReadStream
  return { ...fs, createReadStream }
})

/**
 * The server over real loopback http: every route the phone page will call,
 * the wall in front of each, and pairing's single use and rate limit. The
 * deps are stubs so nothing here reaches main's real listing or fsmedia.
 */

let dir: string
let renderer: string
/** A picture OUTSIDE the phone's root, that only a grant can let through. */
let picOutside: string
/** What the text route handed main's own servable set. */
let servable: string[]
/** The folders each phone has listed, as the real `phoneAccess` keeps them:
 *  a test that takes a phone's access away clears its entry. */
let listed = new Map<string, Set<string>>()
/** Phones whose access was released (forgotten). */
let released: string[] = []
/** A second folder on the PC, open in no tab, that a phone can walk to. */
let otherRoot: string
/** Where the fake comic opener unpacks and the fake extractor writes: OUTSIDE
 *  the root, the way userData and temp are, so only a grant lets them through. */
let cache: string
/** The password the last comic or archive dep call was handed. */
let lastPw: string | undefined
let server: PhoneServer
let port: number
let changes = 0
/** The server's clock, so a test can let days pass. */
let clock = 1000
let logged: string[] = []
let positions = new Map<string, Record<string, unknown>>()
/** The server holds this object, so a test can swap one dep for a failing one. */
let deps: PhoneDeps

/** What main's cached probe would say: the same h264 picture in both files,
 *  AAC in the mp4 and Dolby in the mkv, and nothing for a file that is not there. */
const probeOf = (p: string): MediaInfo | null => {
  const name = p.toLowerCase()
  if (!name.endsWith('clip.mp4') && !name.endsWith('clip.mkv')) return null
  const codec = name.endsWith('.mkv') ? 'ac3' : 'aac'
  const audio = { index: 1, title: '', codec, channels: 2, layout: 'stereo', language: 'eng', duration: 10 }
  // The mkv carries a second track (#120), so a pick has something to pick.
  const commentary = { index: 2, title: 'Commentary', codec: 'aac', channels: 2, layout: 'stereo', language: 'eng', duration: 10 }
  return {
    audio,
    tracks: name.endsWith('.mkv') ? [audio, commentary] : [audio],
    videoCodec: 'h264',
    video: { width: 1920, height: 1080, pixFmt: 'yuv420p', transfer: 'bt709' },
    fps: 24,
    duration: 10
  }
}

const listing = (files: string[]) => ({
  folders: [],
  files: files.map((f) => ({
    path: join(dir, f),
    name: f,
    ext: '.mp4',
    kind: 'video' as const,
    size: 4,
    mtimeMs: 0
  }))
})

beforeEach(async () => {
  clock = 1000
  logged = []
  positions = new Map()
  dir = mkdtempSync(join(tmpdir(), 'prism-phone-'))
  renderer = join(dir, 'renderer')
  mkdirSync(join(renderer, 'assets'), { recursive: true })
  writeFileSync(join(renderer, 'phone.html'), '<html>phone</html>')
  writeFileSync(join(renderer, 'assets', 'a.js'), 'console.log(1)')
  writeFileSync(join(renderer, 'assets', 'w.mjs'), 'export {}')
  writeFileSync(join(dir, 'clip.mp4'), 'abcd')
  writeFileSync(join(dir, 'clip.mkv'), 'abcd')
  const outside = mkdtempSync(join(tmpdir(), 'prism-phone-outside-'))
  picOutside = join(outside, 'pic.png')
  writeFileSync(picOutside, 'png')
  servable = []
  otherRoot = mkdtempSync(join(tmpdir(), 'prism-phone-other-'))
  writeFileSync(join(otherRoot, 'clip.mp4'), 'abcd')
  listed = new Map()
  released = []
  cache = mkdtempSync(join(tmpdir(), 'prism-phone-cache-'))
  lastPw = undefined
  deps = {
    rendererDir: renderer,
    media: async (req) => {
      const p = decodeURIComponent(new URL(req.url).pathname).slice(1)
      const range = req.headers.get('range')
      if (range) return new Response('bc', { status: 206, headers: { 'Content-Range': 'bytes 1-2/4' } })
      // The wall under test is the SERVER's; serveMedia is faked, and it
      // answers for the picture outside the root as it would once main
      // had it in its servable set.
      const ok = p.endsWith('clip.mp4') || p.endsWith('pic.png') || p.endsWith('.jpg')
      return new Response(ok ? 'abcd' : null, { status: ok ? 200 : 404 })
    },
    listDir: async () => listing(['clip.mp4']),
    // The app hands the route main's own `searchFiles`; here it is that
    // function's grammar over the folder's two files, so what the test is
    // about is the route and its wall rather than the walk.
    search: async (root, query) => {
      const terms = parseQuery(query)
      if (!terms.length) return { hits: [], truncated: false }
      // A walk somebody else's search cancelled. Main answers those with no
      // hits AND a flag, and the flag is the only thing telling the phone
      // that this is not "nothing matches" - so the route has to carry it.
      if (query === 'cancelled') return { hits: [], truncated: false, superseded: true }
      return {
        hits: ['clip.mp4', 'clip.mkv']
          .filter((n) => matchesQuery(n, terms))
          .map((n) => ({ path: join(root, n), name: n, kind: 'video' as const, dir: '' })),
        truncated: false
      }
    },
    // The desktop Explorer's rule (`phoneAccess.ts`), per phone: a listed
    // folder and its direct entries.
    access: {
      listed: (token, d) => {
        const set = listed.get(token) ?? new Set<string>()
        set.add(d.toLowerCase())
        listed.set(token, set)
      },
      may: (token, p) => {
        const set = listed.get(token)
        return !!set && (set.has(p.toLowerCase()) || set.has(dirname(p).toLowerCase()))
      },
      release: (token) => {
        listed.delete(token)
        released.push(token)
      },
      // A folder called "on-a-share" stands for a mapped network drive.
      local: async (p) => !/on-a-share/i.test(p)
    },
    places: async () => ({
      quick: [{ name: 'Downloads', path: 'C:\\Users\\max\\Downloads', known: 'downloads' }],
      drives: [{ name: 'C:', path: 'C:\\', label: 'Windows', total: 100, free: 40 }]
    }),
    subsFor: async () => [{ path: join(dir, 'clip.srt'), label: 'English' }],
    readSubs: async () => 'WEBVTT\n',
    probe: async (p) => probeOf(p),
    readText: async (p): Promise<TextRead> =>
      p.endsWith('.md') ? { text: '![x](pic.png)' } : p.endsWith('.bin') ? { error: 'unreadable' } : { text: 'hello' },
    docHtml: async (p) => (p.endsWith('.docx') ? '<p>doc</p>' : null),
    docImages: async () => [picOutside],
    isMarkdown: (p) => p.endsWith('.md'),
    grantServable: (paths) => {
      servable.push(...paths)
    },
    // Two pages unpacked under a cache directory, one of them a folder down,
    // which is what a real .cbz with chapters looks like: the grant has to be
    // the whole directory, not the first page's parent.
    comicOpen: async (
      _p,
      password
    ): Promise<ComicOpen | { error: 'password' | 'failed' | 'empty' }> => {
      lastPw = password
      if (password === 'wrong') return { error: 'password' }
      const d = join(cache, 'comics', 'abc')
      mkdirSync(join(d, 'ch2'), { recursive: true })
      writeFileSync(join(d, 'p1.jpg'), 'jpg')
      writeFileSync(join(d, 'ch2', 'p2.jpg'), 'jpg')
      return { dir: d, pages: [join(d, 'p1.jpg'), join(d, 'ch2', 'p2.jpg')] }
    },
    archiveList: async (_p, password): Promise<ArchiveListing> => {
      lastPw = password
      if (password === 'wrong') return { ok: false, reason: 'password' }
      return {
        ok: true,
        entries: [{ path: 'inner/pic.png', name: 'pic.png', dir: false, size: 3 }]
      }
    },
    archiveExtract: async (_p, entry, password) => {
      lastPw = password
      // A film inside the zip too: its stream must pass the same grant (#533).
      if (entry === 'inner/clip.mkv') {
        const film = join(cache, 'extracted', 'clip.mkv')
        mkdirSync(join(cache, 'extracted'), { recursive: true })
        writeFileSync(film, 'abcd')
        return { ok: true, path: film, kind: 'video' }
      }
      if (entry !== 'inner/pic.png') return { ok: false, reason: 'failed' }
      const out = join(cache, 'extracted', 'pic.png')
      mkdirSync(join(cache, 'extracted'), { recursive: true })
      writeFileSync(out, 'png')
      return { ok: true, path: out, kind: 'image' }
    },
    isArchive: (p) => p.endsWith('.zip'),
    isComic: (p) => p.endsWith('.cbz'),
    // A real HlsJobs on the fake ffmpeg: the routes are the thing under test,
    // and a stubbed jobs class would only prove the stub.
    jobs: new HlsJobs({ ffmpeg: 'f', baseDir: join(dir, 'hls'), spawn: fakeFfmpeg().spawn }),
    onChange: () => {
      changes += 1
    },
    log: (l) => logged.push(l),
    // A thumbnail for the png fixture and nothing else: the route is under
    // test, not ffmpeg.
    thumb: async (p) => {
      const clear = p.toLowerCase().endsWith('.png')
      if (!clear && !p.toLowerCase().endsWith('.jpg')) return null
      // A picture that can be clear is a WebP with its alpha (#477).
      const out = join(cache, clear ? 'thumb.webp' : 'thumb.jpg')
      mkdirSync(cache, { recursive: true })
      writeFileSync(out, clear ? 'webpbytes' : 'jpegbytes')
      return out
    },
    positions: {
      get: async (p) => positions.get(p.toLowerCase()) ?? null,
      set: (p, patch) => {
        const key = p.toLowerCase()
        const next = { ...(positions.get(key) ?? {}), ...patch } as Record<string, unknown>
        if (next.t === null) delete next.t
        if (Object.keys(next).length) positions.set(key, next)
        else positions.delete(key)
      }
    },
    loopbackOnly: true,
    now: () => clock
  }
  server = new PhoneServer(deps, emptyState())
  port = await server.start(0)
})

afterEach(async () => {
  await server.stop()
  rmSync(dir, { recursive: true, force: true })
  rmSync(join(picOutside, '..'), { recursive: true, force: true })
  rmSync(cache, { recursive: true, force: true })
  rmSync(otherRoot, { recursive: true, force: true })
})

const url = (p: string) => `http://127.0.0.1:${port}${p}`

/**
 * `fetch` resolves dot segments BEFORE the request leaves, so a climb sent
 * through it arrives as the plain path it climbs to. The raw request line is
 * what a hand-written client (or curl --path-as-is) sends, and what the
 * server must refuse on its own.
 */
function rawStatus(path: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const r = request({ host: '127.0.0.1', port, path, method: 'GET' }, (res) => {
      res.resume()
      res.on('end', () => resolve(res.statusCode ?? 0))
    })
    r.on('error', reject)
    r.end()
  })
}

/** A phone paired from the PC's folder, which it then lists: the first thing
 *  the page does, and what lets it read the files there. */
async function pair(): Promise<string> {
  const { code } = server.issue(dir)
  const r = await fetch(url('/pair'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code, name: 'Test phone' })
  })
  expect(r.status).toBe(200)
  // The token is in the cookie and nowhere in the body (2026-11-20).
  const j = (await r.json()) as { token?: string; here: string | null }
  expect(j.here).toBe(dir)
  expect(j.token).toBeUndefined()
  const token = cookieToken(r)
  const l = await fetch(url(`/api/dir?path=${encodeURIComponent(dir)}`), { headers: { cookie: `prism_phone=${token}` } })
  expect(l.status).toBe(200)
  return token
}

/** The token a /pair answer set in its cookie, after checking the cookie's flags. */
function cookieToken(r: Response): string {
  const c = r.headers.get('set-cookie') ?? ''
  expect(c).toMatch(/HttpOnly/)
  expect(c).toMatch(/SameSite=Strict/)
  expect(c).toMatch(/Max-Age=2592000/)
  const m = /^prism_phone=([0-9a-f]+);/.exec(c)
  expect(m).not.toBeNull()
  return m![1]
}

/** What a browser sends once it holds the cookie. */
const as = (token: string): { headers: { cookie: string } } => ({
  headers: { cookie: `prism_phone=${token}` }
})
/** The phone's key on the PC (grants, jobs, the watching list): not its token. */
const idOf = (token: string): string => server.state.phones.find((p) => p.token === token)!.id

describe('PhoneServer', () => {
  it('serves the page and its assets, and nothing above the renderer dir', async () => {
    expect(await (await fetch(url('/'))).text()).toBe('<html>phone</html>')
    expect(await (await fetch(url('/?code=ABC'))).text()).toBe('<html>phone</html>')
    expect((await fetch(url('/assets/a.js'))).status).toBe(200)
    // pdf.js's worker is an .mjs (#106): a module worker is REFUSED by the
    // browser unless it arrives as JavaScript, and it did not, silently.
    const mjs = await fetch(url('/assets/w.mjs'))
    expect(mjs.status).toBe(200)
    expect(mjs.headers.get('content-type')).toBe('text/javascript; charset=utf-8')
    // A climb that resolves to the index page is the index page, which is
    // public anyway; one that lands ABOVE the renderer dir is refused.
    expect(await rawStatus('/assets/../../clip.mp4')).toBe(404)
    expect(await rawStatus('/assets/..%2F..%2Fclip.mp4')).toBe(404)
    expect(await rawStatus('/..%5Cclip.mp4')).toBe(404)
    expect((await fetch(url('/assets/missing.js'))).status).toBe(404)
  })

  it('pairs once and refuses a spent code', async () => {
    const token = await pair()
    expect(token).toMatch(/^[0-9a-f]{64}$/)
    expect(idOf(token)).not.toBe(token)
    expect(changes).toBeGreaterThan(0)
    const { code } = server.issue(dir)
    const first = await fetch(url('/pair'), { method: 'POST', body: JSON.stringify({ code, name: 'x' }) })
    expect(first.status).toBe(200)
    const again = await fetch(url('/pair'), { method: 'POST', body: JSON.stringify({ code, name: 'x' }) })
    expect(again.status).toBe(403)
  })

  it('takes the token from the cookie only: not the url, not a header (2026-11-20)', async () => {
    const token = await pair()
    expect((await fetch(url('/api/me'), as(token))).status).toBe(200)
    expect((await fetch(url(`/api/me?t=${token}`))).status).toBe(401)
    expect((await fetch(url('/api/me'), { headers: { authorization: `Bearer ${token}` } })).status).toBe(401)
    const m = encodeURIComponent(join(dir, 'clip.mp4'))
    expect((await fetch(url(`/m/${m}?t=${token}`))).status).toBe(401)
    // The cookie among others still counts.
    const other = { headers: { cookie: `a=1; prism_phone=${token}; b=2` } }
    expect((await fetch(url('/api/me'), other)).status).toBe(200)
  })

  it('forgets a phone unused for 30 days: it sees the pairing screen again', async () => {
    const token = await pair()
    clock += 29 * 86_400_000
    const r = await fetch(url('/api/me'), as(token))
    expect(r.status).toBe(200) // in use, so not idle
    const fresh = cookieToken(r) // a phone in use rotates on the way
    clock += 31 * 86_400_000
    expect((await fetch(url('/api/me'), as(fresh))).status).toBe(401)
    expect(server.state.phones).toHaveLength(0)
    expect(released).toHaveLength(1) // its grants went with it
  })

  it('gives a phone in use a new cookie about once a day, and the old token stops working shortly after', async () => {
    const token = await pair()
    const id = idOf(token)
    const quiet = await fetch(url('/api/me'), as(token))
    expect(quiet.headers.get('set-cookie')).toBeNull() // not a day yet
    clock += 86_400_000
    const before = changes
    const r = await fetch(url('/api/me'), as(token))
    expect(r.status).toBe(200)
    const fresh = cookieToken(r)
    expect(fresh).not.toBe(token)
    expect(changes).toBeGreaterThan(before) // saved
    expect(idOf(fresh)).toBe(id) // the same phone: its grants are kept
    // A request already in flight on the old token still lands, without a third
    // token, and is handed the current cookie again (#228): the answer that
    // carried it first may never have reached the phone.
    const saved = changes
    const late = await fetch(url('/api/me'), as(token))
    expect(late.status).toBe(200)
    expect(cookieToken(late)).toBe(fresh)
    expect(changes).toBe(saved) // nothing new to save
    expect((await fetch(url('/api/me'), as(fresh))).headers.get('set-cookie')).toBeNull()
    expect((await fetch(url('/api/dir?path=' + encodeURIComponent(dir)), as(fresh))).status).toBe(200)
    clock += 10 * 60_000
    expect((await fetch(url('/api/me'), as(token))).status).toBe(401)
    expect((await fetch(url('/api/me'), as(fresh))).status).toBe(200)
  })

  /** Ask for `path` and hang up: at once, or after the first bytes arrive. */
  function hangUp(path: string, token: string, when: 'asked' | 'reading'): Promise<void> {
    return new Promise((resolve, reject) => {
      const r = request({ host: '127.0.0.1', port, path, headers: as(token).headers }, (res) => {
        res.once('data', () => {
          r.destroy()
          resolve()
        })
      })
      r.on('error', () => undefined)
      r.on('close', () => (when === 'asked' ? resolve() : undefined))
      r.end()
      if (when === 'asked') void vi.waitFor(() => expect(asked).toBe(true), 5000).then(() => r.destroy(), reject)
    })
  }
  let asked = false
  const big = Buffer.alloc(8 * 1024 * 1024, 1)

  it('opens no file for a phone that hung up while the answer was being made', async () => {
    const token = await pair()
    asked = false
    let finish = (): void => undefined
    const made = new Promise<void>((done) => (finish = done))
    const pic = join(cache, 'big.jpg')
    writeFileSync(pic, big)
    let answered = false
    deps.thumb = async () => {
      asked = true
      await made
      answered = true
      return pic
    }
    streams.length = 0
    await hangUp(`/api/thumb?path=${encodeURIComponent(join(dir, 'a.jpg'))}`, token, 'asked')
    await new Promise((r) => setTimeout(r, 50)) // the server hears the close
    finish()
    await vi.waitFor(() => expect(answered).toBe(true))
    await new Promise((r) => setTimeout(r, 100))
    expect(streams.filter((s) => !s.destroyed)).toHaveLength(0)
  })

  it('lets go of the media body when the phone hung up before it came', async () => {
    const token = await pair()
    asked = false
    let finish = (): void => undefined
    const ready = new Promise<void>((done) => (finish = done))
    const cancelled = vi.fn()
    deps.media = async () => {
      asked = true
      await ready
      return new Response(new ReadableStream({ pull: (c) => c.enqueue(new Uint8Array(65536)), cancel: cancelled }))
    }
    await hangUp(`/m/${encodeURIComponent(join(dir, 'clip.mp4'))}`, token, 'asked')
    await new Promise((r) => setTimeout(r, 50))
    finish()
    await vi.waitFor(() => expect(cancelled).toHaveBeenCalled(), 3000)
  })

  it('closes a file of the page itself when the phone hangs up half way', async () => {
    writeFileSync(join(renderer, 'assets', 'big.js'), big)
    streams.length = 0
    await hangUp('/assets/big.js', '', 'reading')
    await vi.waitFor(() => {
      expect(streams).toHaveLength(1)
      expect(streams[0].destroyed).toBe(true)
    }, 3000)
  })

  it('sends the page and its assets with a content policy and nosniff', async () => {
    for (const p of ['/', '/assets/a.js', '/assets/w.mjs']) {
      const r = await fetch(url(p))
      const csp = r.headers.get('content-security-policy') ?? ''
      expect(csp).toContain("default-src 'self'")
      expect(csp).toContain("frame-ancestors 'none'")
      expect(csp).toMatch(/script-src 'self' 'wasm-unsafe-eval'(;|$)/)
      expect(r.headers.get('x-content-type-options')).toBe('nosniff')
    }
  })

  it('keeps what a phone may read across a rotation', async () => {
    const token = await pair()
    const file = `/m/${encodeURIComponent(join(dir, 'clip.mp4'))}`
    expect((await fetch(url(file), as(token))).status).toBe(200)
    clock += 86_400_000
    const r = await fetch(url(file), as(token))
    expect(r.status).toBe(200)
    expect((await fetch(url(file), as(cookieToken(r)))).status).toBe(200)
  })

  it('refuses a pair that is not a POST, or not JSON', async () => {
    expect((await fetch(url('/pair'))).status).toBe(405)
    expect((await fetch(url('/pair'), { method: 'POST', body: 'soup' })).status).toBe(400)
    expect((await fetch(url('/pair'), { method: 'POST', body: '{"name":"x"}' })).status).toBe(400)
    const nul = await fetch(url('/pair'), { method: 'POST', body: 'null' })
    expect([nul.status, await nul.json()]).toEqual([400, { error: 'no code' }])
  })

  it('answers 413 to an oversized pair body instead of dropping the socket', async () => {
    const body = JSON.stringify({ code: 'ABCDEF', name: 'x'.repeat(8000) })
    const r = await fetch(url('/pair'), { method: 'POST', body })
    expect(r.status).toBe(413)
    expect(await r.json()).toEqual({ error: 'too large' })
  })

  it('a paired phone scanning another code keeps its token and moves to its folder', async () => {
    const token = await pair()
    const { code } = server.issue(otherRoot)
    const r = await fetch(url('/pair'), {
      method: 'POST',
      headers: { cookie: `prism_phone=${token}` },
      body: JSON.stringify({ code, name: 'Test phone' })
    })
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ here: otherRoot })
    expect(cookieToken(r)).toBe(token)
    expect(server.state.phones).toHaveLength(1)
  })

  it('walls every api route behind the token', async () => {
    expect((await fetch(url('/api/me'))).status).toBe(401)
    expect((await fetch(url(`/api/dir?path=${encodeURIComponent(dir)}`))).status).toBe(401)
    expect((await fetch(url(`/m/${encodeURIComponent(join(dir, 'clip.mp4'))}`))).status).toBe(401)
    expect((await fetch(url('/api/me'), { headers: { cookie: 'prism_phone=nope' } })).status).toBe(401)
  })

  it('never lists or reads a folder that is really on another computer (2026-10-15)', async () => {
    const token = await pair()
    const auth = { cookie: `prism_phone=${token}` }
    const share = join(dir, 'on-a-share')
    mkdirSync(share, { recursive: true })
    writeFileSync(join(share, 'x.mp4'), 'x')
    expect((await fetch(url(`/api/dir?path=${encodeURIComponent(share)}`), { headers: auth })).status).toBe(403)
    // Even granted some other way, a read is refused.
    listed.get(idOf(token))?.add(share.toLowerCase())
    const file = join(share, 'x.mp4')
    expect((await fetch(url(`/api/stat?path=${encodeURIComponent(file)}`), { headers: auth })).status).toBe(403)
    expect((await fetch(url(`/m/${encodeURIComponent(file)}`), as(token))).status).toBe(403)
  })

  it('refuses a request a proxy forwarded from outside the network (#406)', async () => {
    const token = await pair()
    const auth = { cookie: `prism_phone=${token}` }
    const at = url(`/api/dir?path=${encodeURIComponent(dir)}`)
    expect((await fetch(at, { headers: { ...auth, 'x-forwarded-for': '192.168.1.20' } })).status).toBe(200)
    expect((await fetch(at, { headers: { ...auth, 'x-forwarded-for': '192.168.1.20, 8.8.8.8' } })).status).toBe(403)
    expect((await fetch(url('/'), { headers: { 'x-real-ip': '8.8.8.8' } })).status).toBe(403)
  })

  it('answers me, dir, subs and media for a paired phone', async () => {
    const token = await pair()
    const auth = { cookie: `prism_phone=${token}` }
    // `name` is the PHONE's; `here` is the folder it is in (2026-10-14).
    expect(await (await fetch(url('/api/me'), { headers: auth })).json()).toEqual({
      name: 'Test phone',
      here: dir
    })
    const d = (await (
      await fetch(url(`/api/dir?path=${encodeURIComponent(dir)}`), { headers: auth })
    ).json()) as { files: unknown[] }
    expect(d.files).toHaveLength(1)
    const subs = (await (
      await fetch(url(`/api/subs?path=${encodeURIComponent(join(dir, 'clip.mp4'))}`), { headers: auth })
    ).json()) as unknown[]
    expect(subs).toHaveLength(1)
    const vtt = await (
      await fetch(url(`/api/subs/read?path=${encodeURIComponent(join(dir, 'clip.srt'))}`), { headers: auth })
    ).text()
    expect(vtt).toBe('WEBVTT\n')
    const m = await fetch(url(`/m/${encodeURIComponent(join(dir, 'clip.mp4'))}`), as(token))
    expect(m.status).toBe(200)
    // A file is never a page on the phone's origin (review, 2026-10-14).
    expect(m.headers.get('content-security-policy')).toMatch(/^sandbox;/)
    expect(m.headers.get('x-content-type-options')).toBe('nosniff')
    expect(await m.text()).toBe('abcd')
    const r = await fetch(url(`/m/${encodeURIComponent(join(dir, 'clip.mp4'))}`), {
      headers: { range: 'bytes=1-2', cookie: `prism_phone=${token}` }
    })
    expect(r.status).toBe(206)
    expect(r.headers.get('content-range')).toBe('bytes 1-2/4')
    expect(server.watching()).toEqual([idOf(token)])
    expect((await fetch(url('/api/nope'), { headers: auth })).status).toBe(404)
  })

  const api = (token: string, name: string, file: string): Promise<Response> =>
    fetch(url(`/api/${name}?path=${encodeURIComponent(join(dir, file))}`), {
      headers: { cookie: `prism_phone=${token}` }
    })

  it('reads text and grants a markdown its own pictures to this phone only', async () => {
    const a = await pair()
    const b = await pair()
    const t = await (await api(a, 'text', 'readme.md')).json()
    expect(t).toEqual({ text: '![x](pic.png)' })
    // Main's own wall learned about the picture too, once.
    expect(servable).toEqual([picOutside])
    expect((await fetch(url(`/m/${encodeURIComponent(picOutside)}`), as(a))).status).toBe(200)
    expect((await fetch(url(`/m/${encodeURIComponent(picOutside)}`), as(b))).status).toBe(403)
    // Forgetting the phone takes its grants with it.
    server.dropGrants(idOf(a))
    expect((await fetch(url(`/m/${encodeURIComponent(picOutside)}`), as(a))).status).toBe(403)
  })

  it('a plain text file grants nothing, and an unreadable one says so', async () => {
    const a = await pair()
    expect(await (await api(a, 'text', 'notes.txt')).json()).toEqual({ text: 'hello' })
    expect(servable).toEqual([])
    expect((await fetch(url(`/m/${encodeURIComponent(picOutside)}`), as(a))).status).toBe(403)
    expect(await (await api(a, 'text', 'blob.bin')).json()).toEqual({ error: 'unreadable' })
  })

  it('converts a document, and 404s one it cannot', async () => {
    const a = await pair()
    const d = await api(a, 'doc', 'a.docx')
    expect(d.status).toBe(200)
    expect(await d.json()).toEqual({ html: '<p>doc</p>' })
    expect((await api(a, 'doc', 'a.xyz')).status).toBe(404)
  })

  it('walls text and doc behind the token and the root', async () => {
    expect((await fetch(url(`/api/text?path=${encodeURIComponent(join(dir, 'readme.md'))}`))).status).toBe(401)
    expect((await fetch(url(`/api/doc?path=${encodeURIComponent(join(dir, 'a.docx'))}`))).status).toBe(401)
    const a = await pair()
    const auth = { cookie: `prism_phone=${a}` }
    expect((await fetch(url('/api/text?path=C%3A%5CWindows%5Creadme.md'), { headers: auth })).status).toBe(403)
    expect((await fetch(url('/api/doc?path=C%3A%5CWindows%5Ca.docx'), { headers: auth })).status).toBe(403)
    // A markdown outside the root grants nothing on the way to its 403.
    expect(servable).toEqual([])
    expect((await fetch(url(`/m/${encodeURIComponent(picOutside)}`), as(a))).status).toBe(403)
  })

  it('opens a comic and grants its whole page directory to this phone only', async () => {
    const a = await pair()
    const b = await pair()
    const r = await api(a, 'comic', 'b.cbz')
    expect(r.status).toBe(200)
    const c = (await r.json()) as { pages: string[] }
    expect(c.pages).toHaveLength(2)
    expect(lastPw).toBe('')
    // Both pages, the one a folder down included, and nothing beside the
    // directory: `abcd` shares a prefix with `abc` and is not under it.
    for (const page of c.pages) {
      expect((await fetch(url(`/m/${encodeURIComponent(page)}`), as(a))).status).toBe(200)
      expect((await fetch(url(`/m/${encodeURIComponent(page)}`), as(b))).status).toBe(403)
    }
    const beside = join(cache, 'comics', 'abcd', 'p1.jpg')
    expect((await fetch(url(`/m/${encodeURIComponent(beside)}`), as(a))).status).toBe(403)
    // Main's own wall already allows the comics directory: nothing to add.
    expect(servable).toEqual([])
  })

  it('a comic answers its own failures in the IPC shape, with the password passed along', async () => {
    const a = await pair()
    const r = await fetch(url(`/api/comic?path=${encodeURIComponent(join(dir, 'b.cbz'))}&pw=wrong`), {
      headers: { cookie: `prism_phone=${a}` }
    })
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ error: 'password' })
    expect(lastPw).toBe('wrong')
    // A file that is not a comic never reaches the opener.
    lastPw = 'untouched'
    expect(await (await api(a, 'comic', 'clip.mp4')).json()).toEqual({ error: 'failed' })
    expect(lastPw).toBe('untouched')
  })

  it('lists an archive and extracts one member for viewing, granted to this phone only', async () => {
    const a = await pair()
    const b = await pair()
    const l = (await (await api(a, 'archive', 'z.zip')).json()) as ArchiveListing
    expect(l.ok).toBe(true)
    expect(lastPw).toBeUndefined()
    const zip = encodeURIComponent(join(dir, 'z.zip'))
    const x = (await (
      await fetch(url(`/api/archive/extract?path=${zip}&entry=${encodeURIComponent('inner/pic.png')}`), {
        headers: { cookie: `prism_phone=${a}` }
      })
    ).json()) as { ok: true; path: string; kind: string }
    expect(x.ok).toBe(true)
    expect(x.kind).toBe('image')
    expect((await fetch(url(`/m/${encodeURIComponent(x.path)}`), as(a))).status).toBe(200)
    expect((await fetch(url(`/m/${encodeURIComponent(x.path)}`), as(b))).status).toBe(403)
    server.dropGrants(idOf(a))
    expect((await fetch(url(`/m/${encodeURIComponent(x.path)}`), as(a))).status).toBe(403)
  })

  it('an archive passes the password along and answers failures in the IPC shape', async () => {
    const a = await pair()
    const auth = { cookie: `prism_phone=${a}` }
    const zip = encodeURIComponent(join(dir, 'z.zip'))
    const l = await fetch(url(`/api/archive?path=${zip}&pw=wrong`), { headers: auth })
    expect(l.status).toBe(200)
    expect(await l.json()).toEqual({ ok: false, reason: 'password' })
    expect(lastPw).toBe('wrong')
    const x = await fetch(url(`/api/archive/extract?path=${zip}&entry=nope.txt&pw=secret`), { headers: auth })
    expect(await x.json()).toEqual({ ok: false, reason: 'failed' })
    expect(lastPw).toBe('secret')
    // No entry named at all is a malformed ask, not an archive answer.
    expect((await fetch(url(`/api/archive/extract?path=${zip}`), { headers: auth })).status).toBe(400)
    // A file that is not an archive never reaches 7-Zip or adm-zip.
    lastPw = 'untouched'
    expect(await (await api(a, 'archive', 'clip.mp4')).json()).toEqual({ ok: false, reason: 'failed' })
    const y = await fetch(url(`/api/archive/extract?path=${encodeURIComponent(join(dir, 'clip.mp4'))}&entry=x`), {
      headers: auth
    })
    expect(await y.json()).toEqual({ ok: false, reason: 'failed' })
    expect(lastPw).toBe('untouched')
  })

  it('walls comic and archive behind the token and the root', async () => {
    const zip = encodeURIComponent(join(dir, 'z.zip'))
    expect((await fetch(url(`/api/comic?path=${encodeURIComponent(join(dir, 'b.cbz'))}`))).status).toBe(401)
    expect((await fetch(url(`/api/archive?path=${zip}`))).status).toBe(401)
    expect((await fetch(url(`/api/archive/extract?path=${zip}&entry=inner/pic.png`))).status).toBe(401)
    const a = await pair()
    const auth = { cookie: `prism_phone=${a}` }
    lastPw = 'untouched'
    expect((await fetch(url('/api/comic?path=C%3A%5CWindows%5Cb.cbz'), { headers: auth })).status).toBe(403)
    expect((await fetch(url('/api/archive?path=C%3A%5CWindows%5Cx.zip'), { headers: auth })).status).toBe(403)
    const x = await fetch(url('/api/archive/extract?path=C%3A%5CWindows%5Cx.zip&entry=inner/pic.png'), {
      headers: auth
    })
    expect(x.status).toBe(403)
    expect(lastPw).toBe('untouched')
  })

  it('stats a file or the root itself, 404s one that is gone, and walls the rest', async () => {
    expect((await fetch(url(`/api/stat?path=${encodeURIComponent(join(dir, 'clip.mp4'))}`))).status).toBe(401)
    const a = await pair()
    const auth = { cookie: `prism_phone=${a}` }
    const stat = (p: string): Promise<Response> =>
      fetch(url(`/api/stat?path=${encodeURIComponent(p)}`), { headers: auth })
    const f = (await (await stat(join(dir, 'clip.mp4'))).json()) as Record<string, unknown>
    expect(f).toMatchObject({ size: 4, isFolder: false })
    expect(typeof f.mtimeMs).toBe('number')
    expect(await (await stat(dir)).json()).toMatchObject({ isFolder: true })
    expect((await stat(join(dir, 'gone.txt'))).status).toBe(404)
    expect((await stat('C:\\Windows\\notepad.exe')).status).toBe(403)
  })

  it('searches the folder the phone is in, and an empty query answers nothing rather than everything', async () => {
    expect((await fetch(url('/api/search?q=clip'))).status).toBe(401)
    const token = await pair()
    const auth = { cookie: `prism_phone=${token}` }
    const search = (q: string, where = dir): Promise<Response> =>
      fetch(url(`/api/search?dir=${encodeURIComponent(where)}&q=${encodeURIComponent(q)}`), { headers: auth })
    const hit = (await (await search('clip mp4')).json()) as { hits: Array<{ path: string }> }
    expect(hit.hits).toEqual([
      { path: join(dir, 'clip.mp4'), name: 'clip.mp4', kind: 'video', dir: '' }
    ])
    // A folder listing with a hole in it is not a search: no query, no hits.
    expect(await (await search('')).json()).toEqual({ hits: [], truncated: false })
    // And a superseded walk arrives saying so, rather than as an empty answer
    // the phone would draw over rows that were right.
    expect(await (await search('cancelled')).json()).toEqual({
      hits: [],
      truncated: false,
      superseded: true
    })
    // A folder this phone never listed is not searched, and neither is a share.
    expect((await search('clip', otherRoot)).status).toBe(403)
    expect((await search('clip', '\\\\nas\\films')).status).toBe(403)
    // A hit's folder is granted, as the Explorer's search grants its hits.
    listed.get(idOf(token))!.clear()
    listed.get(idOf(token))!.add(dir.toLowerCase())
    await search('clip')
    expect(listed.get(idOf(token))!.has(dirname(join(dir, 'clip.mp4')).toLowerCase())).toBe(true)
  })

  it('refuses a file in a folder the phone never listed, and anything not a local path', async () => {
    const token = await pair()
    const auth = { cookie: `prism_phone=${token}` }
    expect((await fetch(url('/api/subs?path=C%3A%5CWindows%5Ca.mp4'), { headers: auth })).status).toBe(403)
    expect((await fetch(url('/m/C%3A%5CWindows%5Cnotepad.exe'), { headers: auth })).status).toBe(403)
    expect(
      (await fetch(url(`/m/${encodeURIComponent(join(otherRoot, 'clip.mp4'))}`), as(token))).status
    ).toBe(403)
    // A share, a device path and a relative path are never listed for a phone.
    for (const bad of ['\\\\nas\\films', '\\\\?\\C:\\', 'films', ''])
      expect(
        (await fetch(url(`/api/dir?path=${encodeURIComponent(bad)}`), { headers: auth })).status
      ).toBe(403)
  })

  it('lists ANY local folder (2026-10-14), which grants it and is where the phone now is', async () => {
    const token = await pair()
    const auth = { cookie: `prism_phone=${token}` }
    const film = `/m/${encodeURIComponent(join(otherRoot, 'clip.mp4'))}`
    expect((await fetch(url(film), as(token))).status).toBe(403)
    expect(
      (await fetch(url(`/api/dir?path=${encodeURIComponent(otherRoot)}`), { headers: auth })).status
    ).toBe(200)
    expect((await fetch(url(film), as(token))).status).toBe(200)
    expect(await (await fetch(url('/api/me'), { headers: auth })).json()).toEqual({
      name: 'Test phone',
      here: otherRoot
    })
    // Another phone gains nothing from this one's walk.
    const other = await pair()
    expect((await fetch(url(film), as(other))).status).toBe(403)
  })

  it('answers the places, and the This PC page makes This PC where the phone is', async () => {
    expect((await fetch(url('/api/places'))).status).toBe(401)
    const token = await pair()
    const auth = { cookie: `prism_phone=${token}` }
    const places = await (await fetch(url('/api/places'), { headers: auth })).json()
    expect(places).toEqual({
      quick: [{ name: 'Downloads', path: 'C:\\Users\\max\\Downloads', known: 'downloads' }],
      drives: [{ name: 'C:', path: 'C:\\', label: 'Windows', total: 100, free: 40 }]
    })
    // The drawer reads the places without moving the phone; the page does.
    expect(await (await fetch(url('/api/me'), { headers: auth })).json()).toMatchObject({ here: dir })
    await fetch(url('/api/places?here=1'), { headers: auth })
    expect(await (await fetch(url('/api/me'), { headers: auth })).json()).toMatchObject({ here: null })
  })

  it('a forgotten phone keeps no access', async () => {
    const token = await pair()
    server.dropGrants(idOf(token))
    expect(released).toEqual([idOf(token)])
  })

  const play = (token: string, file: string, can = 'h264,aac,mp4'): Promise<Record<string, unknown>> =>
    fetch(url(`/api/play?path=${encodeURIComponent(join(dir, file))}&can=${can}`), {
      headers: { cookie: `prism_phone=${token}` }
    }).then((r) => r.json() as Promise<Record<string, unknown>>)

  it('/api/play answers direct for an mp4 the phone plays and hls for an mkv', async () => {
    const token = await pair()
    const direct = await play(token, 'clip.mp4')
    expect(direct).toMatchObject({ mode: 'direct', fps: 24, duration: 10 })
    expect(direct.url).toContain('/m/')
    expect(String(direct.url)).not.toMatch(/[?&]t=/) // the cookie authorises it, not the url
    expect((await fetch(url(String(direct.url)), as(token))).status).toBe(200)

    const hls = await play(token, 'clip.mkv')
    expect(hls).toMatchObject({ mode: 'hls', copyVideo: true, audioOnly: false, fps: 24, duration: 10 })
    const playlistUrl = String(hls.url)
    expect(playlistUrl).toMatch(/^\/hls\/[0-9a-f]{16}\/index\.m3u8$/)

    const pl = await fetch(url(playlistUrl), as(token))
    expect(pl.status).toBe(200)
    expect(pl.headers.get('content-type')).toBe('application/vnd.apple.mpegurl')
    expect(pl.headers.get('cache-control')).toBe('no-store')
    const text = await pl.text()
    // The uris are plain names: the player's requests carry the cookie, so
    // no token is written into the playlist (2026-11-20).
    expect(text).toContain('#EXT-X-MAP:URI="init.mp4"')
    expect(text).toContain('\n2.m4s\n')
    expect(text).not.toContain(token)
    expect(text).not.toContain('?t=')
    expect(text).not.toContain('3.m4s') // ten seconds is three segments

    const seg = await fetch(url(playlistUrl.replace('index.m3u8', '1.m4s')), as(token))
    expect(seg.status).toBe(200)
    expect(seg.headers.get('content-type')).toBe('video/iso.segment')
    expect(seg.headers.get('cache-control')).toBe('no-store')
    expect(await seg.text()).toBe('seg1')

    const init = await fetch(url(playlistUrl.replace('index.m3u8', 'init.mp4')), as(token))
    expect(init.status).toBe(200)
    expect(init.headers.get('content-type')).toBe('video/mp4')
    expect(await init.text()).toBe('init')

    // Past the end of the film: not a segment the playlist names.
    const past = await fetch(url(playlistUrl.replace('index.m3u8', '9.m4s')), as(token))
    expect(past.status).toBe(404)
    expect(await past.json()).toMatchObject({ error: expect.any(String) })

    // Asking again for the same file is the same job, not a second ffmpeg.
    expect((await play(token, 'clip.mkv')).url).toBe(playlistUrl)
  })

  it('/api/play lists the tracks, takes a pick as its own job, and refuses a track the file has not', async () => {
    const token = await pair()
    const auth = { cookie: `prism_phone=${token}` }
    const ask = (extra: string) =>
      fetch(url(`/api/play?path=${encodeURIComponent(join(dir, 'clip.mkv'))}&can=h264,aac,mse${extra}`), { headers: auth })
    const plain = (await (await ask('')).json()) as { url: string; tracks: Array<{ index: number; title: string }>; audio: number }
    expect(plain.tracks.map((t) => t.index)).toEqual([1, 2])
    expect(plain.tracks[1].title).toBe('Commentary')
    expect(plain.audio).toBe(1)
    const picked = (await (await ask('&audio=2')).json()) as { url: string; audio: number }
    expect(picked.audio).toBe(2)
    expect(picked.url).not.toBe(plain.url) // a different stream is a different job
    expect((await ask('&audio=7')).status).toBe(400)
    expect((await ask('&audio=x')).status).toBe(400)
  })

  it('/api/play is walled and needs a probe', async () => {
    const token = await pair()
    const auth = { cookie: `prism_phone=${token}` }
    expect((await fetch(url('/api/play?path=C%3A%5CWindows%5Cx.mkv&can=h264'), { headers: auth })).status).toBe(403)
    expect((await fetch(url(`/api/play?path=${encodeURIComponent(join(dir, 'clip.mkv'))}`))).status).toBe(401)
    const none = await play(token, 'nothing.mkv', 'h264')
    expect(none).toMatchObject({ mode: 'none', reason: expect.any(String) })
  })

  it('/api/play refuses HLS for a file with no duration (audit #74)', async () => {
    const token = await pair()
    deps.probe = async (p) => {
      const i = probeOf(p)
      return i ? { ...i, duration: 0 } : null
    }
    const none = await play(token, 'clip.mkv')
    expect(none).toMatchObject({ mode: 'none', reason: expect.any(String) })
    expect(none.url).toBeUndefined()
  })

  it('stop() frees the port before it waits on the ffmpeg jobs (audit #73)', async () => {
    let release: () => void = () => undefined
    const slow = new Promise<void>((r) => (release = r))
    deps.jobs = { ...deps.jobs!, stopAll: () => slow } as typeof deps.jobs
    const stopping = server.stop()
    await new Promise((r) => setTimeout(r, 50))
    // The listener is closed while stopAll is still pending: a new server can bind it.
    const next = new PhoneServer({ ...deps, jobs: null }, emptyState())
    const again = await next.start(port)
    expect(again).toBe(port)
    await next.stop()
    release()
    await stopping
    server = new PhoneServer(deps, emptyState())
    port = await server.start(0)
  })

  it('/api/play says none, with a reason, when there is no ffmpeg to convert with', async () => {
    const token = await pair()
    deps.jobs = null
    expect(await play(token, 'clip.mp4')).toMatchObject({ mode: 'direct' })
    const none = await play(token, 'clip.mkv')
    expect(none).toMatchObject({ mode: 'none' })
    expect(String(none.reason)).toContain('ffmpeg')
  })

  it('a film extracted from a zip streams under its grant (audit 2026-11-18, #533)', async () => {
    const a = await pair()
    expect(((await (await api(a, 'archive', 'z.zip')).json()) as ArchiveListing).ok).toBe(true)
    const zip = encodeURIComponent(join(dir, 'z.zip'))
    const auth = { cookie: `prism_phone=${a}` }
    const x = (await (
      await fetch(url(`/api/archive/extract?path=${zip}&entry=${encodeURIComponent('inner/clip.mkv')}`), { headers: auth })
    ).json()) as { ok: true; path: string }
    expect(x.ok).toBe(true)
    const hls = (await (
      await fetch(url(`/api/play?path=${encodeURIComponent(x.path)}&can=h264,aac,mp4`), { headers: auth })
    ).json()) as { mode: string; url: string }
    expect(hls.mode).toBe('hls')
    // The playlist and a segment answer; the wall used to refuse them and
    // stop every job this phone had.
    expect((await fetch(url(hls.url), as(a))).status).toBe(200)
    expect((await fetch(url(hls.url.replace('index.m3u8', '0.m4s')), as(a))).status).toBe(200)
    // Its grant gone, the stream goes too.
    server.dropGrants(idOf(a))
    expect((await fetch(url(hls.url), as(a))).status).toBe(404)
  })

  it('an hls job belongs to the phone that opened it', async () => {
    const a = await pair()
    const hls = await play(a, 'clip.mkv', 'h264')
    const playlistUrl = String(hls.url)
    const b = await pair()
    const other = playlistUrl
    // 404 and never 403: another phone is not told the job exists.
    expect((await fetch(url(other), as(b))).status).toBe(404)
    expect((await fetch(url(other.replace('index.m3u8', '1.m4s')), as(b))).status).toBe(404)
    expect((await fetch(url(other.replace('index.m3u8', 'init.mp4')), as(b))).status).toBe(404)
    // No token at all is the wall, as for every other route.
    expect((await fetch(url(playlistUrl))).status).toBe(401)
    expect((await fetch(url(playlistUrl), as(a))).status).toBe(200)
    // A job id nobody opened, from a paired phone: the same 404.
    expect((await fetch(url('/hls/0123456789abcdef/index.m3u8'), as(a))).status).toBe(404)
  })

  it('a stream stops when its access goes: the wall is re-checked on every ask', async () => {
    const token = await pair()
    const hls = await play(token, 'clip.mkv')
    const playlistUrl = String(hls.url)
    expect((await fetch(url(playlistUrl.replace('index.m3u8', '0.m4s')), as(token))).status).toBe(200)
    const jobDir = join(dir, 'hls', playlistUrl.split('/')[2])
    // The phone's access goes. Every other route already refuses; the
    // stream used to carry on, and to restart ffmpeg on a seek.
    listed.delete(idOf(token))
    expect((await fetch(url(playlistUrl), as(token))).status).toBe(404)
    expect((await fetch(url(playlistUrl.replace('index.m3u8', '1.m4s')), as(token))).status).toBe(404)
    expect((await fetch(url(playlistUrl.replace('index.m3u8', 'init.mp4')), as(token))).status).toBe(404)
    // The route stops the job without waiting (a kill, then the folder's
    // delete): its going is waited for, not slept for. 60 ms was not enough
    // on a busy CI runner (2026-10-30).
    await vi.waitFor(() => expect(existsSync(jobDir)).toBe(false), { timeout: 5000, interval: 10 })
  })

  it('/api/thumb answers the picture main made, walled, and 404 for a file with none', async () => {
    const pic = join(dir, 'pic.png')
    writeFileSync(pic, 'png')
    expect((await fetch(url(`/api/thumb?path=${encodeURIComponent(pic)}`))).status).toBe(401)
    const token = await pair()
    const auth = { cookie: `prism_phone=${token}` }
    const r = await fetch(url(`/api/thumb?path=${encodeURIComponent(pic)}`), { headers: auth })
    expect(r.status).toBe(200)
    expect(r.headers.get('content-type')).toBe('image/webp')
    expect(r.headers.get('cache-control')).toContain('max-age')
    expect(await r.text()).toBe('webpbytes')
    const photo = join(dir, 'photo.jpg')
    writeFileSync(photo, 'jpg')
    const p = await fetch(url(`/api/thumb?path=${encodeURIComponent(photo)}`), { headers: auth })
    expect(p.headers.get('content-type')).toBe('image/jpeg')
    expect(await p.text()).toBe('jpegbytes')
    expect((await fetch(url(`/api/thumb?path=${encodeURIComponent(join(dir, 'clip.mp4'))}`), { headers: auth })).status).toBe(404)
    expect((await fetch(url(`/api/thumb?path=${encodeURIComponent(picOutside)}`), { headers: auth })).status).toBe(403)
  })

  it('/api/pos reads and writes the film position by path, inside the wall', async () => {
    const token = await pair()
    const auth = { cookie: `prism_phone=${token}` }
    const film = join(dir, 'film.mkv')
    const pos = (p: string) => `/api/pos?path=${encodeURIComponent(p)}`
    expect((await fetch(url(pos(film)))).status).toBe(401)
    expect(await (await fetch(url(pos(film)), { headers: auth })).json()).toEqual({ t: null })
    positions.set(film.toLowerCase(), { t: 2400 })
    expect(await (await fetch(url(pos(film)), { headers: auth })).json()).toEqual({ t: 2400 })
    const put = await fetch(url(pos(film)), { method: 'POST', headers: auth, body: JSON.stringify({ t: 2460 }) })
    expect(put.status).toBe(200)
    expect(positions.get(film.toLowerCase())).toEqual({ t: 2460 })
    // The choices ride the same route (#124), each on its own, null clearing.
    await fetch(url(pos(film)), { method: 'POST', headers: auth, body: JSON.stringify({ audio: 2, subs: null }) })
    expect(await (await fetch(url(pos(film)), { headers: auth })).json()).toEqual({ t: 2460, audio: 2, subs: null })
    // null forgets the place; nonsense is refused; a path outside the phone's root is walled.
    await fetch(url(pos(film)), { method: 'POST', headers: auth, body: JSON.stringify({ t: null }) })
    expect(positions.get(film.toLowerCase())).toEqual({ audio: 2, subs: null })
    expect((await fetch(url(pos(film)), { method: 'POST', headers: auth, body: JSON.stringify({ t: 'x' }) })).status).toBe(400)
    expect((await fetch(url(pos(picOutside)), { headers: auth })).status).toBe(403)
  })

  it('POST /api/diag writes the phone lines to the log, capped, under its name', async () => {
    expect((await fetch(url('/api/diag'), { method: 'POST', body: '{}' })).status).toBe(401)
    const token = await pair()
    const auth = { cookie: `prism_phone=${token}` }
    expect((await fetch(url('/api/diag'), { headers: auth })).status).toBe(405)
    const r = await fetch(url('/api/diag'), {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ lines: ['1.20 waiting t=12.50', 'x\ny', 3, ''] })
    })
    expect(r.status).toBe(200)
    expect(logged).toEqual(['phone "Test phone" 1.20 waiting t=12.50', 'phone "Test phone" x y'])
    const big = await fetch(url('/api/diag'), {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ lines: ['z'.repeat(40 * 1024)] })
    })
    expect(big.status).toBe(413)
  })

  it('stopping the server stops every hls job and removes its directory', async () => {
    const token = await pair()
    const hls = await play(token, 'clip.mkv')
    const playlistUrl = String(hls.url)
    expect((await fetch(url(playlistUrl.replace('index.m3u8', '0.m4s')), as(token))).status).toBe(200)
    const jobDir = join(dir, 'hls', playlistUrl.split('/')[2])
    expect(existsSync(jobDir)).toBe(true)
    await server.stop()
    expect(existsSync(jobDir)).toBe(false)
  })

  /**
   * A route that THROWS is a status and a reason, never a hung request. The
   * routes are `return await`ed inside handle's try; without the await a
   * returned promise is adopted after the try has exited and its rejection
   * escapes the catch, which is a phone waiting forever and an unhandled
   * rejection in main. Every route kind that can reject is driven here.
   */
  it('turns a failing route into a 500 with a reason, and no unhandled rejection', async () => {
    let unhandled = 0
    const onUnhandled = (): void => {
      unhandled += 1
    }
    process.on('unhandledRejection', onUnhandled)
    try {
      const token = await pair()
      const auth = { cookie: `prism_phone=${token}` }
      deps.listDir = async () => {
        throw new Error('listing exploded')
      }
      const d = await fetch(url(`/api/dir?path=${encodeURIComponent(dir)}`), {
        headers: auth,
        signal: AbortSignal.timeout(3000)
      })
      expect(d.status).toBe(500)
      expect(await d.json()).toEqual({ error: 'listing exploded' })

      deps.readSubs = async () => {
        throw new Error('ffmpeg exploded')
      }
      const s = await fetch(url(`/api/subs/read?path=${encodeURIComponent(join(dir, 'clip.srt'))}`), {
        headers: auth,
        signal: AbortSignal.timeout(3000)
      })
      expect(s.status).toBe(500)
      expect(await s.json()).toEqual({ error: 'ffmpeg exploded' })

      deps.media = async () => {
        throw new Error('media exploded')
      }
      const m = await fetch(url(`/m/${encodeURIComponent(join(dir, 'clip.mp4'))}`), {
        ...as(token),
        signal: AbortSignal.timeout(3000)
      })
      expect(m.status).toBe(500)
      expect(await m.json()).toEqual({ error: 'media exploded' })

      // The dev proxy with vite down: a refused connection, not a hung page.
      deps.devUrl = 'http://127.0.0.1:1/'
      const p = await fetch(url('/'), { signal: AbortSignal.timeout(3000) })
      expect(p.status).toBe(500)
      expect(((await p.json()) as { error: string }).error).toBeTruthy()
      deps.devUrl = undefined

      // Let anything that escaped surface before the count is read.
      await new Promise((r) => setTimeout(r, 20))
      expect(unhandled).toBe(0)
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
  })

  it('stops listing a forgotten phone as watching', async () => {
    const token = await pair()
    await fetch(url('/api/me'), { headers: { cookie: `prism_phone=${token}` } })
    expect(server.watching()).toEqual([idOf(token)])
    forget(server.state, idOf(token))
    expect(server.watching()).toEqual([])
  })

  it('rate-limits pairing attempts', async () => {
    for (let i = 0; i < 5; i++)
      await fetch(url('/pair'), { method: 'POST', body: JSON.stringify({ code: 'ZZZZZZ', name: 'x' }) })
    const r = await fetch(url('/pair'), { method: 'POST', body: JSON.stringify({ code: 'ZZZZZZ', name: 'x' }) })
    expect(r.status).toBe(429)
  })

  it('stops, and answers nothing afterwards', async () => {
    await server.stop()
    expect(server.port).toBeNull()
    await expect(fetch(url('/'))).rejects.toThrow()
  })
})
