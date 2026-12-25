/**
 * THE EXTRACTION OUT, whole archives and whole folders (audit #143,
 * 2026-12-24, out of ipc/archive.ts so unit tests reach it): what is written
 * where, and what a Cancel or a failure takes back. The IPC handlers keep the
 * path checks and the dialogs; the jobs, the passwords, the engine choice and
 * the member folder are handed in, so nothing here needs Electron.
 */
import type { ChildProcess } from 'child_process'
import { basename, dirname, join } from 'path'
import { mkdir, mkdtemp } from './userFs'
import type {
  ExtractAllResult,
  ExtractDirResult,
  ExtractFail,
  ExtractFailure
} from '@shared/extraction'
import { extractTo, listArchive } from './archive'
import type { DialogOwner } from './dialogs'
import { Made, pruneEmpty, type ExtractJob } from './extractJob'
import { landingDir, unwrapSingleFolder } from './extractLanding'
import { exists } from './fsUtil'
import type { MemberTemp } from './memberTemp'
import { extractAllSeven, extractSevenSubtree, listSeven } from './sevenZip'

/** The second job while one is up. The modal makes it unreachable from
 *  the UI; refused here too, so the rule is not the renderer's to keep. */
export const BUSY = { ok: false as const, reason: 'busy' as const }

/** What the engines hand a job: its progress, its child, its question. */
export const watching = (
  job: ExtractJob
): {
  onProgress: (pct: number | null, file: string | null) => void
  onChild: (child: ChildProcess) => void
  cancelled: () => boolean
} => ({
  onProgress: (pct, file) => job.progress(pct, file),
  onChild: (child) => job.attach(child),
  cancelled: () => job.cancelled
})

export interface ExtractServiceDeps {
  /** Open the window's job for the page that asked; null while one is up. */
  beginJob: (
    info: { archive: string; dest: string; asksPassword?: boolean },
    who: DialogOwner
  ) => ExtractJob | null
  /** Open the window straight into its error, and answer the failure. */
  refused: (zip: unknown, dest: unknown, who: DialogOwner) => { ok: false; reason: 'failed' }
  /** The 7-Zip an archive goes through, or null for adm-zip. */
  seven: (p: string) => Promise<string | null>
  archivePasswords: ReadonlyMap<string, string>
  memberTemp: Pick<MemberTemp, 'ensure' | 'scratch'>
  /** The wall's read gate (`archiveReadOk`), for `extractDirTemp`: it has no
   *  handler of its own to ask it. */
  mayRead: (p: string) => boolean
  /** Let the media wall serve a temp copy that is not in the member folder. */
  grantExtracted: (p: string) => void
}

export interface ExtractService {
  /** The whole archive into a new folder in `parent`, as a job. */
  extractAll: (p: string, parent: string, who: DialogOwner) => Promise<ExtractAllResult>
  /** One folder of it, `here` beside the archive as a job, else a temp copy.
   *  The caller has checked the path. */
  extractDir: (
    who: DialogOwner,
    p: string,
    entry: string,
    here?: boolean,
    stage?: string
  ) => Promise<ExtractDirResult>
  extractDirTemp: (p: string, entry: string, size: number) => Promise<string | null>
}

export function createExtractService(deps: ExtractServiceDeps): ExtractService {
  const { beginJob, refused, seven, archivePasswords, memberTemp, mayRead, grantExtracted } = deps

  /** Extract the whole archive into `into`, which must already exist. */
  async function extractWhole(
    p: string,
    into: string,
    job: ExtractJob
  ): Promise<{ ok: true } | { ok: false; reason: ExtractFail | 'cancelled'; message?: string }> {
    const pw = archivePasswords.get(p) ?? ''
    const exe = await seven(p)
    if (exe) {
      // 7-Zip's own percentage, forwarded to the window: a 2GB archive takes
      // minutes, and a window that says nothing for minutes is
      // indistinguishable from one that has hung.
      // How many entries there are, so the file-count fallback has
      // something to be a fraction OF. Folders included, because `-bb1`
      // logs a line for each of those as well. One extra 7z listing,
      // measured at 88ms on a 1.9GB archive - nothing against the minutes
      // that follow.
      const listed = await listSeven(exe, p, pw)
      const total = listed.ok ? listed.entries.length : 0
      const s7 = await extractAllSeven(exe, p, into, pw, { ...watching(job), total })
      // A killed 7-Zip and a failed one look the same from here.
      if (job.cancelled) return { ok: false, reason: 'cancelled' }
      return s7.ok ? { ok: true } : { ok: false, reason: s7.reason, message: s7.message }
    }
    // Every top-level entry: extractTo matches members by prefix, and the
    // roots of the tree are what covers all of them.
    const tops = (await listArchive(p)).filter((e) => !e.path.includes('/')).map((e) => e.path)
    const out = await extractTo(p, tops, into, pw || undefined, watching(job))
    return out.ok ? { ok: true } : { ok: false, reason: out.reason }
  }

  /** Extract-all once the folder is chosen: `parent` is where it goes. */
  const extractAll = async (
    p: string,
    parent: string,
    who: DialogOwner
  ): Promise<ExtractAllResult> => {
    const dest = await landingDir(p, parent)
    // The landing folder is what a Cancel removes WHOLE, so it has to be
    // one this job made. `landingDir` gives up after "name (99)", and
    // extracting into a folder that was already there would make the
    // clean-up a delete of somebody's files.
    if (await exists(dest)) return refused(p, parent, who)
    // Opened AFTER the dialog: the window is for the work, not for the
    // question. It names the folder that was chosen, which is where the
    // result lands whether or not the one-folder rule unwraps it.
    const job = beginJob({ archive: basename(p), dest: parent }, who)
    if (!job) return BUSY
    const made = new Made()
    try {
      await mkdir(dest, { recursive: true })
      made.tree(dest)
      const out = await extractWhole(p, dest, job)
      if (!out.ok) {
        if (out.reason === 'cancelled') {
          // 7-Zip has closed by now (its promise resolves on `close`), so
          // nothing is still holding what is about to be removed.
          await made.undo()
          job.end('cancelled')
          return out
        }
        // A FAILURE keeps what came out, as it always has: those files
        // are good. Only a landing folder with nothing in it goes, which
        // is what a wrong password used to leave behind.
        await pruneEmpty(dest)
        job.end('failed', out.reason, out.message)
        return out
      }
      const landed = await unwrapSingleFolder(dest, parent)
      job.end('done')
      return { ok: true, dest: landed }
    } catch {
      job.end('failed', 'failed')
      return { ok: false, reason: 'failed' }
    }
  }

  /**
   * A FOLDER inside the archive, extracted whole to a temp copy.
   *
   * The panel's "Copy" on a folder used to extract its members one at a
   * time and put the loose FILES on the clipboard, so pasting gave you a
   * flat pile and never the folder you right-clicked. This hands back one
   * real directory with the shape intact, which is what gets copied.
   */
  const extractDir = async (
    who: DialogOwner,
    p: string,
    entry: string,
    here?: boolean,
    /** An empty folder to extract into (the run's member folder, #103)
     *  instead of a folder nothing removes (audit #26). */
    stage?: string
  ): Promise<ExtractDirResult> => {
    // `here` writes beside the archive, where the user can see it, so it
    // is a job with the window (#166). The temp copy that "Copy folder"
    // puts on the clipboard is not, and stays silent.
    const job = here ? beginJob({ archive: basename(p), dest: dirname(p) }, who) : null
    if (here && !job) return BUSY
    const made = new Made()
    /** Say how it ended, to the window and to the caller, in one place. */
    const fail = (reason: ExtractFail, message?: string): ExtractFailure => {
      job?.end('failed', reason, message)
      return { ok: false, reason, ...(message ? { message } : {}) }
    }
    try {
      const clean = entry.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
      const name = clean.split('/').pop() || 'folder'
      /**
       * Staged on the DESTINATION's volume when it is going to land
       * somewhere real (2026-08-31).
       *
       * `here` finishes with a rename, and `fs.rename` CANNOT CROSS
       * VOLUMES - it throws EXDEV. The temp directory is on C: and the
       * archive very often is not (an X: drive full of comics is what
       * found this), so every "Extract folder here" onto another disk
       * failed after 7-Zip had already done the work, with no message,
       * because the failure was the move and not the extraction.
       *
       * Staging beside the archive makes the rename same-volume and
       * therefore instant, whatever the folder weighs. The clipboard copy
       * still stages in temp: nothing renames it anywhere.
       */
      const dir = here
        ? await mkdtemp(join(dirname(p), '.prism-extract-'))
        : (stage ?? (await memberTemp.scratch('copy-')))
      // The staging folder is this call's own, whole: it is what a
      // Cancel removes, and nothing else is.
      if (here) made.tree(dir)
      const pw = archivePasswords.get(p) ?? ''
      const exe = await seven(p)
      let out1 = join(dir, name)
      if (exe) {
        // ONE 7-Zip call for the whole subtree. The member-at-a-time
        // route spawns a process per file, each re-opening the container:
        // measured on a 2GB zip, a 25-file folder came out in 0.41s as
        // one call, and the folder next to it holds 561 files. That is
        // what "Extract folder here" was failing on.
        let total = 0
        if (job) {
          // What the folder holds, so a count of files is a fraction of
          // something when 7-Zip prints no percentage.
          const listed = await listSeven(exe, p, pw)
          if (listed.ok)
            total = listed.entries.filter(
              (e) => e.path === clean || e.path.startsWith(clean + '/')
            ).length
        }
        const s7 = await extractSevenSubtree(
          exe,
          p,
          clean,
          dir,
          pw,
          job ? { ...watching(job), total } : undefined
        )
        if (job?.cancelled) {
          await made.undo()
          job.end('cancelled')
          return { ok: false, reason: 'cancelled' }
        }
        if (!s7.ok) {
          await made.undo()
          return fail(s7.reason, s7.message)
        }
        // 7-Zip keeps the full path under -o, so the folder is as deep as
        // its name was.
        out1 = join(dir, ...clean.split('/'))
      } else {
        const out = await extractTo(
          p,
          [clean],
          dir,
          pw || undefined,
          job ? watching(job) : undefined
        )
        if (!out.ok) {
          await made.undo()
          if (out.reason === 'cancelled') {
            job?.end('cancelled')
            return { ok: false, reason: 'cancelled' }
          }
          return fail(out.reason)
        }
      }
      if (!(await exists(out1))) {
        await made.undo()
        return fail('failed')
      }
      if (!here) {
        // The member folder is granted to reads already (memberTemp.owns).
        if (!stage) grantExtracted(out1)
        return { ok: true, path: out1 }
      }
      // `here` lands it beside the archive, which is inside a root, so it
      // needs no dialog to consent to. Extracted to staging first and
      // renamed across, so a taken name never merges into somebody
      // else's folder - the same rule extract-all follows.
      const parent = dirname(p)
      let out2 = join(parent, name)
      for (let n = 2; (await exists(out2)) && n < 100; n += 1)
        out2 = join(parent, `${name} (${n})`)
      const fs = await import('./userFs')
      try {
        await fs.rename(out1, out2)
      } catch (e) {
        // Belt and braces: if the stage ever does end up on another
        // volume, copy across rather than answering "failed" for work
        // that has already been done.
        if ((e as NodeJS.ErrnoException).code !== 'EXDEV') throw e
        await fs.cp(out1, out2, { recursive: true })
      }
      await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
      job?.end('done')
      return { ok: true, path: out2 }
    } catch {
      // The staging folder goes whatever went wrong: it has a dot name
      // the tree never shows, so left behind it is clutter nobody can
      // see to remove.
      await made.undo()
      return fail('failed')
    }
  }

  /**
   * A folder of an archive as a temp copy, for a drag out of Prism (#103):
   * the silent route "Copy" on a folder takes, but into the RUN'S MEMBER
   * FOLDER, one slot per folder of one state of the zip. A press on a folder
   * row runs this, so it must not leave a temp folder behind each
   * time: the member folder is reused while the zip is unchanged, counted by
   * the 2 GB cap at the folder's listed size, removed at quit.
   */
  const extractDirTemp = async (p: string, entry: string, size: number): Promise<string | null> => {
    const clean = entry.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
    const r = await memberTemp.ensure(
      p,
      `${clean}/`,
      async (dir) => {
        // The wall is asked HERE, once there is something to unpack, as it
        // was when the check stood in extractDir itself.
        if (!mayRead(p) || !clean) return { ok: false as const, reason: 'failed' as const }
        const out = await extractDir(null, p, clean, false, dir)
        return out.ok ? { ok: true as const, path: out.path } : { ok: false as const, reason: 'failed' as const }
      },
      size
    )
    return r.ok ? r.path : null
  }

  return { extractAll, extractDir, extractDirTemp }
}
