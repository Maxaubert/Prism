/**
 * WHERE AN EXTRACTION LANDS (audit #143, 2026-12-24, out of ipc/archive.ts so
 * unit tests reach it): a name of its own beside whatever is already there,
 * and the one-folder rule. Paths in, a path out; nothing here knows a job.
 */
import { basename, join } from 'path'
import { exists } from './fsUtil'

/** A folder to extract into, named after the archive, never overwriting. */
export async function landingDir(p: string, parent: string): Promise<string> {
  const stem = basename(p).replace(/\.[^.]+$/, '') || 'extracted'
  let dest = join(parent, stem)
  for (let n = 2; (await exists(dest)) && n < 100; n += 1) dest = join(parent, `${stem} (${n})`)
  return dest
}

/**
 * Extract-all's landing folder, and the ONE-FOLDER RULE (2026-08-31).
 *
 * An archive whose whole content is a single top-level folder - which is
 * what every "download as zip" produces - used to land as
 * `chosen/archive-name/TheFolder`, one level deeper than anybody wanted.
 * So after a successful extract, a wrapper holding exactly one directory
 * hands that directory up to its parent and removes itself.
 *
 * Done by MOVING rather than by extracting straight into the destination,
 * because the rule that Prism never writes over an existing folder is
 * worth more than the one rmdir it costs: the move picks "name (2)" the
 * same way the wrapper itself does, and a same-volume rename is instant
 * whatever the folder weighs.
 */
export async function unwrapSingleFolder(wrapper: string, parent: string): Promise<string> {
  try {
    const fs = await import('./userFs')
    const kids = await fs.readdir(wrapper, { withFileTypes: true })
    if (kids.length !== 1 || !kids[0].isDirectory()) return wrapper
    let out = join(parent, kids[0].name)
    for (let n = 2; (await exists(out)) && n < 100; n += 1)
      out = join(parent, `${kids[0].name} (${n})`)
    await fs.rename(join(wrapper, kids[0].name), out)
    await fs.rmdir(wrapper).catch(() => {})
    return out
  } catch {
    return wrapper
  }
}
