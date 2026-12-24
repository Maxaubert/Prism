import { inputArgs } from './ffmpegInput'
import { execFile } from './spawnWorker'
import { readdir, readFile, stat } from './userFs'
import { basename, dirname, extname, join } from 'path'
import { exists, sleep } from './fsUtil'
import { decodeText, sniffEncoding } from './textFile'
import type { SubtitleTrack } from '@shared/ipcTypes'

// Sidecar subtitles, the convention every player follows: "Episode.mkv" is
// subtitled by "Episode.srt" / "Episode.en.srt" / "Episode.vtt" in the same
// folder (or a Subs/ subfolder), so a hundred-episode season needs zero clicks.
// Chromium renders WebVTT natively; SRT differs only in trivia, so it is
// converted rather than parsed. Embedded (in-container) tracks need a demuxer
// and are deliberately not attempted.

export type SubTrack = SubtitleTrack

const SUB_EXTS = new Set(['.srt', '.vtt', '.ass', '.ssa'])
// SubStation Alpha carries positioning, fonts and colours that WebVTT has no
// way to express, so ffmpeg converts it and the styling is dropped: the lines
// and their timings survive, which is the part a viewer needs. Everything else
// here is plain text and needs no help.
const FFMPEG_SUBS = new Set(['.ass', '.ssa'])
const SUB_DIRS = ['subs', 'sub', 'subtitles']

/** "en" / "eng" / "en-US" -> "English"; anything unknown comes back as itself. */
function languageLabel(token: string): string | null {
  if (!/^[a-z]{2,3}(-[a-z]{2,4})?$/i.test(token)) return null
  try {
    const name = new Intl.DisplayNames(['en'], { type: 'language' }).of(token.toLowerCase())
    // Intl echoes unknown codes back; an echo is not a language name.
    return name && name.toLowerCase() !== token.toLowerCase() ? name : token
  } catch {
    return null
  }
}

/**
 * The sidecar names that belong to `videoName`, from one folder's file list.
 * A match is the video's stem, optionally followed by dot-separated qualifiers
 * ("Movie.en.srt", "Movie.en.forced.srt"), with a subtitle extension.
 */
export function matchSubs(videoName: string, names: string[]): Array<{ name: string; label: string }> {
  const stem = videoName.slice(0, videoName.length - extname(videoName).length)
  const out: Array<{ name: string; label: string }> = []
  for (const name of names) {
    const ext = extname(name).toLowerCase()
    if (!SUB_EXTS.has(ext)) continue
    const subStem = name.slice(0, name.length - ext.length)
    if (subStem.toLowerCase() === stem.toLowerCase()) {
      out.push({ name, label: 'Subtitles' })
      continue
    }
    if (!subStem.toLowerCase().startsWith(stem.toLowerCase() + '.')) continue
    const qualifiers = subStem.slice(stem.length + 1).split('.')
    const lang = qualifiers.map(languageLabel).find(Boolean)
    out.push({ name, label: lang ?? qualifiers.join(' ') })
  }
  return out
}

/**
 * SRT -> WebVTT. The differences that matter: the header line, dot decimal
 * separators in timestamps, and SRT's habit of decimal-less or CRLF-happy
 * files. Cue text (including <i>/<b> tags, which VTT also understands) passes
 * through untouched.
 */
export function srtToVtt(srt: string): string {
  const body = srt
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    // "00:01:02,345 --> 00:01:04,000" - the comma is the whole disagreement.
    // Some tools write the hours with one digit; WebVTT wants two.
    .replace(/(\d{1,3})(:\d{2}:\d{2}),(\d{3})/g, (_m, h: string, ms: string, f: string) => `${h.padStart(2, '0')}${ms}.${f}`)
  return 'WEBVTT\n\n' + body.trim() + '\n'
}

/** The tracks on disk for a video: its own folder, then the Subs/ variants.
 *  One readdir of the folder, reused for both the sidecars and the Subs/
 *  lookup: this runs in the main process, and disks can be network shares.
 *  Async (owner, 2026-10-12, main never waits on the disk): a huge folder or
 *  a slow share held every window for the length of the listing. */
export async function sidecarsFor(videoPath: string): Promise<SubTrack[]> {
  const dir = dirname(videoPath)
  const video = basename(videoPath)
  let names: string[]
  try {
    names = await readdir(dir)
  } catch {
    return []
  }
  const out: SubTrack[] = matchSubs(video, names).map((m) => ({
    path: join(dir, m.name),
    label: m.label
  }))
  for (const sub of SUB_DIRS) {
    const real = names.find((n) => n.toLowerCase() === sub)
    if (!real) continue
    let subNames: string[]
    try {
      subNames = await readdir(join(dir, real))
    } catch {
      continue // a file wearing a folder's name, or unreadable
    }
    for (const m of matchSubs(video, subNames)) {
      out.push({ path: join(dir, real, m.name), label: m.label })
    }
  }
  return out
}

/** How long a picked file may take to answer: it can be on a share that is off,
 *  and the tracks beside the film must not wait for that. */
const PICKED_WAIT_MS = 1500

/** The files the user picked by hand for a film that are still there and are
 *  not among `beside`, the ones found by name. */
export async function pickedTracks(
  beside: SubTrack[],
  picked: string[],
  waitMs = PICKED_WAIT_MS,
  there: (p: string) => Promise<boolean> = exists
): Promise<SubTrack[]> {
  const listed = new Set(beside.map((t) => t.path.toLowerCase()))
  const rest = picked.filter((p) => SUB_EXTS.has(extname(p).toLowerCase()) && !listed.has(p.toLowerCase()))
  const found = await Promise.all(rest.map((p) => Promise.race([there(p), sleep(waitMs).then(() => false)])))
  return rest.filter((_p, i) => found[i]).map((path) => ({ path, label: basename(path) }))
}

// A subtitle file is kilobytes; a "subtitle file" this big is something else
// wearing the extension, and reading it would stall the main process.
const MAX_SUB_BYTES = 5 * 1024 * 1024

/** Drop STYLE and REGION blocks: they are the one part of WebVTT that can
 *  reference the network (::cue background url(...)), and a downloaded
 *  subtitle must not get to phone home just by being displayed. WebVTT is
 *  blank-line-separated blocks, so it is filtered as blocks. */
export function stripVttStyles(vtt: string): string {
  return vtt
    .split(/\r?\n[ \t]*\r?\n/)
    .filter((block) => !/^(?:STYLE|REGION)\b/.test(block.trimStart()))
    .join('\n\n')
}

/** A subtitle file's bytes as text (audit #17): a BOM names UTF-16 or UTF-8;
 *  with none, UTF-8 if it is valid, else Windows-1252, which is what most old
 *  SRTs with accents are. */
export function decodeSubtitle(buf: Buffer): string {
  if (sniffEncoding(buf.subarray(0, 4)) !== 'utf8') return decodeText(buf).text
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf)
  } catch {
    return new TextDecoder('windows-1252').decode(buf)
  }
}
/** A track's text as WebVTT, whatever it was on disk.
 *
 *  Async because of the .ass/.ssa branch: ffmpeg through execFileSync stopped
 *  the whole main process, and a subtitle track is loaded while a film is
 *  already playing - the one moment nothing should stutter. */
export async function readAsVtt(path: string, ffmpeg?: string | null): Promise<string | null> {
  const ext = extname(path).toLowerCase()
  if (!SUB_EXTS.has(ext)) return null
  try {
    if ((await stat(path)).size > MAX_SUB_BYTES) return null
    if (FFMPEG_SUBS.has(ext)) {
      if (!ffmpeg) return null
      const out = await new Promise<Buffer | null>((resolve) => {
        execFile(
          ffmpeg,
          assToVttArgs(path),
          { timeout: 15000, maxBuffer: MAX_SUB_BYTES * 2, encoding: 'buffer', windowsHide: true },
          (err, stdout) => resolve(err ? null : stdout)
        )
      })
      return out ? stripVttStyles(out.toString('utf-8')) : null
    }
    const text = decodeSubtitle(await readFile(path))
    return stripVttStyles(ext === '.srt' ? srtToVtt(text) : text)
  } catch {
    return null
  }
}

/** ffmpeg argv for "this subtitle file, as WebVTT, on stdout". */
export function assToVttArgs(path: string): string[] {
  return ['-hide_banner', '-loglevel', 'error', '-nostdin', ...inputArgs(path), '-map', '0:s:0', '-f', 'webvtt', 'pipe:1']
}
