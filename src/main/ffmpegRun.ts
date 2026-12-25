import { open } from './userFs'
import { execFile as execWorker, type ExecBufferCallback, type ExecCallback, type ExecError, type ExecOptions } from './spawnWorker'

/**
 * A JPEG OPENS AS ITS PLAIN MAIN PICTURE (2026-12-24). Phones store more
 * pictures in one JPEG (a gain map, a preview) with an index of them (MPF).
 * ffmpeg 9.1 reads such a file through that index (`jpeg_mpf`): a size in it
 * that is too small cuts the picture, a damaged index refuses the file. No
 * option turns that off, and leaving `jpeg_mpf` out of the formats refuses
 * the file too (the list is asked after the format is chosen). So the first
 * bytes are read here, and a JPEG, whatever its name, gets ffmpeg's plain
 * JPEG reader by name. Any other file is left to ffmpeg.
 *
 * Everything in main that reads a picture with ffmpeg or ffprobe runs through
 * this `execFile` (the worker's, same shape) or asks `plainJpeg` first;
 * `ffmpegInput.test.ts` holds that. The callers that only read films, sound
 * and subtitles do not: a JPEG is none of these.
 */

/** A dead network drive may never answer: ffmpeg then starts as it is, under
 *  the caller's own timeout. */
const LOOK_MS = 3000

/** The plain reader, with the file as ONE picture, as ffmpeg 9.0.1 read a photo.
 *  With its parser on, a damaged main picture gave the next one in the file. */
const PLAIN_JPEG = ['-fflags', '+noparse+nofillin', '-f', 'jpeg_pipe']

/** The argv, with the plain JPEG reader named when the input is a JPEG.
 *  FF D8 FF F7 is JPEG-LS, which has a reader of its own. */
export async function plainJpeg(args: readonly string[]): Promise<string[]> {
  const i = args.indexOf('-i')
  // ffprobe has no -i: its file goes last.
  const at = i >= 0 ? i : args.length - 1
  const head = await firstBytes(args[i >= 0 ? i + 1 : at])
  const jpeg = head.length === 4 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff && head[3] !== 0xf7
  return jpeg ? [...args.slice(0, at), ...PLAIN_JPEG, ...args.slice(at)] : [...args]
}

function firstBytes(file: string): Promise<Buffer> {
  const none = Buffer.alloc(0)
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(none), LOOK_MS)
    void read4(file)
      .catch(() => none)
      .then((b) => {
        clearTimeout(timer)
        resolve(b)
      })
  })
}

async function read4(file: string): Promise<Buffer> {
  const fh = await open(file, 'r')
  try {
    const { buffer, bytesRead } = await fh.read(Buffer.alloc(4), 0, 4, 0)
    return buffer.subarray(0, bytesRead)
  } finally {
    await fh.close().catch(() => {})
  }
}

/** `execFile` of the process worker, for an ffmpeg or ffprobe that may read a
 *  picture. A kill or an abort during the look starts nothing, and the
 *  callback still answers once: after a kill only when the look has let go of
 *  the file, since the holders rename it as soon as they hear (holders.ts). */
export function execFile(
  exe: string,
  args: readonly string[],
  options: ExecOptions & { encoding: 'buffer' },
  callback: ExecBufferCallback
): { kill(): void }
export function execFile(
  exe: string,
  args: readonly string[],
  options: ExecOptions,
  callback: ExecCallback
): { kill(): void }
export function execFile(
  exe: string,
  args: readonly string[],
  options: ExecOptions,
  callback: ExecCallback | ExecBufferCallback
): { kill(): void } {
  const { signal } = options
  let child: { kill(): void } | null = null
  let stopped = false
  let look: Promise<unknown> = Promise.resolve()
  const stop = (message: string, code?: string, after: Promise<unknown> = Promise.resolve()): void => {
    if (stopped || child) return
    stopped = true
    signal?.removeEventListener('abort', abort)
    const err: ExecError = Object.assign(new Error(message), { code, killed: true })
    void after.then(() => {
      if (options.encoding === 'buffer') (callback as ExecBufferCallback)(err, Buffer.alloc(0), '')
      else (callback as ExecCallback)(err, '', '')
    })
  }
  const abort = (): void => stop('The operation was aborted', 'ABORT_ERR')
  if (signal?.aborted) abort()
  else {
    signal?.addEventListener('abort', abort, { once: true })
    look = plainJpeg(args).then((plain) => {
      if (stopped) return
      signal?.removeEventListener('abort', abort)
      child = execWorker(exe, plain, options, callback as ExecCallback)
    })
  }
  return { kill: () => (child ? child.kill() : stop('killed before it started', undefined, look)) }
}
