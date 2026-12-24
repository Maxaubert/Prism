/**
 * What the e2e scenarios share: launch, profile, seeds, `until`, `ok`, parking,
 * reaping, and every helper that more than one scenario file uses. The state
 * they share (`failures`, `EXTRA_ENV`, `EXTRA_ARGS`) lives here and is changed
 * through functions. This file never imports a scenario file or run.mjs.
 */
import { _electron as electron } from 'playwright-core'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createServer } from 'node:net'
import electronPath from 'electron'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { dirname, join } from 'node:path'
import { crc32 as zlibCrc32, deflateSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { FFMPEG } from './fixtures.mjs'
import { assertCoreLink } from '../lib/coreLink.mjs'

export const HERE = dirname(fileURLToPath(import.meta.url))
export const ROOT = join(HERE, '..', '..')
// A worktree with main's copied node_modules would test main's terminal core (see lib/coreLink.mjs).
assertCoreLink(ROOT)
export const MAIN = process.env.PRISM_E2E_MAIN ?? join(ROOT, 'out', 'main', 'index.js')
// Two worktrees can run the suite at once (2026-10-04, #271: a run in one
// reaped the other's app, since both matched the same profile name). A run
// may name its own profile; it must not CONTAIN the default name, or the
// default run's reaper still matches it.
export const PROFILE_NAME = process.env.PRISM_E2E_PROFILE_NAME || 'prism-e2e-profile'
export const PROFILE = join(tmpdir(), PROFILE_NAME)
export const SHOTS = join(ROOT, '.e2e', 'shots')

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
export let failures = 0
/** Count a failure from another module: an imported `let` can be read, not assigned. */
export function addFailure() {
  failures += 1
}

/** An Explorer tab as tabs.json stores it, on `path` under `root`, with
 *  `history` walked to its end. */
export function explorerTab(id, root, path = root, pinned = true, { preview = false, open = [], history = [path] } = {}) {
  return {
    id,
    role: 'explorer',
    ...(pinned ? { pinned: true } : {}),
    root,
    browse: {
      path,
      history: history.map((p) => ({ path: p, selected: null, scrollTop: 0, query: '', sort: { key: 'name', direction: 'asc' } })),
      cursor: history.length - 1,
      surface: 'folder',
      preview
    },
    panes: [],
    open
  }
}

/** Seed a profile's saved tab strip before its launch. */
export function writeTabs(tabs, profile = PROFILE) {
  mkdirSync(profile, { recursive: true })
  writeFileSync(join(profile, 'tabs.json'), JSON.stringify(tabs))
}

export function seedExplorerTab(viewedFile) {
  const directory = join(ROOT, '.e2e', 'fixtures')
  const explorer = explorerTab('fixture-explorer', directory, directory, true, { preview: true, open: [directory] })
  // EVERY TAB IS AN EXPLORER TAB (owner, 2026-10-26), so a launch that means
  // "this file, open in the full viewer on its folder" - which is what almost
  // every scenario is written against - is seeded as a second Explorer tab
  // with the file in front, saved and restored, rather than handed over on the
  // command line.
  const viewer = viewedFile
    ? [
        {
          ...explorerTab('fixture-viewer', dirname(viewedFile), dirname(viewedFile), false),
          file: viewedFile,
          browse: { ...explorerTab('x', dirname(viewedFile)).browse, surface: 'viewer', preview: false }
        }
      ]
    : []
  writeTabs({ active: viewer.length, tabs: [explorer, ...viewer] })
}

/** A path that is a file on disk: those open as a seeded project. */
const isFileOnDisk = (p) => {
  try {
    return !!p && statSync(p).isFile()
  } catch {
    return false
  }
}

async function launchTestApp(options) {
  const app = await electron.launch(options)
  // Nothing a test plays reaches the owner's headset (owner, 2026-11-09).
  if (options?.args?.includes('--e2e') && !(await app.evaluate(({ app: a }) => a.commandLine.hasSwitch('mute-audio')))) {
    await app.close().catch(() => {})
    throw new Error('the e2e app is not muted (--mute-audio): a test would be heard')
  }
  // Teardown must release the private engine before closing the debugging
  // connection. Kill fallback is restricted to this test process tree.
  app.close = async () => {
    const child = app.process()
    // `app.exit` skips will-quit, where the diagnostics log writes its queue
    // (#322): main's last batch is written here, for the Stalls table.
    await app.evaluate(() => globalThis.__e2eDiagFlush?.()).catch(() => {})
    await app.evaluate(async () => { await globalThis.__prismIndexer?.dispose() }).catch(() => {})
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
    if (child.exitCode === null) {
      await Promise.race([
        new Promise((done) => child.once('exit', done)),
        sleep(2000)
      ])
    }
    if (child.exitCode === null && child.pid) {
      try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }) } catch { /* exited meanwhile */ }
    }
    if (child.exitCode !== null) for (const stream of child.stdio) stream?.destroy()
  }
  return app
}
/** Start the app on `profile` with the e2e switch, `args` after it and `env`
 *  over this process's own: every launch in the suite goes through here. */
export function startApp({ profile = PROFILE, args = [], env = {} } = {}) {
  return launchTestApp({ args: [MAIN, `--user-data-dir=${profile}`, '--e2e', ...args], env: { ...process.env, ...env } })
}

export const ok = (cond, name) => {
  if (cond) console.log(`  pass  ${name}`)
  else {
    failures += 1
    console.error(`  FAIL  ${name}`)
  }
}

/** One throwaway profile, seeded past onboarding with the sidebar open. The
 *  seeding is its own launch (peek.mjs's trick): the file a scenario opens is
 *  delivered on first load, so the scenario launch must not reload. */
export async function seedProfile() {
  // Seed before the first renderer loads, so the bundled index never scans
  // the developer's home while this disposable profile is being initialized.
  seedPreferences(PROFILE, { 'prism.newtab.mode': 'folder', 'prism.newtab.folder': join(ROOT, '.e2e', 'fixtures') })
  seedExplorerTab()
  const app = await startApp()
  const win = await app.firstWindow()
  await offscreen(app)
  await win.evaluate((kv) => {
    for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v)
  }, { 'prism.onboarded': '1', 'prism.sidebar': '1' })
  await sleep(300)
  await app.close()
  await sleep(900) // let the single-instance lock go
}

/**
 * Park the window where nobody has to watch the suite run: off the virtual
 * desktop, transparent, out of the taskbar. Electron has no headless mode, and
 * a genuinely hidden window (`win.hide()`) stops answering clicks and
 * screenshots - it keeps compositing at this position, so everything works and
 * nothing appears. Main shows the window on ready-to-show, so this has to run
 * after that, and again once it has settled.
 *
 * EVERY window, not the first (tab tear-off step 1, 2026-10-29): Prism makes
 * more than one window in one process now, and Electron promises no order for
 * `getAllWindows()`, so index 0 may not even be the main one.
 */
const park = ({ BrowserWindow }) => {
  for (const w of BrowserWindow.getAllWindows()) {
    if (w.isDestroyed()) continue
    w.setSkipTaskbar(true)
    w.setOpacity(0)
    w.setPosition(-4000, -4000)
  }
}

/**
 * THE MAIN WINDOW, and one of its methods called (2026-10-29): the session's
 * FIRST window as main itself knows it (`__e2eMainWindow`, --e2e only), never
 * `getAllWindows()[0]`, whose order Electron does not promise once there are
 * two. `mainWin(app, 'setSize', 760, 400)`; `mainWin(app, 'getSize')`. Inside
 * an `app.evaluate` of its own, a scenario writes the same lookup inline:
 * `(globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0])`.
 */
export const mainWin = (app, method, ...args) =>
  app.evaluate(
    ({ BrowserWindow }, [m, a]) => {
      const w = globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0]
      return w ? w[m](...a) : undefined
    },
    [method, args]
  )

export async function offscreen(app) {
  await app.evaluate(park)
  await sleep(500)
  await app.evaluate(park)
}

/** One PowerShell command's output: the reaper and every process count ask
 *  through it. */
export const powershell = (command) =>
  execFileSync('powershell.exe', ['-NoProfile', '-Command', command], { encoding: 'utf8', windowsHide: true })

/** How many `name` processes whose `field` is `-like` the pattern are alive;
 *  -1 when PowerShell cannot say. */
export function processCount(name, like, field = 'CommandLine') {
  try {
    return (
      Number(
        powershell(`(Get-CimInstance Win32_Process -Filter "Name='${name}'" | Where-Object { $_.${field} -like '${like}' } | Measure-Object).Count`).trim()
      ) || 0
    )
  } catch {
    return -1
  }
}

/**
 * Kill anything of ours still running (2026-08-28).
 *
 * MEASURED: the terminal scenario's app outlived its `app.close()` - five
 * electron processes still up - and it holds the single-instance lock, so
 * every scenario after it launched, handed its file over and exited. Fifteen
 * scenarios failed for one leak, and no amount of retrying could have helped.
 * Only OUR processes are touched: the match is on the e2e profile path, which
 * the machine's own Prism never has.
 */
export function reapStrays() {
  try {
    const out = powershell(
      `Get-CimInstance Win32_Process -Filter "Name='electron.exe'" | ` +
        `Where-Object { $_.CommandLine -like '*${PROFILE_NAME}*' } | ` +
        'ForEach-Object { $_.ProcessId }'
    )
    const pids = out.split(/\s+/).filter(Boolean)
    for (const pid of pids) {
      try {
        execFileSync('taskkill', ['/PID', pid, '/T', '/F'], { stdio: 'ignore' })
      } catch {
        /* already gone */
      }
    }
    return pids.length
  } catch {
    return 0
  }
}

/** How many electron processes are alive right now. A failed launch with ZERO
 *  of them is not a lock being held, whatever the error says - which is the
 *  difference between waiting longer and looking somewhere else. */
function electronCount() {
  // OURS, not every electron on the machine: on a dev box the answer was
  // always "some are alive", which told nobody anything (2026-08-28).
  return processCount('electron.exe', `*${PROFILE_NAME}*`)
}

/**
 * Launch Prism on a file, in the seeded profile, and wait until that file is
 * really the one on screen. Prism is single-instance: if the previous
 * scenario's process still holds the lock, this launch hands the path to the
 * OLD window and exits, and for a moment the window is still showing whatever
 * it had. Sleeping and hoping made roughly one run in four type into the wrong
 * file; waiting for the selected row settles it.
 */
export async function launch(file, keepTabs = false) {
  // Prism is single-instance. If the previous scenario's window has not fully
  // let go of the lock, this launch hands its path over and EXITS at once, and
  // every call against it dies with "garbage collected" or "has been closed".
  // Waiting longer between scenarios only moves the odds; retrying until the
  // lock is genuinely free is what settles it.
  //
  // Five tries over twenty seconds was not always enough: the scenarios that
  // convert video leave ffmpeg finishing, and the app after them can hold the
  // lock for longer than that. Eight tries with a longer backoff costs nothing
  // when the lock is free, which is almost always.
  let last
  for (let attempt = 0; attempt < 14; attempt++) {
    try {
      return await launchOnce(file, keepTabs)
    } catch (err) {
      // Say so. A silent retry loop and a genuine hang look identical from
      // the outside, and this one has cost several runs.
      // A failed launch means the previous app is STILL holding the lock -
      // it hangs in teardown often enough that the reap after the scenario
      // can miss it by a second. Kill it here, where we know it is in the
      // way, rather than waiting out a backoff it will never satisfy.
      const killed = reapStrays()
      if (attempt > 0 || killed)
        console.log(
          `  (launch ${attempt + 1} failed; ${killed} stray process(es) killed, ${electronCount()} left)`
        )
      // Every shape the handoff-exit takes on the way out. It has also been
      // seen as an ECONNRESET on the debugging socket and as a plain launch
      // timeout: the process this launch talked to had already decided to
      // quit. They are all the same lock, so they all retry.
      if (
        !/garbage collected|Target page, context or browser has been closed|Target closed|ECONNRESET|WebSocket error|Timeout .* exceeded.*(launch|firstWindow)|browserType.launch/i.test(
          String(err)
        )
      )
        throw err
      last = err
      await sleep(Math.min(8000, 2000 + attempt * 1200))
    }
  }
  throw last
}

/** Extra environment for the NEXT launches; a scenario sets it and clears it,
 *  or hands it to `launchWith` for one launch. */
export let EXTRA_ENV = {}
/** Set EXTRA_ENV from another module (an imported `let` cannot be assigned). */
export function setExtraEnv(env) {
  EXTRA_ENV = env
}
/** The walk, not the search index: a launch whose index root is empty. */
export const NO_INDEX = { PRISM_E2E_INDEX_ROOT: join(tmpdir(), 'prism-e2e-no-index') }
/** Extra command-line switches for the NEXT launches, the same way (#168:
 *  `--preview-update` is a switch, and it has to be there at launch). */
export let EXTRA_ARGS = []
/** Set EXTRA_ARGS from another module, the same way. */
export function setExtraArgs(args) {
  EXTRA_ARGS = args
}

/** `launch` with `env` added for this one launch, cleared again even when it
 *  throws. */
export async function launchWith(env, file, keepTabs = false) {
  EXTRA_ENV = env
  try {
    return await launch(file, keepTabs)
  } finally {
    EXTRA_ENV = {}
  }
}

async function launchOnce(file, keepTabs = false) {
  // Every scenario but the tab one expects a single-root world. The profile is
  // shared across scenarios (it is wiped once, at the start), so last
  // scenario's strip would restore into this one and change what the tree
  // counts. Forgetting it is the isolation; the tab scenario opts out, because
  // surviving a restart is the thing it is checking.
  const seeded = !keepTabs && isFileOnDisk(file)
  if (!keepTabs) seedExplorerTab(seeded ? file : undefined)
  const app = await startApp({ args: [...EXTRA_ARGS, ...(seeded ? [] : [file])], env: EXTRA_ENV })
  const win = await app.firstWindow()
  await win.waitForLoadState('domcontentloaded')
  await offscreen(app)
  // A seeded file is up when the folder list has given way to its viewer; a
  // folder handed over on the command line, when its list is up.
  await win
    .waitForFunction(
      (viewer) => !!document.querySelector('[data-testid="folder-browser"]') !== viewer,
      seeded,
      { timeout: 15000 }
    )
    .catch(() => {})
  await sleep(400)
  return { app, win }
}

/** The folder list of the tab in front, when it is up. */
export const FOLDER_LIST = '[data-testid="folder-browser"]'
/** A row of that list by file name (the path ends in it). */
export const listRow = (win, name) =>
  win.locator(`[data-testid="browse-list"] [data-browse-path$="\\\\${name}" i]`).first()

/** From a viewer back to the folder list (a no-op when the list is up). */
export async function toList(win, timeout = 15000) {
  if (!(await win.locator(FOLDER_LIST).count())) await win.locator('.browse-viewer-toolbar [aria-label="Back"]').click()
  await win.waitForSelector(FOLDER_LIST, { timeout })
}

/** The name of the file the full viewer shows (its toolbar's last crumb), '' when none. */
export async function viewing(win) {
  return (await win.locator('.browse-viewer-toolbar .browse-file-crumb').first().textContent({ timeout: 1500 }).catch(() => '')) ?? ''
}

/**
 * Show `name` in the full viewer, the way a person does now that there is no
 * file tree (owner, 2026-10-26): from the viewer step back to the folder list,
 * then double-click the row. Resolves when the viewer toolbar names the file.
 */
export async function viewFile(win, name, timeout = 15000) {
  if (!(await win.locator(FOLDER_LIST).count())) {
    await win.locator('.browse-viewer-toolbar [aria-label="Back"]').click()
    await win.waitForSelector(FOLDER_LIST, { timeout })
  }
  await listRow(win, name).dblclick()
  await win.waitForFunction(
    (n) =>
      !document.querySelector('[data-testid="folder-browser"]') &&
      (document.querySelector('.browse-viewer-toolbar .browse-file-crumb')?.textContent ?? '').includes(n),
    name,
    { timeout }
  )
}

/* ----- the extraction window (#166) ----- */

export const XWIN = '[data-extract-window]'

/**
 * Watch the extraction window from INSIDE the page, armed before the verb is
 * pressed.
 *
 * A small fixture extracts in a few milliseconds, so the window is up for its
 * minimum showing (700ms) and no longer: a test that waits for it and THEN
 * presses Escape is racing the window's own exit, and passes or fails on the
 * machine's mood. So the probe does its poking at the instant of the mount:
 * an Escape aimed at the box and one at the body, and a press on the scrim
 * outside the box, through the same listeners a real key and a real mouse
 * reach. Then it notes whether the window was still up two frames later, every
 * phase it went through, and when it left. The big-archive scenario does the
 * same with REAL input, where there is time for it.
 */
export async function armExtractProbe(win) {
  await win.evaluate((sel) => {
    window.__xw?.obs?.disconnect()
    const x = (window.__xw = { phases: [], error: null })
    const look = () => {
      const el = document.querySelector(sel)
      if (el) {
        const phase = el.getAttribute('data-phase')
        if (x.phases[x.phases.length - 1] !== phase) x.phases.push(phase)
        if (phase === 'failed') x.error = el.querySelector('[data-job-error]')?.textContent ?? ''
      }
      if (el && !x.mounted) {
        x.mounted = performance.now()
        // The open sheet (#336) draws no title and no caption: the archive
        // and where it goes are in the accessible label, the archive alone
        // on the tooltip.
        x.title = el.getAttribute('aria-label') ?? ''
        x.tip = el.getAttribute('title') ?? ''
        x.headings = el.querySelectorAll('h1, h2, h3, [data-extract-dest]').length
        x.drawnName = el.innerText.includes(el.getAttribute('title') || '\u0000')
        x.inert = document.getElementById('root')?.hasAttribute('inert') ?? false
        for (const target of [el, document.body])
          target.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
          )
        const scrim = el.parentElement
        for (const type of ['mousedown', 'mouseup', 'click'])
          scrim.dispatchEvent(
            new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 6, clientY: 6 })
          )
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            x.survived = !!document.querySelector(sel)
          })
        )
      }
      if (!el && x.mounted && !x.gone) x.gone = performance.now()
    }
    x.obs = new MutationObserver(look)
    x.obs.observe(document.body, { childList: true, subtree: true, attributes: true })
    look()
  }, XWIN)
}

/** Wait for the probed window to have come AND gone, and say what it saw. */
async function extractProbe(win, timeout = 60000) {
  await win.waitForFunction(() => !!window.__xw?.gone, null, { timeout })
  return win.evaluate(() => {
    const { obs, ...rest } = window.__xw
    obs.disconnect()
    return { ...rest, shownFor: rest.gone - rest.mounted }
  })
}

/**
 * One route, start to finish: the window appears, cannot be dismissed, names
 * the archive, and closes BY ITSELF with no error. What landed on disk is the
 * caller's to check, since every route lands somewhere different.
 */
export async function throughTheWindow(win, label, archiveName, trigger) {
  await armExtractProbe(win)
  await trigger()
  let r
  try {
    r = await extractProbe(win)
  } catch {
    const seen = await win.evaluate(() => JSON.stringify({ ...window.__xw, obs: undefined }))
    ok(false, `${label}: the extraction window appears and then leaves (${seen})`)
    return null
  }
  ok(!!r.mounted, `${label}: the extraction window appears`)
  ok(
    r.title.startsWith(`Extracting ${archiveName} to `) && r.title.length > `Extracting ${archiveName} to `.length,
    `${label}: its label names the archive and where it is going (${JSON.stringify(r.title)})`
  )
  ok(r.tip === archiveName, `${label}: and its tooltip the archive (${JSON.stringify(r.tip)})`)
  ok(
    r.headings === 0 && r.drawnName === true,
    `${label}: its title is the shared card's "Extracting <archive>" and no heading (#501, which supersedes #336's unnamed sheet)`
  )
  ok(r.inert === true, `${label}: the app behind it is inert`)
  ok(r.survived === true, `${label}: Escape and a press outside leave it up`)
  // 700ms is the window's own minimum showing. Dismissed by the probe it
  // would have gone inside a frame, so this is the same assertion again from
  // the other side, read off the design constant and not off a sleep.
  ok(r.shownFor >= 650, `${label}: it stayed until the work let it go (${Math.round(r.shownFor)}ms)`)
  ok(
    !r.phases.includes('failed') && !r.phases.includes('cancelling'),
    `${label}: and closed by itself, with no error (${r.phases.join(' > ')}${r.error ? ': ' + r.error : ''})`
  )
  ok((await win.locator('[role="dialog"]').count()) === 0, `${label}: finishing raises no second dialog`)
  return r
}

/**
 * INTO AN ARCHIVE THE WAY A PERSON GOES NOW (#300): the pinned Explorer,
 * the address, and the strip naming it once its listing is in. The old
 * panel (ArchiveView) is the phone's alone.
 */
export async function inZip(win, zipPath) {
  await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
  await win.waitForSelector('[data-testid="browse-list"]', { timeout: 10000 })
  await win.locator('[data-testid="browse-edit-path"]').click()
  await win.locator('.browse-path-form input').fill(zipPath)
  await win.keyboard.press('Enter')
  const name = zipPath.split(/[\\/]/).pop()
  await until(
    async () => ((await win.locator('[data-archive-strip]').textContent().catch(() => '')) ?? '').includes(name),
    15000
  )
  await sleep(200)
}

/** Poll until `fn()` is truthy. A condition, never a sleep-then-look. */
export async function until(fn, timeout = 15000, every = 150) {
  const end = Date.now() + timeout
  for (;;) {
    const v = await fn()
    if (v) return v
    if (Date.now() > end) return v
    await sleep(every)
  }
}

/** Every path under `dir`, relative, sorted: what "the disk is as it was"
 *  is compared on. */
export function treeOf(dir, rel = '') {
  const out = []
  for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
    const p = rel ? `${rel}/${e.name}` : e.name
    out.push(p)
    if (e.isDirectory()) out.push(...treeOf(dir, p))
  }
  return out.sort()
}

/**
 * A real second launch, the way an Explorer double-click arrives: Prism is
 * single-instance, so this process hands its path to the running window and
 * exits. Nothing test-only is involved, which is the point - this IS the route
 * a new tab is supposed to come in through.
 */
export async function handoff(file) {
  const child = spawn(electronPath, [MAIN, `--user-data-dir=${PROFILE}`, '--e2e', file], {
    stdio: 'ignore'
  })
  await new Promise((done) => {
    child.on('exit', done)
    setTimeout(done, 6000) // it should quit on its own; never hang the suite
  })
  await sleep(600)
}
/** Main's own list of its windows: id, page id, first, dirty, restored, tab ids. */
export const e2eWindows = (app) => app.evaluate(() => globalThis.__e2eWindows())
/** The session file as it is on disk now, or null. */
export function sessionFile() {
  try {
    return JSON.parse(readFileSync(join(PROFILE, 'tabs.json'), 'utf8'))
  } catch {
    return null
  }
}

/**
 * SETTINGS SINCE THE GROUPED CARDS (#292): pages by `data-settings-tab`, rows by
 * `data-pref`. Which page holds a row is Prism's (`settings/appOptions.ts` and
 * the core's lists); these are the rows the scenarios reach.
 */
const SETTINGS_PAGE_OF = {
  'style-theme': 'appearance', 'see-through': 'appearance', 'theme-edits': 'appearance', 'c-bg': 'appearance', 'c-accent': 'appearance', 'c-font': 'appearance',
  'tree-size': 'appearance', 'title-bar': 'appearance', 'tab-width': 'appearance', 'c-edges': 'appearance', 'c-corners': 'appearance',
  'explorer-side': 'explorer', 'preview-opens': 'explorer', 'explorer-size': 'explorer', 'drive-style': 'explorer', 'newtab-mode': 'explorer',
  'open-external': 'explorer', 'remember-tabs': 'explorer', 'remember-folders': 'explorer', 'explorer-verb': 'explorer', 'default-apps': 'explorer',
  'transport-bg': 'media', 'app-version': 'about',
  'diag-verbose': 'diagnostics', 'diag-folder': 'diagnostics', 'diag-mark': 'diagnostics'
}

/** Open Settings if it is not up, and go to one of its pages. */
export async function settingsPage(win, page) {
  if ((await win.locator('[data-settings-page]').count()) === 0) await win.click('[aria-label="Settings"]')
  const tab = win.locator(`[data-settings-tab="${page}"]`)
  await tab.waitFor({ timeout: 10000 })
  await tab.click()
}

/** Open Settings at the page that holds a row, and wait for the row (Media's
 *  rows on its Progress bar half are switched to). Returns its locator. */
export async function gotoPref(win, id) {
  const page = SETTINGS_PAGE_OF[id]
  if (!page) throw new Error(`gotoPref: no page known for ${id}`)
  await settingsPage(win, page)
  if (id === 'transport-bg') await win.locator('[data-seg="progress"]').click()
  const row = win.locator(`[data-pref="${id}"]`).first()
  await row.waitFor({ timeout: 10000 })
  return row
}

/** Pick a segment of a settings row the way a user would: the cog, the row's
 *  page, the segment by name; then the cog again puts Settings away (clicking
 *  it while Settings is in front closes the tab). */
export async function pickStyleSegment(win, rowId, name) {
  const row = await gotoPref(win, rowId)
  const seg = row.getByRole('button', { name, exact: true })
  await seg.scrollIntoViewIfNeeded()
  await seg.click()
  await win.click('[aria-label="Settings"]')
  await sleep(400)
}

/** Show title bar, a switch since #292 over the same store (`shown` / `hidden`). */
export async function setTitleBar(win, mode) {
  const row = await gotoPref(win, 'title-bar')
  const sw = row.locator('[role="switch"]')
  await sw.scrollIntoViewIfNeeded()
  if ((await sw.getAttribute('aria-checked')) !== String(mode === 'shown')) await sw.click()
  await win.click('[aria-label="Settings"]')
  await sleep(400)
}

/** A CSS colour as the page resolves it, for comparing with a computed one. */
export const cssColour = (win, value) =>
  win.evaluate((v) => {
    const probe = document.createElement('i')
    probe.style.color = v
    document.body.append(probe)
    const c = getComputedStyle(probe).color
    probe.remove()
    return c
  }, value)

export const DRIVE_STYLE_NAMES = { tiles: 'Tiles', ring: 'Ring', gauge: 'Gauge' }

/* ---------- DRAG OUT OF PRISM (#103) ----------
 * An OS drag is a modal loop in main that only a real release ends, so the
 * e2e NEVER starts one: under --e2e main records what it would have handed
 * `startDrag` (e2eDragOut.ts), and these read that record. The pointer
 * leaves the window through Playwright's own mouse (a negative clientX), the
 * same moves Chromium sends while the button is held past the edge.
 */
export const dragFake = {
  calls: (app) => app.evaluate(() => globalThis.__e2eDragOut?.calls() ?? null),
  clear: (app) => app.evaluate(() => globalThis.__e2eDragOut?.clear()),
  end: (app) => app.evaluate(() => globalThis.__e2eDragOut?.end()),
  start: (app, paths, cargo) => app.evaluate((_e, [p, c]) => globalThis.__e2eDragOut?.start(p, c) ?? null, [paths, cargo]),
  prepared: (app) => app.evaluate(() => globalThis.__e2eDragOut?.prepared() ?? []),
  inFlight: (app) => app.evaluate(() => globalThis.__e2eDragOut?.inFlight() ?? null)
}

/** The word under the carried row now ('' when it says nothing: no-drop). */
export const dragWord = (win) =>
  win.evaluate(() => {
    const e = document.querySelector('[data-file-drag-badge] [data-drag-effect]')
    return e && !e.hidden ? (e.textContent ?? '') : ''
  })

/** The centre of a locator's row (or a point as given). */
export async function pointOf(target) {
  if (typeof target?.boundingBox !== 'function') return target
  const b = await target.boundingBox()
  return b ? { x: b.x + Math.min(40, b.width / 2), y: b.y + b.height / 2 } : null
}

/**
 * Press on `from`, hold `keys` (Control, Shift) once the press is down, and
 * travel to `to`; answer the word there. `release`: 'drop' lets go,
 * 'escape' cancels, 'hold' keeps the button (and the keys) down.
 */
export async function carryOver(win, from, to, { keys = [], release = 'drop', settle = 300 } = {}) {
  const a = await pointOf(from)
  const b = await pointOf(to)
  if (!a || !b) return null
  await win.mouse.move(a.x, a.y)
  await win.mouse.down()
  for (const k of keys) await win.keyboard.down(k)
  await win.mouse.move(a.x + 12, a.y + 8, { steps: 3 })
  await win.mouse.move(b.x, b.y, { steps: 12 })
  await sleep(settle)
  const word = await dragWord(win)
  if (release === 'drop') await win.mouse.up()
  else if (release === 'escape') {
    await win.keyboard.press('Escape')
    await win.mouse.up()
  }
  if (release !== 'hold') for (const k of keys) await win.keyboard.up(k)
  await sleep(200)
  return word
}

/** The marked rows of the list (#101), by name. */
export const markedNames = (win) =>
  win.evaluate(() =>
    [...document.querySelectorAll('[data-testid="browse-list"] [data-browse-path][aria-selected="true"]')].map(
      (r) => /[^\\]*$/.exec(r.getAttribute('data-browse-path') ?? '')?.[0] ?? ''
    )
  )

/** The empty space at the bottom of the list (the folder on screen). */
export async function listSpace(win) {
  const box = await win.locator('[data-testid="browse-list"]').boundingBox()
  return { x: box.x + box.width / 2, y: box.y + box.height - 24 }
}

/**
 * Switch the phone server on from the renderer, the way the dialog does, and
 * pair one phone over HTTP the way the phone does (2026-09-06, #105: shared
 * by the pairing scenario and the HLS one). The active tab's title attribute
 * IS its root (TabStrip's role="tab"). Returns the server's state as
 * reported, the pairing response status, and what the phone was handed.
 */
export async function pairPhone(win, start) {
  // Where the phone starts (2026-10-14): `start` when the scenario names it,
  // else the selected tab's folder. A hovered tab's title sits in
  // data-tip-title (the core's <Tooltips />).
  const state = await win.evaluate(
    (at) =>
      window.prism.phoneSetOn(
        true,
        at ??
          ((t) => t?.getAttribute('title') ?? t?.dataset.tipTitle)(document.querySelector('[data-tab-role]:not([data-pinned]) [role="tab"][aria-selected="true"]')) ??
          null
      ),
    start ?? null
  )
  const base = `http://127.0.0.1:${state.port}`
  const r = await fetch(`${base}/pair`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code: state.code?.code ?? '', name: 'e2e phone' })
  })
  const { here } = r.status === 200 ? await r.json() : { here: '' }
  // The token is the answer's HttpOnly cookie (2026-11-20), never its body.
  const token = /^prism_phone=([0-9a-f]+);/.exec(r.headers.get('set-cookie') ?? '')?.[1] ?? ''
  // What the page does first: list where it starts, which is what lets it
  // read the files there (the Explorer's own rule, phoneAccess.ts).
  if (token && here) await fetch(`${base}/api/dir?path=${encodeURIComponent(here)}`, { headers: phoneAuth(token) })
  // The phone's key on the PC (the dialog's Forget takes it): the newest phone.
  const id = token ? (await win.evaluate(() => window.prism.phoneGet(null))).phones.at(-1)?.id ?? '' : ''
  return { base, token, id, root: here ?? '', state, status: r.status }
}

/** What a phone's browser sends once it holds the cookie. */
export function phoneAuth(token) {
  return { cookie: `prism_phone=${token}` }
}

/** Set (or, with null, remove) one localStorage key in the page and tell its
 *  listeners, as another window's write would. Returns what it was. */
export function setPref(win, key, value) {
  return win.evaluate(
    ([k, v]) => {
      const before = localStorage.getItem(k)
      if (v === null) localStorage.removeItem(k)
      else localStorage.setItem(k, v)
      window.dispatchEvent(new StorageEvent('storage', { key: k, storageArea: localStorage }))
      return before
    },
    [key, value]
  )
}

/** A style, switched the way ANOTHER WINDOW's change arrives: the keys are
 *  written and the store's own `storage` listener repaints from them. It
 *  leaves the terminal theme and the accent schemes alone (`apply(false)`),
 *  which a click on a Settings card does not, and the profile is shared with
 *  every scenario after this one. Returns what to hand back to restore. */
export async function switchStyle(win, style) {
  // ONE THEME, NO MODE (#298): each theme is dark or light by itself, and
  // `prism.mode` is only the boot screen's mirror of what is painted.
  return setPref(win, 'prism.style', style)
}

/** A scenario's theme switches, the first original remembered: `restore`
 *  puts it back (a null original is removed again), and does nothing when the
 *  theme was never switched. */
export function styleKeeper() {
  let before
  return {
    async set(win, style) {
      const was = await switchStyle(win, style)
      if (before === undefined) before = was
      return was
    },
    async restore(win) {
      if (before !== undefined) await switchStyle(win, before).catch(() => {})
    }
  }
}

/** Runs in the page, as early as there is one. */
function installLoadingProbe() {
  if (window.__nl) return
  const bad = /Loading folder|Loading…|Opening Prism/
  const nl = { seen: [], firstRowAt: 0, firstRows: [], emptied: false, marks: [], rowAt: {} }
  window.__nl = nl
  const rows = () => [...document.querySelectorAll('[data-testid="browse-list"] .browse-row[data-browse-path]')]
  const look = (node) => {
    const el = node.nodeType === 1 ? node : node.parentElement
    if (!el || el.closest('style,script,head')) return
    const text = node.nodeType === 3 ? node.data : el.innerText ?? el.textContent
    if (text && bad.test(text)) nl.seen.push(text.trim().slice(0, 80))
  }
  look(document.body)
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'characterData') look(r.target)
      for (const n of r.addedNodes) look(n)
    }
    const now = rows()
    const t = performance.now()
    for (const row of now) {
      const key = row.dataset.browsePath.toLowerCase()
      if (!(key in nl.rowAt)) nl.rowAt[key] = t
    }
    if (now.length && !nl.firstRowAt) {
      nl.firstRowAt = performance.now()
      nl.firstRows = now.map((row) => row.dataset.browsePath)
    } else if (nl.firstRowAt && !now.length && !nl.paused) nl.emptied = true
    for (const m of nl.marks) if (!m.at && m.test(now)) m.at = performance.now()
  }).observe(document.documentElement, { subtree: true, childList: true, characterData: true })
}

/** One launch on `profile` with the probe in, tabs seeded when given. */
export async function launchProbed({ tabs, env = {}, profile = PROFILE } = {}) {
  if (tabs) writeTabs(tabs, profile)
  let last
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      const app = await startApp({ profile, env: { PRISM_E2E_EARLY_PROBE: join(ROOT, 'tools', 'e2e', 'earlyProbe.js'), ...env } })
      const win = await app.firstWindow()
      await win.waitForLoadState('domcontentloaded')
      await win.evaluate(installLoadingProbe)
      await offscreen(app)
      return { app, win }
    } catch (err) {
      last = err
      reapStrays()
      await sleep(2000 + attempt * 1000)
    }
  }
  throw last
}

/** The folder the Explorer list is showing, by its accessible name. */
export const shownDir = (win) =>
  win.evaluate(() =>
    (document.querySelector('[data-testid="browse-list"]')?.getAttribute('aria-label') ?? '').replace(/^Files in /, '')
  )

/** Go to a folder by typing it in the address field, as a user would. */
export async function typePath(win, path) {
  await win.locator('[data-testid="browse-list"]').focus()
  await win.keyboard.press('Control+l')
  const field = win.locator('.folder-browser input[aria-label="Folder path"]')
  await field.waitFor({ timeout: 5000 })
  await field.fill(path)
  await field.press('Enter')
}

export const sameDir = (a, b) => a.toLowerCase().replace(/[\\/]+$/, '') === b.toLowerCase().replace(/[\\/]+$/, '')
export async function landed(win, path, timeout = 8000) {
  return until(async () => sameDir(await shownDir(win), path), timeout, 50)
}

/**
 * THE THEME WALL (#298; owner, 2026-10-06, the approved mockup: "perfect, go
 * ahead and build"). Settings > Appearance opens on the Themes card: its
 * header row ("Themes", "Choose your look."), then the wall collapsed to the
 * row of the current theme, card style B (the chosen card's ring in the
 * accent line and a check in its band, the blurb as tooltip, no
 * "Suggested"). Show all opens with the height only growing, every card in
 * the approved order, the chevron turned, and nothing left running or inline
 * when it ends; Show fewer shuts the same way; a second press mid-way
 * reverses from where the wall IS; reduced motion is the end state at once.
 * The keys: one tab stop; an arrow previews (paints, stores nothing); Enter
 * keeps; past the row opens the wall; Home, End; Escape goes back with the
 * draft intact; focus is the fill, never a ring (#272).
 */
export const THEME_ORDER = ['aurora', 'new-void', 'carbon', 'crimson', 'jade', 'volt', 'midnight-hc', 'glacier', 'lagoon', 'frost', 'paper', 'sand', 'sage', 'blush', 'chalk', 'daylight-hc', 'orchid', 'pearl']

/** Write window preferences into a profile before its first launch. */
export function seedPreferences(profile, kv) {
  const preferences = join(profile, 'window-preferences')
  mkdirSync(preferences, { recursive: true })
  for (const [key, value] of Object.entries(kv))
    writeFileSync(join(preferences, createHash('sha256').update(key).digest('hex') + '.json'), JSON.stringify({ key, value }))
}

/** The coats under a box (#294): at points along its middle row (and one
 *  lower down for a tall box) where nothing carrying text is on top, every box
 *  from the top of the stack to the root, background alphas composited. The
 *  worst point is returned, with the coats that made it. Shared by
 *  `seeThrough` and `explorerSide` (#304). */
export const coatsUnder = (win, sel, at) =>
  win.evaluate(([q, y0]) => {
    const el = document.querySelector(q)
    if (!el) return null
    const alphaOf = (c) => {
      if (!c || c === 'transparent') return 0
      const v = (c.match(/[\d.]+/g) ?? []).map(Number)
      return v.length > 3 ? v[3] : 1
    }
    const r = el.getBoundingClientRect()
    const rows = y0 !== null ? [r.top + y0] : r.height > 120 ? [r.top + 16, r.top + r.height * 0.5, r.bottom - 24] : [r.top + r.height / 2]
    let worst = null
    for (const y of rows)
      for (let x = r.left + 6; x < r.right - 6; x += 9) {
        const stack = document.elementsFromPoint(x, y)
        if (!stack.length || !(stack[0] === el || el.contains(stack[0]))) continue
        const top = stack[0]
        if (top !== el && [...top.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue
        // The file itself (a picture, a PDF page, a line of code) and a
        // control (the address field, the transport) are not grounds. A
        // film's box is measured: its letterbox is the pane's ground. A
        // CARD (the archive's member list) is a flat panel, like a menu.
        if (top.closest('img, canvas, svg, button, input, .browse-field, [data-page], [data-scrub], [data-transport-row], .p-sheet, .cm-line, .cm-gutterElement, [class~="bg-[var(--p-side-flat)]"]')) continue
        let clear = 1
        const coats = []
        for (const b of stack) {
          const a = alphaOf(getComputedStyle(b).backgroundColor)
          if (a > 0.01) {
            clear *= 1 - a
            const cls = typeof b.className === 'string' ? b.className.trim().split(/\s+/).filter((c) => !c.includes('[')).slice(0, 3).join('.') : ''
            coats.push(`${b.tagName.toLowerCase()}${cls ? '.' + cls : ''}@${a.toFixed(2)}`)
          }
        }
        const total = 1 - clear
        if (!worst || total > worst.total) worst = { total, x: Math.round(x), y: Math.round(y), coats }
      }
    return worst
  }, [sel, at ?? null])

/** The alpha of the window's see-through ground, --p-bg. */
export const groundAlphaOf = (win) =>
  win.evaluate(() => {
    const probe = document.createElement('span')
    probe.style.backgroundColor = 'var(--p-bg)'
    document.body.appendChild(probe)
    const c = getComputedStyle(probe).backgroundColor
    probe.remove()
    const v = (c.match(/[\d.]+/g) ?? []).map(Number)
    return v.length > 3 ? v[3] : 1
  })

/* ---------- ZIPS ARE FOLDERS (#300) ---------- */

/** A tiny real PNG, for a member that is a picture. */
export const ZIP_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNg+M9QDwADgQF/e5IkGQAAAABJRU5ErkJggg==',
  'base64'
)

/**
 * The zip the #300 scenarios walk: a "download as zip" (one top folder), a
 * folder three deep with a needle in it, a picture, text, a markdown file and
 * a zip inside the zip. Built fresh per scenario, under its own folder.
 */
export async function zipWorld(fixtures, name) {
  const AdmZip = (await import('adm-zip')).default
  const dir = join(fixtures, name)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const inner = new AdmZip()
  inner.addFile('docs/inside-inner.txt', Buffer.from('from the inner zip\n'))
  const zip = new AdmZip()
  zip.addFile('Wind/README.md', Buffer.from('# Wind\n\nThe readme inside the zip.\n'))
  zip.addFile('Wind/package.json', Buffer.from('{ "name": "wind" }\n'))
  zip.addFile('Wind/src/main/caret.ts', Buffer.from('// The caret follows typing\nexport const SETTLE_MS = 150\n'))
  zip.addFile('Wind/src/main/index.ts', Buffer.from('export {}\n' + 'x'.repeat(3000)))
  zip.addFile('Wind/assets/pic.png', ZIP_PNG)
  zip.addFile('Wind/docs/deep/deeper/needle-in-zip.txt', Buffer.from('found me\n'))
  zip.addFile('Wind/nested.zip', inner.toBuffer())
  const zipPath = join(dir, 'Wind-0.2.2.zip')
  zip.writeZip(zipPath)
  writeFileSync(join(dir, 'notes.txt'), 'beside the zip\n')
  return { dir, zipPath }
}

/** The pinned Explorer, walked to `dir`. */
export async function explorerAt(win, dir) {
  await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
  await win.waitForSelector('[data-testid="browse-list"]', { timeout: 10000 })
  await win.locator('[data-testid="browse-edit-path"]').click()
  await win.locator('.browse-path-form input').fill(dir)
  await win.keyboard.press('Enter')
  await until(async () => (await win.locator(`[data-testid="browse-list"] [data-browse-path$="notes.txt"]`).count()) === 1, 10000)
}

/** A row by the end of its path. A backslash in a CSS string is an escape,
 *  so it is doubled. */
export const zipRow = (win, suffix) =>
  win.locator(`[data-testid="browse-list"] [data-browse-path$="${suffix.replace(/\\/g, '\\\\')}"]`)
export const zipRows = (win) =>
  win.evaluate(() => [...document.querySelectorAll('[data-testid="browse-list"] .browse-row[data-browse-path]')].map((r) => r.getAttribute('data-browse-path')))

/** A grey PNG of `w` by `h`, built by hand: rows of zeros deflate to almost
 *  nothing, so a 42 MP picture is a few tens of KB on disk. */
export function greyPng(w, h) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(zlibCrc32(body) >>> 0)
    return Buffer.concat([len, body, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 0 // greyscale
  const rows = Buffer.alloc((w + 1) * h, 0) // filter byte 0, black pixels
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ])
}
/** The address the Explorer shows. */
export const zipWhere = async (win) => (await win.locator('.browse-path').getAttribute('data-path')) ?? ''
export async function zipGo(win, path, until_) {
  await win.locator('[data-testid="browse-edit-path"]').click()
  await win.locator('.browse-path-form input').fill(path)
  await win.keyboard.press('Enter')
  return until(until_ ?? (async () => (await zipWhere(win)).toLowerCase() === path.toLowerCase()), 10000)
}

/** The helper's stand-in: its pipe for request `id`, and every line Prism
 *  writes down it ("<id> started", then "<id>" once the folder shows). */
export function winEHelper(id) {
  const lines = []
  let text = ''
  /** When Prism let go of the pipe (ms since the epoch), the helper's cue
   *  to fall back to File Explorer unless the ready line came first. */
  const pipe = { closedAt: 0 }
  const server = createServer((socket) => {
    socket.on('data', (chunk) => {
      text += chunk.toString('utf8')
      let at
      while ((at = text.indexOf('\n')) >= 0) {
        lines.push(text.slice(0, at))
        text = text.slice(at + 1)
      }
    })
    socket.on('close', () => (pipe.closedAt = Date.now()))
    socket.on('error', () => {})
  })
  return new Promise((resolve) => server.listen(`\\\\.\\pipe\\PrismWinE.${id}`, () => resolve({ lines, server, pipe })))
}

/** A second launch carrying a Win+E request, the way the helper starts
 *  Prism (`--win-e=<id>`, and `--browse=<folder>` from the folder verb): it
 *  hands the request to the running Prism and exits. */
export async function winELaunch(id, browse) {
  const child = spawn(
    electronPath,
    [MAIN, `--user-data-dir=${PROFILE}`, '--e2e', `--win-e=${id}`, ...(browse ? [`--browse=${browse}`] : [])],
    { stdio: 'ignore' }
  )
  await new Promise((done) => {
    child.on('exit', done)
    setTimeout(done, 6000) // it should quit on its own; never hang the suite
  })
}

/* ----- the diagnostics log (#322) ----- */

/** The diagnostics log of the shared profile, one object per line (a line
 *  that is not JSON comes back as `{ bad }`, so a scenario can say so). */
export const DIAG_DIR = join(PROFILE, 'logs')
export function readDiag() {
  try {
    return readFileSync(join(DIAG_DIR, 'diag.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        try {
          return JSON.parse(l)
        } catch {
          return { bad: l }
        }
      })
  } catch {
    return []
  }
}
/** Lines land in batches (the page's every 250 ms, the writer's every 250
 *  ms), so every look waits for its line. */
export const diagHas = (fn, ms = 10000) => until(() => readDiag().find(fn) ?? false, ms, 100)

/** Is there an ffmpeg to make the media fixtures with? */
export const HAS_FFMPEG = (() => {
  try {
    execFileSync(FFMPEG, ['-version'], { stdio: 'ignore', windowsHide: true })
    return true
  } catch {
    return false
  }
})()

/** A PNG of `w` by `h` RGBA pixels, `px(x, y)` giving [r, g, b, a]. */
function rgbaPng(w, h, px) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(zlibCrc32(body) >>> 0)
    return Buffer.concat([len, body, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8
  ihdr[9] = 6 // RGBA
  const rows = Buffer.alloc((w * 4 + 1) * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) Buffer.from(px(x, y)).copy(rows, y * (w * 4 + 1) + 1 + x * 4)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0))
  ])
}

/** A transparent PNG: clear (black under the alpha, as most are) with an
 *  opaque red square in the middle. */
export const clearPng = () => rgbaPng(64, 64, (x, y) => (x >= 16 && x < 48 && y >= 16 && y < 48 ? [220, 30, 30, 255] : [0, 0, 0, 0]))

/**
 * A REAL QUIT, for the log's last line: the harness's `app.close()` is
 * `app.exit(0)`, which skips will-quit, where the log writes its queue and
 * its `quit` line. Falls back to the harness's close after 15 s.
 */
export async function quitForLog(app) {
  const child = app.process()
  await app.evaluate(({ app }) => app.quit()).catch(() => {})
  if (child.exitCode === null)
    await Promise.race([new Promise((done) => child.once('exit', done)), sleep(15000)])
  await app.close().catch(() => {})
}
/** The `t` of each main-lag a scenario made on purpose (diagLog's busy main). */
export const MADE_LAGS = new Set()

/**
 * A FAKE RECYCLE BIN for a scenario (Recycle Bin feature, D22). One folder per
 * fake drive, named like the real thing (`<drive>\$Recycle.Bin\<SID>`, so the
 * `$Recycle.Bin` segment guard is exercised), under the scenario's own
 * fixtures and on the same drive as them, so `rename` works as in life. The
 * app is told about them by `PRISM_E2E_BIN_DIRS` (read only under `--e2e`);
 * with it the real bin is never read, listed or written. `put` writes a REAL
 * version 2 `$I` record beside its `$R` (a folder when `body` is 'dir').
 */
export function fakeBin(base, drives = ['C', 'D']) {
  const dirs = drives.map((d) => {
    const dir = join(base, d, '$Recycle.Bin', 'S-1-5-21-1-2-3-1001')
    mkdirSync(dir, { recursive: true })
    return dir
  })
  const filetime = (ms) => (BigInt(ms) + 11644473600000n) * 10000n
  const put = (dir, id, from, ms, body = 'x') => {
    const head = Buffer.alloc(28)
    head.writeBigInt64LE(2n, 0)
    head.writeBigInt64LE(BigInt(body === 'dir' ? 0 : Buffer.byteLength(body)), 8)
    head.writeBigInt64LE(filetime(ms), 16)
    head.writeInt32LE(from.length + 1, 24)
    writeFileSync(join(dir, `$I${id}`), Buffer.concat([head, Buffer.from(from + '\0', 'utf16le')]))
    if (body === 'dir') mkdirSync(join(dir, `$R${id}`))
    else writeFileSync(join(dir, `$R${id}`), body)
  }
  return { dirs, env: { PRISM_E2E_BIN_DIRS: dirs.join('|') }, put }
}
export const BIN_LIST = '[data-testid="browse-list"]'
export const binDialog = (win) => win.locator('[role="dialog"]')
export const binAnswer = (win, label) => binDialog(win).getByRole('button', { name: label, exact: true }).click()
/** The pairs still in a fake bin folder: the `$R` entries that have a `$I` beside them. */
export const binPairs = (dir) => readdirSync(dir).filter((n) => n.startsWith('$R') && existsSync(join(dir, `$I${n.slice(2)}`)))

/** Launch against a fake bin with the Explorer tab in front; focus emulated like the busy scenarios. */
export async function binApp(bin, home, extra = {}, file = join(home, 'a-file.txt')) {
  const { app, win } = await launchWith({ ...bin.env, ...extra, ...NO_INDEX }, file)
  const cdp = await win.context().newCDPSession(win)
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
  await win.waitForSelector(`${BIN_LIST} .browse-row`, { timeout: 10000 })
  return { app, win }
}

/**
 * A REAL .asar ARCHIVE, written by hand (no packer needed): the size pickle,
 * the header pickle with its JSON, then the bodies. Electron's own fs reads a
 * file like this as a FOLDER, which is the point of the asar scenarios.
 * `files` maps names to text; the archive's byte size is returned.
 */
export function writeAsar(file, files) {
  const entries = {}
  const bodies = []
  let offset = 0
  for (const [name, text] of Object.entries(files)) {
    const body = Buffer.from(text)
    entries[name] = { size: body.length, offset: String(offset) }
    offset += body.length
    bodies.push(body)
  }
  const json = Buffer.from(JSON.stringify({ files: entries }))
  const padded = Math.ceil(json.length / 4) * 4
  const header = Buffer.alloc(8 + padded)
  header.writeUInt32LE(4 + padded, 0)
  header.writeUInt32LE(json.length, 4)
  json.copy(header, 8)
  const size = Buffer.alloc(8)
  size.writeUInt32LE(4, 0)
  size.writeUInt32LE(header.length, 4)
  mkdirSync(dirname(file), { recursive: true })
  const all = Buffer.concat([size, header, ...bodies])
  writeFileSync(file, all)
  return all.length
}
