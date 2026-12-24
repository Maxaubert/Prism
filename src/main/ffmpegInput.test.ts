import { execFileSync } from 'child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, relative, resolve, sep } from 'path'
import { beforeAll, describe, expect, it } from 'vitest'
import { DECODERS, INPUT_FORMATS, OTHER_SOURCES, REFUSED_DECODERS, inputArgs, probeArgs } from './ffmpegInput'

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
    expect(probeArgs('C:\\f\\a.mkv')).toEqual([...a.slice(0, -2), 'C:\\f\\a.mkv'])
  })

  it('allow the disk and no other protocol', () => {
    const a = inputArgs('C:\\f\\a.mkv')
    expect(a[a.indexOf('-protocol_whitelist') + 1]).toBe('file')
  })

  it('allow no decoder that is refused, and name none twice', () => {
    const a = inputArgs('C:\\f\\a.mkv')
    expect(a[a.indexOf('-codec_whitelist') + 1].split(',')).toEqual(DECODERS)
    expect(new Set(DECODERS).size).toBe(DECODERS.length)
    expect(DECODERS.filter((d) => REFUSED_DECODERS.includes(d))).toEqual([])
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

  it('account for every decoder this build has, so an update cannot drop one unseen', () => {
    const built = execFileSync(FFMPEG, ['-hide_banner', '-decoders'], { windowsHide: true })
      .toString()
      .split(/\r?\n/)
      .map((l) => /^ [VAS][F.][S.][X.][B.][D.] (\S+)/.exec(l)?.[1])
      .filter((n): n is string => !!n && n !== '=')
    expect(built.length).toBeGreaterThan(400)
    expect([...built].sort()).toEqual([...DECODERS, ...REFUSED_DECODERS].sort())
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

  it('never run a VapourSynth script, nor open one as anything else', () => {
    const script = join(dir, 'film.vpy')
    writeFileSync(script, 'import vapoursynth as vs\nvs.core.std.BlankClip().set_output()\n')
    expect(() => formatOf(probeArgs(script))).toThrow()
    // Even when the format is named, the list refuses it before it is read.
    expect(() => ff('-f', 'vapoursynth', ...inputArgs(script), '-frames:v', '1', '-f', 'null', '-')).toThrow(
      /Format not on whitelist/
    )
  })

  it('never reach the SVG decoder, by content or by name', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="48"><rect width="64" height="48" fill="red"/></svg>'
    // A comment longer than what ffmpeg looks at first: only the name says SVG.
    const hidden = `<!-- ${'x'.repeat(9000)} -->${svg}`
    const all: [string, string][] = [
      ['plain.svg', svg],
      ['a{b}.svg', svg],
      ['hidden.svg', hidden],
      ['HIDDEN2.SVG', hidden],
      ['plain.png', svg],
      ['a{b}.png', svg],
      ['n%d.png', svg],
      ['hidden.png', hidden]
    ]
    for (const [name, text] of all) {
      const file = join(dir, name)
      writeFileSync(file, text)
      expect(() => ff(...inputArgs(file), '-frames:v', '1', '-f', 'null', '-'), name).toThrow()
    }
    // The control: without the lists this build does draw it.
    ff('-i', join(dir, 'hidden.svg'), '-frames:v', '1', '-f', 'null', '-')
  }, 60_000)

  it('never draw an SVG cover, which an APE tag names itself, and still play the song', () => {
    ff('-f', 'lavfi', '-i', 'sine=duration=1', '-c:a', 'wavpack', 'plain.wv')
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="48"><rect width="64" height="48" fill="red"/></svg>'
    const u32 = (n: number): Buffer => {
      const b = Buffer.alloc(4)
      b.writeUInt32LE(n)
      return b
    }
    // APEv2: one binary item (flag 2), then the 32 byte footer.
    const value = Buffer.from(`cover.svg\0${svg}`, 'latin1')
    const item = Buffer.concat([u32(value.length), u32(2), Buffer.from('Cover Art (Front)\0', 'latin1'), value])
    const footer = Buffer.concat([Buffer.from('APETAGEX', 'latin1'), u32(2000), u32(item.length + 32), u32(1), u32(0), Buffer.alloc(8)])
    const song = join(dir, 'song.wv')
    writeFileSync(song, Buffer.concat([readFileSync(join(dir, 'plain.wv')), item, footer]))
    const cover = ['-map', '0:v:0', '-frames:v', '1', '-f', 'null', '-']
    // The control: without the lists this build draws it.
    ff('-i', song, ...cover)
    expect(() => ff(...inputArgs(song), ...cover)).toThrow(/librsvg\) not on whitelist/)
    expect(() => formatOf(probeArgs(song))).toThrow(/librsvg\) not on whitelist/)
    expect(ff(...inputArgs(song), '-map', '0:a:0', '-f', 's16le', '-').length).toBeGreaterThan(80_000)
  }, 60_000)

  it('open no address, whatever protocol the build has', () => {
    // Refused by the list, before anything is asked of the network.
    for (const url of ['http://127.0.0.1:9/a.mp4', 'https://127.0.0.1:9/a.mp4', 'libcurl:http://127.0.0.1:9/a.mp4', 'tcp://127.0.0.1:9', 'concat:a.mp4', 'data:text/plain,x'])
      expect(() => ff(...inputArgs(url), '-f', 'null', '-'), url).toThrow(/not on whitelist 'file'/)
  }, 60_000)

  it('open a photo that holds more pictures (a gain map, a preview) as its main one', () => {
    ff('-f', 'lavfi', '-i', 'color=c=red:s=64x48', '-frames:v', '1', 'main.jpg')
    ff('-f', 'lavfi', '-i', 'color=c=blue:s=128x96', '-frames:v', '1', 'second.jpg')
    const main = readFileSync(join(dir, 'main.jpg'))
    const second = readFileSync(join(dir, 'second.jpg'))
    // CIPA DC-007: an APP2 "MPF" segment with an index of the pictures,
    // whose offsets count from the segment's own TIFF header.
    const tiff = Buffer.alloc(82)
    tiff.write('MM\0*', 0, 'latin1')
    tiff.writeUInt32BE(8, 4)
    tiff.writeUInt16BE(3, 8)
    const entry = (at: number, tag: number, type: number, count: number): void => {
      tiff.writeUInt16BE(tag, at)
      tiff.writeUInt16BE(type, at + 2)
      tiff.writeUInt32BE(count, at + 4)
    }
    entry(10, 0xb000, 7, 4)
    tiff.write('0100', 18, 'latin1')
    entry(22, 0xb001, 4, 1)
    tiff.writeUInt32BE(2, 30)
    entry(34, 0xb002, 7, 32)
    tiff.writeUInt32BE(50, 42)
    const whole = main.length + 8 + tiff.length
    tiff.writeUInt32BE(0x20030000, 50)
    tiff.writeUInt32BE(whole, 54)
    tiff.writeUInt32BE(0x00010001, 66)
    tiff.writeUInt32BE(second.length, 70)
    tiff.writeUInt32BE(whole - 10, 74)
    const head = Buffer.from([0xff, 0xe2, 0, 6 + tiff.length, 0x4d, 0x50, 0x46, 0])
    const photo = join(dir, 'photo.jpg')
    writeFileSync(photo, Buffer.concat([main.subarray(0, 2), head, tiff, main.subarray(2), second]))
    expect(formatOf(probeArgs(photo))).toBe('jpeg_mpf')
    const size = (vf: string[]): number =>
      ff(...inputArgs(photo), '-frames:v', '1', ...vf, '-f', 'rawvideo', '-pix_fmt', 'gray', '-').length
    expect(size([])).toBe(64 * 48)
    expect(size(['-filter_complex', '[0:v]null[v]', '-map', '[v]'])).toBe(64 * 48)
  })
})
