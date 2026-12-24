import type { MouseEvent, ReactNode } from 'react'
import type { ArchiveMeta, BinnedFrom, DirListing, ViewerFile } from '@shared/types'
import type { QuickAccessPin } from '../../lib/quickAccess'
import type { DragPayload } from '../../lib/drag/dragDrop'
import type { DropKeys } from '../../lib/drag/dropVerb'
import type { FolderSizeResult } from '@shared/folderSize'
import type { BrowseDriveUsage, BrowseSearchResult, BrowseShortcut, BrowseSort } from '@shared/browse'
import type { ListPending } from '../../hooks/usePendingHint'

export interface BrowsePlace {
  path: string
  label: string
  group: 'Quick access' | 'This PC'
  /** The Windows Known Folder a Quick access place is (#296): its glyph. */
  known?: BrowseShortcut['known']
}

export interface BrowseEntry {
  path: string
  name: string
  isFolder: boolean
  file?: ViewerFile
  folderSize?: FolderSizeResult | null
  /** Modified time: a folder's own (#285), or the file's. */
  mtimeMs?: number
  /** A FOLDER row of the Recycle Bin: where it came from and when (a file's
   *  is on `file.binned`). */
  binned?: BinnedFrom
}

/** The one sort shape, main's and the Explorer's (`@shared/browse`). */
export type { BrowseSort }

export interface BrowseSearchState {
  window?: BrowseSearchResult['window']
  windows?: NonNullable<BrowseSearchResult['window']>[]
  source?: 'everything' | 'filesystem'
  notice?: string
  running: boolean
  scanned: number
  unreadable: number
  skippedLinks: number
  truncated: boolean
  cancelled: boolean
}

export interface FolderBrowserProps {
  directory: string
  listing: DirListing | null
  /** A folder that has not answered yet (#271). There is no loading state
   *  that hides the list: 'quiet' keeps the rows, 'slow' (past 300 ms) shows
   *  the header with a thin bar. */
  pending: ListPending
  /** Where a pending navigation is going, for the address bar. */
  pendingPath?: string | null
  /** A new value measures the folders' sizes again (F5, a file operation). */
  refreshKey?: number
  error?: string
  places: BrowsePlace[]
  placesVisible?: boolean
  /** The places panel is mid-slide after a toggle: keep it mounted and animate. */
  placesSliding?: boolean
  /** THE COLLAPSED PANEL PEEKS (#250): 'in' while the hidden places panel is
   *  out OVER the list, 'out' for its slide away. */
  placesPeek?: 'in' | 'out' | null
  /** SIDEBAR POSITION (#304): the edge the places panel sits on. On the
   *  right, the preview pane and its toggle take the left. */
  side?: 'left' | 'right'
  /** The peeking panel's own toggle: keep it open. */
  onPinPlaces?: () => void
  /** A place or a pin was picked from the peeking panel: the peek is over. */
  onPlacePicked?: () => void
  quickAccess?: QuickAccessPin[]
  /** How full each drive is, asked of main (#296). */
  readDrives?: (paths: string[]) => Promise<BrowseDriveUsage[]>
  onQuickAccessFile?: (path: string, full?: boolean) => void
  onUnpinQuickAccess?: (path: string) => void
  onMoveQuickAccess?: (path: string, beforePath?: string) => void
  onPinQuickAccessPaths?: (paths: string[], beforePath?: string) => void
  /** Change icon... on a sidebar pin (folder icons, 2026-10-31). */
  onChangeFolderIcon?: (paths: string[], name: string) => void
  /** Whose list this is (the tab's id). The marks of several rows are this
   *  list's own, and one component serves every Explorer tab. */
  owner?: string
  selectedPath: string | null
  scrollTop: number
  query: string
  searchState?: BrowseSearchState
  sort: BrowseSort
  /** The folder on screen is the user's Downloads (#285): by Date modified it
   *  mixes files and folders and shows File Explorer's date groups. */
  downloads?: boolean
  /** The user's first day of the week for those groups, 0 Sunday. */
  weekStart?: number
  canBack: boolean
  canForward: boolean
  previewEnabled: boolean
  previewVisible: boolean
  /** While the preview pane slides, the width the list ENDS at: its columns
   *  are laid out at it for the whole slide, so they change once, as the
   *  slide starts, and stand still while the pane moves (owner, 2026-11-08:
   *  "it flickers instead of the text in the file list like format, size etc
   *  handling the preview incoming properly"). */
  listSlideWidth?: number
  /** The preview is open in its own window (owner, 2026-11-08): Escape on
   *  the list closes it, as Quick Look's does, before it clears anything. */
  previewWindowOpen?: boolean
  onPreviewWindowClose?: () => void
  preview?: ReactNode
  /** Something else is in front (a question, the update window, Settings):
   *  the search popup does not open, and leaves if it was up (#267). */
  covered?: boolean
  /** `typed`: the address field, the one navigation that may hand a file to
   *  Windows (#494). May answer false when the place did not open and the tab
   *  stayed where it was. */
  onNavigate: (path: string, typed?: boolean) => void | Promise<false | void>
  onBack: () => void
  onForward: () => void
  onUp: () => void
  /** `quiet`: a sweep or a Ctrl or Shift click marking rows (#263). It moves
   *  the selected path only; the preview and playback are left alone. */
  onSelect: (path: string | null, quiet?: boolean) => void
  onOpen: (file: ViewerFile) => void
  /** A SETTLED position, never one per scroll event (review, 2026-10-16):
   *  the list keeps its live scroll itself. Each history entry gets its own
   *  handler, which a position settling after a navigation is still sent to. */
  onScroll: (top: number) => void
  onQueryChange: (query: string) => void
  onSortChange: (sort: BrowseSort) => void
  onOpenNewTab?: (path: string, isFolder?: boolean) => void
  onCancelSearch?: () => void
  onSearchRange?: (first: number) => void
  onPreviewToggle: () => void
  /** `paths` is every marked row when the row pressed is one of several
   *  marked (#257): the menu then acts on all of them, as the marks say.
   *  `folders` is which of those are folders, from the rows themselves (a
   *  search's rows are not the folder's listing). */
  onContextMenu?: (
    event: MouseEvent<HTMLElement>,
    entry: BrowseEntry,
    source?: 'more',
    paths?: string[],
    folders?: string[]
  ) => void
  onRename?: (entry: BrowseEntry) => void
  /** The row or tile being renamed in place (#523, inline everywhere): the
   *  field stands where the name is. `onRenameSubmit` gets the new name,
   *  already trimmed and never the old one; every other end (Escape, empty,
   *  unchanged) is `onRenameCancel`. */
  renamingPath?: string | null
  onRenameSubmit?: (name: string) => void
  onRenameCancel?: () => void
  onCopy?: (entry: BrowseEntry) => void
  onCut?: (entry: BrowseEntry) => void
  onPaste?: (directory: string) => void
  onDelete?: (entry: BrowseEntry) => void
  /** Several rows marked (a sweep or a Ctrl click, #257): copy or cut them all. */
  onCopyPaths?: (paths: string[], cut: boolean) => void
  /** Several rows marked: one question for all of them, the tree's. */
  onDeleteMany?: (paths: string[]) => void
  onRefresh?: () => void
  /** Ctrl+Shift+N (#330): a new folder in `directory`, then its rename. */
  onNewFolder?: (directory: string) => void
  /** Alt+Enter (#330): Prism's own Properties, as the menu's. A drive from
   *  the places panel brings its usage, shown instead of a walk of the disk. */
  onProperties?: (entry: BrowseEntry, drive?: BrowseDriveUsage) => void
  /** Empty Recycle Bin from the sidebar row's menu (Recycle Bin, D19); the
   *  row is disabled while this is absent. */
  onEmptyBin?: () => void
  /** The bin's strip and keys (Recycle Bin, D16 and D20): the marked rows, as
   *  their bin paths. Absent, the buttons and the Delete key do nothing. */
  onBinRestore?: (paths: string[]) => void
  onBinDelete?: (paths: string[]) => void
  /** A right press on the bin list's empty space. */
  onBinEmptyContextMenu?: (event: MouseEvent<HTMLElement>) => void
  /** Ctrl+Shift+C (#330): these full paths as text, one per line. */
  onCopyPathText?: (paths: string[]) => void
  /** A drop (#70): `keys` are the Ctrl and Shift held at the drop, read by
   *  `dropVerb` again so the thing done is the word that was shown. */
  onDropInto?: (directory: string, payload: DragPayload, keys: DropKeys) => void
  /** The strip's Extract here (`here`) and Extract to... inside an archive
   *  (#300). Without it there is no strip. */
  onArchiveExtract?: (archive: ArchiveMeta, here: boolean) => void
  /** Extract here just worked: the strip says "Extracted" for a moment. */
  archiveDone?: boolean
  /** A right press on the list's empty space inside an archive. */
  onEmptyContextMenu?: (event: MouseEvent<HTMLElement>) => void
}
