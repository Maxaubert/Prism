import { execFileSync } from 'child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, relative, resolve, sep } from 'path'
import { beforeAll, describe, expect, it } from 'vitest'
import { INPUT_FORMATS, OTHER_SOURCES, inputArgs, probeArgs } from './ffmpegInput'

/**
 * Every file reaches ffmpeg and ffprobe through `ffmpegInput.ts`, which names
 * the formats Prism reads. The second half runs the bundled ffmpeg and is
 * skipped where `vendor/ffmpeg` is not fetched.
 */
const VENDOR = resolve(__dirname, '../../vendor/ffmpeg')
const FFMPEG = join(VENDOR, 'ffmpeg.exe')
const FFPROBE = join(VENDOR, 'ffprobe.exe')
const HAS = existsSync(FFMPEG) && existsSync(FFPROBE)

function sources(dir: string): string[] {
  const out: string[] = []
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) out.push(...sources(p))
    else if (e.name.endsWith('.ts') && !e.name.endsWith('.test.ts')) out.push(p)
  }
  return out
}

describe('the input arguments', () => {
  it('put the formats before the file, and the file right after -i', () => {
    const a = inputArgs('C:\\f\\a, b.mkv')
    expect(a.slice(-2)).toEqual(['-i', 'C:\\f\\a, b.mkv'])
    expect(a[0]).toBe('-format_whitelist')
    expect(probeArgs('C:\\f\\a.mkv')).toEqual([a[0], a[1], 'C:\\f\\a.mkv'])
  })

  it('name no format twice, and none that is made of several files', () => {
    expect(new Set(INPUT_FORMATS).size).toBe(INPUT_FORMATS.length)
    expect(INPUT_FORMATS.filter((f) => OTHER_SOURCES.includes(f))).toEqual([])
  })

  it('are what every ffmpeg and ffprobe call in main uses', () => {
    const offenders: string[] = []
    for (const file of sources(__dirname)) {
      const rel = relative(__dirname, file).split(sep).join('/')
      if (rel === 'ffmpegInput.ts') continue
      const text = readFileSync(file, 'utf8')
      // `indexOf('-i')` reads an argv; anything else writes one.
      if (/(?<!indexOf\()'-i'/.test(text)) offenders.push(rel)
      // An ffprobe argv names its file last, with no -i to look for.
      if (/'-show_(entries|streams|format)'/.test(text) && !text.includes('...probeArgs(')) offenders.push(rel)
    }
    expect(offenders).toEqual([])
  })
})

describe.skipIf(!HAS)('the formats, with the bundled ffmpeg', () => {
  let dir: string
  const ff = (...args: string[]): Buffer =>
    execFileSync(FFMPEG, ['-v', 'error', '-y', ...args], { windowsHide: true, cwd: dir, stdio: 'pipe' })
  const formatOf = (args: string[]): string =>
    execFileSync(FFPROBE, ['-v', 'error', '-show_entries', 'format=format_name', '-of', 'csv=p=0', ...args], {
      windowsHide: true,
      stdio: 'pipe'
    })
      .toString()
      .trim()

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'ffmpeg-input-'))
  })

  it('account for every format this build reads, so an update cannot drop one unseen', () => {
    const built = execFileSync(FFMPEG, ['-hide_banner', '-demuxers'], { windowsHide: true })
      .toString()
      .split(/\r?\n/)
      // " D   name", without the devices (" D d name").
      .map((l) => /^ D {2,}(\S+)/.exec(l)?.[1].split(',')[0])
      .filter((n): n is string => !!n && n !== '=')
    expect(built.length).toBeGreaterThan(300)
    const known = new Set([...INPUT_FORMATS, ...OTHER_SOURCES])
    expect(built.filter((n) => !known.has(n))).toEqual([])
    const has = new Set(built)
    expect(INPUT_FORMATS.filter((n) => !has.has(n))).toEqual([])
  })

  it('open real files of the kinds Prism views, as the same format as before', () => {
    const picture = ['-f', 'lavfi', '-i', 'testsrc=size=64x48:rate=25:duration=1']
    const sound = ['-f', 'lavfi', '-i', 'sine=duration=1:sample_rate=48000']
    const stills = 'png jpg gif webp bmp tiff tga pcx exr dpx sgi ppm pgm pbm jp2 qoi hdr xbm jxl avif'
    const films = 'mp4 mov mkv webm avi wmv flv mpg m2v m2ts vob 3gp mxf ogv dv'
    const songs = 'mp3 m4a aac ogg opus flac wav wma ac3 dts mka aiff wv au tta caf'
    const extra: Record<string, string[]> = {
      webm: ['-c:v', 'libvpx'],
      '3gp': ['-s', '176x144'],
      dv: ['-s', '720x576', '-pix_fmt', 'yuv420p']
    }
    const made: string[] = []
    const make = (ext: string, args: string[]): void => {
      ff(...args, ...(extra[ext] ?? []), `a.${ext}`)
      made.push(ext)
    }
    for (const e of stills.split(' ')) make(e, [...picture, '-frames:v', '1'])
    for (const e of films.split(' ')) make(e, picture)
    for (const e of songs.split(' ')) make(e, [...sound, '-strict', '-2'])
    writeFileSync(join(dir, 'a.ass'), '[Script Info]\nScriptType: v4.00+\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:00.00,0:00:01.00,Default,,0,0,0,,Hi\n')
    for (const ext of [...made, 'ass']) {
      const file = join(dir, `a.${ext}`)
      const plain = formatOf([file])
      expect(plain, ext).not.toBe('')
      expect(formatOf(probeArgs(file)), ext).toBe(plain)
    }
  }, 120_000)

  it('leave out a format made of several files, whatever the name says', () => {
    ff('-f', 'lavfi', '-i', 'testsrc=size=64x48:rate=5:duration=1', 'part.mp4')
    mkdirSync(join(dir, 'list'))
    const list = join(dir, 'list', 'film.mp4')
    writeFileSync(
      list,
      '<?xml version="1.0"?>\n<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" type="static" mediaPresentationDuration="PT1S" profiles="urn:mpeg:dash:profile:isoff-on-demand:2011"><Period><AdaptationSet mimeType="video/mp4"><Representation id="1" bandwidth="1"><BaseURL>../part.mp4</BaseURL></Representation></AdaptationSet></Period></MPD>\n'
    )
    expect(formatOf([list])).toBe('dash')
    expect(() => formatOf(probeArgs(list))).toThrow()
    expect(() => ff(...inputArgs(list), '-frames:v', '1', '-f', 'null', '-')).toThrow()
  })
})
