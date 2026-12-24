import { spawnStream, type StreamChild } from './spawnWorker'
import { holders } from './holders'
import { access } from './userFs'
import {
  findFfmpeg,
  parseRange,
  sidecarArgs,
  sidecarSize,
  timeForByte,
  wavHeader,
  BYTES_PER_SEC,
  WAV_HEADER_BYTES
} from './ffmpeg'

/**
 * fsaudio:// - a track Chromium cannot decode, served as a seekable WAV.
 *
 * The response is a fiction with real bytes behind it: a 44-byte header, then
 * PCM produced on demand by an ffmpeg started at whatever timestamp the
 * requested byte range stands for. Because the byte rate is constant
 * (see ffmpeg.ts), Chromium's own seeking works unchanged - it asks for a byte
 * offset, and we answer with the audio that belongs there.
 *
 * URL: fsaudio://track/<encoded path>?s=<stream index>&d=<duration seconds>
 */

export const AUDIO_SCHEME = 'fsaudio'

export interface SidecarRequest {
  file: string
  stream: number
  duration: number
}

/** Pull the three things the stream needs out of the URL. null = malformed. */
export function parseSidecarUrl(raw: string): SidecarRequest | null {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  let file: string
  try {
    file = decodeURIComponent(url.pathname).replace(/^\//, '')
  } catch {
    return null
  }
  if (!file) return null
  const stream = Number(url.searchParams.get('s'))
  const duration = Number(url.searchParams.get('d'))
  // -1 is FIRST_AUDIO: the blind route, where nothing probed the container.
  if (!Number.isInteger(stream) || stream < -1) return null
  if (!Number.isFinite(duration) || duration <= 0) return null
  return { file, stream, duration }
}

// Every ffmpeg this module has running. A seek abandons the response mid-flight
// (Chromium simply drops it), and an orphaned decoder would sit there filling a
// pipe nobody reads, so cancellation kills, and so does quitting. Started by
// the process worker (review, 2026-10-28): every seek starts one, and
// CreateProcess on main has frozen every window for seconds (#351).
const live = new Set<StreamChild>()

export function killSidecars(): void {
  for (const p of live) p.kill()
  live.clear()
}

interface Deps {
  /** The root wall: only files the window may see get decoded. */
  allowed: (p: string) => boolean
  /** Asked before `warm` and `allowed`, by name alone (pathWall.ts `named`). */
  named: (p: string) => boolean
  /** Resolve the path off main's thread first (mediaProtocol's `warm`). */
  warm?: (p: string) => Promise<void>
  packaged: boolean
  resourcesPath: string
  appPath: string
}

/** Most the stream may pad when ffmpeg ends early: a second of silence (audit #14). */
export const MAX_PAD_BYTES = BYTES_PER_SEC

/** A decode that ended missing bytes short: a frame or two at the end of a file is padded
 *  to keep the promised length; a long gap means the decode failed, which must say so
 *  instead of becoming one huge buffer of silence. */
export function shortfall(missing: number): 'none' | 'pad' | 'error' {
  if (missing <= 0) return 'none'
  return missing <= MAX_PAD_BYTES ? 'pad' : 'error'
}

/** Async (owner, 2026-10-12, main never waits on the disk): this answers every
 *  Range request of a playing film, every seek included, and its existence
 *  check was a stat on main's thread each time. */
export async function serveSidecarAudio(request: Request, deps: Deps): Promise<Response> {
  const req = parseSidecarUrl(request.url)
  if (!req) return new Response(null, { status: 400 })
  if (!deps.named(req.file)) return new Response(null, { status: 403 })
  await deps.warm?.(req.file)
  if (!deps.allowed(req.file)) return new Response(null, { status: 403 })
  const there = await access(req.file).then(
    () => true,
    () => false
  )
  if (!there) return new Response(null, { status: 403 })

  const tools = findFfmpeg(deps.packaged, deps.resourcesPath, deps.appPath)
  if (!tools) return new Response(null, { status: 503 })

  const total = sidecarSize(req.duration)
  const range = parseRange(request.headers.get('range'), total)
  if (request.headers.get('range') && !range) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${total}` } })
  }
  const start = range?.start ?? 0
  const end = range?.end ?? total - 1
  const length = end - start + 1

  let proc: StreamChild | null = null
  let sent = 0

  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      // The header only exists at the front of the stream; a seek lands past it.
      if (start < WAV_HEADER_BYTES) {
        const head = wavHeader(total - WAV_HEADER_BYTES).subarray(start, Math.min(WAV_HEADER_BYTES, end + 1))
        if (head.length) {
          controller.enqueue(new Uint8Array(head))
          sent += head.length
        }
      }
      if (sent >= length) {
        controller.close()
        return
      }

      const at = timeForByte(Math.max(start, WAV_HEADER_BYTES))
      const child = spawnStream(tools.ffmpeg, sidecarArgs(req.file, req.stream, at), { windowsHide: true })
      proc = child
      live.add(child)
      // Registered by the FILE it reads (#127): a move of that file kills
      // it first, since Chromium does not cancel this response the moment
      // the element goes and the decoder held the film past every retry.
      holders.add(child, req.file)

      const done = (): void => {
        live.delete(child)
        holders.forget(child)
        child.kill()
      }

      child.stdout.on('data', (chunk: Buffer) => {
        if (sent >= length) return
        const take = chunk.length > length - sent ? chunk.subarray(0, length - sent) : chunk
        sent += take.length
        try {
          controller.enqueue(new Uint8Array(take))
        } catch {
          done() // the consumer went away between chunks
          return
        }
        // Backpressure: Chromium buffers a bounded window, and without this
        // ffmpeg would decode a whole film into memory at 200x realtime.
        if ((controller.desiredSize ?? 1) <= 0) child.stdout.pause()
        if (sent >= length) {
          done()
          try {
            controller.close()
          } catch {
            /* already closed */
          }
        }
      })
      child.stdout.on('end', () => {
        done()
        try {
          // Short by a frame or two at the very end of a file: pad rather than
          // break the promised Content-Length, which Chromium reads as an error.
          // A long gap is a failed decode: an error, not a giant buffer of zeros (audit #14).
          const gap = shortfall(length - sent)
          if (gap === 'error') controller.error(new Error('ffmpeg ended early'))
          else {
            if (gap === 'pad') controller.enqueue(new Uint8Array(length - sent))
            controller.close()
          }
        } catch {
          /* already closed */
        }
      })
      child.on('error', () => {
        done()
        try {
          controller.error(new Error('ffmpeg failed to start'))
        } catch {
          /* already gone */
        }
      })
      // stderr is drained and dropped in the worker: an unread pipe blocks the child.
    },
    pull() {
      proc?.stdout.resume()
    },
    cancel() {
      if (proc) {
        live.delete(proc)
        holders.forget(proc)
        proc.kill()
      }
    }
  })

  return new Response(body, {
    status: range ? 206 : 200,
    headers: {
      'Content-Type': 'audio/wav',
      'Content-Length': String(length),
      'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': '*',
      ...(range ? { 'Content-Range': `bytes ${start}-${end}/${total}` } : {})
    }
  })
}
