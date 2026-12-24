import { readFile } from './userFs'
import { extname, posix } from 'path'
import { workbookToHtml } from './sheetHtml'
import { decode1252 } from './textFile'

/**
 * Office and ebook documents, turned into HTML the viewer can show.
 *
 * Prism renders PDF itself and markdown through react-markdown; everything
 * else here is a container of XML that has to be walked. The results are
 * honest about their limits: a .docx keeps its structure, a spreadsheet
 * becomes one table per sheet, a presentation becomes its slides' text and
 * pictures in order. None of this is a re-implementation of Office, and it
 * does not pretend to be - it is a VIEWER, for reading a file you were sent.
 *
 * Everything is sanitised HERE, in main, before it reaches the renderer: the
 * XHTML inside an epub is somebody else's markup, and the renderer it would
 * land in can reach window.prism.
 */

export type DocKind = 'word' | 'sheet' | 'slides' | 'book' | 'rtf'

const KINDS: Record<string, DocKind> = {
  '.docx': 'word',
  '.docm': 'word',
  '.odt': 'word',
  '.rtf': 'rtf',
  '.xlsx': 'sheet',
  '.xlsm': 'sheet',
  '.xls': 'sheet',
  '.ods': 'sheet',
  '.pptx': 'slides',
  '.ppsx': 'slides',
  '.odp': 'slides',
  '.epub': 'book'
}

export function docKind(ext: string): DocKind | null {
  return KINDS[ext.toLowerCase()] ?? null
}

/** Escape text for dropping into HTML. */
export function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// ---------------------------------------------------------------------------
// RTF
// ---------------------------------------------------------------------------

/**
 * RTF to plain paragraphs.
 *
 * RTF is a control-word format with no document tree worth reconstructing for
 * a viewer, so this keeps what a reader needs - the words, the paragraph
 * breaks, and the accented characters - and drops the formatting. Anything
 * cleverer would be a word processor.
 */
export function rtfToHtml(rtf: string): string {
  return paragraphs(rtfText(rtf))
}

/** Groups that hold no readable text: their whole contents are skipped. */
const RTF_SKIP =
  /^[\r\n ]*\\(fonttbl|colortbl|stylesheet|generator|info|pict|object|themedata|colorschememapping|latentstyles|listtable|rsidtbl|xmlnstbl|datastore|mmath|fldinst|sp|shprslt)(?![a-z])/

/** `{\*\name`: a group its writer marks as safe to leave out by a reader that
 *  does not know it. Bookmark names and field codes are such groups. */
const RTF_OPTIONAL = /^[\r\n ]*\\\*[\r\n ]*\\([a-z]+)/

/** The marked groups with something to read inside: a text box, a
 *  footnote, and the end of a row in a table inside a table. */
const RTF_KEEP = new Set(['shpinst', 'footnote', 'nesttableprops'])

/** The control words that stand for text or for a break. */
const RTF_TEXT = new Map([
  ['par', '\n'],
  ['line', '\n'],
  ['sect', '\n'],
  ['page', '\n'],
  ['row', '\n'],
  ['nestrow', '\n'],
  ['tab', '\t'],
  ['cell', '\t'],
  ['nestcell', '\t'],
  ['lquote', '\u2018'],
  ['rquote', '\u2019'],
  ['ldblquote', '\u201c'],
  ['rdblquote', '\u201d'],
  ['bullet', '\u2022'],
  ['endash', '\u2013'],
  ['emdash', '\u2014'],
  ['enspace', '\u2002'],
  ['emspace', '\u2003']
])

/** The one-character escapes that stand for text; any other prints nothing. */
const RTF_SYMBOL: Record<string, string> = {
  '\\': '\\',
  '{': '{',
  '}': '}',
  '~': '\u00a0',
  _: '\u2011',
  '\r': '\n',
  '\n': '\n'
}

/**
 * The readable text of an RTF.
 *
 * Walked brace by brace rather than pattern-matched: `{\fonttbl{\f0 Arial;}}`
 * nests, and a regex that stops at the first `}` leaves "Arial;" sitting in
 * the middle of the document. Formatting is dropped on purpose - this is a
 * viewer, and rebuilding a word processor's model to show someone a letter is
 * not the job.
 */
function rtfText(rtf: string): string {
  let out = ''
  let i = 0
  // What a group sets ends with it. `skip`: inside a group we are ignoring.
  // `standIns`: how many characters follow each \uN for readers that cannot do
  // unicode, which \ucN changes.
  let group = { skip: false, standIns: 1 }
  const outer: Array<typeof group> = []
  // Stand-ins still to be left out. They never reach past a brace.
  let drop = 0
  const say = (text: string): void => {
    if (drop > 0) drop--
    else if (!group.skip) out += text
  }
  while (i < rtf.length) {
    const c = rtf[i]
    if (c === '{') {
      const start = rtf.slice(i + 1, i + 60)
      const optional = RTF_OPTIONAL.exec(start)
      const unread = optional ? !RTF_KEEP.has(optional[1]) : RTF_SKIP.test(start)
      outer.push(group)
      group = { skip: group.skip || unread, standIns: group.standIns }
      drop = 0
      i++
      continue
    }
    if (c === '}') {
      group = outer.pop() ?? group
      drop = 0
      i++
      continue
    }
    if (c !== '\\') {
      if (c !== '\r' && c !== '\n') say(c)
      i++
      continue
    }
    const hex = /^\\'([0-9a-f]{2})/i.exec(rtf.slice(i, i + 4))
    if (hex) {
      say(decode1252(Buffer.from([parseInt(hex[1], 16)])))
      i += hex[0].length
      continue
    }
    const word = /^\\([a-z]+)(-?\d+)? ?/i.exec(rtf.slice(i, i + 60))
    if (word) {
      const name = word[1].toLowerCase()
      const n = Number(word[2] ?? 0)
      const text = RTF_TEXT.get(name)
      i += word[0].length
      if (name === 'bin') i += Math.max(0, n)
      else if (name === 'uc') group.standIns = Math.max(0, n)
      else if (name === 'u') {
        drop = 0
        say(String.fromCharCode(n & 0xffff))
        drop = group.standIns
      } else if (text !== undefined) {
        // A break is never a stand-in: the writer left the stand-in out.
        if (text === '\n') drop = 0
        say(text)
      }
      continue
    }
    const next = rtf[i + 1] ?? ''
    if (next === '\r' || next === '\n') drop = 0
    const symbol = RTF_SYMBOL[next]
    if (symbol) say(symbol)
    i += next === '\r' && rtf[i + 2] === '\n' ? 3 : 2
  }
  return out
}

/** Non-empty lines, as escaped paragraphs. */
function paragraphs(text: string): string {
  return text
    .split('\n')
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${esc(p)}</p>`)
    .join('\n')
}

// ---------------------------------------------------------------------------
// OpenDocument (odt / odp) - zipped XML
// ---------------------------------------------------------------------------

/** Text runs out of an ODF body, one paragraph per text:p / text:h. */
export function odfToHtml(xml: string): string {
  const body = /<office:body[^>]*>([\s\S]*)<\/office:body>/.exec(xml)?.[1] ?? xml
  const out: string[] = []
  // An empty one closes itself, and is not the start of anything.
  for (const m of body.matchAll(/<text:(p|h)\b[^>]*(?<!\/)>([\s\S]*?)<\/text:\1>/g)) {
    const heading = m[1] === 'h'
    const text = m[2]
      .replace(/<text:s\/>/g, ' ')
      .replace(/<text:tab\/>/g, '\t')
      .replace(/<text:line-break\/>/g, ' ')
      .replace(/<[^>]+>/g, '')
      .trim()
    if (!text) continue
    out.push(heading ? `<h2>${esc(unent(text))}</h2>` : `<p>${esc(unent(text))}</p>`)
  }
  return out.join('\n')
}

/** The five XML entities, back to their characters. */
function unent(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, d: string) => String.fromCharCode(Number(d)))
    .replace(/&amp;/g, '&')
}

// ---------------------------------------------------------------------------
// PowerPoint - one section per slide
// ---------------------------------------------------------------------------

/** The text of one slide's XML, in reading order, as paragraphs. */
export function slideToHtml(xml: string): string {
  const lines: string[] = []
  for (const p of xml.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g)) {
    const text = [...p[1].matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((t) => unent(t[1])).join('')
    if (text.trim()) lines.push(text.trim())
  }
  if (!lines.length) return ''
  // The first line of a slide is its title far more often than not.
  const [title, ...rest] = lines
  return (
    `<h2>${esc(title)}</h2>` + (rest.length ? '\n' + rest.map((l) => `<p>${esc(l)}</p>`).join('\n') : '')
  )
}

/** Slide files in the order PowerPoint numbers them, not the order zip lists. */
export function slideOrder(names: string[]): string[] {
  return names
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => Number(/(\d+)\.xml$/.exec(a)?.[1] ?? 0) - Number(/(\d+)\.xml$/.exec(b)?.[1] ?? 0))
}

// ---------------------------------------------------------------------------
// EPUB - the spine, in order
// ---------------------------------------------------------------------------

/** One attribute of a tag, with either kind of quote. */
function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag)
  return m ? unent(m[1] ?? m[2]) : null
}

/** A url's escapes back to characters; one that is not a url stays as it is. */
function unescapeUrl(s: string): string {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

/** Where the OPF lives, from META-INF/container.xml. */
export function opfPath(containerXml: string): string | null {
  return attr(containerXml, 'full-path')
}

/**
 * The reading order: spine idrefs resolved through the manifest.
 *
 * The tags may carry a namespace prefix (`<opf:item>`), and an href is a LINK,
 * so `ch%201.xhtml` names the zip member "ch 1.xhtml".
 */
export function spineFiles(opf: string, opfDir: string): string[] {
  const manifest = new Map<string, string>()
  for (const m of opf.matchAll(/<(?:[\w.-]+:)?item\s[^>]*>/g)) {
    const id = attr(m[0], 'id')
    const href = attr(m[0], 'href')?.split('#')[0]
    if (id && href) manifest.set(id, unescapeUrl(href))
  }
  const out: string[] = []
  for (const m of opf.matchAll(/<(?:[\w.-]+:)?itemref\s[^>]*>/g)) {
    const href = manifest.get(attr(m[0], 'idref') ?? '')
    if (href) out.push(posix.join(opfDir, href))
  }
  return out
}

/** The body of one XHTML chapter, with its own <head> and scripts dropped. */
export function chapterBody(xhtml: string): string {
  const body = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(xhtml)?.[1] ?? xhtml
  return body.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '')
}

// ---------------------------------------------------------------------------
// The one entry point
// ---------------------------------------------------------------------------

interface ZipLike {
  getEntries: () => Array<{ entryName: string; isDirectory: boolean; getData: () => Buffer }>
}

/** Read one named member of an open zip as text. */
function readText(zip: ZipLike, name: string): string | null {
  const entries = zip.getEntries()
  const hit =
    entries.find((e) => e.entryName === name || e.entryName.replace(/^\.\//, '') === name) ??
    // Some writers keep a link's escapes in the member's own name.
    entries.find((e) => unescapeUrl(e.entryName) === name)
  return hit ? hit.getData().toString('utf8') : null
}

/**
 * Turn a document into HTML. Returns the body only - the viewer supplies the
 * page around it - or null when the file is not one of these.
 */
export async function convertDoc(path: string): Promise<string | null> {
  const kind = docKind(extname(path))
  if (!kind) return null
  const AdmZip = (await import('adm-zip')).default
  const ext = extname(path).toLowerCase()

  // Read with fs/promises (owner, 2026-10-12, main never waits on the disk):
  // an rtf with pictures in it is tens of MB.
  if (kind === 'rtf') return rtfToHtml(decode1252(await readFile(path)))

  if (kind === 'word' && (ext === '.docx' || ext === '.docm')) {
    const mammoth = await import('mammoth')
    const r = await mammoth.convertToHtml(
      { path },
      {
        // Pictures come through as data URIs: there is nowhere else to put
        // them, and the page must not reach for anything off disk.
        convertImage: mammoth.images.imgElement(async (image) => {
          const buf = await image.read('base64')
          return { src: `data:${image.contentType};base64,${buf}` }
        })
      }
    )
    return r.value
  }

  if (kind === 'word' || (kind === 'slides' && ext === '.odp')) {
    // sync-ok: runs on the document worker thread (docWorker.ts), never main
    const zip = new AdmZip(path) as unknown as ZipLike
    const xml = readText(zip, 'content.xml')
    return xml ? odfToHtml(xml) : null
  }

  if (kind === 'sheet') {
    const XLSX = await import('xlsx')
    // cellStyles brings the column widths and fills the grid draws (#437).
    const wb = XLSX.read(await readFile(path), { type: 'buffer', cellStyles: true })
    return workbookToHtml(wb.SheetNames, wb.Sheets)
  }

  if (kind === 'slides') {
    // sync-ok: runs on the document worker thread (docWorker.ts), never main
    const zip = new AdmZip(path) as unknown as ZipLike
    const names = zip.getEntries().map((e) => e.entryName)
    const slides = slideOrder(names)
    if (!slides.length) return null
    return slides
      .map((n, i) => {
        const body = slideToHtml(readText(zip, n) ?? '')
        return `<section><p class="slide-no">Slide ${i + 1}</p>\n${body || '<p><em>No text on this slide.</em></p>'}</section>`
      })
      .join('\n<hr />\n')
  }

  // epub
  // sync-ok: runs on the document worker thread (docWorker.ts), never main
  const zip = new AdmZip(path) as unknown as ZipLike
  const container = readText(zip, 'META-INF/container.xml')
  const opfName = container ? opfPath(container) : null
  const opf = opfName ? readText(zip, opfName) : null
  if (!opf || !opfName) return null
  const dir = opfName.includes('/') ? opfName.slice(0, opfName.lastIndexOf('/')) : ''
  const files = spineFiles(opf, dir)
  if (!files.length) return null
  // A whole book at once is what a reader wants to scroll; a 900-page one is
  // also a lot of DOM, so it is capped and says so.
  const MAX = 400
  const parts = files.slice(0, MAX).map((f) => chapterBody(readText(zip, f) ?? ''))
  if (files.length > MAX) parts.push(`<p><em>Showing the first ${MAX} sections of ${files.length}.</em></p>`)
  return parts.join('\n<hr />\n')
}
