/**
 * What shape a text file is in, so saving it puts it back the same way.
 *
 * Two bugs lived here (2026-08-30), both of the "Prism quietly corrupted my
 * file" kind, and both invisible until the damage was committed:
 *
 * ENCODING. Every read was `readFile(p, 'utf-8')`. A `.reg` file is UTF-16LE
 * by definition and Prism claims `.reg`; PowerShell 5.1's `>` and `Out-File`
 * write UTF-16LE too, and so does Notepad's "Unicode". Those opened as
 * mojibake, and Prism then offered to save the mojibake back over them.
 *
 * LINE ENDINGS. CodeMirror rejoins its document with `\n` whatever it read,
 * so saving a CRLF file rewrote every line in it. Fixing one typo in a `.bat`
 * showed up as 400 changed lines in git, which is not a diff anyone can read.
 *
 * The sniff is BOM-only and deliberately so. Guessing UTF-16 from interleaved
 * NUL bytes mis-fires on binary-ish text and turns a working file into
 * nonsense, and every real Windows producer of UTF-16 writes the BOM.
 *
 * WITHOUT A BOM a file is UTF-8 when its bytes are, and Windows-1252 when they
 * are not (2026-12-24): older .txt, .bat and .ini files are, and every æøå in
 * one was read as a replacement character and saved back as one. No byte is
 * ever lost in the reading, whichever it is (`decodeUtf8`).
 */

import { isUtf8 } from 'node:buffer'

export type TextEncoding = 'utf8' | 'utf8-bom' | 'utf16le' | 'utf16be' | 'windows1252'
export type Eol = 'lf' | 'crlf'

export interface TextShape {
  encoding: TextEncoding
  eol: Eol
}

const BOM_UTF8 = [0xef, 0xbb, 0xbf]

/** What Windows-1252 has at 0x80 to 0x9F. The five bytes it leaves empty stand
 *  for themselves, so all 256 go there and back. */
const HIGH_1252 =
  '\u20ac\u0081\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u008d\u017d\u008f' +
  '\u0090\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u009d\u017e\u0178'

export const decode1252 = (buf: Buffer): string =>
  buf.toString('latin1').replace(/[\x80-\x9f]/g, (c) => HIGH_1252[c.charCodeAt(0) - 0x80])

/** The text as Windows-1252, or null when it holds a character that has none. */
function encode1252(text: string): Buffer | null {
  let fits = true
  const bytes = text.replace(/[\x80-\x9f\u0100-\uffff]/g, (c) => {
    const at = HIGH_1252.indexOf(c)
    if (at < 0) fits = false
    return String.fromCharCode(0x80 + at)
  })
  return fits ? Buffer.from(bytes, 'latin1') : null
}

/** How many bytes the UTF-8 character at `i` takes; 0 when there is none there. */
function charLength(buf: Buffer, i: number): number {
  const b = buf[i]
  if (b < 0x80) return 1
  const n = b >= 0xc2 && b <= 0xdf ? 2 : b >= 0xe0 && b <= 0xef ? 3 : b >= 0xf0 && b <= 0xf4 ? 4 : 0
  if (!n || i + n > buf.length) return 0
  for (let k = 1; k < n; k += 1) if ((buf[i + k] & 0xc0) !== 0x80) return 0
  const c = buf[i + 1]
  // Overlong forms, surrogates, and past the last code point.
  if ((b === 0xe0 && c < 0xa0) || (b === 0xed && c > 0x9f) || (b === 0xf0 && c < 0x90) || (b === 0xf4 && c > 0x8f))
    return 0
  return n
}

/** More of its non-ASCII is UTF-8 than is not: a UTF-8 file with a few damaged
 *  bytes, not a file in another encoding. */
function mostlyUtf8(buf: Buffer): boolean {
  let good = 0
  let bad = 0
  for (let i = 0; i < buf.length; ) {
    const n = charLength(buf, i)
    if (n > 1) good += 1
    else if (!n) bad += 1
    i += n || 1
  }
  return good > bad
}

/**
 * UTF-8 with nothing lost: a byte that belongs to no character becomes the lone
 * surrogate U+DC00 + byte, which no valid file can hold, and `encodeUtf8` turns
 * it back into that byte. The editor draws one as a replacement mark.
 */
function decodeUtf8(buf: Buffer): string {
  if (isUtf8(buf)) return buf.toString('utf8')
  const parts: string[] = []
  let from = 0
  for (let i = 0; i < buf.length; ) {
    const n = charLength(buf, i)
    if (!n) {
      parts.push(buf.toString('utf8', from, i), String.fromCharCode(0xdc00 + buf[i]))
      from = i + 1
    }
    i += n || 1
  }
  parts.push(buf.toString('utf8', from))
  return parts.join('')
}

function encodeUtf8(text: string): Buffer {
  // The `u` flag matches only surrogates that are not half of a pair.
  const stray = /[\udc80-\udcff]/gu
  const parts: Buffer[] = []
  let from = 0
  for (const m of text.matchAll(stray)) {
    parts.push(Buffer.from(text.slice(from, m.index), 'utf8'), Buffer.from([m[0].charCodeAt(0) - 0xdc00]))
    from = m.index + 1
  }
  if (!parts.length) return Buffer.from(text, 'utf8')
  parts.push(Buffer.from(text.slice(from), 'utf8'))
  return Buffer.concat(parts)
}

/** The encoding a byte-order mark declares. utf8 when there is none. */
export function sniffEncoding(head: Uint8Array): TextEncoding {
  if (head.length >= 3 && head[0] === 0xef && head[1] === 0xbb && head[2] === 0xbf) return 'utf8-bom'
  // FF FE 00 00 is UTF-32LE, whose first two bytes are UTF-16LE's mark. Prism
  // does not read UTF-32; calling it UTF-16 would produce NUL-riddled text, so
  // it falls through to utf8 and looks wrong rather than pretending.
  if (head.length >= 2 && head[0] === 0xff && head[1] === 0xfe) {
    if (head.length >= 4 && head[2] === 0x00 && head[3] === 0x00) return 'utf8'
    return 'utf16le'
  }
  if (head.length >= 2 && head[0] === 0xfe && head[1] === 0xff) return 'utf16be'
  return 'utf8'
}

/** Decode a whole file, reporting what it turned out to be. */
export function decodeText(buf: Buffer): { text: string; encoding: TextEncoding } {
  const encoding = sniffEncoding(buf.subarray(0, 4))
  switch (encoding) {
    case 'utf16le':
      // TextDecoder strips the mark itself, for utf-8 and utf-16 alike.
      return { text: new TextDecoder('utf-16le').decode(buf), encoding }
    case 'utf16be':
      return { text: new TextDecoder('utf-16be').decode(buf), encoding }
    case 'utf8-bom':
      return { text: decodeUtf8(buf.subarray(BOM_UTF8.length)), encoding }
    default:
      if (isUtf8(buf) || mostlyUtf8(buf)) return { text: decodeUtf8(buf), encoding }
      return { text: decode1252(buf), encoding: 'windows1252' }
  }
}

/**
 * Which line ending the file uses.
 *
 * CRLF wins a tie, and wins an empty or single-line file: this runs on
 * Windows, every native tool here writes CRLF, and the cost of being wrong is
 * asymmetric - guessing LF on a CRLF file rewrites the whole file on the
 * first save, while guessing CRLF on a one-line LF file changes one byte.
 */
export function detectEol(text: string): Eol {
  const lf = (text.match(/\n/g) ?? []).length
  if (!lf) return 'crlf'
  const crlf = (text.match(/\r\n/g) ?? []).length
  return crlf >= lf - crlf ? 'crlf' : 'lf'
}

/** Put the text back in the shape the file was in. */
export function encodeText(text: string, shape: TextShape): Buffer {
  // Normalise first, so a buffer that picked up mixed endings comes out
  // consistent rather than gaining a stray \r\r\n.
  const body =
    shape.eol === 'crlf' ? text.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n') : text.replace(/\r\n/g, '\n')
  switch (shape.encoding) {
    case 'utf8-bom':
      return Buffer.concat([Buffer.from(BOM_UTF8), encodeUtf8(body)])
    case 'utf16le':
      return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(body, 'utf16le')])
    case 'utf16be': {
      const le = Buffer.from(body, 'utf16le')
      const be = Buffer.alloc(le.length)
      for (let i = 0; i + 1 < le.length; i += 2) {
        be[i] = le[i + 1]
        be[i + 1] = le[i]
      }
      return Buffer.concat([Buffer.from([0xfe, 0xff]), be])
    }
    case 'windows1252':
      // A character it has no byte for (an arrow, an emoji) takes the whole
      // file to UTF-8, which loses nothing and is what the next read finds.
      return encode1252(body) ?? encodeUtf8(body)
    default:
      return encodeUtf8(body)
  }
}

/** Everything about the file a save has to reproduce. */
export function shapeOf(buf: Buffer): { text: string } & TextShape {
  const { text, encoding } = decodeText(buf)
  return { text, encoding, eol: detectEol(text) }
}

/**
 * The shape for a save with no remembered read (2026-10-16): what is on disk
 * now, or for a file that is not there, utf-8 with CRLF, the same choice
 * `detectEol` makes for an empty file. It used to be utf-8 with LF whatever
 * the file held, so a CRLF .bat or a UTF-16 .reg written under a path Prism
 * had never read came back with every line or every byte changed.
 */
export function fallbackShape(disk: Buffer | null): TextShape {
  if (!disk) return { encoding: 'utf8', eol: 'crlf' }
  const { encoding, eol } = shapeOf(disk)
  return { encoding, eol }
}

/**
 * Carry remembered shapes along with a rename or a move (2026-10-16). The map
 * is keyed by the lowercased path that was READ, and nothing re-keyed it, while
 * the renderer moves the unsaved buffer to the new name (`rekeyBuffer`). A
 * dirty .bat renamed before its save was then written with the fallback. A
 * folder carries every file under it.
 */
export function moveShapes(shapes: Map<string, TextShape>, from: string, to: string): void {
  const f = from.toLowerCase().replace(/[\\/]+$/, '')
  const t = to.replace(/[\\/]+$/, '')
  for (const [k, shape] of [...shapes]) {
    const under = k.startsWith(f + '\\') || k.startsWith(f + '/')
    if (k !== f && !under) continue
    shapes.delete(k)
    shapes.set((t + k.slice(f.length)).toLowerCase(), shape)
  }
}
