/**
 * End-to-end checks for the viewer, driven through the real built app.
 *
 *   npm run e2e -- =name     (on a desk PC: hidden.mjs, its own desktop)
 *
 * The entry point: the ordered list of scenarios, the filter, the reaping
 * after each one, the summary and the Stalls table. A scenario itself goes in
 * scenarios/<area>.mjs, a helper that more than one area uses in harness.mjs.
 * Each scenario has its own launch (the app is single-instance, so they run in
 * sequence against a throwaway profile). Screenshots land in .e2e/shots for
 * eyeballing; a failed check is counted, and the script exits non-zero.
 */
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { buildFixtures } from './fixtures.mjs'
import {
  addFailure,
  DIAG_DIR,
  failures,
  MADE_LAGS,
  PROFILE,
  reapStrays,
  ROOT,
  seedProfile,
  SHOTS,
  sleep
} from './harness.mjs'
import {
  deleteZipScenario,
  extractWindowScenario,
  extractCancelScenario,
  extractScenario,
  flatZipScenario,
  sevenZipScenario,
  zipFolderScenario,
  zipPreviewClicksScenario,
  zipPreviewBackScenario,
  zipMenusScenario,
  zipWritesScenario,
  zipRestoreScenario,
  zipLockedScenario,
  archivePassOnceScenario,
  asarFilesScenario
} from './scenarios/archives.mjs'
import {
  binRowScenario,
  binListScenario,
  binViewScenario,
  binRestoreScenario,
  binClashScenario,
  binDeleteScenario,
  binEmptyScenario,
  binAsarScenario,
  binUndoScenario,
  binUndoAwayScenario,
  binBigScenario,
  binNarrowScenario,
  binBytesScenario,
  binLiveScenario
} from './scenarios/bin.mjs'
import {
  dragLabelScenario,
  dragOutRowScenario,
  dragOutMemberScenario,
  dragOutViewerScenario,
  dropBackScenario,
  dragScenario,
  dragCopyScenario,
  dragDriveScenario,
  dragZipRowScenario,
  dragZipInsideScenario,
  dragZipToZipScenario,
  dragHoverTabScenario,
  dragReadOnlyScenario
} from './scenarios/drag.mjs'
import {
  sortScenario,
  contextMenuScenario,
  busyFolderSizesScenario,
  openInExplorerScenario,
  searchQueryScenario,
  folderArgScenario,
  listScrollbarScenario,
  downloadsDateScenario,
  columnHeadersScenario,
  pressedTogglesScenario,
  sizesKeptScenario,
  quietTooltipsScenario,
  placedTipsScenario,
  toolbarIconsScenario,
  addressFieldScenario,
  searchNavScenario,
  searchPopupScenario,
  noLoadingEverScenario,
  coldLaunchCachedScenario,
  coldLaunchNoCacheScenario,
  newFolder2000Scenario,
  slowFolderHintScenario,
  tabSwitchInstantScenario,
  rememberFoldersScenario,
  propertiesWindowScenario
} from './scenarios/explorer.mjs'
import {
  deleteFastScenario,
  pasteTabsScenario,
  deleteAgainScenario,
  cutSameFolderScenario,
  rowPasteScenario,
  deleteLastScenario,
  deleteFocusScenario,
  landingMarksScenario,
  busyQuickScenario,
  busyHoldScenario,
  busyPasteScenario,
  busyCancelScenario,
  busyFailScenario,
  busyBackdropScenario,
  busyCutCancelScenario,
  busyUndoMoveScenario,
  pasteProgressScenario,
  opOutcomeLogScenario,
  explorerVerbsScenario,
  realClipboardScenario,
  newFolderTitleScenario,
  newFolderSidebarScenario,
  caretTracksScenario,
  deleteQuestionScenario,
  progressCardScenario
} from './scenarios/fileOps.mjs'
import {
  zoomListScenario,
  thumbsEngineScenario,
  thumbsListScenario,
  gridBasicScenario,
  zoomFocusScenario,
  gridKeysScenario,
  gridSweepScenario,
  gridDragScenario,
  gridRenameScenario,
  gridMenusScenario,
  gridHoldScenario,
  gridPhoneScenario,
  gridBigScenario,
  explorerSizeScenario
} from './scenarios/grid.mjs'
import { arrowKeysScenario, hotkeysScenario, hotkeyRepeatScenario } from './scenarios/hotkeys.mjs'
import {
  phoneScenario,
  phoneHlsScenario,
  phoneDocsScenario,
  phoneExplorerScenario
} from './scenarios/phone.mjs'
import {
  playerScenario,
  dolbyScenario,
  formatsScenario,
  convertScenario,
  movOwnerScenario,
  filmKeysScenario,
  filmStartScenario,
  filmCloseScenario,
  filmFlashScenario,
  filmAbuseScenario,
  movGuardScenario,
  movHevcScenario,
  stillsAndSubsScenario,
  videoMenuScenario,
  pauseScenario,
  playOnOpenScenario,
  volumeScenario,
  audioClicksScenario,
  fullscreenBlackScenario
} from './scenarios/player.mjs'
import {
  menuOverPreviewScenario,
  previewSlowImageScenario,
  imageHugeSwapScenario,
  ctrlFPreviewScenario,
  previewSlideListScenario,
  zipHandoffWindowScenario,
  previewWindowScenario,
  pageWallsScenario,
  openByPathScenario,
  sheetColoursScenario,
  markdownPreviewScenario,
  previewClearsScenario
} from './scenarios/preview.mjs'
import {
  marqueeScenario,
  marqueeQuietScenario,
  marqueeEdgeScenario,
  sweepLagScenario,
  sweepOverlayScenario,
  markTintScenario,
  rightClickSelectScenario,
  selectionScenario,
  selectionInViewScenario,
  backShortListScenario
} from './scenarios/selection.mjs'
import {
  moreMenuScenario,
  gearScenario,
  accentOpacityScenario,
  styleColoursScenario,
  updateWindowScenario,
  updateGuardScenario,
  updateQuietScenario,
  settingsLookScenario,
  themeWallScenario,
  themeLooksScenario,
  themeMigrationScenario,
  onboardingThemeScenario,
  settingsSearchScenario,
  seeThroughScenario,
  diagLogScenario,
  explorerDiagScenario
} from './scenarios/settings.mjs'
import {
  iconSchemeScenario,
  comicIconScenario,
  pinRecentScenario,
  sidebarPlacesScenario,
  sidebarGroundScenario,
  panelsAlignScenario,
  folderIconsScenario,
  folderIconFileScenario,
  panelDragScenario,
  explorerSideScenario,
  diskDrillScenario
} from './scenarios/sidebar.mjs'
import {
  startupScenario,
  folderOpenScenario,
  folderOpenRunningScenario,
  winERunningEdgesScenario,
  startupLogScenario,
  standbyScenario,
  spareScenario
} from './scenarios/startup.mjs'
import {
  neverWindowlessScenario,
  tabsCloseLastScenario,
  twoWindowsScenario,
  lastClosedRestoreScenario,
  tabTearScenario,
  tabAttachScenario,
  escapeKeepsOpenScenario,
  settingsLastTabScenario,
  tabsScenario,
  titleBarScenario
} from './scenarios/tabs.mjs'
import {
  mdScenario,
  pdfScenario,
  editScenario,
  reloadScenario,
  tailScenario,
  hexScenario,
  chromeHideScenario,
  zoomFloorScenario,
  comicScenario,
  pdfZoomScenario,
  codeScenario,
  jsoncScenario,
  unsavedScenario,
  synthAndRawScenario,
  documentScenario,
  unsupportedScenario,
  openGuardsScenario,
  opensInWindowsScenario,
  docArrowsScenario,
  photoInfoKeyScenario,
  imageSaveCopyScenario,
  batchCopiesScenario,
  batchCopiesHeicScenario,
  batchCopiesLoadScenario
} from './scenarios/viewers.mjs'

// Anything left over from a killed run still holds the profile open, and the
// wipe below then fails with EBUSY before a single scenario has run.
const stale = reapStrays()
if (stale) console.log(`(reaped ${stale} process(es) left over from a previous run)`)
rmSync(PROFILE, { recursive: true, force: true })
mkdirSync(SHOTS, { recursive: true })
const fixtures = buildFixtures()

/**
 * One scenario at a time, each in its own try/catch (2026-08-28).
 *
 * They all used to share one, so the FIRST crash skipped every scenario after
 * it while reporting a single failure - a launch flake in the middle of the
 * run hid twenty scenarios' worth of coverage and read as "1 failure".
 *
 * `npm run e2e -- <name>` runs only the scenarios whose name contains <name>,
 * which is what makes iterating on one of them bearable.
 */
const only = process.argv.slice(2).filter((a) => !a.startsWith('-'))
// `=name` is an exact match: the terminal gate lists scenarios, and a bare
// "terminal" or "tabs" would spill into every scenario containing the word.
const chosen = (name) =>
  !only.length ||
  only.some((o) =>
    o.startsWith('=')
      ? name.toLowerCase() === o.slice(1).toLowerCase()
      : name.toLowerCase().includes(o.toLowerCase())
  )
const results = []

/* ----- the Stalls table (#322) ----- */

/**
 * EVERY RUN SAYS WHAT STALLED (#322; spec, "the e2e as a stall detector"):
 * each scenario starts on an empty log folder and its diagnostics log is read
 * after it, and every line of 1 s or more and every error is listed in a table
 * at the end. A REPORT, NOT A GATE: the exit code is the checks' alone, since
 * a slow line on a busy machine is a lead, not a failure. diagLog's own lines
 * are made on purpose and say so. Only the shared profile is read; a scenario
 * on a profile of its own (launchProbed's, Win+E windows) is not in it.
 */
const stalls = []
const DIAG_ERROR_KINDS = new Set(['page-error', 'page-rejection', 'main-error', 'main-rejection', 'ipc-error', 'gone', 'logger-error'])
function stallDetail(l, profiled) {
  const cut = (v) => String(v ?? '').replace(/\s+/g, ' ').slice(0, 70)
  if (l.k === 'page-stall') {
    const top = Array.isArray(l.scripts) ? l.scripts[0] : null
    return cut(top ? [top.fn, top.src, top.invoker].filter(Boolean).join(' ') : `blocking ${l.blocking ?? '?'}`)
  }
  if (l.k === 'page-stack') return cut(String(l.stack ?? '').split('\n').find((x) => /^\s*at /.test(x))?.trim())
  if (l.k === 'main-lag') {
    const calls = cut((Array.isArray(l.inflight) ? l.inflight : []).map((c) => `${c.ch} ${c.ms}${c.done ? ' done' : ''}`).join(', ') || 'nothing in flight')
    // The lag's CPU profile (lagProfiler.ts, 2026-10-12), copied to LAG_PROFILES.
    if (!l.profile) return calls
    // And what it said (lagSummary.ts): JavaScript and where, or time outside it.
    const what = profiled ? `js ${profiled.jsMs} ms${profiled.top?.[0] ? ` (${profiled.top[0]})` : ''}, outside js ${profiled.nativeMs} ms, ` : ''
    return `${calls} [${what}${l.profile}]`
  }
  if (l.k === 'ipc-slow' || l.k === 'ipc-error') return cut(`${l.ch}${l.err ? ` ${l.err}` : ''}`)
  if (l.k === 'gone') return cut(`${l.type} ${l.reason} ${l.exitCode}`)
  if (l.k === 'crumb') return cut(`${l.a} ${l.path ?? l.reason ?? ''}`)
  if (l.k === 'sort-slow') return cut(`${l.entries} rows, ${l.trigger}`)
  if (l.k === 'guard-slow') return cut(`${l.fn} ${l.paths} paths`)
  return cut(l.msg ?? l.err ?? l.path ?? '')
}
/** Where a run keeps the CPU profiles its main-lags wrote (lagProfiler.ts),
 *  as `<scenario>-lag-<time>.cpuprofile`; emptied at the start of a run. */
const LAG_PROFILES = join(ROOT, '.e2e', 'lag-profiles')
rmSync(LAG_PROFILES, { recursive: true, force: true })
function copyLagProfiles(scenario) {
  let names
  try {
    names = readdirSync(DIAG_DIR).filter((f) => /^lag-.*\.cpuprofile$/.test(f))
  } catch {
    return
  }
  if (!names.length) return
  mkdirSync(LAG_PROFILES, { recursive: true })
  for (const n of names) {
    try {
      copyFileSync(join(DIAG_DIR, n), join(LAG_PROFILES, `${scenario}-${n}`))
    } catch {
      /* a profile still being written is skipped */
    }
  }
}
function collectStalls(scenario) {
  copyLagProfiles(scenario)
  let files
  try {
    files = readdirSync(DIAG_DIR).filter((f) => f.startsWith('diag.jsonl'))
  } catch {
    return
  }
  const lines = []
  for (const f of files) {
    let text
    try {
      text = readFileSync(join(DIAG_DIR, f), 'utf8')
    } catch {
      continue
    }
    for (const raw of text.split('\n')) {
      if (!raw) continue
      try {
        lines.push(JSON.parse(raw))
      } catch {
        continue
      }
    }
  }
  // What each lag's profile said (`lag-profile`, lagSummary.ts), for its row.
  const said = new Map(lines.filter((l) => l.k === 'lag-profile').map((l) => [l.profile, l]))
  for (const l of lines) {
    const err = DIAG_ERROR_KINDS.has(l.k)
    // An operation's outcome is not a stall: its `ms` is how long the work
    // (or a clipboard write behind it) took, off every thread that matters.
    if (l.k === 'op') continue
    // A launch's, a press's or standby's own timing is a measurement, not a stall.
    if (l.k === 'win-e' || l.k === 'startup' || l.k === 'standby') continue
    if (!err && !(typeof l.ms === 'number' && l.ms >= 1000)) continue
    const made = scenario === 'diagLog' && (['page-stall', 'page-stack', 'page-error', 'page-rejection'].includes(l.k) || l.ch === 'e2e:slow-ipc' || (l.k === 'main-lag' && MADE_LAGS.has(l.t)))
    stalls.push({ scenario, kind: l.k === 'crumb' ? `crumb ${l.a}` : l.k, ms: typeof l.ms === 'number' ? l.ms : null, detail: stallDetail(l, said.get(l.profile)), expected: made })
  }
}

async function run(fn, gap = 900) {
  const name = fn.name.replace(/Scenario$/, '')
  if (!chosen(name)) return
  const before = failures
  const started = Date.now()
  // Each scenario's log is its own (#322): read after it, for the Stalls table.
  rmSync(DIAG_DIR, { recursive: true, force: true })
  try {
    await fn(fixtures)
  } catch (e) {
    addFailure()
    console.error(`scenario crashed (${name}):`, e)
  }
  const left = reapStrays()
  if (left) console.log(`  (reaped ${left} stray process(es) from ${name})`)
  collectStalls(name)
  results.push({ name, failed: failures > before, ms: Date.now() - started })
  await sleep(gap) // let the single-instance lock go
}

await seedProfile()
await run(startupScenario)
await run(mdScenario)
await run(pdfScenario)
await run(pdfZoomScenario)
await run(sortScenario)
await run(contextMenuScenario)
await run(editScenario)
await run(reloadScenario)
await run(tailScenario)
await run(hexScenario)
await run(codeScenario)
await run(jsoncScenario)
await run(unsavedScenario)
await run(playerScenario)
await run(dolbyScenario)
await run(formatsScenario)
await run(stillsAndSubsScenario)
await run(convertScenario)
await run(movHevcScenario)
await run(movOwnerScenario)
await run(movGuardScenario)
await run(filmKeysScenario)
await run(filmStartScenario)
await run(filmCloseScenario)
await run(filmFlashScenario)
await run(filmAbuseScenario)
// The film scenarios' own folders go now. Folders sort first and the list only
// draws the rows in view, so thirteen more of them pushed the root's files out
// of the DOM and every later scenario that looks for ep2.mp4 timed out.
for (const d of ['movhevc', 'movhevc-walk', 'movowner', 'movwalk', 'movguard', 'filmkeys', 'filmstart', 'filmstart-quiet', 'filmclose', 'filmflash', 'filmabuse', 'filmlate', 'filmbad'])
  rmSync(join(fixtures, d), { recursive: true, force: true })
await run(sevenZipScenario)
await run(documentScenario, 2000)
await run(synthAndRawScenario)
await run(tabsScenario)
await run(tabsCloseLastScenario)
await run(twoWindowsScenario)
await run(lastClosedRestoreScenario)
await run(tabTearScenario)
await run(tabAttachScenario)
await run(settingsLastTabScenario)
await run(escapeKeepsOpenScenario)
await run(landingMarksScenario)
await run(titleBarScenario)
await run(moreMenuScenario)
await run(updateWindowScenario)
await run(updateGuardScenario)
await run(updateQuietScenario)
await run(settingsLookScenario)
await run(themeWallScenario)
await run(themeMigrationScenario)
await run(onboardingThemeScenario)
await run(themeLooksScenario)
await run(settingsSearchScenario)
await run(diagLogScenario)
await run(pinRecentScenario)
await run(openInExplorerScenario)
await run(neverWindowlessScenario)
await run(extractScenario)
await run(extractWindowScenario)
await run(extractCancelScenario)
await run(flatZipScenario)
await run(zipMenusScenario)
await run(zipWritesScenario)
await run(zipRestoreScenario)
await run(zipLockedScenario)
await run(archivePassOnceScenario)
await run(zipFolderScenario)
await run(previewClearsScenario)
await run(previewSlideListScenario)
await run(previewWindowScenario)
await run(pageWallsScenario)
  await run(zipHandoffWindowScenario)
await run(openByPathScenario)
await run(markdownPreviewScenario)
await run(sheetColoursScenario)
await run(ctrlFPreviewScenario)
await run(docArrowsScenario)
await run(previewSlowImageScenario)
await run(imageHugeSwapScenario)
await run(menuOverPreviewScenario)
await run(zipPreviewBackScenario)
await run(zipPreviewClicksScenario)
await run(comicScenario)
await run(folderArgScenario)
await run(gearScenario)
await run(pauseScenario)
await run(playOnOpenScenario)
await run(volumeScenario)
await run(fullscreenBlackScenario)
await run(audioClicksScenario)
await run(searchQueryScenario)
await run(videoMenuScenario)
await run(selectionScenario)
await run(accentOpacityScenario)
await run(styleColoursScenario)
await run(seeThroughScenario)
await run(dragScenario)
await run(dragLabelScenario)
await run(dragOutRowScenario)
await run(dragOutMemberScenario)
await run(dragOutViewerScenario)
await run(dropBackScenario)
await run(dragCopyScenario)
await run(dragDriveScenario)
await run(dragZipRowScenario)
await run(dragZipInsideScenario)
await run(dragZipToZipScenario)
await run(dragHoverTabScenario)
await run(dragReadOnlyScenario)
await run(marqueeScenario)
await run(marqueeQuietScenario)
await run(marqueeEdgeScenario)
await run(sweepLagScenario)
await run(sweepOverlayScenario)
await run(hotkeysScenario)
await run(markTintScenario)
await run(explorerSizeScenario)
await run(zoomListScenario)
await run(zoomFocusScenario)
await run(thumbsEngineScenario)
await run(thumbsListScenario)
await run(gridBasicScenario)
await run(gridKeysScenario)
await run(gridSweepScenario)
await run(gridDragScenario)
await run(gridRenameScenario)
await run(gridMenusScenario)
await run(gridHoldScenario)
await run(gridPhoneScenario)
await run(gridBigScenario)
await run(sidebarPlacesScenario)
await run(folderIconsScenario)
await run(folderIconFileScenario)
await run(sidebarGroundScenario)
await run(rightClickSelectScenario)
await run(columnHeadersScenario)
await run(explorerDiagScenario)
await run(panelsAlignScenario)
await run(explorerSideScenario)
await run(panelDragScenario)
await run(downloadsDateScenario)
await run(noLoadingEverScenario)
await run(coldLaunchCachedScenario)
await run(coldLaunchNoCacheScenario)
await run(newFolder2000Scenario)
await run(slowFolderHintScenario)
await run(tabSwitchInstantScenario)
await run(rememberFoldersScenario)
await run(listScrollbarScenario)
await run(addressFieldScenario)
await run(toolbarIconsScenario)
await run(pressedTogglesScenario)
await run(quietTooltipsScenario)
await run(placedTipsScenario)
await run(sizesKeptScenario)
await run(explorerVerbsScenario)
await run(pasteProgressScenario)
await run(opOutcomeLogScenario)
await run(propertiesWindowScenario)
  await run(diskDrillScenario)
await run(photoInfoKeyScenario)
await run(imageSaveCopyScenario)
await run(batchCopiesScenario)
await run(batchCopiesHeicScenario)
await run(batchCopiesLoadScenario)
await run(searchPopupScenario)
await run(searchNavScenario)
await run(phoneScenario)
await run(phoneHlsScenario)
await run(phoneDocsScenario)
await run(phoneExplorerScenario)
await run(folderOpenScenario)
await run(folderOpenRunningScenario)
await run(winERunningEdgesScenario)
await run(startupLogScenario)
await run(hotkeyRepeatScenario)
await run(standbyScenario)
await run(spareScenario)
await run(iconSchemeScenario)
await run(comicIconScenario)
await run(deleteAgainScenario)
await run(deleteFastScenario)
await run(deleteZipScenario)
await run(pasteTabsScenario)
await run(arrowKeysScenario)
await run(chromeHideScenario)
await run(zoomFloorScenario)
await run(rowPasteScenario)
await run(busyFolderSizesScenario)
await run(cutSameFolderScenario)
await run(deleteLastScenario)
await run(deleteFocusScenario)
await run(selectionInViewScenario)
await run(backShortListScenario)
await run(busyQuickScenario)
await run(busyHoldScenario)
await run(busyPasteScenario)
await run(realClipboardScenario)
await run(busyCancelScenario)
await run(busyFailScenario)
await run(busyBackdropScenario)
await run(busyCutCancelScenario)
await run(busyUndoMoveScenario)
await run(progressCardScenario)
await run(unsupportedScenario)
await run(opensInWindowsScenario)
await run(openGuardsScenario)
await run(binRowScenario)
await run(binListScenario)
await run(binViewScenario)
await run(binRestoreScenario)
await run(binClashScenario)
await run(binDeleteScenario)
await run(binEmptyScenario)
await run(binAsarScenario)
await run(asarFilesScenario)
await run(deleteQuestionScenario)
await run(binUndoScenario)
await run(binUndoAwayScenario)
await run(binBigScenario)
await run(binNarrowScenario)
await run(binBytesScenario)
await run(binLiveScenario)
await run(newFolderTitleScenario)
await run(newFolderSidebarScenario)
await run(caretTracksScenario)

// A filter that matched nothing ran nothing, and "all e2e checks passed" over
// zero scenarios is the most confident lie a suite can tell (2026-08-28).
if (only.length && !results.length) {
  addFailure()
  console.error(`no scenario matched ${only.join(' ')}`)
}

const width = Math.max(...results.map((r) => r.name.length), 8)
for (const r of results)
  console.log(`  ${r.failed ? 'FAIL' : 'ok  '}  ${r.name.padEnd(width)}  ${(r.ms / 1000).toFixed(1)}s`)

console.log("\nStalls (lines of 1 s or more and errors, from each scenario's diagnostics log; a report, not a gate)")
if (!stalls.length) console.log('  none')
else {
  const sw = Math.max(...stalls.map((r) => r.scenario.length), 8) + 2
  const kw = Math.max(...stalls.map((r) => r.kind.length), 4) + 2
  console.log(`  ${'scenario'.padEnd(sw)}${'kind'.padEnd(kw)}${'ms'.padStart(7)}  detail`)
  for (const r of stalls)
    console.log(`  ${r.scenario.padEnd(sw)}${r.kind.padEnd(kw)}${(r.ms === null ? '-' : String(r.ms)).padStart(7)}  ${r.expected ? '(expected) ' : ''}${r.detail}`)
}

console.log(failures ? `\n${failures} failure(s)` : '\nall e2e checks passed')
process.exit(failures ? 1 : 0)
