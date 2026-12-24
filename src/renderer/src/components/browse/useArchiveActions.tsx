import { useCallback, useLayoutEffect, useRef, useState, type JSX } from 'react'
import { TOAST_MS } from '../../lib/sayCore'
import type { ArchiveMeta, ViewerFile } from '@shared/types'
import { memberOf } from '@shared/archivePlace'
import { baseName, parentDir } from '@shared/path'
import { archiveMenuRows, type ArchiveRow, type ArchiveRowId } from '../../menus/archiveMenus'
import { archiveCardMenuRows } from '../../menus/archiveCardMenu'
import { archivePassword } from '../../lib/archivePass'
import { copyFilePaths } from '../../lib/fileClipboard'
import { clipboardText } from '../../lib/clipboardText'
import type { DragPayload } from '../../lib/drag/dragDrop'
import type { DropVerb } from '../../lib/drag/dropVerb'
import { formatBytes, formatWhen, savedPercent } from '../../lib/format'
import type { UndoEntry } from '../../lib/undo'
import type { ReleaseFiles } from '../../lib/binAway'
import type { MenuItem } from '../ContextMenu'
import { ArchiveFactsDialog } from '../../dialogs/ArchiveFactsDialog'
import { FileMenuIcon, type FileMenuIconName } from '../icons/FileMenuIcon'
import { ZIP_WRITE_MAX } from '@shared/archiveLimits'
import { ARCHIVE_COPY } from '../archive/archiveOps'
import { useArchiveOps } from '../archive/useArchiveOps'
import type { BrowseEntry } from './types'
import { extractAll } from '../../lib/extractAll'
import { noteBinned } from '../../lib/binnedRows'
import { archiveCopyNote } from '../../lib/archiveCopyNote'

const ICONS: Record<ArchiveRowId, FileMenuIconName> = {
  open: 'open',
  'open-new-tab': 'new-tab',
  'extract-here': 'extract',
  'extract-to': 'extract',
  'add-files': 'add-files',
  copy: 'copy',
  'copy-path': 'path',
  rename: 'rename',
  delete: 'delete',
  show: 'folder',
  properties: 'properties'
}

const menuItem = (row: ArchiveRow, onPick: () => void): MenuItem => ({
  label: row.label,
  hint: row.hint,
  danger: row.danger,
  icon: <FileMenuIcon name={ICONS[row.id]} />,
  onPick
})

/** What the zip card's right-click is handed (#483): the picked rows as
 *  places, which of them are folders, and what Open does there. */
export type ArchiveCardMenu = (
  target: { paths: string[]; folders: ReadonlySet<string> },
  meta: ArchiveMeta,
  open: (path: string) => void
) => MenuItem[]

/** Ctrl+C in the zip card (#483): the picked rows, as the menu's Copy. */
export type ArchiveCardCopy = (paths: string[], meta: ArchiveMeta, folders: ReadonlySet<string>) => void

/** What was right-clicked in a place inside an archive. No `entry`: the empty
 *  space, whose Extract rows take `rows`, everything the list shows. */
export interface ArchiveMenuTarget {
  entry: BrowseEntry | null
  paths?: string[]
  folders?: ReadonlySet<string>
  rows?: string[]
}

export interface ArchiveActionDeps {
  navigate: (path: string) => void
  openNewTab: (path: string, isFolder: boolean) => void
  /** A member opened full view, the way Enter opens it. */
  openMember: (file: ViewerFile) => void
  /** The place on screen changed under Prism's own write. */
  refresh: () => void
  noteUndo: (entry: UndoEntry) => void
  /** Tabs step off files a move into a zip is about to bin. */
  release?: ReleaseFiles
  /** The rows an archive's own row OUTSIDE it shares with every file. */
  outside: {
    copy: (entry: BrowseEntry) => void
    rename: (entry: BrowseEntry) => void
    remove: (entry: BrowseEntry) => void
    properties: (entry: BrowseEntry) => void
    show: (path: string) => void
    copyPath: (path: string) => void
  }
}

/**
 * WHAT A PLACE INSIDE AN ARCHIVE DOES (#300). The rows come from
 * `archiveMenuRows`; this wires each to the archive verbs main already has
 * (extract, extract to, add, rename, delete, copy out) and holds the questions
 * they raise: the password, the permanent delete ("a zip has no Recycle Bin"),
 * a taken name on the way in, a rename. Nothing here is new to main except the
 * place's own `ArchiveMeta`, which names the container and the member.
 */
export function useArchiveActions(deps: ArchiveActionDeps): {
  menu: (
    target: ArchiveMenuTarget,
    meta: ArchiveMeta | null,
    directory: string,
    /** What Open does where the menu is: the project tree expands a folder
     *  and opens a file there, rather than walking the Explorer. */
    open?: (entry: BrowseEntry) => void
  ) => MenuItem[] | null
  /** The zip card's rows (#483): the member verbs on what the card picked. */
  cardMenu: ArchiveCardMenu
  rename: (entry: BrowseEntry, meta: ArchiveMeta) => void
  /** The member being renamed in its row (#523, inline like everywhere):
   *  the row's path, else null. `commitRename` gets the trimmed new name. */
  renamingPath: string | null
  commitRename: (name: string) => void
  cancelRename: () => void
  remove: (paths: string[], meta: ArchiveMeta) => void
  copy: (paths: string[], meta: ArchiveMeta, folders: ReadonlySet<string>) => void
  extractWhole: (meta: ArchiveMeta, here: boolean, rows: string[]) => void
  /** A drop on a place inside a zip, or on the zip itself, by the verb the
   *  one drop rule chose (#70): add (moving or copying), move inside, or a
   *  copy from another zip. */
  drop: (dest: string, payload: DragPayload, meta: ArchiveMeta, verb: DropVerb) => void
  done: boolean
  dialogs: JSX.Element
} {
  const latest = useRef(deps)
  useLayoutEffect(() => {
    latest.current = deps
  })
  const ops = useArchiveOps({
    refresh: () => latest.current.refresh(),
    noteUndo: (entry) => latest.current.noteUndo(entry),
    release: deps.release
  })
  const {
    extract: extractMembers,
    addInto,
    askDelete,
    moveInside,
    copyBetween,
    rename: renameMember,
    say: setOops
  } = ops
  const [renaming, setRenaming] = useState<{ meta: ArchiveMeta; inner: string; name: string; path: string } | null>(null)
  const [facts, setFacts] = useState<{ name: string; lines: Array<[string, string]> } | null>(null)
  const [done, setDone] = useState(false)
  const doneTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const flashDone = (): void => {
    setDone(true)
    if (doneTimer.current) clearTimeout(doneTimer.current)
    doneTimer.current = setTimeout(() => setDone(false), TOAST_MS)
  }

  const inners = (meta: ArchiveMeta, paths: string[]): string[] =>
    paths.map((p) => memberOf(meta, p)).filter((p): p is string => !!p)

  /** Members beside the OUTERMOST archive, or where main's dialog says. */
  const extract = useCallback(
    (meta: ArchiveMeta, paths: string[], here: boolean, folders: ReadonlySet<string>): void => {
      const list = inners(meta, paths)
      if (!list.length) return
      const name = baseName(paths[0])
      // A single folder of a zip on disk: staged beside it and renamed into
      // place, never merged into a folder already there (#166's route).
      if (here && !meta.nested && list.length === 1 && folders.has(paths[0])) {
        void window.prism.archiveExtractDir(meta.container, list[0], true).then((r) => {
          if (r.ok) flashDone()
        })
        return
      }
      if (here) extractMembers(meta.container, list, name, parentDir(meta.outer), flashDone)
      else extractMembers(meta.container, list, name, null)
    },
    [extractMembers]
  )

  /** The whole archive: the strip's pair. A nested one is a temp copy, so its
   *  current folder's rows go out beside the outermost zip instead. */
  const extractWhole = useCallback(
    (meta: ArchiveMeta, here: boolean, rows: string[]): void => {
      if (!meta.nested && !meta.inner) {
        void extractAll(meta.container, here).then((r) => {
          if (r.ok && here) flashDone()
        })
        return
      }
      extract(meta, rows, here, new Set())
    },
    [extract]
  )

  const copy = useCallback(
    (paths: string[], meta: ArchiveMeta, folders: ReadonlySet<string>): void => {
      void (async () => {
        const out: string[] = []
        let locked = 0
        let failed = 0
        let why: string | undefined
        const count = (r: { reason?: string; message?: string }): void => {
          if (r.reason === 'password' || r.reason === 'aes') locked += 1
          else {
            failed += 1
            why ??= r.message
          }
        }
        for (const p of paths) {
          try {
            if (folders.has(p)) {
              const inner = memberOf(meta, p)
              if (!inner) continue
              const r = await window.prism.archiveExtractDir(meta.container, inner)
              if (r.ok) out.push(r.path)
              else count(r)
            } else {
              const r = await window.prism.archiveMember(p, archivePassword(meta.container), true)
              if (r.ok) out.push(r.path)
              else count(r)
            }
          } catch {
            failed += 1
          }
        }
        if (out.length) void copyFilePaths(out)
        const note = archiveCopyNote(locked, failed, why)
        if (note) setOops(note)
      })()
    },
    [setOops]
  )

  const rename = useCallback((entry: BrowseEntry, meta: ArchiveMeta): void => {
    const inner = memberOf(meta, entry.path)
    // A folder inside a zip is not renamed: `renameMember` is file-only, a
    // decision recorded 2026-08-30 (the spec's Decision 5).
    if (!inner || entry.isFolder || meta.readOnly) return
    setRenaming({ meta, inner, name: entry.name, path: entry.path })
  }, [])
  const cancelRename = useCallback((): void => setRenaming(null), [])
  const commitRename = (name: string): void => {
    if (!renaming) return
    const { meta, inner } = renaming
    setRenaming(null)
    renameMember(meta.container, inner, renaming.name, name)
  }

  const remove = useCallback(
    (paths: string[], meta: ArchiveMeta): void => {
      if (meta.readOnly) return
      // The names are the members that go, so the question and its failure
      // line count the same list the delete runs over.
      const list = inners(meta, paths)
      // The list hands the selection on, as for a file (`binnedRows`): the
      // next Delete had no selected row to answer.
      askDelete(meta.container, list, list.map(baseName), () => noteBinned(paths))
    },
    [askDelete]
  )

  const addFiles = useCallback(
    (meta: ArchiveMeta, dest: string): void => {
      void window.prism.pickFiles().then((paths) => {
        if (paths.length) addInto(meta.container, paths, dest, false)
      })
    },
    [addInto]
  )

  const drop = useCallback(
    (dest: string, payload: DragPayload, meta: ArchiveMeta, verb: DropVerb): void => {
      const inner = memberOf(meta, dest) ?? ''
      if (meta.readOnly) return setOops(ARCHIVE_COPY.readOnly)
      if (payload.kind === 'members') {
        if (verb === 'zip-to-zip')
          return copyBetween(
            { container: payload.archive, entries: payload.entries },
            meta.container,
            inner,
            meta.base
          )
        return moveInside(meta.container, {
          from: payload.archive,
          entries: payload.entries,
          dest: inner,
          readOnly: meta.readOnly,
          base: meta.base
        })
      }
      // A move bins the originals once they are in; a copy leaves them.
      addInto(meta.container, payload.paths, inner, verb === 'add-move' && !payload.external, meta.base)
    },
    [addInto, copyBetween, moveInside, setOops]
  )

  const memberFacts = (entry: BrowseEntry, meta: ArchiveMeta): void => {
    const lines: Array<[string, string]> = [['In', meta.display]]
    if (entry.isFolder) {
      lines.push(['Size', formatBytes(entry.folderSize?.bytes ?? 0)])
      lines.push(['Items', String(entry.folderSize?.files ?? 0)])
    } else if (entry.file) {
      const f = entry.file
      lines.push(['Size', formatBytes(f.size ?? 0)])
      if (f.packed !== undefined) lines.push(['Packed', formatBytes(f.packed)])
      const saved = savedPercent(f.size ?? 0, f.packed)
      if (saved) lines.push(['Saving', saved])
      if (f.mtimeMs) lines.push(['Modified', formatWhen(f.mtimeMs)])
      lines.push(['Encrypted', f.encrypted ? 'Yes' : 'No'])
    }
    setFacts({ name: entry.name, lines })
  }

  const menu = useCallback(
    (
      target: ArchiveMenuTarget,
      meta: ArchiveMeta | null,
      directory: string,
      open?: (entry: BrowseEntry) => void
    ): MenuItem[] | null => {
      const { entry } = target
      const item = menuItem
      // An archive's own row OUTSIDE it (mockup 02).
      if (!meta) {
        if (!entry?.file || entry.file.kind !== 'archive' || entry.file.member) return null
        const path = entry.path
        // Only a zip under adm-zip's write cap takes Add files (review of
        // #300): a 7z or rar row offered it and every pick failed.
        const writable = entry.file.ext === '.zip' && (entry.file.size ?? 0) <= ZIP_WRITE_MAX
        return archiveMenuRows({ kind: 'outside', writable }).map((row) =>
          item(row, () => {
            switch (row.id) {
              case 'open':
                return latest.current.navigate(path)
              case 'open-new-tab':
                return latest.current.openNewTab(path, true)
              case 'extract-here':
                return void extractAll(path, true)
              case 'extract-to':
                return void extractAll(path, false)
              case 'add-files':
                return void window.prism.pickFiles().then((paths) => {
                  if (!paths.length) return
                  void window.prism.archiveAdd(path, paths, '', true).then((r) => {
                    if (r === 'encrypted') setOops(ARCHIVE_COPY.addEncrypted)
                    else if (r === 'failed') setOops(ARCHIVE_COPY.addFailed)
                    else latest.current.refresh()
                  })
                })
              case 'copy':
                return latest.current.outside.copy(entry)
              case 'copy-path':
                return latest.current.outside.copyPath(path)
              case 'rename':
                return latest.current.outside.rename(entry)
              case 'delete':
                return latest.current.outside.remove(entry)
              case 'show':
                return latest.current.outside.show(path)
              case 'properties':
                return latest.current.outside.properties(entry)
            }
          })
        )
      }
      const zip = meta.display
      const writable = !meta.readOnly
      const show = (): void => latest.current.outside.show(meta.outer)
      if (!entry) {
        return archiveMenuRows({ kind: 'empty', writable, zip }).map((row) =>
          item(row, () => {
            switch (row.id) {
              case 'extract-here':
                return extractWhole(meta, true, target.rows ?? [])
              case 'extract-to':
                return extractWhole(meta, false, target.rows ?? [])
              case 'add-files':
                return addFiles(meta, memberOf(meta, directory) ?? '')
              case 'show':
                return show()
              case 'copy-path':
                return void clipboardText(directory)
            }
          })
        )
      }
      const paths = target.paths && target.paths.length > 1 ? target.paths : null
      // Which marked rows are FOLDERS (review of #300): only the clicked row
      // was known, so a second marked folder was copied as a file, which
      // unpacked nothing and said nothing.
      const folders = new Set(entry.isFolder ? [entry.path] : [])
      for (const f of target.folders ?? []) folders.add(f)
      if (paths) {
        return archiveMenuRows({ kind: 'many', writable, count: paths.length, zip }).map((row) =>
          item(row, () => {
            switch (row.id) {
              case 'copy':
                return copy(paths, meta, folders)
              case 'extract-here':
                return extract(meta, paths, true, folders)
              case 'extract-to':
                return extract(meta, paths, false, folders)
              case 'delete':
                return remove(paths, meta)
            }
          })
        )
      }
      const kind = entry.isFolder ? 'folder' : 'file'
      return archiveMenuRows({ kind, writable, zip }).map((row) =>
        item(row, () => {
          switch (row.id) {
            case 'open':
              if (open) return open(entry)
              // A folder, or an archive inside the archive: both are gone into.
              if (entry.isFolder || entry.file?.kind === 'archive') return latest.current.navigate(entry.path)
              return entry.file ? latest.current.openMember(entry.file) : undefined
            case 'open-new-tab':
              return latest.current.openNewTab(entry.path, true)
            case 'extract-here':
              return extract(meta, [entry.path], true, folders)
            case 'extract-to':
              return extract(meta, [entry.path], false, folders)
            case 'add-files':
              return addFiles(meta, memberOf(meta, entry.path) ?? '')
            case 'copy':
              return copy([entry.path], meta, folders)
            case 'rename':
              return rename(entry, meta)
            case 'delete':
              return remove([entry.path], meta)
            case 'show':
              return show()
            case 'properties':
              return memberFacts(entry, meta)
          }
        })
      )
    },
    [addFiles, copy, extract, extractWhole, remove, rename, setOops]
  )

  const cardMenu = useCallback<ArchiveCardMenu>(
    ({ paths, folders }, meta, open) => {
      if (!paths.length) return []
      const context =
        paths.length > 1
          ? { kind: 'many' as const, count: paths.length, zip: meta.display }
          : { kind: folders.has(paths[0]) ? ('folder' as const) : ('file' as const), zip: meta.display }
      return archiveCardMenuRows(context).map((row) =>
        menuItem(row, () => {
          switch (row.id) {
            case 'open':
              return open(paths[0])
            case 'extract-here':
              return extract(meta, paths, true, folders)
            case 'extract-to':
              return extract(meta, paths, false, folders)
            case 'copy':
              return copy(paths, meta, folders)
          }
        })
      )
    },
    [copy, extract]
  )

  const dialogs = (
    <>
      {ops.dialogs}
      {facts && (
        <ArchiveFactsDialog name={facts.name} lines={facts.lines} onClose={() => setFacts(null)} />
      )}
    </>
  )

  return {
    menu,
    cardMenu,
    rename,
    renamingPath: renaming?.path ?? null,
    commitRename,
    cancelRename,
    remove,
    copy,
    extractWhole,
    drop,
    done,
    dialogs
  }
}
