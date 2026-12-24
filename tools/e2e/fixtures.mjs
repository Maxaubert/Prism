/**
 * Build the e2e fixture folder: a copy of the README with the local assets it
 * references (same relative layout), a hand-authored three-page PDF with known
 * text, and enough mixed media for the navigation-filter scenarios.
 *
 * The PDF is written object by object with a computed xref, so it is a fully
 * valid file, with exactly five case-mixed "grape" tokens across its pages.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import AdmZip from 'adm-zip'
import { spawnSync } from 'node:child_process'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..', '..')
export const FIXTURES = join(ROOT, '.e2e', 'fixtures')
/** A root that is NOT inside FIXTURES, for the tab scenarios.
 *
 *  A file arriving from a SUBFOLDER of an open root now lands in that root's
 *  tab rather than spawning one of its own, so a "second root" has to be a
 *  genuine sibling - using a subfolder tested the old rule by accident. */
export const OTHER_ROOT = join(ROOT, '.e2e', 'other')

/**
 * Where ffmpeg actually is. The PATH shim is not something to depend on: a
 * WinGet upgrade removed it mid-session once and took the whole suite with it,
 * though the binary was sitting right there. PATH first, then the places a
 * Windows install really puts it.
 */
function findFfmpeg() {
  // Prism bundles one now (tools/fetch-ffmpeg.mjs), for the audio Chromium
  // cannot decode. Prefer it: it is the exact build the app itself will use.
  const vendored = join(process.cwd(), 'vendor', 'ffmpeg', 'ffmpeg.exe')
  if (existsSync(vendored)) return vendored
  if (spawnSync('ffmpeg', ['-version'], { windowsHide: true }).status === 0) return 'ffmpeg'
  const roots = [
    join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'WinGet', 'Packages'),
    'C:\\ffmpeg\\bin',
    join(process.env.ProgramFiles ?? '', 'ffmpeg', 'bin')
  ]
  for (const root of roots) {
    if (!existsSync(root)) continue
    // One level of package folder, then its bin.
    const stack = [root]
    for (let i = 0; i < 400 && stack.length; i += 1) {
      const dir = stack.shift()
      let entries
      try {
        entries = readdirSync(dir, { withFileTypes: true })
      } catch {
        continue
      }
      for (const e of entries) {
        const full = join(dir, e.name)
        if (e.isDirectory()) stack.push(full)
        else if (e.name.toLowerCase() === 'ffmpeg.exe') return full
      }
    }
  }
  return 'ffmpeg'
}

export const FFMPEG = findFfmpeg()

/**
 * Serif-free single-font PDF: `pages` is an array of line arrays.
 *
 * With `links`, page 1 also carries three Link annotations over its first
 * three lines: an external https one, an internal /XYZ destination into page
 * 3, and a /Launch at an executable that Prism must REFUSE to render at all.
 * The third is the point of the other two: the allowlist is only proven by
 * the thing it turns away.
 */
function makePdf(pages, links = false, box = '0 0 612 792') {
  const objects = []
  const pageRefs = pages.map((_, i) => `${4 + i * 2} 0 R`)
  // Annotations get the numbers after the last page's content stream, which
  // keeps the sequential numbering the xref below is built from.
  const annot0 = 4 + pages.length * 2
  const annotRefs = links ? [0, 1, 2].map((i) => `${annot0 + i} 0 R`) : []
  objects.push(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`)
  objects.push(
    `2 0 obj\n<< /Type /Pages /Kids [${pageRefs.join(' ')}] /Count ${pages.length} >>\nendobj\n`
  )
  objects.push(`3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`)
  pages.forEach((lines, i) => {
    const content = [
      'BT',
      '/F1 18 Tf',
      '72 720 Td',
      '22 TL',
      ...lines.map((l) => `(${l.replace(/[\\()]/g, (c) => '\\' + c)}) Tj T*`),
      'ET'
    ].join('\n')
    const annots = links && i === 0 ? `/Annots [${annotRefs.join(' ')}] ` : ''
    objects.push(
      `${4 + i * 2} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [${box}] ` +
        `${annots}/Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>\nendobj\n`
    )
    objects.push(
      `${5 + i * 2} 0 obj\n<< /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj\n`
    )
  })

  if (links) {
    // Line baselines are 720, 698, 676 (18pt type on 22pt leading), so these
    // rects sit over the first three lines of page 1.
    const box = (y) => `[70 ${y - 6} 320 ${y + 20}]`
    objects.push(
      `${annot0} 0 obj\n<< /Type /Annot /Subtype /Link /Rect ${box(720)} /Border [0 0 0] ` +
        `/A << /S /URI /URI (https://example.com/docs) >> >>\nendobj\n`
    )
    objects.push(
      `${annot0 + 1} 0 obj\n<< /Type /Annot /Subtype /Link /Rect ${box(698)} /Border [0 0 0] ` +
        `/Dest [${pageRefs[2] ?? pageRefs[0]} /XYZ 0 500 null] >>\nendobj\n`
    )
    objects.push(
      `${annot0 + 2} 0 obj\n<< /Type /Annot /Subtype /Link /Rect ${box(676)} /Border [0 0 0] ` +
        `/A << /S /Launch /F (C:\\\\Windows\\\\System32\\\\calc.exe) >> >>\nendobj\n`
    )
  }

  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  for (const o of objects) {
    offsets.push(pdf.length)
    pdf += o
  }
  const xrefAt = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += String(offsets[i]).padStart(10, '0') + ' 00000 n \n'
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`
  return Buffer.from(pdf, 'latin1')
}

// A real (tiny) PNG: 1x1 indigo pixel.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNg+M9QDwADgQF/e5IkGQAAAABJRU5ErkJggg==',
  'base64'
)

export function buildFixtures() {
  mkdirSync(OTHER_ROOT, { recursive: true })
  writeFileSync(join(OTHER_ROOT, 'bad.json'), '{ "unclosed": true')

  rmSync(FIXTURES, { recursive: true, force: true })
  mkdirSync(FIXTURES, { recursive: true })

  // The README, with its local assets where it expects them.
  cpSync(join(ROOT, 'README.md'), join(FIXTURES, 'README.md'))
  mkdirSync(join(FIXTURES, 'build'), { recursive: true })
  cpSync(join(ROOT, 'build', 'icon.png'), join(FIXTURES, 'build', 'icon.png'))
  mkdirSync(join(FIXTURES, 'docs', 'media'), { recursive: true })
  for (const f of ['prism.webp', 'prism.avif']) {
    cpSync(join(ROOT, 'docs', 'media', f), join(FIXTURES, 'docs', 'media', f))
  }

  // Three known pages; exactly five case-insensitive "grape" tokens in all.
  writeFileSync(
    join(FIXTURES, 'sample.pdf'),
    makePdf([
      ['Prism sample document', 'A grape and another GRAPE sit on page one.'],
      ['The second page mentions grape once.'],
      ['The last page ends with grape and Grape.']
    ], true)
  )

  // A PDF with BIG pages (2026-08-31). pdf.js units are relative to the page's
  // own size, so a flat "100% = 1.9 units" made this render three times the
  // width of the letter one above. It must now land at the same width.
  // In its own folder: the root listing is what the sort scenario counts, and
  // a fixture that quietly joins it breaks a test about something else.
  mkdirSync(join(FIXTURES, 'bigpdf'), { recursive: true })
  writeFileSync(
    join(FIXTURES, 'bigpdf', 'big.pdf'),
    makePdf([['A very large page indeed.']], false, '0 0 1822 2600')
  )

  // Mixed kinds for the filter scenarios: 2 images + 1 audio (media) and
  // pdf + md + txt (documents) = 6 viewables in "all".
  writeFileSync(join(FIXTURES, 'one.png'), PNG)
  writeFileSync(join(FIXTURES, 'two.png'), PNG)
  writeFileSync(join(FIXTURES, 'song.mp3'), Buffer.alloc(128)) // listed by extension
  writeFileSync(join(FIXTURES, 'notes.txt'), 'alpha beta\n') // the edit scenario's canvas

  // A folder of source files for the code scenario. It lives one level down so
  // the root counts the filter scenario asserts on stay put. Name order is
  // bad.json, broken.ts, hello.sh, main.py - the paging order the tests use.
  mkdirSync(join(FIXTURES, 'code'), { recursive: true })
  writeFileSync(
    join(FIXTURES, 'code', 'main.py'),
    'import sys\n\n\nclass Greeter:\n    """Says hello."""\n\n    def __init__(self, name: str) -> None:\n        self.name = name\n\n    def greet(self, times=1):\n        for i in range(times):\n            print(f"hello {self.name} #{i}")\n        return 42\n\n\nif __name__ == "__main__":\n    Greeter(sys.argv[1]).greet(3)\n'
  )
  // One unmistakable syntax error: an opening paren that never closes.
  writeFileSync(
    join(FIXTURES, 'code', 'broken.ts'),
    'export function add(a: number, b: number {\n  return a + b\n}\n'
  )
  // A trailing comma, the mistake JSON.parse explains better than the grammar.
  writeFileSync(join(FIXTURES, 'code', 'bad.json'), '{\n  "name": "prism",\n  "ok": true,\n}\n')
  // A subfolder, so the tree cursor has a folder row to step onto and walk into.
  mkdirSync(join(FIXTURES, 'code', 'nested', 'level-two'), { recursive: true })
  writeFileSync(join(FIXTURES, 'code', 'nested', 'level-two', 'buried.py'), 'VALUE = 42\n')

  // Stream-lexed: coloured, never underlined, however odd it looks.
  writeFileSync(
    join(FIXTURES, 'code', 'hello.sh'),
    '#!/usr/bin/env bash\nset -euo pipefail\nfor f in *.txt; do\n  echo "$f"\ndone\n'
  )

  // Two short "episodes" for the player scenario (ffmpeg test pattern), and a
  // sidecar subtitle for the first, named the way the whole world names them.
  for (const ep of ['ep1', 'ep2']) {
    const r = spawnSync(
      FFMPEG,
      // libopenh264 by name: the bundled ffmpeg is the LGPL build, which has no
      // libx264, and letting the muxer pick left an mpeg4 file Chromium cannot play.
      ['-y', '-f', 'lavfi', '-i', 'testsrc=duration=1.5:size=320x240:rate=10', '-pix_fmt', 'yuv420p', '-c:v', 'libopenh264', '-b:v', '300k', join(FIXTURES, `${ep}.mp4`)],
      { windowsHide: true }
    )
    if (r.status !== 0)
      throw new Error(
        `ffmpeg is needed to build the player fixtures (tried ${FFMPEG}). Install it, or put one on PATH.`
      )
  }
  // The bug this exists for: an MKV whose audio is Dolby Digital, which
  // Chromium has no decoder for. Picture plus a 440Hz tone, so "is there
  // sound" is answerable by the decoder's own byte counter. In its own folder:
  // the root fixture list is counted and ordered by the sorting scenario.
  mkdirSync(join(FIXTURES, 'av'), { recursive: true })
  const ac3 = spawnSync(
    FFMPEG,
    ['-y', '-f', 'lavfi', '-i', 'testsrc=duration=6:size=320x240:rate=10',
     '-f', 'lavfi', '-i', 'sine=frequency=440:duration=6:sample_rate=48000',
     // libopenh264, not libx264: the bundled build is LGPL, and x264 is the
     // GPL half we deliberately do not ship.
     '-pix_fmt', 'yuv420p', '-c:v', 'libopenh264', '-b:v', '300k', '-c:a', 'ac3', '-ac', '6', '-b:a', '384k',
     '-shortest', join(FIXTURES, 'av', 'dolby.mkv')],
    { windowsHide: true }
  )
  if (ac3.status !== 0)
    throw new Error(`ffmpeg could not build the Dolby fixture (tried ${FFMPEG}): ${ac3.stderr}`)

  // A film with TWO audio tracks (#120): the Dolby one and a commentary at
  // 880Hz in AAC, named and tagged the way a real film's are, so the track
  // picker has something to pick and the phone's audio switch a stream to
  // switch to. Its own file, because dolby.mkv's whole point is a track the
  // element cannot play, and a second, playable track would make it hear.
  const two = spawnSync(
    FFMPEG,
    ['-y', '-f', 'lavfi', '-i', 'testsrc=duration=6:size=320x240:rate=10',
     '-f', 'lavfi', '-i', 'sine=frequency=440:duration=6:sample_rate=48000',
     '-f', 'lavfi', '-i', 'sine=frequency=880:duration=6:sample_rate=48000',
     '-map', '0:v', '-map', '1:a', '-map', '2:a',
     '-pix_fmt', 'yuv420p', '-c:v', 'libopenh264', '-b:v', '300k',
     '-c:a:0', 'ac3', '-ac:a:0', '6', '-b:a:0', '384k', '-metadata:s:a:0', 'language=eng',
     '-c:a:1', 'aac', '-ac:a:1', '2', '-b:a:1', '96k', '-metadata:s:a:1', 'language=eng', '-metadata:s:a:1', 'title=Commentary',
     '-shortest', join(FIXTURES, 'av', 'tracks.mkv')],
    { windowsHide: true }
  )
  if (two.status !== 0)
    throw new Error(`ffmpeg could not build the two-track fixture (tried ${FFMPEG}): ${two.stderr}`)

  // Apple Lossless in an m4a: Chromium cannot decode ALAC, and an audio file
  // has no picture to fall back on, so before the decoder reached the audio
  // player this was a dead file with an error message.
  spawnSync(
    FFMPEG,
    ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4:sample_rate=48000', '-c:a', 'alac',
     join(FIXTURES, 'av', 'lossless.m4a')],
    { windowsHide: true }
  )
  // A MIDI score (synthesised by the bundled FluidSynth) and a fake camera
  // raw: a JPEG hidden inside other bytes, which is exactly the shape of a
  // real raw's embedded preview.
  {
    const vlq = (n) => {
      const out = [n & 0x7f]
      let v = n >> 7
      while (v > 0) {
        out.unshift((v & 0x7f) | 0x80)
        v >>= 7
      }
      return Buffer.from(out)
    }
    const ev = [vlq(0), Buffer.from([0xc0, 0])]
    for (const note of [60, 64, 67, 72]) {
      ev.push(vlq(0), Buffer.from([0x90, note, 100]), vlq(240), Buffer.from([0x80, note, 0]))
    }
    ev.push(vlq(0), Buffer.from([0xff, 0x2f, 0x00]))
    const body = Buffer.concat(ev)
    const len = Buffer.alloc(4)
    len.writeUInt32BE(body.length)
    const head = Buffer.alloc(6)
    head.writeUInt16BE(0, 0)
    head.writeUInt16BE(1, 2)
    head.writeUInt16BE(480, 4)
    writeFileSync(
      join(FIXTURES, 'av', 'arpeggio.mid'),
      Buffer.concat([Buffer.from('MThd'), Buffer.from([0, 0, 0, 6]), head, Buffer.from('MTrk'), len, body])
    )

    // The "raw": 4KB of sensor-looking noise, then a real JPEG, the way a
    // camera writes its preview after the header.
    const shot = join(FIXTURES, 'av', 'shot.jpg')
    spawnSync(
      FFMPEG,
      ['-y', '-f', 'lavfi', '-i', 'testsrc=duration=1:size=320x240:rate=1', '-frames:v', '1', shot],
      { windowsHide: true }
    )
    if (existsSync(shot)) {
      writeFileSync(
        join(FIXTURES, 'av', 'photo.cr2'),
        Buffer.concat([Buffer.alloc(4096, 0x11), readFileSync(shot)])
      )
      rmSync(shot, { force: true })
    }
  }

  // Office and ebook documents (2026-08-24). Hand-built rather than exported
  // from Office: the point is that Prism reads the real container layout, and
  // a file built here is one whose expected text the assertions can name.
  mkdirSync(join(FIXTURES, 'docs2'), { recursive: true })
  {
    const XML = '<?xml version="1.0" encoding="UTF-8"?>'
    const docx = new AdmZip()
    docx.addFile(
      '[Content_Types].xml',
      Buffer.from(
        XML +
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="xml" ContentType="application/xml"/>' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
          '</Types>'
      )
    )
    docx.addFile(
      '_rels/.rels',
      Buffer.from(
        XML +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
          '</Relationships>'
      )
    )
    docx.addFile(
      'word/document.xml',
      Buffer.from(
        XML +
          '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
          '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>The Quarterly Report</w:t></w:r></w:p>' +
          '<w:p><w:r><w:t>Revenue rose by a third.</w:t></w:r></w:p>' +
          '</w:body></w:document>'
      )
    )
    docx.writeZip(join(FIXTURES, 'docs2', 'report.docx'))

    const epub = new AdmZip()
    epub.addFile('mimetype', Buffer.from('application/epub+zip'))
    epub.addFile(
      'META-INF/container.xml',
      Buffer.from(
        XML +
          '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles>' +
          '<rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
      )
    )
    epub.addFile(
      'OEBPS/book.opf',
      Buffer.from(
        XML +
          '<package xmlns="http://www.idpf.org/2007/opf" version="3.0"><manifest>' +
          '<item id="c2" href="two.xhtml" media-type="application/xhtml+xml"/>' +
          '<item id="c1" href="one.xhtml" media-type="application/xhtml+xml"/>' +
          '</manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>'
      )
    )
    // Chapter one carries a script and a remote image: neither may survive.
    epub.addFile(
      'OEBPS/one.xhtml',
      Buffer.from(
        '<html xmlns="http://www.w3.org/1999/xhtml"><head><script>stealTheSession()</script></head><body>' +
          '<h1>Chapter One</h1><p>It was a dark and stormy night.</p>' +
          '<img src="https://tracker.example/pixel.png"/></body></html>'
      )
    )
    epub.addFile(
      'OEBPS/two.xhtml',
      Buffer.from('<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>Chapter Two</h1><p>The morning after.</p></body></html>')
    )
    epub.writeZip(join(FIXTURES, 'docs2', 'novel.epub'))

    // RTF, with the nested font table that a regex-based reader trips over.
    writeFileSync(
      join(FIXTURES, 'docs2', 'letter.rtf'),
      String.raw`{\rtf1\ansi{\fonttbl{\f0\fswiss Arial;}}{\colortbl;\red0\green0\blue0;}\f0 Dear Prism,\par It worked.\par}`
    )
  }

  // A 7z, built by the 7-Zip Prism bundles: read-only archives go through it.
  {
    const seven = join(ROOT, 'vendor', '7zip', '7z.exe')
    const src = join(FIXTURES, 'zips', 'sevensrc')
    mkdirSync(join(src, 'sub'), { recursive: true })
    writeFileSync(join(src, 'note.txt'), 'hello from inside a 7z' + String.fromCharCode(10))
    writeFileSync(join(src, 'sub', 'deep.txt'), 'buried' + String.fromCharCode(10))
    if (existsSync(seven)) {
      spawnSync(seven, ['a', '-t7z', join(FIXTURES, 'zips', 'read-only.7z'), join(src, '*')], {
        windowsHide: true,
        stdio: 'ignore'
      })
    }
    rmSync(src, { recursive: true, force: true })
  }

  // Xvid in an AVI: the picture Chromium cannot decode at all. Prism converts
  // it once and plays the copy.
  spawnSync(
    FFMPEG,
    ['-y', '-f', 'lavfi', '-i', 'testsrc=duration=4:size=320x240:rate=10',
     '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4',
     '-c:v', 'mpeg4', '-c:a', 'libmp3lame', '-shortest', join(FIXTURES, 'av', 'xvid.avi')],
    { windowsHide: true }
  )

  // cpuid=0: the AVX2 code of libkvazaar in the 9.1 build crashes (2026-12-24).
  // Only these fixtures use that encoder, the app never does.
  const KVAZAAR = 'preset=ultrafast,cpuid=0'

  // An iPhone-shaped film (2026-11-08, movHevc): HEVC tagged hvc1 in a .mov,
  // AAC beside it, and a display matrix turning it a quarter, as a phone's
  // portrait film is. Encoded with libkvazaar (the bundled LGPL build's HEVC
  // encoder), then the turn is added by a copy. Twelve seconds: three live
  // segments, so a seek lands on one the first run has not made.
  const hevcPlain = join(FIXTURES, 'av', 'hevc-plain.mov')
  spawnSync(
    FFMPEG,
    ['-y', '-f', 'lavfi', '-i', 'testsrc=duration=12:size=640x360:rate=25',
     '-f', 'lavfi', '-i', 'sine=frequency=440:duration=12:sample_rate=48000',
     '-c:v', 'libkvazaar', '-kvazaar-params', KVAZAAR, '-pix_fmt', 'yuv420p', '-tag:v', 'hvc1',
     '-c:a', 'aac', '-shortest', '-f', 'mov', hevcPlain],
    { windowsHide: true }
  )
  spawnSync(
    FFMPEG,
    ['-y', '-display_rotation', '90', '-i', hevcPlain, '-c', 'copy', '-tag:v', 'hvc1', join(FIXTURES, 'av', 'iphone-hevc.mov')],
    { windowsHide: true }
  )
  rmSync(hevcPlain, { force: true })

  // An HEVC film that OPENS ON BLACK (movGuard): a real film's fade-in must
  // not read as a decoder that shows nothing.
  spawnSync(
    FFMPEG,
    ['-y', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=8:sample_rate=48000',
     '-filter_complex', 'color=black:s=640x360:r=25:d=3[a];testsrc=duration=5:size=640x360:rate=25[b];[a][b]concat=n=2:v=1[v]',
     '-map', '[v]', '-map', '0:a', '-c:v', 'libkvazaar', '-kvazaar-params', KVAZAAR, '-pix_fmt', 'yuv420p', '-tag:v', 'hvc1',
     '-c:a', 'aac', '-shortest', '-f', 'mov', join(FIXTURES, 'av', 'hevc-dark-open.mov')],
    { windowsHide: true }
  )

  // A Targa still: Chromium draws none of these, so it proves the ffmpeg
  // image path rather than the <img> tag.
  spawnSync(
    FFMPEG,
    ['-y', '-f', 'lavfi', '-i', 'testsrc=duration=1:size=160x120:rate=1', '-frames:v', '1',
     join(FIXTURES, 'av', 'still.tga')],
    { windowsHide: true }
  )
  // SubStation Alpha beside a video: ffmpeg converts it to WebVTT, since
  // Chromium renders only that.
  writeFileSync(
    join(FIXTURES, 'av', 'subbed.ass'),
    [
      '[Script Info]',
      'ScriptType: v4.00+',
      '',
      '[V4+ Styles]',
      'Format: Name, Fontname, Fontsize',
      'Style: Default,Arial,20',
      '',
      '[Events]',
      'Format: Layer, Start, End, Style, Text',
      'Dialogue: 0,0:00:00.50,0:00:03.00,Default,Hello from SubStation Alpha',
      ''
    ].join(String.fromCharCode(10))
  )
  spawnSync(
    FFMPEG,
    ['-y', '-f', 'lavfi', '-i', 'testsrc=duration=4:size=320x240:rate=10',
     '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-c:v', 'libopenh264', '-b:v', '300k',
     '-c:a', 'aac', '-shortest', join(FIXTURES, 'av', 'subbed.mp4')],
    { windowsHide: true }
  )

  // ...and the opposite case: a picture Prism cannot show. MPEG-2 video plays
  // its sound and shows nothing, which must SAY so rather than sit black.
  spawnSync(
    FFMPEG,
    ['-y', '-f', 'lavfi', '-i', 'testsrc=duration=4:size=320x240:rate=10',
     '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4:sample_rate=48000',
     '-c:v', 'mpeg2video', '-c:a', 'aac', '-shortest', join(FIXTURES, 'av', 'nopicture.mkv')],
    { windowsHide: true }
  )

  // A file Prism cannot show, in its own folder so the root counts the filter
  // scenario asserts on stay put. It is never listed by listDir, so opening it
  // is the only way to reach it - which is exactly the case being tested.
  mkdirSync(join(FIXTURES, 'misc'), { recursive: true })
  mkdirSync(join(FIXTURES, 'zips'), { recursive: true })
  // Something Prism genuinely cannot show. It was a .zip until #68, then a
  // .7z until 7-Zip was bundled (2026-08-24) and that opened for real too.
  const blob = Buffer.alloc(2048)
  blob.write('MZ', 'latin1')
  writeFileSync(join(FIXTURES, 'misc', 'program.exe'), blob)
  // A REAL zip for the archive scenario: known members, sizes and nesting.
  const bundle = new AdmZip()
  bundle.addFile('readme.txt', Buffer.from('hello from inside the zip'))
  bundle.addFile('notes/todo.md', Buffer.from('# todo\n- try prism\n'))
  bundle.addFile('notes/deep/extra.txt', Buffer.from('deep'))
  bundle.writeZip(join(FIXTURES, 'zips', 'bundle.zip'))
  // A disc image, for the tree's disc icon (round 33): listed by extension,
  // never opened, so an empty file is enough.
  writeFileSync(join(FIXTURES, 'zips', 'disc.iso'), '')
  // A comic book. Deliberately UNPADDED numbering with a page 10 in it: a
  // plain string sort puts page10 second, which is the bug comicPages exists
  // to avoid, and a fixture that cannot catch it is not worth having. The
  // ComicInfo.xml is what every scanned comic carries and must not be a page.
  mkdirSync(join(FIXTURES, 'comics'), { recursive: true })
  const cbz = new AdmZip()
  cbz.addFile('ComicInfo.xml', Buffer.from('<ComicInfo><Title>Test</Title></ComicInfo>'))
  cbz.addFile('page10.png', PNG)
  cbz.addFile('page2.png', PNG)
  cbz.addFile('page1.png', PNG)
  cbz.addFile('__MACOSX/._page1.png', Buffer.from('resource fork'))
  cbz.writeZip(join(FIXTURES, 'comics', 'story.cbz'))
  // A second one, so Ctrl+Right has somewhere to go.
  const cbz2 = new AdmZip()
  cbz2.addFile('001.png', PNG)
  cbz2.writeZip(join(FIXTURES, 'comics', 'sequel.cbz'))

  // A zip whose whole content is ONE top-level folder, which is what every
  // "download as zip" produces: extract-all must hand that folder up rather
  // than burying it under another named after the archive.
  const wrapped = new AdmZip()
  wrapped.addFile('Collection/one.txt', Buffer.from('first'))
  wrapped.addFile('Collection/sub/two.txt', Buffer.from('second'))
  wrapped.writeZip(join(FIXTURES, 'zips', 'wrapped.zip'))

  // A zip with NO directory records, which is what Google Takeout and `zip -D`
  // produce: every member is a deep path and nothing names the folders. The
  // panel used to show such an archive as empty.
  const flat = new AdmZip()
  for (const name of ['Deep/Inner/one.txt', 'Deep/Inner/two.txt', 'Deep/other.txt'])
    flat.addFile(name, Buffer.from(name))
  flat.writeZip(join(FIXTURES, 'zips', 'nodirs.zip'))

  // Somewhere for a member dragged OUT of the archive to land (#70), and a
  // little tree of its own for the sidebar's move.
  mkdirSync(join(FIXTURES, 'zips', 'out'), { recursive: true })
  // Its own zip for the drag scenario: the archive scenario mutates bundle.zip.
  const dragzip = new AdmZip()
  dragzip.addFile('carry.txt', Buffer.from('carried out of the zip'))
  dragzip.addFile('sub/nested.txt', Buffer.from('nested'))
  dragzip.writeZip(join(FIXTURES, 'zips', 'dragzip.zip'))
  // A zip with a PICTURE in it, for the phone (#106): viewing a member there
  // is an extraction the server grants to that one phone, and a picture is
  // what proves the grant reached the media route. Its own zip, since the
  // archive scenario mutates bundle.zip and the drag scenario dragzip.zip.
  const phonezip = new AdmZip()
  phonezip.addFile('pic.png', PNG)
  phonezip.addFile('readme.txt', Buffer.from('for the phone'))
  phonezip.writeZip(join(FIXTURES, 'zips', 'phone.zip'))
  // Exactly one viewable file: deleting it used to close the whole tab.
  mkdirSync(join(FIXTURES, 'lastfile'), { recursive: true })
  writeFileSync(join(FIXTURES, 'lastfile', 'only.txt'), 'the only one')

  mkdirSync(join(FIXTURES, 'dragbox', 'into'), { recursive: true })
  writeFileSync(join(FIXTURES, 'dragbox', 'movable.txt'), 'drag me')
  writeFileSync(join(FIXTURES, 'dragbox', 'anchor.txt'), 'stay')
  // A film to be WATCHING while it is dragged (#127): a copy of ep1, made
  // above. Put back at the top of the box if a previous run left it inside.
  rmSync(join(FIXTURES, 'dragbox', 'into', 'watching.mp4'), { force: true })
  cpSync(join(FIXTURES, 'ep1.mp4'), join(FIXTURES, 'dragbox', 'watching.mp4'))
  // ...and a DOLBY film (#127, the owner's real case): its sound comes
  // through the sidecar decoder, an ffmpeg of Prism's own holding the file.
  // LONG, not the six-second fixture: its decoder must still be running when
  // the drag lands, which is exactly what held the owner's film. Three
  // minutes of test pattern and a tone in Dolby is a second to encode.
  rmSync(join(FIXTURES, 'dragbox', 'into', 'dolby-watching.mkv'), { force: true })
  const longDolby = spawnSync(
    FFMPEG,
    ['-y', '-f', 'lavfi', '-i', 'testsrc=duration=180:size=320x240:rate=10',
     '-f', 'lavfi', '-i', 'sine=frequency=440:duration=180:sample_rate=48000',
     '-pix_fmt', 'yuv420p', '-c:v', 'libopenh264', '-b:v', '300k', '-c:a', 'ac3', '-ac', '6', '-b:a', '384k',
     '-shortest', join(FIXTURES, 'dragbox', 'dolby-watching.mkv')],
    { windowsHide: true }
  )
  if (longDolby.status !== 0)
    throw new Error(`ffmpeg could not build the long Dolby fixture (tried ${FFMPEG}): ${longDolby.stderr}`)

  writeFileSync(
    join(FIXTURES, 'ep1.en.srt'),
    '1\r\n00:00:00,200 --> 00:00:01,300\r\nHELLO SUBS\r\n'
  )
  return FIXTURES
}

/**
 * ARCHIVES SLOW ENOUGH TO BE CAUGHT MID-FLIGHT (2026-09-19, #166).
 *
 * The extraction window has a Cancel button, and proving it needs an
 * extraction that is still running when the button is pressed. SIZE does not
 * give that on this machine, MEASURED: 800MB of random data, stored, comes
 * out of a 7z in 534ms, which is a race and not a test. What gives it is
 * PPMd, whose DECODER is as slow as its encoder: 200MB of base64 text packed
 * with `-m0=PPMd` took 25.7s to extract here (about 8MB a second), whatever
 * the disk does. 160MB of it is twenty seconds of extraction to press Cancel
 * inside, and it is built once and kept.
 *
 * The zip is for the OTHER engine: adm-zip inflates in-process far too fast
 * to catch by weight, so it is slow by COUNT instead. Six thousand small
 * members are six thousand awaited writes, and Cancel is pressed at the first
 * percent of them.
 *
 * Outside FIXTURES, which is rebuilt on every run, and under `.e2e`, which is
 * ignored: twenty seconds of PPMd is worth paying once, and none of it
 * belongs in git.
 */
export const BIG = join(ROOT, '.e2e', 'big')
export const BIG_FILES = 40
export const MANY_FILES = 6000

export async function buildBigFixtures() {
  const { randomBytes } = await import('node:crypto')
  const seven = join(ROOT, 'vendor', '7zip', '7z.exe')
  if (!existsSync(seven)) throw new Error('the bundled 7-Zip is missing (vendor/7zip/7z.exe)')
  const store = join(BIG, 'store')
  mkdirSync(store, { recursive: true })

  const big = join(store, 'big.7z')
  if (!existsSync(big)) {
    const src = join(BIG, 'src')
    rmSync(src, { recursive: true, force: true })
    mkdirSync(join(src, 'Big'), { recursive: true })
    for (let i = 0; i < BIG_FILES; i += 1)
      writeFileSync(
        join(src, 'Big', `part-${String(i).padStart(3, '0')}.txt`),
        randomBytes(3 << 20).toString('base64')
      )
    // Written under another name and renamed: a build interrupted half way
    // must not be found next time and read as the fixture.
    const part = join(store, 'big.part.7z')
    rmSync(part, { force: true })
    const made = spawnSync(seven, ['a', '-t7z', '-m0=PPMd', '-ms=off', part, join(src, 'Big')], {
      windowsHide: true,
      stdio: 'ignore'
    })
    if (made.status !== 0) throw new Error('7-Zip could not build the big fixture')
    cpSync(part, big)
    rmSync(part, { force: true })
    rmSync(src, { recursive: true, force: true })
  }

  const many = join(store, 'many.zip')
  if (!existsSync(many)) {
    const zip = new AdmZip()
    for (let i = 0; i < MANY_FILES; i += 1)
      zip.addFile(
        `Many/d${String(i % 60).padStart(2, '0')}/f${String(i).padStart(4, '0')}.txt`,
        Buffer.from(`member ${i}\n`.repeat(40))
      )
    zip.writeZip(many)
  }

  // A 7z that FAILS half way, for the window's error state: two stored
  // members, and the bytes of the second one stamped on, so 7-Zip opens it,
  // lists it, extracts the first and reports a CRC error on the other.
  const corrupt = join(store, 'corrupt.7z')
  if (!existsSync(corrupt)) {
    const src = join(BIG, 'csrc')
    rmSync(src, { recursive: true, force: true })
    mkdirSync(src, { recursive: true })
    writeFileSync(join(src, 'a-good.txt'), 'this one is fine\n'.repeat(2000))
    writeFileSync(join(src, 'b-bad.txt'), 'this one gets stamped on\n'.repeat(4000))
    const made = spawnSync(seven, ['a', '-t7z', '-mx0', '-ms=off', corrupt, join(src, '*')], {
      windowsHide: true,
      stdio: 'ignore'
    })
    if (made.status !== 0) throw new Error('7-Zip could not build the corrupt fixture')
    const raw = readFileSync(corrupt)
    // Stored members sit back to back after the 32-byte signature header, in
    // name order: well inside the second one, and nowhere near the headers
    // at the end of the file.
    raw.fill(0x58, 32 + 34000 + 20000, 32 + 34000 + 20400)
    writeFileSync(corrupt, raw)
    rmSync(src, { recursive: true, force: true })
  }

  // PASSWORD-PROTECTED, one for each engine (found missing in review, #166):
  // the window's two answers to a password are different on purpose. A caller
  // that asks for one and tries again gets a window that closes QUIETLY, so
  // the question is not asked on top of an error; every other route gets the
  // error with the password sentence. Neither had been driven through the
  // real app. The 7z keeps its names readable (no `-mhe`), so it lists without
  // a password and only the content needs one, which is the common case; the
  // zip is classic ZipCrypto, which is the one adm-zip opens in-process.
  const locked = {}
  for (const [key, name, args] of [
    ['locked7z', 'locked.7z', ['-t7z', '-mx1']],
    ['lockedZip', 'locked.zip', ['-tzip', '-mem=ZipCrypto']]
  ]) {
    const out = join(store, name)
    locked[key] = out
    if (existsSync(out)) continue
    const src = join(BIG, 'lsrc')
    rmSync(src, { recursive: true, force: true })
    mkdirSync(join(src, 'vault'), { recursive: true })
    writeFileSync(join(src, 'vault', 'secret.txt'), 'the secret, out in the open\n')
    const made = spawnSync(seven, ['a', ...args, '-pletmein', out, join(src, 'vault')], {
      windowsHide: true,
      stdio: 'ignore'
    })
    rmSync(src, { recursive: true, force: true })
    if (made.status !== 0) throw new Error(`7-Zip could not build ${name}`)
  }
  return { big, many, corrupt, ...locked }
}
