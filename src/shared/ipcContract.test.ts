import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CALL } from './channels'

type CallKey = keyof typeof CALL

/**
 * THE CHANNELS WITHOUT TYPES ON BOTH SIDES YET (audit 152, 2026-12-24). Each
 * is called and handled with the plain `ipcRenderer`/`ipcMain`, so nothing
 * checks one side against the other. THIS LIST ONLY GETS SHORTER: a new
 * channel gets a row in `ipcContract.ts` and never a line here, and a channel
 * that moves into the contract leaves the list in the same commit.
 */
const NOT_TYPED_YET: readonly CallKey[] = [
  'browseDirectory',
  'browseCached',
  'browsePrefetch',
  'browseSearch',
  'browseSearchCancel',
  'browseSuggest',
  'browseSuggestCancel',
  'browseWatch',
  'browseLocations',
  'browseDrives',
  'browseRelease',
  'systemWeekStart',
  'listingCacheClear',
  'openWithin',
  'openListen',
  'folderIconPick',
  'folderIconSave',
  'folderIconFiles',
  'folderIconPrune',
  'tabsChanged',
  'tabTear',
  'tabTearEnd',
  'tabTearPoint',
  'tabAdopted',
  'tabStrip',
  'tabHoverSlot',
  'posGet',
  'posSet',
  'phoneGet',
  'phoneSetOn',
  'phoneCode',
  'phoneCodeDrop',
  'phoneForget',
  'phonePins',
  'dirList',
  'fileRename',
  'fileTrash',
  'fileText',
  'fileTailBytes',
  'fileWrite',
  'filePasteInto',
  'fileCopyInto',
  'dragPrepare',
  'dragOut',
  'dragOutCancel',
  'fileStat',
  'fileHash',
  'fileHashCancel',
  'fileShowInExplorer',
  'fileOpenDefault',
  'fileOpenChooser',
  'fileOpenWith',
  'fileCopyClip',
  'fileCopyAddress',
  'fileDuplicate',
  'fileNewFolder',
  'fileBinIfEmpty',
  'fileRestore',
  'fileSwapBin',
  'binRestore',
  'binDelete',
  'binEmpty',
  'binUsage',
  'filePurge',
  'fileMove',
  'tailStart',
  'tailStop',
  'imagePhotoInfo',
  'imageCopyClip',
  'imageSaveCopy',
  'imageSaveCopies',
  'imageSaveCopiesCancel',
  'fileJobCancel',
  'clipboardHasFiles',
  'propsMedia',
  'propsPicture',
  'propsText',
  'driveDetails',
  'driveCleanup',
  'folderBreakdown',
  'folderSize',
  'folderSizesCached',
  'folderSizesRefresh',
  'folderSizeCancel',
  'subsFor',
  'subsPick',
  'subsRead',
  'mediaPeaks',
  'mediaPeaksCancel',
  'mediaProbe',
  'shellVerbStatus',
  'shellVerbSet',
  'audioSynth',
  'audioBlind',
  'docHtml',
  'videoConvert',
  'videoCancel',
  'videoLive',
  'videoLiveStop',
  'appsFor',
  'archiveAdd',
  'archiveMoveMembers',
  'archiveExtractTo',
  'archiveExtractMembersPicked',
  'archiveStat',
  'archiveList',
  'archiveExtractAll',
  'archiveExtractDir',
  'archiveStageMembers',
  'archiveUnstage',
  'archiveExtract',
  'archiveRename',
  'archiveMember',
  'archiveSummary',
  'archiveMemberOut',
  'archiveRememberPassword',
  'archiveDelete',
  'iconForExt',
  'extractCancel',
  'comicOpen',
  'windowMinimize',
  'windowToggleMaximize',
  'windowClose',
  'windowSetFullscreen',
  'windowMaterial',
  'windowFsTransition',
  'windowFsShroud',
  'editorDirty',
  'powerAwake',
  'updateAnnounce',
  'updateInstall',
  'updateCancel',
  'appDefaultApps',
  'e2eClipboard',
  'windowPreferencesLoad',
  'windowPreferencesSeed',
  'windowPreferencesSet',
  'winEStatus',
  'winESet',
  'winEListen',
  'foldersStatus',
  'foldersSet',
  'winEReady',
  'previewWindowArm',
  'previewWindowShow',
  'previewWindowClose',
  'sweepOverlayBegin',
  'sweepOverlayUpdate',
  'sweepOverlayEnd'
]

// The contract is types alone, so its rows are read from the source.
const src = join(__dirname, '..')
const read = (...path: string[]): string => readFileSync(join(src, ...path), 'utf8')
const rows = [...read('shared', 'ipcContract.ts').matchAll(/^\s*\[CALL\.(\w+)\]:/gm)].map((m) => m[1])

describe('the typed IPC contract', () => {
  it('has rows this test can read, each for a real channel, once', () => {
    expect(rows).toContain('appVersion')
    expect(rows.filter((k) => !(k in CALL))).toEqual([])
    expect(new Set(rows).size).toBe(rows.length)
  })

  it('holds every channel that is not on the list: a new one needs its row', () => {
    const known = new Set<string>([...rows, ...NOT_TYPED_YET])
    expect(Object.keys(CALL).filter((k) => !known.has(k))).toEqual([])
  })

  it('and the list holds no channel that has its row, is gone, or is there twice', () => {
    expect(NOT_TYPED_YET.filter((k) => rows.includes(k))).toEqual([])
    expect(NOT_TYPED_YET.filter((k) => !(k in CALL))).toEqual([])
    expect(new Set(NOT_TYPED_YET).size).toBe(NOT_TYPED_YET.length)
  })

  it('leaves no row on the plain calls, on either side', () => {
    const main = readdirSync(join(src, 'main'), { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
      .map((f) => read('main', f))
      .join('\n')
    const plain = [
      ...read('preload', 'index.ts').matchAll(/ipcRenderer\.\w+\(\s*CALL\.(\w+)/g),
      ...main.matchAll(/ipcMain\.(?:handle|on)\(\s*CALL\.(\w+)/g)
    ].map((m) => m[1])
    expect(plain.length).toBeGreaterThan(0)
    expect(plain.filter((k) => rows.includes(k))).toEqual([])
  })
})
