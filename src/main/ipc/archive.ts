import { app, ipcMain } from 'electron'
import { CALL, PUSH } from '@shared/channels'
import { basename, dirname, extname, join } from 'path'
import { stat } from '../userFs'
import { insideDesktop } from '../desktopAccess'
import { container } from '../archiveBrowse'
import type {
  ArchiveRenameResult,
  ExtractAllResult,
  ExtractDirResult,
  ExtractToResult,
  MemberExtractResult,
  StageResult
} from '@shared/extraction'
import { holders } from '../holders'
import { userPaths } from '../paths'
import { mainCrumb } from '../diagCrumb'
import {
  extractSeven,
  extractSevenTo,
  isSevenArchive,
  listSeven
} from '../sevenZip'
import { ExtractJobs, type ExtractJob } from '../extractJob'
import { BUSY, createExtractService, watching } from '../extractService'
import { openComic, type ComicOpen } from '../comic'
import { uniqueNameAsync } from '../fileOps'
import {
  archiveStat,
  archiveTooLarge,
  deleteMember,
  extractTo,
  listArchive,
  renameMember,
  unpackMember,
  type ArchiveStat
} from '../archive'
import { fileKind } from '@shared/fileKind'
import type { ArchiveListing } from '@shared/types'
import { exists } from '../fsUtil'
import { windows } from '../appState'
import { sevenExe } from '../bundledTools'
import { openDialog, type DialogOwner } from '../dialogs'
import type { MainCtx } from './context'
import { ZipStage } from '../zipStage'

/** The archive bodies the phone's routes share with these handlers (#106):
 *  no wall in them; each side checks its own. */
export interface ArchiveBodies {
  openComicWalled: (
    p: string,
    password: string
  ) => Promise<ComicOpen | { error: 'password' | 'failed' | 'empty' }>
  listArchiveWalled: (p: string, password?: string) => Promise<ArchiveListing>
  extractMemberWalled: (p: string, entry: string, password?: string) => Promise<MemberExtractResult>
  /** A folder of an archive extracted whole into the run's member folder
   *  (#103: cleaned at quit, counted by the cap at `size`), or null. */
  extractDirTemp: (p: string, entry: string, size: number) => Promise<string | null>
}

/** Extraction jobs, the archive verbs and comics. Answers the bodies the
 *  phone shares (`ArchiveBodies`). */
export function registerArchiveIpc(ctx: MainCtx): ArchiveBodies {
  const { archiveOk, archivePasswords, archiveReadOk, archives, comicOk, memberTemp, wall } = ctx
  /**
   * THE ONE EXTRACTION WINDOW (2026-09-19, #166).
   *
   * Owner: "When you extract something, the progress bar works differently
   * based on like how you extracted ... I would like it to just be one kind
   * of view that appears, and I want it to be a pop-up window that you
   * can't close, kind of like it is with WinRAR." Asked the same day: it
   * gets a Cancel button, which stops the extraction and cleans up what was
   * half written.
   *
   * Every route below that writes extracted files to a folder the user can
   * see opens a JOB, and the job is what talks to the window: one channel,
   * whatever the engine and whatever the landing rule. The routes that
   * extract to temp so a member can be VIEWED or put on the clipboard open
   * none and stay silent, as they always were.
   */
  // When each job began, for its end's `ms` in the diagnostics log.
  const jobStarted = new Map<string, number>()
  const extractJobs = new ExtractJobs((e) => {
    // THE ARCHIVE JOB ON THE TIMELINE (#322): its start and its end, from
    // the one channel every extraction talks to the window through.
    if (e.type === 'start') {
      jobStarted.set(e.id, performance.now())
      mainCrumb('archive-job', { phase: 'start', id: e.id, archive: e.archive, dest: e.dest })
    } else if (e.type === 'end') {
      const t0 = jobStarted.get(e.id)
      jobStarted.delete(e.id)
      mainCrumb('archive-job', {
        phase: 'end',
        id: e.id,
        result: e.result,
        ...(e.reason ? { reason: e.reason } : {}),
        ...(t0 !== undefined ? { ms: Math.round(performance.now() - t0) } : {})
      })
    }
    // To the window that started the job (tab tear-off step 1, 2026-10-29):
    // the extraction window is one modal, in the window that asked for it.
    if (e.type === 'start' && beginning !== undefined) jobOwners.set(e.id, beginning)
    const owner = jobOwners.get(e.id)
    if (e.type === 'end') jobOwners.delete(e.id)
    windows.sendTo(owner !== undefined ? windows.windowOf({ id: owner }) : windows.target(), PUSH.extractEvent, e)
  })
  /** Which page each job belongs to (webContents id), and the page whose job
   *  is being opened right now (`begin` says `start` synchronously). */
  const jobOwners = new Map<string, number>()
  let beginning: number | undefined
  const beginJob = (
    info: { archive: string; dest: string; asksPassword?: boolean },
    who: DialogOwner
  ): ExtractJob | null => {
    beginning = who?.id
    try {
      return extractJobs.begin(info)
    } finally {
      beginning = undefined
    }
  }
  ipcMain.handle(CALL.extractCancel, (_e, id: string) =>
    typeof id === 'string' ? extractJobs.cancel(id) : false
  )
  // No orphaned 7-Zip left writing into somebody's folder after the app
  // has gone.
  app.on('will-quit', () => extractJobs.killAll())
  /**
   * A request main will not even start (the wall, a path that is not an
   * archive) is still a failure SOMEBODY has to show, and since #166 the
   * callers show none of their own: the window is where an extraction's
   * error lives. So a refusal opens the window straight into its error,
   * and the five routes keep one way of saying no.
   */
  const refused = (zip: unknown, dest: unknown, who: DialogOwner): { ok: false; reason: 'failed' } => {
    beginJob(
      {
        archive: typeof zip === 'string' ? basename(zip) : 'archive',
        dest: typeof dest === 'string' ? dest : ''
      },
      who
    )?.end('failed', 'failed')
    return { ok: false, reason: 'failed' }
  }
  /** Members out to `destDir`, as a job. Both engines take back what they
   *  made when cancelled, so there is nothing left for this to remove. */
  async function membersOut(
    zip: string,
    entries: string[],
    destDir: string,
    pw: string,
    asksPassword: boolean,
    who: DialogOwner,
    shownDest = destDir
  ): Promise<ExtractToResult> {
    const job = beginJob({ archive: basename(zip), dest: shownDest, asksPassword }, who)
    if (!job) return BUSY
    try {
      // A .7z/.rar/.iso is not a zip: adm-zip cannot read one, so dragging a
      // member out of one always failed (2026-08-28).
      const exe = await seven(zip)
      const out = exe
        ? await extractSevenTo(exe, zip, entries, destDir, pw, watching(job))
        : await extractTo(zip, entries, destDir, pw || undefined, watching(job))
      if (out.ok) job.end('done')
      else if (out.reason === 'cancelled') job.end('cancelled')
      else
        job.end(
          'failed',
          out.reason,
          // 7-Zip's own line; the in-process engine has none to give.
          'message' in out && typeof out.message === 'string' ? out.message : undefined
        )
      return out
    } catch {
      job.end('failed', 'failed')
      return { ok: false, reason: 'failed' }
    }
  }

  ipcMain.handle(
    CALL.archiveExtractTo,
    (
      e,
      zip: string,
      entries: string[],
      destDir: string,
      password?: string,
      asksPassword?: boolean
    ) => {
      // The READ gate for the source (#300): a nested archive is a temp copy
      // main made, and extracting out of it reads it; the destination is
      // still a folder the tab may write to.
      if (!archiveReadOk(zip) || !Array.isArray(entries) || !insideDesktop(destDir))
        return refused(zip, destDir, e.sender)
      const pw = typeof password === 'string' ? password : ''
      return membersOut(zip, entries, destDir, pw, !!asksPassword, e.sender)
    }
  )

  /**
   * ZIP A TO ZIP B (#70 D9; owner approved the spec "as recommended",
   * 2026-11-01; review fix the same day): the members out to a staging
   * folder in the run's member folder, through the extraction window, so a
   * big copy has its progress and Cancel and leaves nothing behind. The page
   * adds the answer's paths to the other zip, then drops the folder. The
   * caller asks for a password and tries again.
   */
  const stage = new ZipStage(memberTemp.dir)
  ipcMain.handle(
    CALL.archiveStageMembers,
    async (e, zip: string, entries: unknown, password?: string, toZip?: string): Promise<StageResult> => {
      if (!archiveReadOk(zip) || !Array.isArray(entries) || !entries.every((x) => typeof x === 'string'))
        return refused(zip, '', e.sender)
      const dir = await stage.make()
      const out = await membersOut(
        zip,
        entries as string[],
        dir,
        typeof password === 'string' ? password : '',
        true,
        e.sender,
        typeof toZip === 'string' ? toZip : dir
      )
      if (!out.ok) {
        await stage.drop(dir)
        return out
      }
      return { ok: true, dir, paths: out.paths }
    }
  )
  ipcMain.handle(CALL.archiveUnstage, (_e, dir: unknown) => stage.drop(dir))

  /**
   * Members OUT to a folder the user PICKS (2026-09-03, owner: "Extract
   * to..." on a member row). Main's dialog is the consent, exactly as
   * extract-all's is, which is why the destination is not bound by the
   * root wall; everything else is the extract-to above. The job opens
   * AFTER the dialog is answered: the window is for the work, not for the
   * question.
   */
  ipcMain.handle(
    CALL.archiveExtractMembersPicked,
    async (e, zip: string, entries: string[], password?: string) => {
      if (!archiveReadOk(zip) || !Array.isArray(entries)) return refused(zip, '', e.sender)
      const r = await openDialog({ properties: ['openDirectory', 'createDirectory'] }, e.sender)
      if (r.canceled || !r.filePaths.length) return { ok: false, reason: 'cancelled' }
      const destDir = r.filePaths[0]
      const pw = typeof password === 'string' ? password : ''
      // The archive panel is the only caller, and it asks for a password
      // and tries again.
      const out = await membersOut(zip, entries, destDir, pw, true, e.sender)
      return out.ok ? { ok: true, dest: destDir, written: out.written } : out
    }
  )

  /**
   * A MEMBER out beside the outermost archive, as a job with the window
   * (#300): the read-only note's Extract here. Answers the extracted copy,
   * so it can be opened where editing can start.
   */
  ipcMain.handle(CALL.archiveMemberOut, async (e, path: string) => {
    const outer = typeof path === 'string' ? await container(path) : null
    if (!outer || !insideDesktop(outer)) return { ok: false }
    const r = await archives.resolve(path, { enterLast: false })
    if (!r?.ok || !r.place.entry || r.place.entry.dir) return { ok: false }
    const dest = dirname(r.place.outer)
    const name = r.place.entry.name || basename(r.place.entry.path)
    const landing = join(
      dest,
      (await exists(join(dest, name))) ? await uniqueNameAsync(dest, name) : name
    )
    const out = await membersOut(
      r.place.real,
      [r.place.entry.path],
      dest,
      archivePasswords.get(r.place.real) ?? '',
      false,
      e.sender
    )
    return out.ok ? { ok: true, path: (await exists(landing)) ? landing : null } : { ok: false }
  })

  /* ----- the archive verbs (#68): zip only, through src/main/archive.ts ----- */

  // Every verb names the zip, which must sit inside a root and actually be
  // an archive; the members have no independent existence on disk. Renames
  // and deletes rewrite the container, so an oversized archive is refused
  // rather than frozen over. The guards are the wall's `archiveOk` (writes),
  // `archiveReadOk` (reads, also a nested archive main extracted) and
  // `comicOk` (pathWall.ts).

  /**
   * `comic:open`'s body, factored (#106) so the phone's `/api/comic` opens
   * a book the same way: unpacked once under the comics folder, the password
   * remembered when it worked. No wall in here; the IPC handler checks
   * `comicOk` and the phone route checks its own root and kind. The answer
   * keeps the DIRECTORY, which the phone server grants to the phone that
   * asked; the IPC drops it, since the media wall already allows
   * `comicsDir` as a whole.
   */
  const openComicWalled = async (
    p: string,
    password: string
  ): Promise<ComicOpen | { error: 'password' | 'failed' | 'empty' }> => {
    wall.setComicsDir(userPaths.comics())
    const pw = password || (archivePasswords.get(p) ?? '')
    const exe = sevenExe()
    if (!exe) return { error: 'failed' as const }
    const got = await openComic(exe, p, wall.comicsDir(), pw)
    if ('error' in got) return got
    if (pw) archivePasswords.set(p, pw)
    return got
  }
  ipcMain.handle(CALL.comicOpen, async (_e, p: string, password?: string) => {
    if (!comicOk(p)) return { error: 'failed' as const }
    const got = await openComicWalled(p, typeof password === 'string' ? password : '')
    if ('error' in got) return got
    // No per-page grant: the pages live under `comicsDir`, which the media
    // wall allows as a directory.
    return { pages: got.pages }
  })
  /**
   * Which archives go through the bundled 7-Zip rather than adm-zip.
   *
   * 7z, rar, tar, gz and friends always do: they are READ-ONLY, since 7-Zip
   * lists and extracts them all and Prism never writes with it. zip keeps
   * its own in-process path, and its verbs.
   *
   * A .zip that is TOO BIG for adm-zip goes through 7-Zip as well
   * (2026-08-31). adm-zip reads the whole container into memory, which is
   * why anything over the cap was refused - but the cap is adm-zip's limit,
   * not zip's, and 7-Zip streams. A 1.9GB zip used to list (by reading 1.9GB
   * into main) and then answer "failed" to every extract, which is the worst
   * of both. Now it lists cheaply and extracts fine, and simply has no write
   * verbs, exactly like a .7z. The size is an awaited stat (2026-10-12):
   * every archive verb asks this first, and main never waits on the disk.
   */
  const seven = async (p: string): Promise<string | null> => {
    const exe = (): string | null => sevenExe()
    if (isSevenArchive(extname(p))) return exe()
    try {
      return archiveTooLarge((await stat(p)).size) ? exe() : null
    } catch {
      return null // gone between the listing and now
    }
  }

  /** Where an extraction lands and what a Cancel takes back (audit #143). */
  const extraction = createExtractService({
    beginJob,
    refused,
    seven,
    archivePasswords,
    memberTemp,
    mayRead: archiveReadOk,
    grantExtracted: (p) => wall.grantExtracted(p)
  })

  ipcMain.handle(CALL.archiveStat, async (_e, p: string): Promise<ArchiveStat | null> => {
    if (!archiveOk(p)) return null
    const exe = await seven(p)
    if (!exe) return archiveStat(p).catch(() => null)
    const listed = await listSeven(exe, p, archivePasswords.get(p) ?? '')
    if (!listed.ok) return null
    const list = listed.entries
    return {
      files: list.filter((e) => !e.dir).length,
      folders: list.filter((e) => e.dir).length,
      uncompressed: list.reduce((n, e) => n + (e.dir ? 0 : e.size), 0),
      encryption: list.some((e) => e.encrypted) ? 'aes' : 'none',
      readOnly: true
    }
  })
  // Answers WHY it could not list (2026-08-30). A 7z or rar written with
  // encrypted file NAMES cannot be listed at all without the password, and
  // the old flat null reached the panel as "this archive looks corrupt": a
  // good archive read as broken, with nowhere to type what it was asking
  // for. A password that works is remembered here too, so the member verbs
  // and the drag-out do not ask again.
  /** `archive:list`'s body, factored (#106) for the phone's `/api/archive`.
   *  No wall in here: the IPC handler checks `archiveReadOk`, the phone
   *  route its own root and kind. */
  const listArchiveWalled = async (p: string, password?: string): Promise<ArchiveListing> => {
    try {
      const exe = await seven(p)
      if (!exe) {
        const entries = await listArchive(p)
        return entries ? { ok: true, entries } : { ok: false, reason: 'failed' }
      }
      const pw = password || (archivePasswords.get(p) ?? '')
      const listed = await listSeven(exe, p, pw)
      if (listed.ok && pw) archivePasswords.set(p, pw)
      return listed
    } catch {
      return { ok: false, reason: 'failed' }
    }
  }
  /**
   * A MEMBER of a place inside an archive, unpacked for a viewer (#300): the
   * run's member folder, one member, reused while the container is
   * unchanged. `force` is an explicit Open, past the automatic-preview limit.
   * The container must be one the Explorer or a project may read.
   */
  ipcMain.handle(CALL.archiveMember, async (_e, path: string, password?: string, force?: boolean) => {
    const outer = typeof path === 'string' ? await container(path) : null
    if (!outer || !insideDesktop(outer)) return { ok: false, reason: 'failed' }
    const out = await archives.member(
      path,
      typeof password === 'string' && password ? password : undefined,
      force === true
    )
    if (out.ok) {
      memberTemp.touch(out.path)
      // Over the run's cap, the least recently viewed go: never the one
      // just asked for, nor one a player or a converter holds.
      void memberTemp.evict((f) => f === out.path || holders.count([f]) > 0)
    }
    return out
  })
  /** What the archive card shows (#300): totals and the top of the tree, or
   *  (#483, `level`) exactly the folder the card has gone into. The same
   *  wall: the outermost zip must be one the Explorer was granted. */
  ipcMain.handle(CALL.archiveSummary, async (_e, path: string, level?: boolean) => {
    const outer = typeof path === 'string' ? await container(path) : null
    if (!outer || !insideDesktop(outer)) return { ok: false, reason: 'failed' }
    return archives.summary(path, level === true)
  })
  /** A password the user typed for a container a listing asked about
   *  (#300): remembered for the session, as every archive password is. */
  ipcMain.handle(CALL.archiveRememberPassword, (_e, container: string, password: string) => {
    if (typeof container !== 'string' || typeof password !== 'string' || !password) return false
    if (!insideDesktop(container) && !memberTemp.owns(container)) return false
    archivePasswords.set(container, password)
    archives.forget(container)
    return true
  })
  ipcMain.handle(
    CALL.archiveList,
    async (_e, p: string, password?: string): Promise<ArchiveListing> => {
      if (!archiveReadOk(p)) return { ok: false, reason: 'failed' }
      return listArchiveWalled(p, typeof password === 'string' ? password : undefined)
    }
  )
  /** `archive:extract`'s body, factored the same way (#106): one member to
   *  a temp file, which joins `extractedPaths` so the media wall serves it.
   *  The phone server adds its own per-phone grant on top. */
  const extractMemberWalled = async (
    p: string,
    entry: string,
    password?: string
  ): Promise<MemberExtractResult> => {
    try {
      const exe = await seven(p)
      // The cap is ADM-ZIP's - it reads the whole container into memory.
      // 7-Zip streams, so a 3GB .7z is fine and used to be refused here
      // by a check that ran before the branch (2026-08-28).
      if (!exe && archiveTooLarge((await stat(p)).size)) return { ok: false, reason: 'failed' }
      const pw = password ?? ''
      // Into the run's member folder (audit #15): one slot per member of an
      // unchanged container, under the size cap, removed at quit or at the
      // next start. A fresh temp folder per call was never removed.
      const r = await memberTemp.ensure(p, entry, (dir) =>
        exe ? extractSeven(exe, p, entry, pw, dir) : unpackMember(p, entry, dir, password)
      )
      if (!r.ok) return r
      if (exe && pw) archivePasswords.set(p, pw)
      memberTemp.touch(r.path)
      void memberTemp.evict((f) => f === r.path || holders.count([f]) > 0)
      wall.grantExtracted(r.path)
      return { ok: true, path: r.path, kind: fileKind(extname(r.path), basename(r.path)) }
    } catch {
      return { ok: false, reason: 'failed' }
    }
  }
  ipcMain.handle(
    CALL.archiveExtract,
    async (_e, p: string, entry: string, password?: string): Promise<MemberExtractResult> => {
      // The READ gate: extracting a member to view it is a read, and the
      // container may itself be a member Prism extracted a moment ago.
      if (!archiveReadOk(p) || typeof entry !== 'string') return { ok: false, reason: 'failed' }
      return extractMemberWalled(p, entry, typeof password === 'string' ? password : undefined)
    }
  )
  /**
   * Extract the WHOLE archive, Explorer-shaped: the user picks where, and
   * the contents land in a folder named after the archive so a zip full of
   * loose files never sprays them over the chosen folder.
   *
   * The destination is chosen in MAIN's own dialog, which is the consent -
   * that is why this one is not bound by the root wall, unlike
   * archive:extract-to, whose destination the renderer names.
   */
  ipcMain.handle(
    CALL.archiveExtractAll,
    async (
      e,
      p: string,
      here?: boolean
    ): Promise<ExtractAllResult> => {
      if (!archiveOk(p)) return refused(p, '', e.sender)
      let parent = dirname(p)
      if (!here) {
        // The dialog IS the consent: it is why the destination does not have
        // to be inside a root. "Extract here" needs none, because the
        // archive's own folder already is one.
        const r = await openDialog(
          {
            properties: ['openDirectory', 'createDirectory'],
            defaultPath: dirname(p),
            buttonLabel: 'Extract here'
          },
          e.sender
        )
        if (r.canceled || !r.filePaths.length) return { ok: false, reason: 'cancelled' }
        parent = r.filePaths[0]
      }
      return extraction.extractAll(p, parent, e.sender)
    }
  )

  /** A folder of an archive, beside the archive (`here`) or as a temp copy. */
  ipcMain.handle(
    CALL.archiveExtractDir,
    async (e, p: string, entry: string, here?: boolean): Promise<ExtractDirResult> => {
      // A copy out of a nested archive reads a temp copy main made (#300).
      if (!(here ? archiveOk(p) : archiveReadOk(p)) || typeof entry !== 'string' || !entry) {
        return here ? refused(p, '', e.sender) : { ok: false, reason: 'failed' }
      }
      return extraction.extractDir(e.sender, p, entry, here)
    }
  )
  ipcMain.handle(
    CALL.archiveRename,
    async (
      _e,
      p: string,
      entry: string,
      name: string,
      password?: string
    ): Promise<ArchiveRenameResult> => {
      if (!archiveOk(p) || typeof entry !== 'string' || typeof name !== 'string') return 'failed'
      if (await seven(p)) return 'failed' // read-only format; the panel offers no verbs
      try {
        if (archiveTooLarge((await stat(p)).size)) return 'failed'
        return await renameMember(
          p,
          entry,
          name,
          typeof password === 'string' ? password : undefined
        )
      } catch {
        return 'failed'
      }
    }
  )
  ipcMain.handle(CALL.archiveDelete, async (_e, p: string, entry: string, original?: string): Promise<boolean> => {
    if (!archiveOk(p) || typeof entry !== 'string') return false
    if (original !== undefined && typeof original !== 'string') return false
    if (await seven(p)) return false
    try {
      return !archiveTooLarge((await stat(p)).size) && (await deleteMember(p, entry, original))
    } catch {
      return false
    }
  })
  return {
    openComicWalled,
    listArchiveWalled,
    extractMemberWalled,
    extractDirTemp: extraction.extractDirTemp
  }
}
