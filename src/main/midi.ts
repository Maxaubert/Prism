import { execFile } from './spawnWorker'
import { createHash } from 'crypto'
import { mkdir, rename, rm, stat, utimes } from './userFs'
import { extname, join } from 'path'
import { vendorDirs } from './vendorDirs'
import { exists } from './fsUtil'
import { evictCache } from './videoConvert'

/**
 * MIDI, synthesised.
 *
 * A .mid holds no sound at all: it is a score - which note, which instrument,
 * when - and playing one means rendering it through an instrument bank.
 * Chromium cannot, ffmpeg cannot (its build has no fluidsynth), so Prism
 * carries a synthesiser and a General MIDI soundfont and renders the file to a
 * WAV once. What plays after that is an ordinary wav.
 *
 * The rendering is the soundfont's interpretation, not "the" sound of the
 * file: two players with different banks produce audibly different music, and
 * that is what MIDI is.
 */

const MIDI_EXTS = new Set(['.mid', '.midi', '.kar', '.rmi'])

export function isMidi(path: string): boolean {
  return MIDI_EXTS.has(extname(path).toLowerCase())
}

/** Where the bundled synthesiser lives; the same walk-up rule as ffmpeg. */
export function fluidDirs(packaged: boolean, resourcesPath: string, appPath: string): string[] {
  const dirs = vendorDirs(
    'fluidsynth',
    'bin',
    packaged,
    resourcesPath,
    appPath
  )
  return dirs
}

export interface Fluid {
  exe: string
  soundfont: string
}

let cached: Promise<Fluid | null> | undefined

/**
 * The bundled synthesiser, looked for once a session. Async (owner,
 * 2026-10-12, main never waits on the disk): the first MIDI opened probed up
 * to eight paths on main's thread. Callers share one search.
 */
export function findFluid(packaged: boolean, resourcesPath: string, appPath: string): Promise<Fluid | null> {
  if (cached !== undefined) return cached
  cached = (async (): Promise<Fluid | null> => {
    for (const dir of fluidDirs(packaged, resourcesPath, appPath)) {
      const exe = join(dir, 'fluidsynth.exe')
      const soundfont = join(dir, 'soundfont.sf3')
      // Both halves or neither: a synthesiser with no bank renders silence.
      if ((await exists(exe)) && (await exists(soundfont))) return { exe, soundfont }
    }
    return null
  })()
  return cached
}

/** Test seam. */
export function resetFluid(): void {
  cached = undefined
}

/** fluidsynth argv for "render this score to this wav, quietly". */
export function midiArgs(soundfont: string, midi: string, out: string): string[] {
  return [
    '-ni', // no shell, no live audio device
    '-F', out,
    '-T', 'wav', // said, not guessed from a name that ends in .part
    '-r', '44100',
    '-g', '0.8', // a little headroom: the default clips busy arrangements
    soundfont,
    midi
  ]
}

/** A stable name for the rendered copy: same file, same result. `midi2`: names
 *  from before the `.part` step can hold half a song, so they are not reused. */
export function renderName(path: string, mtimeMs: number, size: number): string {
  return createHash('sha256').update(`midi2|${path.toLowerCase()}|${mtimeMs}|${size}`).digest('hex').slice(0, 32) + '.wav'
}

const jobs = new Map<string, Promise<string>>()

/** About 100 minutes of music at 10 MB a minute, then the oldest go. */
const WAV_CACHE_MAX = 1024 * 1024 * 1024

/**
 * Render a MIDI file to WAV, or hand back the one rendered last time. Two
 * callers asking for the same file share one render. It is written beside its
 * name and renamed when it is whole, so half a song never looks finished.
 */
export async function renderMidi(fluid: Fluid, path: string, dir: string, maxBytes = WAV_CACHE_MAX): Promise<string> {
  await mkdir(dir, { recursive: true })
  const st = await stat(path)
  const out = join(dir, renderName(path, st.mtimeMs, st.size))
  const have = await stat(out).catch(() => null)
  if (have && have.size > 0) {
    // Touched, so eviction reads the ones nobody plays (videoConvert's rule).
    const now = new Date()
    void utimes(out, now, now).catch(() => {})
    return out
  }
  // Nothing is awaited from here to `jobs.set`, so two callers share one render.
  const running = jobs.get(out)
  if (running) return running

  const partial = out + '.part'
  const job = new Promise<void>((resolve, reject) => {
    execFile(
      fluid.exe,
      midiArgs(fluid.soundfont, path, partial),
      { timeout: 120000, windowsHide: true, maxBuffer: 4 << 20 },
      // A full disk is only said on stderr ("Audio file write error").
      (err, _stdout, stderr) => (err || /write error/i.test(stderr) ? reject(new Error('render')) : resolve())
    )
  })
    .then(async () => {
      if ((await stat(partial)).size <= 0) throw new Error('empty')
      await rename(partial, out)
      void evictCache(dir, maxBytes, out, '.wav')
      return out
    })
    .catch(async () => {
      await rm(partial, { force: true }).catch(() => {})
      throw new Error('could not synthesise this MIDI file')
    })
    // Listed until the `.part` is renamed or gone, so a second open joins this
    // render rather than writing the same file.
    .finally(() => jobs.delete(out))
  jobs.set(out, job)
  return job
}
