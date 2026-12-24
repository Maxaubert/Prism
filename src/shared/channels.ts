/**
 * PRISM'S IPC CHANNEL NAMES, ONCE (structure cleanup, 2026-10-12). The preload
 * and main both read this table, so a channel cannot be renamed on one side of
 * the bridge and not the other: a typo is a type error, not a call that never
 * answers. The diagnostics log's channels are the core's
 * (`prism-term-core/shared/channels`) and are not repeated here.
 *
 * The VALUES are the wire: `npm run diag` reports and the e2e read some of
 * them (`e2e:slow-ipc`), so a value changes only on purpose.
 */

/** Main to the page: `webContents.send` in main, `ipcRenderer.on` in the preload. */
export const PUSH = {
  browseDetails: 'browse:details',
  /** What main made of the tiles asked for, as fsmedia://thumb/ urls, batched. */
  thumbsReady: 'thumbs:ready',
  browseSearchProgress: 'browse:search-progress',
  phoneChanged: 'phone:changed',
  pasteProgress: 'paste:progress',
  fileHashProgress: 'file:hash-progress',
  fileAppended: 'file:appended',
  folderSizeProgress: 'folder:size-progress',
  videoProgress: 'video:progress',
  windowState: 'window:state',
  windowFullscreen: 'window:fullscreen',
  openFile: 'open:file',
  openRestored: 'open:restored',
  dirChanged: 'dir:changed',
  extractEvent: 'extract:event',
  appAskClose: 'app:ask-close',
  updateAvailable: 'update:available',
  updateProgress: 'update:progress',
  windowPreferencesChanged: 'window-preferences:changed',
  winEOpen: 'win-e:open',
  /** Tab tear-off (step 3): the floating window's page takes a tab, or gives
   *  it back; the source page hears how the tear goes. */
  tabAdopt: 'tabs:adopt',
  tabRelease: 'tabs:release',
  tearEvent: 'tabs:tear-event',
  /** Step 4: a carried tab hovers over this window's strip (or no more), and
   *  is dropped into it. */
  tabHover: 'tabs:hover',
  tabMerge: 'tabs:merge',
  /** The native sweep box's answer (#338): is the box drawn natively. */
  sweepOverlayState: 'sweep-overlay:state',
  /** Drag out of Prism (#103): an OS drag left a Prism window, or ended.
   *  Every window hears both, so a drop back into any of them knows its own. */
  dragNativeStart: 'drag:native-start',
  dragNativeEnd: 'drag:native-end',
  /** The preview window (owner, 2026-11-08) closed by itself (Alt+F4 on it). */
  previewWindowGone: 'preview-window:gone'
} as const

/** The page to main: `invoke`, `send` and `sendSync` in the preload, `handle`
 *  or `on` in main. Grouped by the channel's prefix. */
export const CALL = {
  browseDirectory: 'browse:directory',
  browseCached: 'browse:cached',
  browsePrefetch: 'browse:prefetch',
  browseSearch: 'browse:search',
  browseSearchCancel: 'browse:search-cancel',
  browseSuggest: 'browse:suggest',
  browseSuggestCancel: 'browse:suggest-cancel',
  browseWatch: 'browse:watch',
  browseLocations: 'browse:locations',
  browseDrives: 'browse:drives',
  browseRelease: 'browse:release',

  systemWeekStart: 'system:week-start',

  listingCacheClear: 'listing-cache:clear',

  openWithin: 'open:within',
  openListen: 'open:listen',

  dialogPickFolder: 'dialog:pick-folder',
  dialogPickFiles: 'dialog:pick-files',
  /** Folder icons from a file (2026-10-31): pick one (its bytes, never a
   *  path), keep the page's 64 px PNG, hand every kept copy over, and remove
   *  the ones no folder uses. */
  folderIconPick: 'folder-icons:pick',
  folderIconSave: 'folder-icons:save',
  folderIconFiles: 'folder-icons:custom',
  folderIconPrune: 'folder-icons:prune',
  /** The desktop's thumbnails (Stage 2 of the zoom grid): ask for tiles, drop a
   *  tab's asks, say that a film plays. */
  thumbsWant: 'thumbs:want',
  thumbsCancel: 'thumbs:cancel',
  thumbsFilm: 'thumbs:film',

  tabsChanged: 'tabs:changed',
  /** Tab tear-off (step 3): a tab left its strip, the tear ended, the e2e's
   *  pointer, and the floating page has drawn the tab it was handed. */
  tabTear: 'tabs:tear',
  tabTearEnd: 'tabs:tear-end',
  tabTearPoint: 'tabs:tear-point',
  tabAdopted: 'tabs:adopted',
  /** Step 4: where this window's strip is, and the slot it has open for a
   *  carried tab hovering over it. */
  tabStrip: 'tabs:strip',
  tabHoverSlot: 'tabs:hover-slot',


  posGet: 'pos:get',
  posSet: 'pos:set',

  phoneGet: 'phone:get',
  phoneSetOn: 'phone:set-on',
  phoneCode: 'phone:code',
  phoneCodeDrop: 'phone:code-drop',
  phoneForget: 'phone:forget',
  phonePins: 'phone:pins',

  dirList: 'dir:list',


  fileRename: 'file:rename',
  fileTrash: 'file:trash',
  fileText: 'file:text',
  fileTailBytes: 'file:tailBytes',
  fileWrite: 'file:write',
  filePasteInto: 'file:paste-into',
  /** Copy given files into a folder on the paste engine (#103: a drop from
   *  Windows is a copy, D3). */
  fileCopyInto: 'file:copy-into',
  /** Drag out of Prism (#103): the press warms the icon and extracts members;
   *  the window's edge starts the OS drag. */
  dragPrepare: 'drag:prepare',
  dragOut: 'drag:out',
  /** The release came before main started the hand-off: do not start it. */
  dragOutCancel: 'drag:out-cancel',
  fileStat: 'file:stat',
  fileHash: 'file:hash',
  fileHashCancel: 'file:hash-cancel',
  fileShowInExplorer: 'file:show-in-explorer',
  fileOpenDefault: 'file:open-default',
  fileOpenChooser: 'file:open-chooser',
  fileOpenWith: 'file:open-with',
  fileCopyClip: 'file:copy-clip',
  fileCopyAddress: 'file:copy-address',
  fileDuplicate: 'file:duplicate',
  fileNewFolder: 'file:newFolder',
  fileBinIfEmpty: 'file:binIfEmpty',
  fileRestore: 'file:restore',
  /** Swap a path with what the bin holds from it (undo of a Restore that replaced). */
  fileSwapBin: 'file:swapBin',
  // The Recycle Bin view's own verbs (Recycle Bin feature, D13 to D15): main
  // acts on the bin's pairs itself, and only on entries the last listing granted.
  binRestore: 'bin:restore',
  binDelete: 'bin:delete',
  binEmpty: 'bin:empty',
  /** What Empty would free, per drive (#503): the bin's items and bytes. */
  binUsage: 'bin:usage',
  /** Delete files for good, never through the bin (the delete question's
   *  middle button, #500). Walled like `fileTrash`. */
  filePurge: 'file:purge',
  fileMove: 'file:move',

  tailStart: 'tail:start',
  tailStop: 'tail:stop',

  imagePhotoInfo: 'image:photo-info',
  imageCopyClip: 'image:copy-clip',
  imageSaveCopy: 'image:save-copy',
  imageSaveCopies: 'image:save-copies',
  imageSaveCopiesCancel: 'image:save-copies-cancel',
  fileJobCancel: 'file:job-cancel',

  clipboardHasFiles: 'clipboard:has-files',

  propsMedia: 'props:media',
  propsPicture: 'props:picture',
  propsText: 'props:text',

  driveDetails: 'drive:details',
  driveCleanup: 'drive:cleanup',
  folderBreakdown: 'folder:breakdown',

  folderSize: 'folder:size',
  folderSizesCached: 'folder:sizes-cached',
  folderSizesRefresh: 'folder:sizes-refresh',
  folderSizeCancel: 'folder:size-cancel',

  subsFor: 'subs:for',
  subsPick: 'subs:pick',
  subsRead: 'subs:read',

  mediaPeaks: 'media:peaks',
  mediaPeaksCancel: 'media:peaks-cancel',
  mediaProbe: 'media:probe',

  shellVerbStatus: 'shell:verb-status',
  shellVerbSet: 'shell:verb-set',

  audioSynth: 'audio:synth',
  audioBlind: 'audio:blind',

  docHtml: 'doc:html',

  videoConvert: 'video:convert',
  videoCancel: 'video:cancel',
  videoLive: 'video:live',
  videoLiveStop: 'video:live-stop',

  appsFor: 'apps:for',

  archiveAdd: 'archive:add',
  archiveMoveMembers: 'archive:move-members',
  archiveExtractTo: 'archive:extract-to',
  archiveExtractMembersPicked: 'archive:extract-members-picked',
  archiveStat: 'archive:stat',
  archiveList: 'archive:list',
  archiveExtractAll: 'archive:extract-all',
  archiveExtractDir: 'archive:extract-dir',
  archiveStageMembers: 'archive:stage-members',
  archiveUnstage: 'archive:unstage',
  archiveExtract: 'archive:extract',
  archiveRename: 'archive:rename',
  archiveMember: 'archive:member',
  archiveSummary: 'archive:summary',
  archiveMemberOut: 'archive:member-out',
  archiveRememberPassword: 'archive:remember-password',
  archiveDelete: 'archive:delete',

  iconForExt: 'icon:for-ext',

  extractCancel: 'extract:cancel',

  comicOpen: 'comic:open',

  openExternal: 'link:open-external',

  windowMinimize: 'window:minimize',
  windowToggleMaximize: 'window:toggle-maximize',
  windowClose: 'window:close',
  windowSetFullscreen: 'window:set-fullscreen',
  windowMaterial: 'window:material',
  windowFsTransition: 'window:fs-transition',
  windowFsShroud: 'window:fs-shroud',

  editorDirty: 'editor:dirty',

  powerAwake: 'power:awake',

  updateAnnounce: 'update:announce',
  updateInstall: 'update:install',
  updateCancel: 'update:cancel',

  appVersion: 'app:version',
  appDefaultApps: 'app:default-apps',

  e2eSlowIpc: 'e2e:slow-ipc',
  e2eClipboard: 'e2e:clipboard',

  windowPreferencesLoad: 'window-preferences:load',
  windowPreferencesSeed: 'window-preferences:seed',
  windowPreferencesSet: 'window-preferences:set',

  winEStatus: 'win-e:status',
  winESet: 'win-e:set',
  winEListen: 'win-e:listen',
  foldersStatus: 'folders:status',
  foldersSet: 'folders:set',
  winEReady: 'win-e:ready',

  /** The preview window (owner, 2026-11-08, `src/main/previewWindow.ts`):
   *  a one-time name for the page's `window.open`, then show and close it. */
  previewWindowArm: 'preview-window:arm',
  previewWindowShow: 'preview-window:show',
  previewWindowClose: 'preview-window:close',

  sweepOverlayBegin: 'sweep-overlay:begin',
  sweepOverlayUpdate: 'sweep-overlay:update',
  sweepOverlayEnd: 'sweep-overlay:end'
} as const

/** The native sweep box's four (#338), by message kind: main's handler and
 *  its test index them by `begin`, `update` and `end`. */
export const SWEEP_CHANNELS = {
  begin: CALL.sweepOverlayBegin,
  update: CALL.sweepOverlayUpdate,
  end: CALL.sweepOverlayEnd,
  state: PUSH.sweepOverlayState
} as const
