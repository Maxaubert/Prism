import { randomUUID } from 'node:crypto'
import { basename, dirname, join } from 'node:path'
import { realpath, rename, rm, writeFile } from './userFs'
import { sleep } from './fsUtil'
import { readWebMark, writeWebMark } from './webMark'

/** Refusals that mean "not this way", not "the disk is broken": a folder the
 *  user may not create files in, or a file another program holds open without
 *  delete sharing. An in-place write still works for those. */
const IN_PLACE_OK = new Set(['EPERM', 'EACCES', 'EBUSY'])

/** How often, and how far apart, a refused swap is tried again when writing in
 *  place is not allowed. */
const SWAP_RETRIES = 10
const SWAP_WAIT_MS = 150

const code = (e: unknown): string => String((e as NodeJS.ErrnoException)?.code ?? '')

/**
 * The editor's save, whole or not at all (2026-10-16).
 *
 * It was `writeFile(p, ...)`, which truncates first: on a full disk or a
 * pulled USB stick the document was left empty or half written and all the
 * user saw was "Couldn't save". The bytes now go to a hidden tmp file beside
 * the file (dot-named, so the watchers ignore it) and a rename swaps them in,
 * so a failed write leaves the original exactly as it was.
 *
 * A link is followed first: renaming over the link would replace the link
 * with a plain file. Where the swap is refused rather than failed (a folder
 * that allows writing the file but not creating one beside it, a file another
 * program holds open without delete sharing), it writes in place, as it
 * always did. Everything else throws, for the caller to name.
 *
 * `inPlace: false` never writes in place: an archive is worth more than one
 * edit of it, so a swap that stays refused throws and the archive is as it
 * was. A holder that lets go within a moment (a scanner) is waited for.
 */
export async function replaceFile(
  target: string,
  bytes: Uint8Array,
  { inPlace = true }: { inPlace?: boolean } = {}
): Promise<void> {
  const real = await realpath(target).catch(() => target)
  const tmp = join(dirname(real), `.${basename(real)}.${randomUUID()}.tmp`)
  const mark = await readWebMark(real)
  const writeOver = async (why: unknown): Promise<void> => {
    if (!inPlace || !IN_PLACE_OK.has(code(why))) throw why
    await writeFile(real, bytes)
    await writeWebMark(real, mark)
  }
  try {
    try {
      await writeFile(tmp, bytes)
    } catch (e) {
      return await writeOver(e)
    }
    await writeWebMark(tmp, mark)
    for (let tries = 0; ; tries += 1) {
      try {
        return await rename(tmp, real)
      } catch (e) {
        if (inPlace || tries >= SWAP_RETRIES || !IN_PLACE_OK.has(code(e))) return await writeOver(e)
        await sleep(SWAP_WAIT_MS)
      }
    }
  } finally {
    await rm(tmp, { force: true }).catch(() => {})
  }
}
