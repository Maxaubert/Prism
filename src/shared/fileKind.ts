import { extOf } from './path'
import type { FileKind } from './types'

// Extension -> kind. This is the seed of prism-core's fileKind (Phase 1); keep it
// in sync with Filesmith's so both apps agree on what "viewable" means.

const IMAGE = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg', '.avif', '.jxl',
  // .jfif is a JPEG: Windows itself saves them under that name, and leaving it
  // out meant Prism refused a file it decodes perfectly.
  '.tiff', '.tif', '.ico', '.heic', '.heif', '.jfif',
  // Decoded by the bundled ffmpeg in main (imageDecode.ts), since Chromium
  // draws none of these: 2026-08-24.
  '.tga', '.targa', '.pcx', '.psd', '.exr', '.dpx', '.sgi', '.dds',
  '.ppm', '.pgm', '.pbm', '.pnm', '.jp2', '.j2k', '.qoi', '.hdr', '.xbm', '.xpm',
  // Camera raw (rawPreview.ts, 2026-08-24): shown as the full-size JPEG the
  // camera embedded, which is what Explorer and every fast viewer show. It is
  // NOT a development of the sensor data - that needs LibRaw, a native module.
  '.cr2', '.cr3', '.nef', '.nrw', '.arw', '.srf', '.sr2', '.raf', '.orf',
  '.rw2', '.pef', '.dng', '.raw', '.dcr', '.kdc', '.mrw', '.x3f', '.3fr', '.erf'
])
// Video is what CHROMIUM can decode, because Prism decodes audio and not
// picture: MPEG-2, Xvid, WMV, Theora and ProRes are deliberately absent, since
// opening one would show a black window (VideoView says so when it happens).
// The transport-stream family (.ts, .m2ts, .mts) is deliberately absent, and
// was MEASURED before being left out (2026-08-24): Chromium has no MPEG-TS
// demuxer for <video src>, so an .m2ts opened with picture missing and the
// error banner up, even though Prism decoded its AC-3 fine. Two more reasons
// not to force it: .ts and .mts are TypeScript, which this app's code viewer
// opens far more often, and telling them apart needs the file's first bytes
// (0x47 sync), not its name, while fileKind is name-only.
const VIDEO = new Set([
  '.mp4', '.m4v', '.webm', '.ogv', '.mov', '.mkv', '.avi',
  // Containers Chromium cannot open at all. Prism converts them once and
  // plays the copy (videoConvert.ts, 2026-08-24) - usually by COPYING the
  // streams into an mp4, since most hold H.264 already. Still excluded:
  // `.ts` and `.mts`, which are TypeScript to the code viewer and would need
  // the file's first bytes to tell apart.
  '.wmv', '.asf', '.flv', '.f4v', '.mpg', '.mpeg', '.mpe', '.m1v', '.m2v', '.mpv',
  '.m2ts', '.vob', '.3gp', '.3g2', '.divx', '.mxf', '.rm', '.rmvb', '.ogm', '.dv'
])
// Audio, on the other hand, is whatever FFMPEG can read: the sidecar turns any
// of it into PCM, so the container and codec stop mattering (2026-08-24).
const AUDIO = new Set([
  '.mp3', '.m4a', '.aac', '.ogg', '.opus', '.flac', '.wav',
  '.wma', '.ac3', '.dts', '.mka', '.aiff', '.aif', '.m4b', '.amr', '.ape', '.wv', '.au',
  '.dsf', '.dff', '.tta', '.caf', '.mpc', '.ra', '.m4r', '.oga', '.aifc', '.3ga',
  // A score rather than a recording: synthesised by the bundled FluidSynth
  // (midi.ts, 2026-08-24), since nothing else here can make a sound from one.
  '.mid', '.midi', '.kar', '.rmi'
])
// Markdown: text Prism RENDERS (2026-10-12). One list for the viewers, the
// phone and main's image grants. Not `.mk` (a Makefile) and not `.mdx`
// (JSX inside): both stay plain text below.
const MARKDOWN = new Set(['.md', '.markdown', '.mdown', '.mkd', '.mkdn'])
// Not `.svgz`: it is gzip data, so the editor showed noise and a save wrote
// that over the drawing (2026-12-24). Nothing here unpacks one.
const TEXT = new Set([
  ...MARKDOWN,
  '.txt', '.json', '.js', '.ts', '.tsx', '.jsx', '.css',
  '.html', '.xml', '.yml', '.yaml', '.ini', '.log', '.csv',
  // Subtitles are text too (2026-08-12): view one, fix a line, save it.
  '.srt', '.vtt',
  // Source code (2026-08-17). Prism shows these with highlighting and edits
  // them in place; it never runs them. The list is "what someone double-clicks
  // and wants to read", not every extension a highlighter happens to know.
  '.mjs', '.cjs', '.mts', '.cts', '.py', '.pyw', '.rb', '.php', '.go', '.rs',
  '.java', '.kt', '.kts', '.scala', '.swift', '.dart', '.lua', '.pl', '.pm',
  '.r', '.jl', '.hs', '.ex', '.exs', '.erl', '.clj', '.cljs', '.elm', '.vb',
  '.c', '.h', '.cc', '.cpp', '.cxx', '.hpp', '.hh', '.hxx', '.m', '.mm',
  '.cs', '.fs', '.fsx', '.ml', '.mli', '.groovy', '.pas', '.f90', '.tcl',
  '.v', '.sv', '.vhd', '.vhdl', '.asm', '.s',
  '.sh', '.bash', '.zsh', '.fish', '.ps1', '.psm1', '.bat', '.cmd',
  '.sql', '.graphql', '.gql', '.proto', '.tf', '.tfvars',
  '.toml', '.cfg', '.conf', '.properties', '.env', '.editorconfig',
  '.scss', '.sass', '.less', '.styl', '.vue', '.svelte', '.astro',
  '.jsonc', '.json5', '.xhtml', '.diff', '.patch', '.tex', '.rst',
  '.adoc', '.ipynb', '.gradle', '.cmake', '.mk', '.nix', '.zig',
  // 2026-08-24. Some of these (.cr, .scm, .lisp, .el) had a highlighter in
  // codeLang all along and simply never became viewable, which made the code
  // viewer claim languages it would not open. The rest is the sweep that
  // found them: build files, project files, and the plain-text odds and ends
  // people double-click.
  '.cr', '.scm', '.rkt', '.lisp', '.el', '.coffee', '.d', '.vbs', '.hx', '.sml',
  '.cob', '.cbl', '.ino', '.mdx', '.j2', '.jinja', '.nsi', '.nsh', '.lock',
  '.plist', '.csproj', '.vbproj', '.props', '.targets', '.resx', '.xsd', '.xsl',
  '.xslt', '.wsdl', '.desktop', '.service', '.inf', '.reg',
  '.awk', '.ahk', '.vim', '.po', '.pot', '.m3u', '.m3u8', '.sln', '.bib', '.tsv',
  // Subtitle formats Prism cannot yet RENDER over a video, but can perfectly
  // well show and edit as the text they are.
  '.ass', '.ssa', '.sub'
])

// Office and ebook documents (2026-08-24). Converted to HTML in main
// (docConvert.ts) and read, not edited: a viewer, not Office. .doc (the old
// binary format) and .ppt are deliberately absent - they are a different
// format entirely from their x-suffixed successors, and nothing free reads
// them well.
const DOC = new Set([
  '.docx', '.docm', '.odt', '.rtf',
  '.xlsx', '.xlsm', '.xls', '.ods',
  '.pptx', '.ppsx', '.odp',
  '.epub'
])

// Archives Prism can open in place (2026-08-22): zip only. Reading, renaming
// and deleting members means rewriting the container, which adm-zip does for
// zip; 7z and rar would need external binaries and stay unsupported.
/**
 * Comic books, which are archives and deliberately NOT the ARCHIVE kind
 * (2026-08-31).
 *
 * A .cbz is a zip and a .cbr is a rar, but nobody opens one to look at a
 * member list: they are a book, and the archive panel's verbs - Extract all,
 * Add files, and the one permanent Delete in Prism - are the wrong menu
 * entirely to put on one. Its own kind, its own read-only viewer.
 */
const COMIC = new Set(['.cbz', '.cbr'])

const ARCHIVE = new Set([
  '.zip',
  // Read-only, through the bundled 7-Zip (2026-08-24, sevenZip.ts): it lists
  // and extracts all of these, and rar in particular has no free writer worth
  // the name. zip stays the one Prism writes.
  '.7z', '.rar', '.tar', '.gz', '.tgz', '.bz2', '.tbz', '.xz', '.txz', '.iso', '.cab'
])

// Files that carry their kind in the whole name, with no extension to read.
// Matched case-insensitively against the full filename.
const TEXT_NAMES = new Set([
  'dockerfile', 'containerfile', 'makefile', 'gnumakefile', 'cmakelists.txt',
  'rakefile', 'gemfile', 'brewfile', 'procfile', 'vagrantfile', 'jenkinsfile',
  'license', 'licence', 'copying', 'notice', 'authors', 'contributors',
  'readme', 'changelog', 'todo', 'install', 'news'
])

/**
 * The kind Prism shows a file as.
 *
 * `name` is optional and only consulted when the extension says nothing: some
 * files (`Dockerfile`, `Makefile`, `LICENSE`) and every dotfile (`.gitignore`,
 * `.npmrc`) carry their identity in the whole name. Callers that only have an
 * extension keep working unchanged, which is what Filesmith relies on.
 */
export function fileKind(ext: string, name?: string): FileKind {
  const e = ext.toLowerCase()
  if (IMAGE.has(e)) return 'image'
  if (VIDEO.has(e)) return 'video'
  if (AUDIO.has(e)) return 'audio'
  if (e === '.pdf') return 'pdf'
  if (DOC.has(e)) return 'doc'
  // Before ARCHIVE, which they otherwise are.
  if (COMIC.has(e)) return 'comic'
  if (ARCHIVE.has(e)) return 'archive'
  if (TEXT.has(e)) return 'text'
  if (name !== undefined && isTextName(name)) return 'text'
  return 'other'
}

/** True for a markdown file, by name or path: shown rendered, not as code. */
export function isMarkdown(name: string): boolean {
  return MARKDOWN.has(extOf(name))
}

/** Every extension Prism shows as a picture. Main's media types are built
 *  from this list (#31), so a picture added here is typed there too. */
export const imageExtensions = (): string[] => [...IMAGE]

/** True for anything Prism can show (used to filter a folder listing). */
export function isViewable(ext: string, name?: string): boolean {
  return fileKind(ext, name) !== 'other'
}

/** A whole-filename match: a known bare name, or a dotfile like `.gitignore`. */
function isTextName(name: string): boolean {
  const n = name.toLowerCase()
  if (TEXT_NAMES.has(n)) return true
  // A leading dot with no second dot is a config dotfile: `.gitignore`, `.npmrc`,
  // `.eslintrc`. `.eslintrc.json` already matched on its extension above.
  return n.startsWith('.') && n.length > 1 && !n.includes('.', 1)
}
