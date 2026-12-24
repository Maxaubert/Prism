/** The e2e's scenarios for tabs, windows and the title bar. Run through run.mjs, which holds the order. */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { OTHER_ROOT } from '../fixtures.mjs'
import {
  e2eWindows,
  explorerTab,
  FOLDER_LIST,
  gotoPref,
  handoff,
  launch,
  launchWith,
  listRow,
  mainWin,
  offscreen,
  ok,
  PROFILE,
  reapStrays,
  ROOT,
  seedExplorerTab,
  sessionFile,
  settingsPage,
  setTitleBar,
  SHOTS,
  sleep,
  startApp,
  toList,
  until,
  viewFile,
  viewing,
  writeTabs
} from '../harness.mjs'

/**
 * A WINDOWLESS PRISM IS NOT A STATE PRISM CAN STAY IN (#265; owner,
 * 2026-10-03: "prism suddenly stopped opening, not sure why, but that should
 * never happen"). Found: a Prism alive 45 minutes after launch with no
 * renderer and no window, holding the single-instance lock, so every later
 * double-click handed over to it and vanished. Each net is driven on its own:
 * a page that dies is reloaded, one that keeps dying gets a new window and
 * then a quit (the lock freed), a page that dies BEFORE the window was shown
 * comes back, the watchdog shows and reloads a page left dead, and a second
 * launch into a dead page brings back a working window with the file in it.
 *
 * The page is read from MAIN (`executeJavaScript`), never through
 * Playwright's page object, which is the thing a crash takes away.
 */
export async function neverWindowlessScenario(fixtures) {
  console.log('never windowless')
  const readme = join(fixtures, 'README.md')
  const logFile = join(PROFILE, 'window-crashes.log')
  const readLog = () => {
    try {
      return readFileSync(logFile, 'utf8')
    } catch {
      return ''
    }
  }
  const clearLog = () => rmSync(logFile, { force: true })
  /** The one window, its page, and whether `sel` is in it. */
  const state = (app, sel) =>
    app
      .evaluate(async ({ BrowserWindow }, sel) => {
        const all = BrowserWindow.getAllWindows()
        if (all.length !== 1) return { n: all.length }
        const w = all[0]
        const wc = w.webContents
        const base = { n: 1, id: w.id, visible: w.isVisible(), crashed: wc.isCrashed() }
        if (base.crashed || wc.isLoading()) return base
        const found = await Promise.race([
          wc.executeJavaScript(`!!document.querySelector(${JSON.stringify(sel)})`).catch(() => null),
          new Promise((r) => setTimeout(() => r(null), 1500))
        ])
        return { ...base, found }
      }, sel)
      .catch(() => ({ n: -1 }))
  const live = async (app, sel = '.p-md h1', ms = 20000) =>
    until(async () => {
      const s = await state(app, sel)
      return s.n === 1 && s.visible && !s.crashed && s.found === true ? s : null
    }, ms, 200)
  const deaths = () => (readLog().match(/ gone /g) ?? []).length
  /** Kill the page, and wait until main has HEARD it died (its log line), so
   *  the next look cannot be at the page from before. */
  const crash = async (app) => {
    const before = deaths()
    await app.evaluate(({ BrowserWindow }) => (globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0])?.webContents.forcefullyCrashRenderer())
    return until(() => deaths() > before, 8000, 50)
  }
  // A page killed WHILE Playwright is still attaching to it makes Playwright
  // throw "Target crashed" from inside its own session handler, out of reach
  // of any await (MEASURED: it took the whole suite down). Only that, and only
  // while a scenario here kills pages at launch, is swallowed; the checks
  // below read the page from main, which needs no Playwright page at all.
  const swallowAttachCrash = (e) => {
    if (!/Target crashed/.test(String(e?.message ?? e))) throw e
  }
  const start = async (env = {}) => {
    seedExplorerTab(readme)
    return startApp({ env })
  }

  // 1-3: a page that dies is reloaded; the third death in two minutes gets a
  // new window; the same run on the new window ends the process.
  clearLog()
  let app = await start()
  try {
    const first = await live(app)
    ok(!!first, 'the window comes up with its page')
    await offscreen(app)
    await crash(app)
    const back = await live(app)
    ok(!!back, 'a page that dies is reloaded, and its tab is back')
    ok(back?.id === first?.id, 'in the same window')
    ok(/ gone reason=\S+ .*action=reload/.test(readLog()), 'the death is logged with its reason and the reload')
    ok(!/ restore tabs=skipped/.test(readLog()), 'one death keeps the saved tabs')

    // From the second death in a run the page comes back WITHOUT its saved
    // tabs (one of them may be what kills it): the Explorer, not the README.
    const EXPLORER = '[data-testid="browse-list"]'
    await crash(app)
    const strained = await live(app, EXPLORER)
    ok(!!strained, 'a second death brings the page back too')
    ok(/ restore tabs=skipped reason=repeated-deaths/.test(readLog()), 'without its saved tabs, and the log says so')
    ok((await state(app, '.p-md h1')).found === false, 'the restored README tab is left out')
    await crash(app)
    const rebuilt = await until(async () => {
      const s = await live(app, EXPLORER, 2000)
      return s && s.id !== first?.id ? s : null
    }, 20000, 200)
    ok(!!rebuilt, 'the third death in two minutes gets a NEW window, working, and only one')
    ok(/action=recreate/.test(readLog()), 'the rebuild is logged')

    const child = app.process()
    const exited = new Promise((done) => child.once('exit', () => done(true)))
    await crash(app)
    await live(app, EXPLORER)
    await crash(app)
    await live(app, EXPLORER)
    await crash(app)
    ok(await Promise.race([exited, sleep(15000).then(() => false)]), 'when the new window dies as fast, Prism quits rather than sit windowless')
    ok(/action=give-up/.test(readLog()), 'the give-up is logged')
  } finally {
    await app.close().catch(() => {})
  }
  reapStrays()
  await sleep(900)

  process.on('uncaughtException', swallowAttachCrash)
  try {
    // 4: the page dies as it commits, before the window was ever shown: the
    // shape of the 2026-10-03 failure. The reload shows it.
    clearLog()
    app = await start({ PRISM_E2E_CRASH_AT_START: '1' })
    try {
      ok(!!(await live(app)), 'a page that dies before the window is shown comes back, and the window shows')
      ok(/ gone .*shown=false .*action=reload/.test(readLog()), 'logged as a death before the window was shown')
    } finally {
      await app.close().catch(() => {})
    }
    reapStrays()
    await sleep(900)

    // 5: the same death with recovery HELD, as the bug left it: the watchdog
    // alone must show the window and reload the page.
    clearLog()
    app = await start({ PRISM_E2E_CRASH_AT_START: '1', PRISM_E2E_HOLD_RECOVERY: '1' })
    try {
      ok(!!(await live(app, '.p-md h1', 25000)), 'with nothing else acting, the watchdog shows the window and brings its page back')
      ok(/ watchdog .*gone=true/.test(readLog()), 'the watchdog logs what it found')
    } finally {
      await app.close().catch(() => {})
    }
    reapStrays()
    await sleep(900)
  } finally {
    process.off('uncaughtException', swallowAttachCrash)
  }

  // 6: a page left dead (recovery held, the watchdog long past), then a
  // second launch with a file: the handoff brings the page back and opens it.
  clearLog()
  app = await start({ PRISM_E2E_HOLD_RECOVERY: '1' })
  const launched = Date.now()
  try {
    ok(!!(await live(app)), 'the window comes up')
    await offscreen(app)
    await sleep(Math.max(0, 9000 - (Date.now() - launched))) // past the watchdog
    ok(await crash(app), 'the page dies')
    await sleep(1000)
    ok((await state(app, 'body')).crashed === true, 'and stays dead, recovery held')
    await handoff(join(OTHER_ROOT, 'bad.json'))
    ok(/ handoff window=dead action=reload/.test(readLog()), 'the second launch found the dead page and reloaded it')
    ok(
      !!(await live(app, '[data-testid="browse-list"] [aria-selected="true"][data-browse-path$="bad.json" i]', 25000)),
      'and the handed file is open, selected in the Explorer'
    )
  } finally {
    await app.close().catch(() => {})
  }
}

/** NO PINNED TAB (owner, 2026-10-28: "remove the pin system for tabs every
 *  tab can be closed if you close the last it closes prism just like file
 *  explorer", "tab should show the current folder name"). The first tab is
 *  named by its folder, has an X like any tab, and its X on the last tab asks
 *  the window to close (caught in main and held, so the run goes on). */
export async function tabsCloseLastScenario(fixtures) {
  console.log('tabs: no pin, the last close closes Prism')
  const { app, win } = await launch(join(fixtures, 'README.md'))
  const strip = '[role="tablist"]'
  try {
    await win.waitForSelector(`${strip} [data-tab-role]`, { timeout: 10000 })
    // Leave only the first tab, whatever the launch opened beside it.
    for (let i = 0; i < 6 && (await win.locator(`${strip} [data-tab-role]`).count()) > 1; i += 1) {
      await win.locator(`${strip} [data-tab-role]`).last().locator('[data-tab-close]').click()
      await sleep(300)
    }
    ok((await win.locator(`${strip} [data-tab-role]`).count()) === 1, 'one tab left')
    const first = win.locator(`${strip} [data-tab-role]`).first()
    const label = ((await first.locator('[role="tab"]').textContent()) ?? '').trim()
    const path = (await first.locator('[role="tab"]').getAttribute('title')) ?? ''
    const base = path.split(/[\\/]/).filter(Boolean).pop() ?? ''
    ok(label !== 'Explorer' && label === base, `the tab is named by its folder (${label} for ${path})`)
    ok((await first.locator('[data-tab-close]').count()) === 1, 'and has an X like any tab')
    ok((await first.locator('[title="Pinned Explorer"]').count()) === 0, 'and no pin')
    await app.evaluate(({ BrowserWindow }) => {
      // The main window: the one whose page is the app (index.html).
      const w = BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && /index\.html/.test(x.webContents.getURL()))
      w?.once('close', (e) => {
        e.preventDefault()
        globalThis.__e2eLastTabClosed = true
      })
    })
    await first.hover()
    await first.locator('[data-tab-close]').click()
    ok(
      await until(async () => await app.evaluate(() => globalThis.__e2eLastTabClosed === true), 3000, 50),
      'closing the last tab closes the window'
    )
  } finally {
    await app.close().catch(() => {})
  }
}

/** A second Prism window in the same process, the way main makes any later
 *  one (`__e2eOpenWindow`, --e2e only; tab tear-off step 1, 2026-10-29), as
 *  a Playwright page, parked with every other window. */
async function openSecondWindow(app) {
  const appeared = app.waitForEvent('window', { timeout: 15000 })
  await app.evaluate(() => globalThis.__e2eOpenWindow())
  const win2 = await appeared
  await win2.waitForLoadState('domcontentloaded')
  await offscreen(app)
  return win2
}

// TWO WINDOWS SIDE BY SIDE (tab tear-off step 1, 2026-10-29; spec
// docs/superpowers/specs/2026-10-29-tab-tearoff-design.md section 2). One
// process, two windows: each window's own title-bar buttons act on that
// window and never the other, each saves its own strip, the second window's
// X closes only it, and its close lets go of what main held for its tabs.
export async function twoWindowsScenario(fixtures) {
  console.log('windows: two side by side, each its own')
  // The second window opens on the home Explorer: a fixture, never the
  // machine's own home.
  const { app, win } = await launchWith({ PRISM_E2E_HOME: join(fixtures, 'code') }, join(fixtures, 'README.md'))
  const strip = '[role="tablist"]'
  try {
    await win.waitForSelector(`${strip} [data-tab-role]`, { timeout: 10000 })
    const win2 = await openSecondWindow(app)
    await win2.waitForSelector(`${strip} [data-tab-role]`, { timeout: 10000 })
    let list = []
    ok(
      await until(async () => {
        list = await e2eWindows(app)
        return list.length === 2 && list.every((w) => w.restored && w.tabs.length > 0)
      }, 10000),
      `two windows, each restored with its own strip (${JSON.stringify(list)})`
    )
    const [one, two] = [list.find((w) => w.first), list.find((w) => !w.first)]
    ok(!!one && !!two, 'one of them is the first window, the other is not')
    ok(!two?.tabs.some((id) => one?.tabs.includes(id)), `no tab id is in both windows (${one?.tabs} / ${two?.tabs})`)
    ok(
      (await win2.locator(`${strip} [data-tab-role]`).count()) === 1,
      'the second window opens on one tab, never a copy of the saved strip'
    )
    const titles = await win2.locator(`${strip} [role="tab"]`).evaluateAll((els) => els.map((e) => e.getAttribute('title') ?? ''))
    ok(titles.length === 1 && /[\\/]code$/i.test(titles[0]), `its tab is the home Explorer (${JSON.stringify(titles)})`)

    // Each window's own controls act on itself.
    const state = (id) =>
      app.evaluate(({ BrowserWindow }, i) => {
        const w = BrowserWindow.fromId(i)
        return w ? { min: w.isMinimized(), max: w.isMaximized() } : null
      }, id)
    await win2.locator('[data-title-bar] [aria-label="Minimize"]').click()
    ok(await until(async () => (await state(two.id))?.min === true, 4000, 50), "the second window's Minimize minimises the second window")
    ok((await state(one.id))?.min === false, 'and not the first')
    await app.evaluate(({ BrowserWindow }, i) => BrowserWindow.fromId(i)?.restore(), two.id)
    await offscreen(app)
    await win2.locator('[data-title-bar] [aria-label="Maximize"]').click()
    ok(await until(async () => (await state(two.id))?.max === true, 4000, 50), "the second window's Maximize maximises the second window")
    ok((await state(one.id))?.max === false, 'and not the first')
    await win2.locator('[data-title-bar] [aria-label="Maximize"]').click()
    ok(await until(async () => (await state(two.id))?.max === false, 4000, 50), 'pressed again, it is restored')
    await offscreen(app)
    await win.locator('[data-title-bar] [aria-label="Minimize"]').click()
    ok(await until(async () => (await state(one.id))?.min === true, 4000, 50), "the first window's Minimize minimises the first window")
    ok((await state(two.id))?.min === false, 'and not the second')
    await mainWin(app, 'restore')
    await offscreen(app)

    // Both save, each into its own entry of the session file.
    let saved = null
    ok(
      await until(() => {
        saved = sessionFile()
        return Array.isArray(saved?.windows) && saved.windows.length === 2
      }, 5000),
      `the session file keeps both windows (${saved?.windows?.length ?? 'none'})`
    )
    const savedIds = (saved?.windows ?? []).map((w) => w.tabs.map((t) => t.id))
    ok(
      savedIds.length === 2 && !savedIds[1].some((id) => savedIds[0].includes(id)),
      `each with its own tabs (${JSON.stringify(savedIds)})`
    )

    // What main holds for the second window's tabs, before it closes.
    const held = (id) => app.evaluate((_e, t) => globalThis.__e2eTabHeld(t), id)
    const twoTab = two.tabs[0]
    ok((await held(twoTab)).released === false, `the second window's tab holds its grants while it is open (${twoTab})`)

    // The second window's X closes only it.
    await win2.locator('[data-title-bar] [aria-label="Close window"]').click()
    ok(await until(async () => (await e2eWindows(app)).length === 1, 5000, 100), "the second window's X closes the second window")
    const left = await e2eWindows(app)
    ok(left[0]?.first === true, 'the first window is the one left')
    ok((await win.evaluate(() => 1 + 1)) === 2, 'and its page still answers')
    // Closing it released what main held for its tabs.
    const after = await held(twoTab)
    ok(after.released === true && after.watching === false, `its tabs' grants and folder watch are let go (${JSON.stringify(after)})`)
    ok((await held(one.tabs[0])).released === false, "the first window's tabs keep theirs")
    // Its entry went with it: the file is one window again, and it is the first.
    ok(
      await until(() => {
        const s = sessionFile()
        return s?.windows?.length === 1 && s.tabs.every((t) => one.tabs.includes(t.id))
      }, 5000),
      'the session file is the first window alone again'
    )
  } finally {
    await app.close().catch(() => {})
  }
}

// THE LAST WINDOW CLOSED IS WHAT COMES BACK (owner, 2026-10-29: "windows close
// one by one, and starting Prism with none open gives ONE window"). Close the
// FIRST window, then the second: the next launch opens one window, holding
// the second's tabs, not the first's.
export async function lastClosedRestoreScenario(fixtures) {
  console.log('windows: the last window closed is the one that comes back')
  const codeDir = join(fixtures, 'code')
  const env = { PRISM_E2E_HOME: codeDir }
  let { app, win } = await launchWith(env, join(fixtures, 'README.md'))
  const strip = '[role="tablist"]'
  try {
    await win.waitForSelector(`${strip} [data-tab-role]`, { timeout: 10000 })
    const win2 = await openSecondWindow(app)
    await win2.waitForSelector(`${strip} [data-tab-role]`, { timeout: 10000 })
    ok(
      await until(() => sessionFile()?.windows?.length === 2, 6000),
      'both windows are in the session file'
    )
    // The first window closes first; the app stays, with the second.
    await win.locator('[data-title-bar] [aria-label="Close window"]').click()
    ok(await until(async () => (await e2eWindows(app)).length === 1, 5000, 100), 'closing the first window leaves the second open')
    ok(
      await until(() => {
        const s = sessionFile()
        return s?.windows?.length === 1 && s.tabs.length === 1 && /[\\/]code$/i.test(s.tabs[0].root)
      }, 5000),
      'the session file is the second window now'
    )
    // Then the second, the last: the app quits, and keeps its strip.
    const child = app.process()
    await win2.locator('[data-title-bar] [aria-label="Close window"]').click()
    ok(await until(() => child.exitCode !== null, 10000, 100), 'closing the last window quits Prism')
    const s = sessionFile()
    ok(s?.tabs?.length === 1 && /[\\/]code$/i.test(s.tabs[0].root), `the file keeps the last window's strip (${JSON.stringify(s?.tabs?.map((t) => t.root))})`)
  } finally {
    await app.close().catch(() => {})
  }
  await sleep(900) // let the single-instance lock go
  // Starting with none open gives ONE window, with the last-closed window's tabs.
  app = await startApp({ env })
  try {
    win = await app.firstWindow()
    await win.waitForLoadState('domcontentloaded')
    await offscreen(app)
    await win.waitForSelector(`${strip} [data-tab-role]`, { timeout: 10000 })
    await sleep(800)
    ok((await e2eWindows(app)).length === 1, 'the next launch opens one window')
    const titles = await win.locator(`${strip} [role="tab"]`).evaluateAll((els) => els.map((e) => e.getAttribute('title') ?? ''))
    ok(
      titles.length === 1 && /[\\/]code$/i.test(titles[0]),
      `holding the last-closed window's tab, not the first window's (${JSON.stringify(titles)})`
    )
  } finally {
    await app.close().catch(() => {})
  }
}

// TAB TEAR-OFF (step 3, owner, 2026-10-29; spec
// docs/superpowers/specs/2026-10-29-tab-tearoff-design.md section 1). Real
// mouse input on the strip (Playwright's mouse.down/move/up), every point
// inside the window: the rule is "fully outside the strip", not outside the
// window. Nothing moves under --e2e (the windows stay parked); main keeps
// where the floating window WOULD be (`__e2eTear`), and follows the page's
// pointer instead of the system cursor. The scenario asks for the spare
// (`PRISM_E2E_SPARE=1`), so the fast path is the one driven. Since 2026-10-30
// only the tab follows the cursor (owner: "let it just be the tab you're
// carrying, that's how file explorer does it"): a tab-sized GHOST window,
// parked and clear like every window here, shows and hides for real and keeps
// where it would be; the floating window stays hidden, and empty, until the
// drop. Since then too (owner, 2026-10-30: "i want those switches to happen
// when you drop it"): the source keeps the dragged tab in front, its page on
// screen, until a drop commits; and a window's ONLY tab is carried the same
// way, its window moved only by a drop outside every strip ("it should be the
// tab you drag").
export async function tabTearScenario(fixtures) {
  console.log('tabs: a tab pulled out of the strip becomes a window of its own')
  const dirB = join(fixtures, 'tear-off-b')
  const dirD = join(fixtures, 'tear-off-d')
  const dirN = join(fixtures, 'tear-off-notes')
  for (const d of [dirB, dirD, dirN]) {
    rmSync(d, { recursive: true, force: true })
    mkdirSync(d, { recursive: true })
  }
  writeFileSync(join(dirB, 'b1.txt'), 'b1')
  writeFileSync(join(dirD, 'd1.txt'), 'd1')
  const notes = join(dirN, 'notes.txt')
  writeFileSync(notes, 'alpha\n')
  // Four tabs: the home Explorer, two folders, and a text file in the viewer.
  writeTabs({
    active: 1,
    tabs: [
      explorerTab('tear-home', fixtures, fixtures, true),
      explorerTab('tear-b', dirB, dirB, false),
      explorerTab('tear-d', dirD, dirD, false),
      {
        ...explorerTab('tear-notes', dirN, dirN, false),
        file: notes,
        browse: { ...explorerTab('x', dirN).browse, surface: 'viewer', preview: false }
      }
    ]
  })
  const env = { PRISM_E2E_HOME: join(fixtures, 'code'), PRISM_E2E_SPARE: '1' }
  const { app, win } = await launchWith(env, dirB, true)
  const strip = '[role="tablist"]'
  const ids = (page) => page.locator(`${strip} [data-tab-id]`).evaluateAll((els) => els.map((e) => e.getAttribute('data-tab-id')))
  const selected = (page) =>
    page.locator(`${strip} [data-tab-id]`).evaluateAll((els) =>
      els.find((e) => e.querySelector('[role="tab"]')?.getAttribute('aria-selected') === 'true')?.getAttribute('data-tab-id') ?? null
    )
  const tearState = () => app.evaluate(() => globalThis.__e2eTear())
  /** The Playwright page of a window, by the key main gave it. */
  const pageOf = async (key) => {
    for (const p of app.windows()) {
      const k = await p.evaluate(() => window.prism.windowKey).catch(() => null)
      if (k === key) return p
    }
    return null
  }
  /** Press a tab by its middle and move by (dx, dy), in steps; released unless asked. */
  const carry = async (page, id, dy, { dx = 0, release = true, steps = 14 } = {}) => {
    const b = await page.locator(`${strip} [data-tab-id="${id}"]`).boundingBox()
    const x = b.x + b.width / 2
    const y = b.y + b.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    if (dx || dy) await page.mouse.move(x + dx, y + dy, { steps })
    if (release) await page.mouse.up()
    return { x, y, height: b.height }
  }
  const spareReady = async () => ok(await until(async () => (await tearState()).spare?.ready === true, 15000), 'the spare window is warm')
  /** The ghost's own window: shown (parked and clear), and its would-be place. */
  const ghostUp = async () => (await tearState()).ghostWin?.visible === true
  const ghostGone = async (what, ms = 3000) =>
    ok(
      await until(async () => {
        const t = await tearState()
        return t.ghostWin?.visible === false && t.ghost === null
      }, ms),
      `${what}: the ghost is hidden (${JSON.stringify((await tearState()).ghostWin)})`
    )
  try {
    await win.waitForSelector(`${strip} [data-tab-id="tear-notes"]`, { timeout: 15000 })
    await win.waitForSelector(FOLDER_LIST, { timeout: 15000 })
    ok(JSON.stringify(await ids(win)) === '["tear-home","tear-b","tear-d","tear-notes"]', `four tabs to start (${await ids(win)})`)
    ok((await e2eWindows(app)).length === 1, 'one window of the session (the spare is not one)')
    await spareReady()

    // A CLICK NEVER TEARS: a press and release on a tab picks it.
    await carry(win, 'tear-d', 0)
    ok(await until(async () => (await selected(win)) === 'tear-d', 3000), 'a click on a tab picks it')
    ok((await tearState()).tears === 0, 'and tears nothing')
    // A SHORT PULL does not either: half out of the strip and back.
    const before = await ids(win)
    await carry(win, 'tear-b', 20)
    await sleep(300)
    ok((await tearState()).tears === 0, 'a short pull below the strip tears nothing')
    ok(JSON.stringify(await ids(win)) === JSON.stringify(before), 'and the strip is as it was')
    ok((await e2eWindows(app)).length === 1, 'no window was made')

    // THE TEAR: fully out of the strip, the tab is in a window of its own.
    const spareKey = (await tearState()).spare?.key
    const sourceSize = await mainWin(app, 'getNormalBounds')
    ok(await until(async () => (await tearState()).ghostWin?.ready === true, 10000), 'the ghost is warm with the spare')
    ok((await tearState()).ghostWin?.visible === false, 'and hidden before any tear')
    const tabLabel = ((await win.locator(`${strip} [data-tab-id="tear-b"] [role="tab"]`).textContent()) ?? '').trim()
    const tabBox = await win.locator(`${strip} [data-tab-id="tear-b"]`).boundingBox()
    // Tab B in front, showing its folder, before it is torn off.
    await win.locator(`${strip} [data-tab-id="tear-b"] [role="tab"]`).click()
    ok(await until(async () => (await selected(win)) === 'tear-b', 3000), 'tab B is in front before the tear')
    ok(await until(async () => (await listRow(win, 'b1.txt').count()) > 0, 10000), 'showing its folder')
    await carry(win, 'tear-b', 44, { release: false })
    ok(await until(async () => (await tearState()).phase === 'float', 3000), 'pulled fully out, the tab tears off')
    // THE SELECTION CHANGES ONLY AT THE DROP (owner, 2026-10-30).
    ok((await selected(win)) === 'tear-b', `during the drag the source keeps the dragged tab selected (${await selected(win)})`)
    ok((await listRow(win, 'b1.txt').count()) > 0, 'and its page on screen')
    const floating = await tearState()
    ok(floating.tabId === 'tear-b', `the floating window carries that tab (${floating.tabId})`)
    ok(
      !!floating.bounds && floating.bounds.width === sourceSize.width && floating.bounds.height === sourceSize.height,
      `at the source's normal size (${JSON.stringify(floating.bounds)} vs ${JSON.stringify(sourceSize)})`
    )
    const torn = await pageOf(spareKey)
    ok(!!torn, 'the floating window is the warm spare')
    ok(!!torn && (await ids(torn)).length === 0, 'handed nothing during the drag: the tab is live in the source')
    // ONLY THE TAB FOLLOWS THE CURSOR (owner, 2026-10-30): the ghost shows,
    // the floating window stays hidden.
    ok(await until(async () => (await tearState()).shown === true, 5000), 'the ghost shows under the pointer')
    const up = await tearState()
    ok(up.ghostWin?.visible === true, `its own window is shown, parked (${JSON.stringify(up.ghostWin)})`)
    ok(
      !!up.ghost && Math.abs(up.ghost.width - tabBox.width) <= 1 && Math.abs(up.ghost.height - tabBox.height) <= 1,
      `the tab's own size (${JSON.stringify(up.ghost)} for a ${tabBox.width}x${tabBox.height} tab)`
    )
    ok(up.spare?.visible === false, `the floating window stays hidden during the drag (${JSON.stringify(up.spare)})`)
    const painted = await app.evaluate(() => globalThis.__e2eGhostLabel())
    ok(painted === tabLabel, `the ghost draws the tab's label (${JSON.stringify(painted)} vs ${JSON.stringify(tabLabel)})`)
    // It follows the pointer: main places it from the page's moves.
    const firstAt = (await tearState()).bounds
    const ghostAt = (await tearState()).ghost
    await win.mouse.move(400, 300, { steps: 6 })
    ok(
      await until(async () => {
        const t = await tearState()
        const b = t.bounds
        const g = t.ghost
        return !!b && !!firstAt && (b.x !== firstAt.x || b.y !== firstAt.y) && !!g && !!ghostAt && (g.x !== ghostAt.x || g.y !== ghostAt.y)
      }, 2000),
      'the ghost follows the pointer, and so does where the window would go'
    )
    const followed = await tearState()
    ok(followed.ghostWin?.visible === true && followed.spare?.visible === false, 'still only the ghost on screen')
    ok((await selected(win)) === 'tear-b', 'and the source still has the dragged tab in front')
    await win.mouse.up()
    let list = []
    ok(
      await until(async () => {
        list = await e2eWindows(app)
        return list.length === 2
      }, 5000),
      `dropped, it stays: two windows (${JSON.stringify(list)})`
    )
    const newRec = list.find((w) => w.key === spareKey)
    ok(JSON.stringify(newRec?.tabs) === '["tear-b"]', `the new window holds that tab (${newRec?.tabs})`)
    ok(
      !!torn && (await until(async () => JSON.stringify(await ids(torn)) === '["tear-b"]', 5000)),
      'and its page holds the same tab, by the same id'
    )
    ok(
      await until(async () => (await selected(win)) === 'tear-d', 3000),
      `only now does the source's neighbour take the front (${await selected(win)})`
    )
    ok(await until(async () => (await listRow(win, 'd1.txt').count()) > 0, 10000), 'its page showing')
    await ghostGone('dropped')
    const newShown = await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id)?.isVisible() ?? null, newRec?.id)
    ok(newShown === true, `and the new window is shown (${newShown})`)
    ok(await until(async () => !(await ids(win)).includes('tear-b'), 3000), 'and the source strip lost it')
    ok(!list.find((w) => w.first)?.tabs.includes('tear-b'), 'in main as well')
    const placed = await app.evaluate(({ BrowserWindow }, id) => {
      const w = BrowserWindow.fromId(id)
      return w ? { x: w.getBounds().x, focusable: w.isFocusable() } : null
    }, newRec?.id)
    ok(!!placed && placed.x <= -3000 && placed.focusable === false, `under --e2e it stays parked and unfocusable (${JSON.stringify(placed)})`)
    // THE SAME TAB, NOT A REOPENED ONE: its grants and its folder watch are
    // still main's, now heard by the new window.
    await torn.waitForSelector(FOLDER_LIST, { timeout: 10000 })
    const held = await app.evaluate((_e, t) => globalThis.__e2eTabHeld(t), 'tear-b')
    ok(held.released === false, `its grants were never let go (${JSON.stringify(held)})`)
    ok(await until(async () => (await app.evaluate((_e, t) => globalThis.__e2eTabHeld(t), 'tear-b')).watching, 5000), 'its folder is watched')
    writeFileSync(join(dirB, 'arrived-after-tear.txt'), 'new')
    ok(
      await until(async () => (await listRow(torn, 'arrived-after-tear.txt').count()) > 0, 10000),
      'a file made in its folder appears in the NEW window'
    )

    // THE SNAP BACK: out, then back over its own strip, and released there.
    await spareReady()
    const stripBox = await win.locator(strip).boundingBox()
    await win.locator(`${strip} [data-tab-id="tear-home"] [role="tab"]`).click()
    const back = await carry(win, 'tear-d', 44, { release: false })
    ok(await until(async () => (await tearState()).phase === 'float', 3000), 'tab D tears off')
    const attaches = (await tearState()).attaches
    await win.mouse.move(back.x + 40, stripBox.y + stripBox.height / 2, { steps: 8 })
    ok(
      await until(async () => (await tearState()).attaches === attaches + 1, 3000),
      'held over its own strip, it attaches again'
    )
    ok((await tearState()).phase === 'idle', 'the carry is the strip\'s again')
    await ghostGone('snapped back')
    await win.mouse.up()
    await sleep(400)
    ok((await e2eWindows(app)).length === 2, 'no window was made')
    ok((await ids(win)).includes('tear-d'), 'the tab is back in its strip')
    ok((await selected(win)) === 'tear-home', `and the front is as it was: a snap back changes no selection (${await selected(win)})`)

    // ESCAPE MID-DRAG: everything as it was. Tab D in front this time: it
    // stays in front all through the drag, and the cancel changes nothing.
    await spareReady()
    await win.locator(`${strip} [data-tab-id="tear-d"] [role="tab"]`).click()
    ok(await until(async () => (await selected(win)) === 'tear-d', 3000), 'tab D in front')
    const order = await ids(win)
    await carry(win, 'tear-d', 44, { release: false })
    ok(await until(async () => (await tearState()).phase === 'float', 3000), 'tab D tears off again')
    const cancels = (await tearState()).cancels
    ok(await until(ghostUp, 3000), 'the ghost is up')
    ok((await selected(win)) === 'tear-d', `the source keeps it selected (${await selected(win)})`)
    ok((await listRow(win, 'd1.txt').count()) > 0, 'and its page on screen')
    await win.keyboard.press('Escape')
    ok(await until(async () => (await tearState()).cancels === cancels + 1, 3000), 'Escape cancels the tear')
    await ghostGone('Escape')
    await win.mouse.up()
    await sleep(400)
    ok((await e2eWindows(app)).length === 2, 'no window was made')
    ok(JSON.stringify(await ids(win)) === JSON.stringify(order), `the tab is back in its place (${await ids(win)})`)
    ok((await selected(win)) === 'tear-d', 'and the tab in front is the one that was')
    ok((await listRow(win, 'd1.txt').count()) > 0, 'its page still on screen')
    await win.locator(`${strip} [data-tab-id="tear-home"] [role="tab"]`).click()
    ok(await until(async () => (await selected(win)) === 'tear-home', 3000), 'the home tab in front again')

    // A RIGHT-CLICK MID-DRAG cancels the same way, and opens no menu.
    await spareReady()
    const order2 = await ids(win)
    await carry(win, 'tear-d', 44, { release: false })
    ok(await until(async () => (await tearState()).phase === 'float', 3000), 'tab D tears off for a right-click')
    const cancels2 = (await tearState()).cancels
    ok(await until(ghostUp, 3000), 'the ghost is up')
    ok((await selected(win)) === 'tear-home', 'a tab in the background stays there: the front does not change during the drag')
    await win.mouse.down({ button: 'right' })
    ok(await until(async () => (await tearState()).cancels === cancels2 + 1, 3000), 'a right-click cancels the tear')
    await ghostGone('a right-click')
    await win.mouse.up({ button: 'right' })
    await win.mouse.up()
    await sleep(400)
    ok((await e2eWindows(app)).length === 2, 'no window was made')
    ok(JSON.stringify(await ids(win)) === JSON.stringify(order2), `the tab is back in its place (${await ids(win)})`)
    ok((await selected(win)) === 'tear-home', 'and the tab in front is the one that was')
    ok((await win.locator('[role="menu"]').count()) === 0, 'and no context menu opened on the release')

    // CARRIED SIDEWAYS WELL PAST THE +: it tears (one tab width of grace),
    // and stays torn with the cursor still over the strip's empty end. The
    // snap back is held to the tear zone, so it cannot attach and tear again
    // over and over (review 2026-10-29: the window flickered).
    await spareReady()
    const plusBox = await win.locator(`${strip} [aria-label="New tab"]`).boundingBox()
    const homeBox = await win.locator(`${strip} [data-tab-id="tear-home"]`).boundingBox()
    const lane = await win.locator(strip).boundingBox()
    const overX = plusBox.x + plusBox.width + homeBox.width * 1.5 + 40
    if (overX < lane.x + lane.width - 10) {
      const t0 = await tearState()
      const y = homeBox.y + homeBox.height / 2
      await win.mouse.move(homeBox.x + homeBox.width / 2, y)
      await win.mouse.down()
      await win.mouse.move(overX, y, { steps: 20 })
      ok(await until(async () => (await tearState()).phase === 'float', 3000), 'carried sideways past the + and its grace, it tears')
      for (let i = 0; i < 10; i++) {
        await win.mouse.move(overX + (i % 2 ? 6 : -6), y)
        await sleep(40)
      }
      const t1 = await tearState()
      ok(
        t1.phase === 'float' && t1.tears === t0.tears + 1 && t1.attaches === t0.attaches,
        `and stays torn: no attach-and-tear loop (${JSON.stringify(t1)})`
      )
      await win.keyboard.press('Escape')
      await win.mouse.up()
      ok(await until(async () => (await tearState()).phase === 'idle', 3000), 'Escape puts it back')
      await sleep(300)
      ok((await selected(win)) === 'tear-home', 'in front again')
    } else console.log(`  (the strip ends at ${lane.x + lane.width}, too narrow to carry a tab past ${overX}; skipped)`)

    // UNSAVED TEXT TRAVELS WITH ITS TAB.
    await spareReady()
    await win.locator(`${strip} [data-tab-id="tear-notes"] [role="tab"]`).click()
    await win.waitForSelector('.cm-content', { timeout: 10000 })
    await win.locator('.cm-line').first().click()
    await win.keyboard.press('Control+End')
    await win.keyboard.type('travels')
    const firstDirty = async () => (await e2eWindows(app)).find((w) => w.first)?.dirty
    ok(await until(async () => (await firstDirty()) === true, 3000), 'the source holds unsaved text')
    const notesKey = (await tearState()).spare?.key
    await carry(win, 'tear-notes', 44, { release: false })
    ok(await until(async () => (await tearState()).phase === 'float', 3000), 'the edited tab tears off')
    await win.mouse.up()
    ok(
      await until(async () => (await e2eWindows(app)).some((w) => w.key === notesKey && w.tabs.includes('tear-notes')), 5000),
      'into a window of its own'
    )
    const notesPage = await pageOf(notesKey)
    ok(
      !!notesPage &&
        (await until(
          async () => (await notesPage.evaluate(() => document.querySelector('.cm-content')?.textContent ?? '')).includes('travels'),
          8000
        )),
      'its editor there shows the unsaved text'
    )
    ok(await until(async () => (await e2eWindows(app)).find((w) => w.key === notesKey)?.dirty === true, 3000), 'the new window holds it unsaved')
    ok(await until(async () => (await firstDirty()) === false, 3000), 'and the source no longer does')

    // NO SPARE READY (it is made 2 s after each use): the tear makes a fresh
    // window, and a drop the moment it tore comes before that page has
    // loaded. Nothing commits until the page has drawn the tab; then the
    // window is shown, holding it, and the source lets it go (review
    // 2026-10-29: the tab used to vanish into a window that never showed).
    await spareReady()
    const beforeNew = await ids(win)
    await win.locator(`${strip} [aria-label="New tab"]`).click()
    await win.locator(`${strip} [aria-label="New tab"]`).click()
    ok(await until(async () => (await ids(win)).length === beforeNew.length + 2, 5000), 'two more tabs in the source')
    const extra = (await ids(win)).filter((id) => !beforeNew.includes(id))
    const w0 = (await e2eWindows(app)).length
    // The spare is used up by this one...
    await carry(win, extra[0], 44, { release: false })
    ok(await until(async () => (await tearState()).phase === 'float', 3000), 'a new tab tears off into the spare')
    await win.mouse.up()
    ok(await until(async () => (await e2eWindows(app)).length === w0 + 1, 5000), 'and is a window of its own')
    // ...so the next is a fresh window, dropped at once.
    const ready = (await tearState()).spare?.ready === true
    if (ready) console.log('  (a spare was ready again already: the fast path ran, not the fresh one)')
    await carry(win, extra[1], 44, { release: false })
    ok(await until(async () => (await tearState()).phase === 'float', 3000), 'the next tab tears off with no spare ready')
    ok(await until(ghostUp, 3000), 'the ghost follows it all the same (it does not wait for the window)')
    await win.mouse.up()
    const atDrop = await tearState()
    const waited = atDrop.waiting
    // While the drop waits, the ghost stays where it was dropped, holding the
    // tab (review 2026-10-30): read in one go, so never a race.
    ok(!atDrop.waiting || atDrop.ghostWin?.visible === true, `the ghost holds the tab while the drop waits (${JSON.stringify(atDrop.ghostWin)})`)
    await ghostGone('the late drop', 15000)
    console.log(`  (the drop ${waited ? 'waited for the fresh page' : 'found the page ready'})`)
    // A window OTHER than the source: until the drop commits, the source
    // still lists the tab, and is not the window this is about.
    const sourceKey = await win.evaluate(() => window.prism.windowKey)
    const freshOf = (list) => list.find((w) => w.key !== sourceKey && w.tabs.includes(extra[1]))
    let freshList = []
    ok(
      await until(async () => {
        freshList = await e2eWindows(app)
        return !!freshOf(freshList)
      }, 15000),
      `the fresh window holds the tab once its page has it (${JSON.stringify(freshList.map((w) => w.tabs))})`
    )
    ok(await until(async () => !(await ids(win)).includes(extra[1]), 5000), 'and the source let it go')
    ok(
      !(await e2eWindows(app)).find((w) => w.key === sourceKey)?.tabs.includes(extra[1]),
      'in main as well'
    )
    const freshRec = freshOf(freshList)
    const freshShown = await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id)?.isVisible() ?? null, freshRec?.id)
    ok(freshShown === true, `the fresh window is shown, not left hidden (${freshShown})`)
    const freshPage = await pageOf(freshRec?.key)
    let freshIds = null
    ok(
      !!freshPage && (await until(async () => JSON.stringify((freshIds = await ids(freshPage))) === JSON.stringify([extra[1]]), 8000)),
      `and its page shows that tab, by the same id (${freshPage ? JSON.stringify(freshIds) : `no page has the key ${freshRec?.key}`})`
    )
    ok((await tearState()).waiting === false, 'nothing is left waiting')

    // THE ONLY TAB IS CARRIED AS A TAB (owner, 2026-10-30: "it should be the
    // tab you drag"): the ghost follows, its window stays where it is, and a
    // drop outside every strip moves that window so its tab sits under the
    // drop point; no second window.
    // (That its window stays put during the drag, and where a real move puts
    // it, are tearOff.test.ts's: under --e2e no window is ever moved.)
    const count = (await e2eWindows(app)).length
    const t0 = await tearState()
    const tornFrame = await app.evaluate(({ BrowserWindow }, id) => {
      const w = BrowserWindow.fromId(id)
      const b = w.getBounds()
      const c = w.getContentBounds()
      return { x: c.x - b.x, y: c.y - b.y }
    }, newRec?.id)
    const tornTab = await torn.locator(`${strip} [data-tab-id="tear-b"]`).boundingBox()
    await carry(torn, 'tear-b', 44, { release: false })
    ok(await until(async () => (await tearState()).phase === 'window', 3000), "the window's only tab tears off")
    const moving = await tearState()
    ok(moving.tears === t0.tears + 1 && moving.tabId === 'tear-b', 'as a tear of that tab')
    ok(await until(ghostUp, 3000), 'its ghost follows the pointer, as for any torn tab')
    ok(await until(async () => (await tearState()).shown === true, 3000), 'and is on screen')
    ok((await tearState()).spare?.visible !== true, `no other window shows (${JSON.stringify((await tearState()).spare)})`)
    await torn.mouse.move(300, 260, { steps: 6 })
    await sleep(300)
    const during = await tearState()
    ok(!!during.bounds && !!during.ghost, `main works out where the window would go, and moves the ghost (${JSON.stringify(during.bounds)})`)
    ok(during.moves === t0.moves, 'and nothing was moved yet')
    ok((await selected(torn)) === 'tear-b', 'still showing its tab')
    await torn.mouse.up()
    ok(await until(async () => (await tearState()).phase === 'idle', 3000), 'released, it stops')
    const dropped = await tearState()
    ok(dropped.moves === t0.moves + 1, `dropped outside every strip, its window is moved (${dropped.moves})`)
    // Its tab (frame, then its place in the strip) lands exactly where the
    // ghost drew it at the drop: two different sums, one answer.
    const landed = dropped.moved && { x: dropped.moved.x + tornFrame.x + tornTab.x, y: dropped.moved.y + tornFrame.y + tornTab.y }
    ok(
      !!landed && !!during.ghost && Math.abs(landed.x - during.ghost.x) <= 1 && Math.abs(landed.y - during.ghost.y) <= 1,
      `to where its tab sits under the drop point, where the ghost was (${JSON.stringify(landed)} vs ${JSON.stringify(during.ghost)})`
    )
    await ghostGone('the only tab dropped')
    ok((await e2eWindows(app)).length === count, 'and no window was made')
    ok(JSON.stringify(await ids(torn)) === '["tear-b"]', 'the window still holds its tab')
    ok((await selected(torn)) === 'tear-b', 'in front')
    // Escape mid-drag: nothing moves, nothing changes.
    await carry(torn, 'tear-b', 44, { release: false })
    ok(await until(async () => (await tearState()).phase === 'window', 3000), 'the only tab tears off again')
    const c1 = (await tearState()).cancels
    await torn.keyboard.press('Escape')
    ok(await until(async () => (await tearState()).cancels === c1 + 1, 3000), 'Escape cancels it')
    await torn.mouse.up()
    await ghostGone('the only tab, Escape')
    ok((await tearState()).moves === dropped.moves, 'its window was not moved')
    ok(JSON.stringify(await ids(torn)) === '["tear-b"]' && (await selected(torn)) === 'tear-b', 'and still holds its tab, in front')
    // ITS SNAP BACK: out, then back over its own strip, and released there.
    const tornStrip = await torn.locator(strip).boundingBox()
    const home = await carry(torn, 'tear-b', 44, { release: false })
    ok(await until(async () => (await tearState()).phase === 'window', 3000), 'the only tab tears off for a snap back')
    ok(await until(ghostUp, 3000), 'its ghost follows')
    const a1 = (await tearState()).attaches
    await torn.mouse.move(home.x + 20, tornStrip.y + tornStrip.height / 2, { steps: 8 })
    ok(await until(async () => (await tearState()).attaches === a1 + 1, 3000), 'held over its own strip, it attaches again')
    await ghostGone('the only tab snapped back')
    await torn.mouse.up()
    await sleep(300)
    ok((await tearState()).moves === dropped.moves, 'its window was not moved')
    ok(JSON.stringify(await ids(torn)) === '["tear-b"]' && (await selected(torn)) === 'tear-b', 'it still holds its tab, in front')
    // THE WINDOW LOSING THE FOCUS cancels it (spec 1.6): nothing moves.
    await carry(torn, 'tear-b', 44, { release: false })
    ok(await until(async () => (await tearState()).phase === 'window', 3000), 'the only tab tears off once more')
    const c2 = (await tearState()).cancels
    await torn.evaluate(() => window.dispatchEvent(new Event('blur')))
    ok(await until(async () => (await tearState()).cancels === c2 + 1, 3000), 'the window losing the focus cancels it')
    await torn.mouse.up()
    await ghostGone('the only tab, blur')
    ok((await tearState()).moves === dropped.moves, 'its window was not moved')
    ok(JSON.stringify(await ids(torn)) === '["tear-b"]' && (await selected(torn)) === 'tear-b', 'and it still holds its tab, in front')

    // Nothing asks on the way out.
    for (const p of app.windows()) await p.evaluate(() => window.prism.setDirty(false)).catch(() => {})
  } finally {
    await app.close().catch(() => {})
    for (const d of [dirB, dirD, dirN]) rmSync(d, { recursive: true, force: true })
  }
}

// ATTACH INTO ANY WINDOW (tab tear-off step 4, owner, 2026-10-29; spec
// section 1, points 4, 5 and 7). A torn tab over ANOTHER Prism window's strip
// attaches there live (that strip opens a gap at the slot under it), a drop
// commits it there, moving away tears it off again, Escape puts everything
// back, and a window's only tab dropped there merges and its window closes.
// Every window is parked at the same place, so main is told where window 2
// PRETENDS to be (`__e2eTearAt`, an offset from where the source is read), and
// the source page's pointer is aimed at window 2's strip through that offset:
// the same page-pointer mapping as tabTear.
export async function tabAttachScenario(fixtures) {
  console.log('tabs: a torn tab attaches into another window')
  const dirA = join(fixtures, 'attach-a')
  const dirB = join(fixtures, 'attach-b')
  for (const d of [dirA, dirB]) {
    rmSync(d, { recursive: true, force: true })
    mkdirSync(d, { recursive: true })
  }
  writeFileSync(join(dirA, 'a1.txt'), 'a1')
  writeFileSync(join(dirB, 'b1.txt'), 'b1')
  writeTabs({
    active: 0,
    tabs: [
      explorerTab('att-home', fixtures, fixtures, true),
      explorerTab('att-a', dirA, dirA, false),
      explorerTab('att-b', dirB, dirB, false)
    ]
  })
  const env = { PRISM_E2E_HOME: join(fixtures, 'code'), PRISM_E2E_SPARE: '1' }
  const { app, win } = await launchWith(env, dirA, true)
  const strip = '[role="tablist"]'
  const ids = (page) => page.locator(`${strip} [data-tab-id]`).evaluateAll((els) => els.map((e) => e.getAttribute('data-tab-id')))
  const selected = (page) =>
    page.locator(`${strip} [data-tab-id]`).evaluateAll((els) =>
      els.find((e) => e.querySelector('[role="tab"]')?.getAttribute('aria-selected') === 'true')?.getAttribute('data-tab-id') ?? null
    )
  const tearState = () => app.evaluate(() => globalThis.__e2eTear())
  const held = (id) => app.evaluate((_e, t) => globalThis.__e2eTabHeld(t), id)
  /** A window's frame: where its page's (0, 0) is inside it. */
  const frameOf = (id) =>
    app.evaluate(({ BrowserWindow }, i) => {
      const w = BrowserWindow.fromId(i)
      const b = w.getBounds()
      const c = w.getContentBounds()
      return { x: c.x - b.x, y: c.y - b.y }
    }, id)
  // Window 2 pretends to sit here, relative to where a source is read.
  const OFF = { x: 120, y: 260 }
  /** A point in window 2's page, as a point in `fromId`'s page (unplaced: read at 0, 0). */
  const aim = async (fromId, toId, p) => {
    const [f, t] = [await frameOf(fromId), await frameOf(toId)]
    return { x: p.x + OFF.x + t.x - f.x, y: p.y + OFF.y + t.y - f.y }
  }
  /** Press a tab by its middle and pull it fully out of the strip (not released). */
  const tearOff = async (page, id) => {
    const b = await page.locator(`${strip} [data-tab-id="${id}"]`).boundingBox()
    const x = b.x + b.width / 2
    const y = b.y + b.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x, y + 44, { steps: 14 })
    return { x, y: y + 44 }
  }
  const spareReady = async () => ok(await until(async () => (await tearState()).spare?.ready === true, 15000), 'the spare window is warm')
  const incoming = (page) => page.locator('[data-tab-incoming]').count()
  try {
    await win.waitForSelector(`${strip} [data-tab-id="att-b"]`, { timeout: 15000 })
    await win.waitForSelector(FOLDER_LIST, { timeout: 15000 })
    // WINDOW 2, with two tabs of its own.
    const win2 = await openSecondWindow(app)
    await win2.waitForSelector(`${strip} [data-tab-role]`, { timeout: 10000 })
    await win2.locator(`${strip} [aria-label="New tab"]`).click()
    ok(await until(async () => (await ids(win2)).length === 2, 5000), 'window 2 has two tabs')
    const list0 = await e2eWindows(app)
    const one = list0.find((w) => w.first)
    const two = list0.find((w) => !w.first)
    ok(!!one && !!two, 'two windows of the session')
    await app.evaluate((_e, [i, at]) => globalThis.__e2eTearAt(i, at), [two.id, OFF])
    let reported = null
    ok(
      await until(async () => !!(reported = await app.evaluate((_e, i) => globalThis.__e2eStrip(i), two.id)), 5000),
      `every window reports its strip to main (${JSON.stringify(reported)})`
    )
    const view = await win.evaluate(() => ({ w: innerWidth, h: innerHeight }))
    ok(view.h > OFF.y + 140 && view.w > OFF.x + 400, `window 1 is big enough to aim at window 2's strip through it (${JSON.stringify(view)})`)
    await spareReady()
    const spareKey = (await tearState()).spare?.key

    // INTO WINDOW 2'S STRIP, at the slot between its two tabs. Tab A in front
    // of window 1: it stays in front there until the drop (owner, 2026-10-30).
    const w2tabs = await ids(win2)
    const second = await win2.locator(`${strip} [data-tab-id="${w2tabs[1]}"]`).boundingBox()
    const between = { x: second.x + 6, y: second.y + second.height / 2 }
    await win.locator(`${strip} [data-tab-id="att-a"] [role="tab"]`).click()
    ok(await until(async () => (await selected(win)) === 'att-a', 3000), 'tab A in front of window 1')
    const w2front = await selected(win2)
    await tearOff(win, 'att-a')
    ok(await until(async () => (await tearState()).phase === 'float', 3000), 'tab A tears off window 1')
    ok(await until(async () => (await tearState()).shown === true, 5000), 'only its ghost follows the pointer')
    const t0 = await tearState()
    ok(t0.ghostWin?.visible === true && t0.spare?.visible === false, `the ghost shown, the floating window hidden (${JSON.stringify({ g: t0.ghostWin, s: t0.spare })})`)
    const at = await aim(one.id, two.id, between)
    await win.mouse.move(at.x, at.y, { steps: 10 })
    ok(await until(async () => (await tearState()).over === two.key, 3000), "held over window 2's strip, it attaches there, live")
    const live = await tearState()
    ok(live.phase === 'float' && live.enters === t0.enters + 1 && live.attaches === t0.attaches, `as a hover in that strip, not a snap back (${JSON.stringify(live)})`)
    ok(live.shown === false && live.ghost === null, 'the ghost has gone: that strip draws the tab')
    ok(await until(async () => (await tearState()).ghostWin?.visible === false, 3000), 'its window hidden')
    const floatingVisible = await app.evaluate(
      ({ BrowserWindow }, page) => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.id === page)?.isVisible() ?? null,
      live.spare?.page
    )
    ok(floatingVisible === false, `hidden, not just moved (${floatingVisible})`)
    ok(await until(async () => (await incoming(win2)) === 1, 3000), "window 2's strip draws the tab")
    ok(await until(async () => (await tearState()).slot === 1, 3000), `at the slot under the pointer (${(await tearState()).slot})`)
    const gap = await win2
      .locator(`${strip} [data-tab-id="${w2tabs[1]}"]`)
      .evaluate((el) => getComputedStyle(el).transform)
    ok(/matrix\(1, 0, 0, 1, (?!0[,)])[\d.]+/.test(gap), `and its neighbour makes room (${gap})`)
    ok((await ids(win)).includes('att-a'), `window 1 still holds it until the drop (${await ids(win)})`)
    ok((await selected(win)) === 'att-a', `in front there still (${await selected(win)})`)
    ok((await selected(win2)) === w2front, "and window 2's front has not changed either")
    await win.mouse.up()
    ok(
      await until(async () => JSON.stringify(await ids(win2)) === JSON.stringify([w2tabs[0], 'att-a', w2tabs[1]]), 5000),
      `dropped, it lands in window 2 at that slot, by the same id (${await ids(win2)})`
    )
    ok(await until(async () => (await selected(win2)) === 'att-a', 3000), 'selected there')
    ok(await until(async () => !(await ids(win)).includes('att-a'), 3000), 'window 1 lost it')
    ok(await until(async () => (await selected(win)) === 'att-b', 3000), `and only now does its neighbour take window 1's front (${await selected(win)})`)
    let list = await e2eWindows(app)
    ok(list.length === 2, `no window was made (${list.length})`)
    ok(list.find((w) => w.key === two.key)?.tabs.includes('att-a') && !list.find((w) => w.first)?.tabs.includes('att-a'), 'in main as well')
    ok(await until(async () => (await incoming(win2)) === 0, 3000), 'and the gap is filled, not drawn twice')
    const after1 = await tearState()
    ok(after1.merges === t0.merges + 1 && after1.phase === 'idle', `one merge (${JSON.stringify(after1)})`)
    ok(after1.spare?.key === spareKey, 'the floating window is the spare again')
    ok(after1.ghostWin?.visible === false && after1.ghost === null, 'and the ghost is hidden')
    // THE SAME TAB: its grants were never let go, and its folder watch works
    // in window 2.
    ok((await held('att-a')).released === false, 'its grants were never let go')
    ok(await until(async () => (await listRow(win2, 'a1.txt').count()) > 0, 10000), 'window 2 shows its folder')
    ok(await until(async () => (await held('att-a')).watching, 5000), 'its folder is watched')
    writeFileSync(join(dirA, 'arrived-after-attach.txt'), 'new')
    ok(
      await until(async () => (await listRow(win2, 'arrived-after-attach.txt').count()) > 0, 10000),
      'a file made in its folder appears in window 2'
    )

    // HOVER, THEN AWAY AGAIN: it tears off again (the same hysteresis).
    await spareReady()
    const w2now = await ids(win2)
    // What window 1 looks like before this carry: Escape must give exactly this back.
    const order1 = await ids(win)
    const front1 = await selected(win)
    await tearOff(win, 'att-b')
    ok(await until(async () => (await tearState()).phase === 'float', 3000), 'tab B tears off window 1')
    ok(await until(async () => (await tearState()).shown === true, 5000), 'its ghost follows the pointer')
    const t1 = await tearState()
    const end = await win2.locator(`${strip} [data-tab-id="${w2now[0]}"]`).boundingBox()
    const first = { x: end.x + 6, y: end.y + end.height / 2 }
    const over = await aim(one.id, two.id, first)
    await win.mouse.move(over.x, over.y, { steps: 10 })
    ok(await until(async () => (await tearState()).over === two.key, 3000), "over window 2's strip it attaches")
    ok(await until(async () => (await incoming(win2)) === 1, 3000), 'and window 2 draws it')
    ok(await until(async () => (await tearState()).ghostWin?.visible === false, 3000), 'the ghost hides there')
    await win.mouse.move(over.x, over.y + 70, { steps: 8 })
    ok(
      await until(async () => {
        const s = await tearState()
        return s.over === null && s.leaves === t1.leaves + 1 && s.phase === 'float' && s.shown === true
      }, 3000),
      'pulled away again, it tears off again, the ghost back'
    )
    const again = await tearState()
    ok(again.ghostWin?.visible === true && again.spare?.visible === false, `its window shown again, the floating window still hidden (${JSON.stringify({ g: again.ghostWin, s: again.spare })})`)
    ok(await until(async () => (await incoming(win2)) === 0, 3000), "and window 2's gap closes")
    // ESCAPE OVER WINDOW 2: everything back where it was.
    await win.mouse.move(over.x, over.y, { steps: 8 })
    ok(await until(async () => (await tearState()).over === two.key, 3000), 'back over window 2, it attaches again')
    const c0 = (await tearState()).cancels
    await win.keyboard.press('Escape')
    ok(await until(async () => (await tearState()).cancels === c0 + 1, 3000), 'Escape cancels it there')
    ok(await until(async () => (await tearState()).ghostWin?.visible === false, 3000), 'and the ghost stays hidden')
    await win.mouse.up()
    await sleep(400)
    ok((await tearState()).phase === 'idle', 'the carry is over')
    ok(await until(async () => (await incoming(win2)) === 0, 3000), "window 2's gap closes")
    ok(JSON.stringify(await ids(win2)) === JSON.stringify(w2now), `window 2 is as it was (${await ids(win2)})`)
    ok(JSON.stringify(await ids(win)) === JSON.stringify(order1), `window 1 has the tab back in its place (${await ids(win)})`)
    ok((await selected(win)) === front1, 'and the tab in front is the one that was')
    ok((await e2eWindows(app)).length === 2, 'no window was made')

    // A RIGHT-CLICK OVER WINDOW 2 cancels as well (review 2026-10-30).
    await spareReady()
    await tearOff(win, 'att-b')
    ok(await until(async () => (await tearState()).shown === true, 5000), 'tab B tears off for a right-click over window 2')
    await win.mouse.move(over.x, over.y, { steps: 10 })
    ok(await until(async () => (await tearState()).over === two.key, 3000), 'over window 2 it attaches')
    ok(await until(async () => (await incoming(win2)) === 1, 3000), 'window 2 draws it')
    const rc0 = (await tearState()).cancels
    await win.mouse.down({ button: 'right' })
    ok(await until(async () => (await tearState()).cancels === rc0 + 1, 3000), 'a right-click there cancels it')
    await win.mouse.up({ button: 'right' })
    await win.mouse.up()
    await sleep(400)
    ok(await until(async () => (await incoming(win2)) === 0, 3000), "window 2's gap closes")
    ok(JSON.stringify(await ids(win2)) === JSON.stringify(w2now), `window 2 is as it was (${await ids(win2)})`)
    ok(JSON.stringify(await ids(win)) === JSON.stringify(order1), `window 1 has the tab back (${await ids(win)})`)

    // WINDOW 2 HIDDEN UNDER THE DRAG (review 2026-10-30): the tab tears out of
    // its strip, a hidden window takes nothing, and shown again it takes it.
    await spareReady()
    await tearOff(win, 'att-b')
    ok(await until(async () => (await tearState()).shown === true, 5000), 'tab B tears off again')
    await win.mouse.move(over.x, over.y, { steps: 10 })
    ok(await until(async () => (await tearState()).over === two.key, 3000), 'over window 2 it attaches')
    const h0 = await tearState()
    await app.evaluate(({ BrowserWindow }, i) => BrowserWindow.fromId(i)?.hide(), two.id)
    ok(
      await until(async () => {
        const s = await tearState()
        return s.over === null && s.leaves === h0.leaves + 1 && s.shown === true
      }, 3000),
      'window 2 hidden: the tab tears out of its strip, the ghost back'
    )
    await win.mouse.move(over.x + 2, over.y, { steps: 2 })
    await sleep(500)
    ok((await tearState()).enters === h0.enters, 'a hidden window takes nothing')
    await app.evaluate(({ BrowserWindow }, i) => BrowserWindow.fromId(i)?.showInactive(), two.id)
    ok(await until(async () => (await tearState()).over === two.key, 3000), 'shown again, it takes the tab')
    const hc0 = (await tearState()).cancels
    await win.keyboard.press('Escape')
    ok(await until(async () => (await tearState()).cancels === hc0 + 1, 3000), 'Escape cancels it')
    await win.mouse.up()
    await sleep(400)
    ok(await until(async () => (await incoming(win2)) === 0, 3000), "window 2's gap closes")
    ok(JSON.stringify(await ids(win)) === JSON.stringify(order1), `window 1 has the tab back (${await ids(win)})`)

    // THE ONLY TAB: a third window's one tab over window 2's strip; Escape
    // first (everything stays), then a drop (it merges, the window closes).
    const win3 = await openSecondWindow(app)
    await win3.waitForSelector(`${strip} [data-tab-role]`, { timeout: 10000 })
    list = await e2eWindows(app)
    const three = list.find((w) => w.key !== one.key && w.key !== two.key)
    ok(list.length === 3 && !!three && three.tabs.length === 1, `a third window with one tab (${JSON.stringify(list.map((w) => w.tabs))})`)
    const only = three.tabs[0]
    const w2before = await ids(win2)
    const last = await win2.locator(`${strip} [data-tab-id="${w2before.at(-1)}"]`).boundingBox()
    const atEnd = { x: last.x + last.width - 4, y: last.y + last.height / 2 }
    const aimed = await aim(three.id, two.id, atEnd)
    // Carried as a tab (owner, 2026-10-30: "it should be the tab you drag"):
    // the ghost follows, its window stays. That window is in front (the
    // newest), and every parked window is read at the same place, so it lies
    // over window 2's strip, as a maximized one would on screen: its body
    // hides nothing while its tab is carried (review 2026-10-30), and window 2
    // comes to the front as the tab enters its strip.
    await tearOff(win3, only)
    ok(await until(async () => (await tearState()).phase === 'window', 3000), 'the only tab tears off')
    ok((await tearState()).front === three.key, `its own window is in front (${(await tearState()).front})`)
    ok(await until(async () => (await tearState()).shown === true, 5000), 'its ghost follows the pointer')
    ok((await tearState()).ghostWin?.visible === true, 'the ghost window shown')
    const rz0 = (await tearState()).raises
    await win3.mouse.move(aimed.x, aimed.y, { steps: 10 })
    ok(await until(async () => (await tearState()).over === two.key, 3000), "over window 2's strip, under its own window, its tab attaches there")
    ok((await tearState()).raises === rz0 + 1 && (await tearState()).front === two.key, `and window 2 comes to the front (${(await tearState()).front})`)
    ok(await until(async () => (await tearState()).ghostWin?.visible === false, 3000), 'the ghost hides: that strip draws the tab')
    ok(await until(async () => (await incoming(win2)) === 1, 3000), 'window 2 draws it')
    ok((await tearState()).moves === 0, 'and no window was moved')
    await win3.keyboard.press('Escape')
    ok(await until(async () => (await tearState()).phase === 'idle', 3000), 'Escape ends it')
    await win3.mouse.up()
    await sleep(400)
    ok(await until(async () => (await incoming(win2)) === 0, 3000), "window 2's gap closes")
    ok(JSON.stringify(await ids(win2)) === JSON.stringify(w2before), 'window 2 is as it was')
    ok(JSON.stringify(await ids(win3)) === JSON.stringify([only]), 'the third window keeps its tab')
    ok((await selected(win3)) === only, 'in front')
    ok((await e2eWindows(app)).length === 3, 'and stays open')
    ok((await tearState()).moves === 0, 'and was not moved')
    const m0 = (await tearState()).merges
    await tearOff(win3, only)
    ok(await until(async () => (await tearState()).phase === 'window', 3000), 'the only tab tears off again')
    ok(await until(async () => (await tearState()).shown === true, 5000), 'the ghost follows it')
    await win3.mouse.move(aimed.x, aimed.y, { steps: 10 })
    ok(await until(async () => (await tearState()).over === two.key, 3000), "and attaches to window 2's strip")
    ok(await until(async () => (await tearState()).ghostWin?.visible === false, 3000), 'the ghost hidden there')
    ok(await until(async () => (await tearState()).slot === w2before.length, 3000), `at the end (${(await tearState()).slot})`)
    await win3.mouse.up()
    ok(
      await until(async () => JSON.stringify(await ids(win2)) === JSON.stringify([...w2before, only]), 5000),
      `dropped, it is window 2's, by the same id (${await ids(win2)})`
    )
    ok(await until(async () => (await selected(win2)) === only, 3000), 'selected there')
    ok(await until(async () => (await e2eWindows(app)).length === 2, 5000), 'and its emptied window closed')
    ok((await tearState()).merges === m0 + 1, 'one merge')
    ok((await tearState()).moves === 0, 'no window was moved')
    ok((await tearState()).ghostWin?.visible === false, 'and the ghost is hidden')
    ok((await held(only)).released === false, "the merged tab's grants were never let go")
    ok(
      await until(() => {
        const s = sessionFile()
        return s?.windows?.length === 2 && s.windows.some((w) => w.tabs.some((t) => t.id === only))
      }, 5000),
      'the session file has it in window 2, and no entry for the closed window'
    )

    // OVERLAPPING WINDOWS: the one focused most recently wins. Window 2 now
    // pretends to sit exactly over window 1, strip over strip.
    await app.evaluate((_e, [i, at]) => globalThis.__e2eTearAt(i, at), [two.id, { x: 0, y: 0 }])
    await spareReady()
    const homeBox = await win.locator(`${strip} [data-tab-id="att-home"]`).boundingBox()
    const stripY = homeBox.y + homeBox.height / 2
    let z0 = await tearState()
    const pulled = await tearOff(win, 'att-b')
    ok(await until(async () => (await tearState()).phase === 'float', 3000), 'tab B tears off for the overlap')
    await win.mouse.move(pulled.x, stripY, { steps: 8 })
    ok(
      await until(async () => (await tearState()).over === two.key, 3000),
      'focused last (and the newer), window 2 is in front: its strip takes the tab'
    )
    ok((await tearState()).attaches === z0.attaches, 'not the source strip under it')
    await win.keyboard.press('Escape')
    await win.mouse.up()
    ok(await until(async () => (await tearState()).phase === 'idle', 3000), 'Escape puts it back')
    await app.evaluate((_e, i) => globalThis.__e2eFocused(i), one.id)
    await spareReady()
    z0 = await tearState()
    const pulled2 = await tearOff(win, 'att-b')
    ok(await until(async () => (await tearState()).phase === 'float', 3000), 'tab B tears off again')
    ok((await tearState()).front === one.key, `window 1, focused last, is in front (${(await tearState()).front})`)
    await win.mouse.move(pulled2.x, stripY, { steps: 8 })
    ok(
      await until(async () => (await tearState()).attaches === z0.attaches + 1, 3000),
      'so its own strip takes the tab back'
    )
    ok((await tearState()).enters === z0.enters, 'and window 2 was not entered')
    await win.mouse.up()
    await sleep(400)
    ok((await ids(win)).includes('att-b'), 'tab B is in window 1')

    // WINDOW 2 RELOADS UNDER THE HOVER (review 2026-10-30): the tab tears out
    // of its strip, and the reloaded page takes it only once it has restored
    // its tabs. Window 2 focused last, so it is in front of window 1 again.
    await app.evaluate((_e, i) => globalThis.__e2eFocused(i), two.id)
    const w2kept = await ids(win2)
    await spareReady()
    const pulled3 = await tearOff(win, 'att-b')
    ok(await until(async () => (await tearState()).phase === 'float', 3000), 'tab B tears off for the reload')
    await win.mouse.move(pulled3.x, stripY, { steps: 8 })
    ok(await until(async () => (await tearState()).over === two.key, 3000), 'window 2, focused last, takes it')
    const r0 = await tearState()
    await app.evaluate(({ BrowserWindow }, i) => BrowserWindow.fromId(i)?.webContents.reload(), two.id)
    ok(
      await until(async () => {
        const s = await tearState()
        return s.leaves === r0.leaves + 1 && s.shown === true
      }, 3000),
      'window 2 reloading: the tab tears out of its strip'
    )
    ok(
      await until(async () => (await tearState()).over === two.key, 15000),
      'restored, it takes the tab again'
    )
    ok(
      await until(async () => JSON.stringify(await ids(win2)) === JSON.stringify(w2kept), 5000),
      `with every tab it had back first (${await ids(win2)})`
    )
    const rl0 = (await tearState()).cancels
    await win.keyboard.press('Escape')
    ok(await until(async () => (await tearState()).cancels === rl0 + 1, 3000), 'Escape cancels it')
    await win.mouse.up()
    await sleep(400)
    ok((await ids(win)).includes('att-b'), 'tab B is in window 1 again')
    ok(JSON.stringify(await ids(win2)) === JSON.stringify(w2kept), 'window 2 is as it was')

    // Nothing asks on the way out.
    for (const p of app.windows()) await p.evaluate(() => window.prism.setDirty(false)).catch(() => {})
  } finally {
    await app.close().catch(() => {})
    for (const d of [dirA, dirB]) rmSync(d, { recursive: true, force: true })
  }
}

/** Every window close or app quit from here on is refused and counted, so a
 *  check can see whether a key tried to put Prism away (#14). */
async function catchCloses(app) {
  await app.evaluate(({ app: a, BrowserWindow }) => {
    globalThis.__e2eCloses = 0
    const hold = (e) => {
      e.preventDefault()
      globalThis.__e2eCloses += 1
    }
    globalThis.__e2eCloseHold = hold
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.on('close', hold)
    a.on('before-quit', hold)
  })
}
const closesCaught = (app) => app.evaluate(() => globalThis.__e2eCloses ?? 0)
/** Let the windows close again, so the scenario's own teardown works. */
const releaseCloses = (app) =>
  app.evaluate(({ app: a, BrowserWindow }) => {
    const hold = globalThis.__e2eCloseHold
    if (!hold) return
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.removeListener('close', hold)
    a.removeListener('before-quit', hold)
    globalThis.__e2eCloseHold = null
  })

// ESCAPE NEVER CLOSES PRISM (#14, owner, 2026-11-01: "escape should not
// interact with app close"). In the plain viewer and the Explorer it does
// nothing to the window; it still closes a context menu and a dialog, and it
// cancels a rename, each without the window going.
export async function escapeKeepsOpenScenario(fixtures) {
  console.log('escape: never closes Prism, still closes what is open')
  const dir = join(fixtures, 'escape-open')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  for (const n of ['one.txt', 'two.txt']) writeFileSync(join(dir, n), `escape ${n}\n`)
  const { app, win } = await launch(join(dir, 'one.txt'))
  const row = (suffix) => win.locator(`[data-testid="browse-list"] [data-browse-path$="${suffix}" i]`).first()
  const press = async (times = 2) => {
    for (let i = 0; i < times; i += 1) {
      await win.keyboard.press('Escape')
      await sleep(120)
    }
    await sleep(400)
  }
  try {
    await win.waitForSelector('[role="tablist"] [data-tab-role]', { timeout: 10000 })
    await sleep(800)
    await catchCloses(app)

    // THE PLAIN VIEWER: the file is open, nothing else is up.
    await win.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : null))
    await press(3)
    ok((await closesCaught(app)) === 0, 'Escape in the plain viewer leaves the window open')

    // THE EXPLORER LIST: the viewer steps back to its folder.
    await toList(win)
    ok(await until(async () => (await row('two.txt').count()) === 1, 10000), 'the Explorer shows the folder')
    await row('two.txt').locator('.browse-name-text').click()
    await win.locator('[data-testid="browse-list"]').focus()
    await press(3)
    ok((await closesCaught(app)) === 0, 'Escape in the Explorer leaves the window open')

    // A CONTEXT MENU: Escape closes it, and only it.
    await row('two.txt').locator('.browse-name-text').click({ button: 'right' })
    ok(await until(async () => (await win.locator('[role="menu"]').count()) > 0, 5000), 'a right-click opens the menu')
    await press(1)
    ok(await until(async () => (await win.locator('[role="menu"]').count()) === 0, 3000), 'Escape closes the menu')
    ok((await closesCaught(app)) === 0, 'and not the window')

    // A RENAME: Escape cancels it, and the name stays.
    await row('two.txt').locator('.browse-name-text').click()
    await win.keyboard.press('F2')
    const name = win.locator('.browse-list input[aria-label="New name"]')
    ok(await until(async () => (await name.count()) === 1, 5000), 'F2 asks for a new name')
    await name.fill('renamed.txt')
    await press(1)
    ok(await until(async () => (await name.count()) === 0, 3000), 'Escape cancels the rename')
    ok(existsSync(join(dir, 'two.txt')) && !existsSync(join(dir, 'renamed.txt')), 'and the file keeps its name')
    ok((await closesCaught(app)) === 0, 'and the window stays open')

    // A DIALOG: Escape answers Cancel.
    await row('two.txt').locator('.browse-name-text').click()
    await win.keyboard.press('Delete')
    const ask = win.getByRole('dialog', { name: 'Delete two.txt?', exact: true })
    ok(await until(async () => (await ask.count()) === 1, 5000), 'Del asks to delete')
    await press(1)
    ok(await until(async () => (await ask.count()) === 0, 3000), 'Escape closes the dialog')
    ok(existsSync(join(dir, 'two.txt')), 'and keeps the file')
    // More Escapes, with the dialog gone, land on the app behind it.
    await press(2)
    ok((await closesCaught(app)) === 0, 'and the window stays open after every Escape')
  } finally {
    await releaseCloses(app).catch(() => {})
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

// SETTINGS AS THE LAST TAB (review, 2026-10-28): putting Settings away with
// the gear when it is the only tab closes the window, like any last tab; it
// used to leave an empty window with no tabs.
export async function settingsLastTabScenario(fixtures) {
  console.log('tabs: the gear on Settings as the last tab closes Prism')
  const { app, win } = await launch(join(fixtures, 'README.md'))
  const strip = '[role="tablist"]'
  try {
    await win.waitForSelector(`${strip} [data-tab-role]`, { timeout: 10000 })
    const gear = win.locator('[aria-label="Settings"]')
    await gear.click()
    ok(
      await until(async () => (await gear.getAttribute('aria-pressed')) === 'true', 6000, 50),
      'the gear opens Settings'
    )
    // Close every other tab, leaving Settings alone in the strip.
    for (let i = 0; i < 8 && (await win.locator(`${strip} [data-tab-role]`).count()) > 1; i += 1) {
      const other = win.locator(`${strip} [data-tab-role]:not([data-tab-role="settings"])`).first()
      if (!(await other.count())) break
      await other.hover()
      await other.locator('[data-tab-close]').click()
      await sleep(300)
    }
    const left = await win.locator(`${strip} [data-tab-role]`).count()
    ok(left <= 1, `only Settings is left (${left} tab)`)
    // ESCAPE NEVER CLOSES THE WINDOW (#14, owner, 2026-11-01): Escape on
    // Settings as the last tab leaves it there, and the window open.
    await catchCloses(app)
    await win.keyboard.press('Escape')
    await win.keyboard.press('Escape')
    await sleep(500)
    ok((await closesCaught(app)) === 0, 'Escape on Settings as the last tab does not close the window')
    ok(
      (await gear.getAttribute('aria-pressed')) === 'true' &&
        (await win.locator(`${strip} [data-tab-role="settings"]`).count()) === 1,
      'and Settings stays open'
    )
    await releaseCloses(app)
    await app.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && /index\.html/.test(x.webContents.getURL()))
      w?.once('close', (e) => {
        e.preventDefault()
        globalThis.__e2eSettingsLastClosed = true
      })
    })
    await gear.click()
    ok(
      await until(async () => await app.evaluate(() => globalThis.__e2eSettingsLastClosed === true), 3000, 50),
      'the gear on the last tab closes the window'
    )
  } finally {
    await app.close().catch(() => {})
  }
}

export async function tabsScenario(fixtures) {
  console.log('tabs')
  const otherRoot = OTHER_ROOT
  let { app, win } = await launch(join(fixtures, 'README.md'))
  const strip = '[role="tablist"]'
  // Keep the legacy project-flow assertions scoped to closeable tabs. The
  // pinned Explorer is always present and has its own browser scenario.
  const tabRows = () => win.locator(`${strip} [data-tab-role]:not([data-pinned]) [role="tab"]`)
  try {
    // The strip is there from the first tab, so the + is always reachable.
    await win.waitForSelector(strip, { timeout: 10000 })
    ok((await win.locator(`${strip} [data-pinned] [role="tab"]`).count()) === 1, 'one pinned Explorer stays in the strip')
    ok((await tabRows().count()) === 1, 'one folder still shows as a tab')
    // The + no longer opens a dialog, so the suite can actually press it: a tab
    // arrives rooted at the user's own folder, with nothing to answer first.
    await win.locator(`${strip} [aria-label="New tab"]`).click()
    await sleep(700)
    ok((await tabRows().count()) === 2, 'the + spawns a tab without a dialog')
    // Rooted where "New tabs open in" says. The profile is SEEDED with the
    // fixtures folder (seedProfile: so the bundled index never scans a real
    // home), so that is the folder to expect. This used to assert /Users/ and
    // call it "the user folder", which passed on the owner's machine only
    // because the repo lives under C:\Users; on a CI runner (D:\a\...) the same
    // correct behaviour failed (#164). Waited for, not slept for: the tab exists
    // at once and its folder is resolved a moment later.
    const seeded = join(ROOT, '.e2e', 'fixtures').toLowerCase()
    let where = ''
    for (let i = 0; i < 40 && where.toLowerCase() !== seeded; i += 1) {
      where = (await tabRows().last().getAttribute('title')) ?? ''
      if (where.toLowerCase() !== seeded) await sleep(250)
    }
    ok(where.toLowerCase() === seeded, `and roots it at the folder "New tabs open in" names (said: "${where}")`)
    await win.locator(`${strip} [aria-label^="Close"]`).last().click()
    await sleep(400)
    ok((await tabRows().count()) === 1, 'and it closes again')

    // A SUBFOLDER of an open root, opened as a project, is a tab of its own,
    // rooted there (owner, 2026-09-04, reversing 2026-09-01): separate folders
    // are separate tabs, and only the exact root folds. The tab it did not
    // land in is left exactly as it was. A FOLDER, since 2026-09-22: a file
    // from outside goes to the Explorer tab and makes no project at all.
    await handoff(join(fixtures, 'code'))
    await win.waitForSelector(strip, { timeout: 10000 })
    ok(await until(async () => (await tabRows().count()) === 2), 'a subfolder opened as a project is a tab of its own')
    ok(
      /\\code$/i.test((await tabRows().last().getAttribute('title')) ?? ''),
      'rooted at the subfolder'
    )
    ok(
      /fixtures$/i.test((await tabRows().first().getAttribute('title')) ?? ''),
      'and the tab above it keeps ITS root'
    )
    // TAB WIDTH (#216; owner, 2026-09-23: "fixed size or dynamic ... the user
    // can pick", then "call it dynamic ... have dynamic be the default"). Three
    // tabs are up here - the pinned Explorer, "fixtures" and "code" - with
    // labels of different lengths; what is measured is each tab's box.
    const measureTabs = (attr) =>
      win.evaluate(
        ([s, a]) => [...document.querySelectorAll(`${s} [${a}]`)].map((el) => ({ w: Math.round(el.getBoundingClientRect().width * 10) / 10, label: el.textContent ?? '' })),
        [strip, attr]
      )
    // DYNAMIC, the default: each tab as wide as its label.
    const dyn = await measureTabs('data-tab-dynamic')
    const fixturesTab = dyn.find((b) => /fixtures/i.test(b.label))
    const codeTab = dyn.find((b) => /\bcode\b/i.test(b.label))
    ok(
      !!fixturesTab && !!codeTab && fixturesTab.w > codeTab.w + 10,
      `by default each tab is as wide as its name (${JSON.stringify(dyn)})`
    )
    // Picked at the top of Settings > Style as a user would; Settings is a tab
    // here, so Ctrl+W puts it away again. Prism's rows are marked by their
    // label (`for="tab-width"`), and the two segment names are unique there.
    const pickTabWidth = async (name) => {
      const seg = (await gotoPref(win, 'tab-width')).getByRole('button', { name, exact: true })
      await seg.scrollIntoViewIfNeeded()
      await seg.click()
      await win.keyboard.press('Control+w')
      await sleep(400)
    }
    await pickTabWidth('Fixed')
    const fixed = (await measureTabs('data-tab-fixed')).map((b) => b.w)
    ok(
      fixed.length >= 3 && new Set(fixed).size === 1,
      `with Fixed every tab is the same width, the pinned one included (${fixed.join(' / ')})`
    )
    ok(fixed[0] >= 104 && fixed[0] <= 124, `a fixed width, not a content one (${fixed[0]}px)`)
    await pickTabWidth('Dynamic')
    ok((await measureTabs('data-tab-dynamic')).length >= 3, 'and Dynamic puts the names back in charge')
    await win.locator(`${strip} [aria-label^="Close"]`).last().click()
    await sleep(400)

    // A second root, opened deliberately - a genuine sibling, since a
    // subfolder is no longer a second root at all.
    await handoff(otherRoot)
    ok(await until(async () => (await tabRows().count()) === 2), 'a second root opens a second tab')
    const labels = await tabRows().allTextContents()
    ok(labels.some((l) => /other/.test(l)), 'the new tab is named for its folder')

    // Reordering is a POINTER drag inside the strip (2026-08-23), not an HTML5
    // one: press the second tab, travel left past the first tab's middle,
    // release. The order flips and nothing else moves.
    {
      const before = await tabRows().allTextContents()
      const a = await tabRows().first().boundingBox()
      const b = await tabRows().last().boundingBox()
      await win.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
      await win.mouse.down()
      await win.mouse.move(a.x + 6, b.y + b.height / 2, { steps: 12 })
      await win.mouse.up()
      await sleep(400)
      const after = await tabRows().allTextContents()
      ok(
        after[0] === before[before.length - 1] && after.length === before.length,
        `dragging a tab left reorders the strip (${before.join('|')} -> ${after.join('|')})`
      )
      // ...and back, so the rest of the scenario sees the order it expects.
      const a2 = await tabRows().first().boundingBox()
      const b2 = await tabRows().last().boundingBox()
      await win.mouse.move(a2.x + a2.width / 2, a2.y + a2.height / 2)
      await win.mouse.down()
      await win.mouse.move(b2.x + b2.width - 6, a2.y + a2.height / 2, { steps: 12 })
      await win.mouse.up()
      await sleep(400)
      ok(
        (await tabRows().allTextContents()).join('|') === before.join('|'),
        'and dragging it back restores the order'
      )
    }

    // Switching: the tree and the viewer both follow. Point the first tab back
    // at its README first, then switch AWAY and back, so this tests the
    // switch rather than what the last handoff happened to leave on screen.
    // (By its tree row: a file handed over goes to the Explorer tab now.)
    await tabRows().first().click()
    await viewFile(win, 'README.md')
    await sleep(400)
    await tabRows().last().click()
    await sleep(300)
    await tabRows().first().click()
    await sleep(400)
    ok(
      (await viewing(win))?.includes('README.md') ?? false,
      'switching back restores that tab file'
    )
    ok((await win.locator('.p-md h1').count()) >= 1, 'and its viewer')
    await win.screenshot({ path: join(SHOTS, 'tabs.png') })

    // A file from a root already open makes no tab either (2026-09-22): it is
    // the Explorer's, and the project is left as it was.
    await handoff(join(fixtures, 'notes.txt'))
    ok(
      await until(async () => (await win.locator(`${strip} [data-pinned] [role="tab"]`).getAttribute('aria-selected')) === 'true'),
      'a file from an open root comes up in the Explorer tab'
    )
    ok((await tabRows().count()) === 2, 'and no project tab is made for it')
    await tabRows().first().click()
    await sleep(300)

    // The remembered folder still applies. Explorer ignores the legacy
    // terminal-first setting until the user explicitly opens a project.
    await win.evaluate((dir) => {
      localStorage.setItem('prism.newtab.mode', 'folder')
      localStorage.setItem('prism.newtab.folder', dir)
      localStorage.setItem('prism.newtab.show', 'terminal')
    }, join(fixtures, 'code'))
    await win.keyboard.press('Control+t')
    await sleep(800)
    ok(
      (await tabRows().count()) === 3 &&
        ((await tabRows().last().textContent()) ?? '').includes('code'),
      'a new tab roots at the remembered folder'
    )
    await win.waitForSelector('[data-testid="folder-browser"]', { timeout: 15000 })
    ok(true, 'and opens as Explorer despite a legacy terminal-first setting')
    await win.evaluate(() => {
      localStorage.setItem('prism.newtab.mode', 'home')
      localStorage.setItem('prism.newtab.show', 'file')
    })
    await win.locator(`${strip} [aria-label^="Close"]`).last().click()
    await sleep(500)
    ok((await tabRows().count()) === 2, 'and closes again')

    // The close question is one rule and no setting (#154): only unsaved
    // text asks (the agent question went with the terminal, 2026-10-26).
    // A tab with nothing unsaved closes immediately.
    // Aim Ctrl+W at the code tab, so the fixtures tab (which the rest of the
    // scenario leans on) stays put.
    await tabRows().last().click()
    await sleep(300)
    await win.keyboard.press('Control+w')
    await sleep(400)
    ok((await win.locator('[role="dialog"]').count()) === 0, 'a tab with nothing unsaved does not ask for confirmation')
    ok((await tabRows().count()) === 1, 'Ctrl+W closes the ordinary tab immediately')
    // recreate the second tab, restoring the order the flow below expects.
    // The SIBLING root, not a subfolder: a subfolder folds into the tab that
    // holds it now and would leave the strip with one tab, not two.
    await handoff(otherRoot)
    await win.waitForSelector(strip, { timeout: 10000 })
    await sleep(400)

    // Closing back to one leaves the strip, and the tab, in place.
    await win.locator(`${strip} [aria-label^="Close"]`).last().click()
    await sleep(400)
    ok((await tabRows().count()) === 1, 'closing back to one tab keeps the strip')
  } finally {
    await app.close()
  }

  // ...and the strip survives a restart. Two roots, then relaunch the same
  // profile without forgetting them.
  await sleep(900)
  ;({ app, win } = await launch(join(fixtures, 'README.md')))
  try {
    // Two roots means two ROOTS: the sibling, since a subfolder now folds into
    // the tab that already holds it.
    await handoff(otherRoot)
    await win.waitForSelector(strip, { timeout: 10000 })
    await sleep(700) // the save is on a 400ms debounce
  } finally {
    await app.close()
  }
  await sleep(900)
  ;({ app, win } = await launch(join(fixtures, 'README.md'), true))
  try {
    await win.waitForSelector(strip, { timeout: 10000 })
    ok((await tabRows().count()) === 2, 'the strip comes back after a restart')
  } finally {
    await app.close()
  }

  // Explorer-opens-a-file WITH saved tabs to restore: the file's folder must
  // REMEMBER TABS, OFF (owner, 2026-09-22: "Prism should also have the option
  // to not remember tabs"). Written where main reads it at startup, the window
  // preferences store; a cold start then opens the Explorer tab alone, and the
  // saved strip is left as it was, so switching it back on loses nothing.
  const prefDir = join(PROFILE, 'window-preferences')
  const prefFile = join(prefDir, `${createHash('sha256').update('prism.tabs.remember').digest('hex')}.json`)
  mkdirSync(prefDir, { recursive: true })
  writeFileSync(prefFile, JSON.stringify({ key: 'prism.tabs.remember', value: 'off' }))
  await sleep(900)
  ;({ app, win } = await launch(join(fixtures, 'code'), true))
  try {
    await win.waitForSelector(strip, { timeout: 10000 })
    await sleep(1200)
    const roots = await tabRows().evaluateAll((els) => els.map((e) => e.getAttribute('title') ?? ''))
    ok(
      roots.length === 1 && /[\\/]code$/i.test(roots[0]),
      `with Remember tabs off, only what Prism was opened with comes back (${JSON.stringify(roots)})`
    )
    ok((await win.locator(`${strip} [data-pinned] [role="tab"]`).count()) === 1, 'beside the Explorer tab')
    const saved = JSON.parse(readFileSync(join(PROFILE, 'tabs.json'), 'utf8'))
    ok(saved.tabs.length >= 2, `and last time's tabs are still saved (${saved.tabs.length})`)
    await settingsPage(win, 'explorer')
    await win.waitForSelector('[role="switch"][aria-label="Reopen tabs at start"]', { timeout: 8000 })
    ok(
      (await win.locator('[role="switch"][aria-label="Reopen tabs at start"]').getAttribute('aria-checked')) === 'false',
      'Settings > Explorer shows Reopen tabs at start switched off'
    )
    // Back on, the way a user would, so the scenarios after this one restore
    // as they always did: the window's own store mirrors every prism.* key back
    // into main's at the next launch, so deleting the file alone undoes nothing.
    await win.locator('[role="switch"][aria-label="Reopen tabs at start"]').click()
    ok(
      await until(async () => {
        try {
          return JSON.parse(readFileSync(prefFile, 'utf8')).value === 'on'
        } catch {
          return false
        }
      }, 5000),
      'and switching it back on is written where main reads it'
    )
  } finally {
    await app.close()
  }

  // Explorer-opens-a-file WITH saved tabs to restore: the new tab's root must
  // survive the restore traffic. This raced once: the first restored tab's
  // report replaced main's root set while the file was still in flight, its
  // listing was refused, and the sidebar cached "can't read". Since
  // 2026-09-22 the file lands in the Explorer tab, which grants its folder per
  // tab as it walks there - the same race, a different grant, so the same
  // question: is the folder listed and the file selected in it.
  await sleep(900)
  ;({ app, win } = await launch(join(fixtures, 'code', 'nested', 'level-two', 'buried.py'), true))
  try {
    await win.waitForSelector(strip, { timeout: 10000 })
    ok(
      await until(async () =>
        /buried\.py$/i.test(
          (await win.evaluate(() => document.querySelector('[data-testid="browse-list"] [aria-selected="true"]')?.getAttribute('data-browse-path') ?? '')) ?? ''
        )
      ),
      'a file opened alongside restored tabs is listed in its folder, and selected'
    )
    ok(
      !((await win.locator('[data-testid="folder-browser"]').first().textContent()) ?? '').includes("can't read"),
      'and the Explorer does not claim the folder is unreadable'
    )
  } finally {
    await app.close()
  }
}

/** Which app region a point of the window is: the nearest element at or above
 *  it that says, as Chromium resolves drag over no-drag. */
const regionAt = (win, x, y) =>
  win.evaluate(
    ([px, py]) => {
      for (let el = document.elementFromPoint(px, py); el; el = el.parentElement) {
        const r = getComputedStyle(el).getPropertyValue('-webkit-app-region').trim()
        if (r === 'drag' || r === 'no-drag') return r
      }
      return 'none'
    },
    [x, y]
  )

export async function titleBarScenario(fixtures) {
  // NO TITLE BAR (#250; owner, 2026-10-02: "normal prism should also have no
  // titlebar option", Prism Terminal's #91): Hidden puts the panel toggle, the
  // tabs and the bar's buttons in ONE row, and Shown is the window as it was.
  console.log('the title bar setting')
  const { app, win } = await launch(join(fixtures, 'README.md'))
  const box = (sel) =>
    win.evaluate((s) => {
      const r = document.querySelector(s)?.getBoundingClientRect()
      return r ? { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom } : null
    }, sel)
  try {
    await win.waitForSelector('[role="tablist"]', { timeout: 10000 })
    // The panel toggle belongs to the Explorer's places panel, so the check is
    // made on the folder list (the viewer has no panel to toggle).
    await toList(win)
    // SHOWN, the default: the bar, its wordmark, and the strip under it.
    const shownBar = await box('[data-title-bar]')
    const shownStrip = await box('[role="tablist"]')
    const shownWork = await box('.browse-workspace')
    ok(
      (await win.locator('[data-title-bar]:not([data-title-bar="tabs"])').count()) === 1 &&
        (await win.locator('[data-title-bar] [data-wordmark]').count()) === 1,
      'by default the title bar is shown, wordmark and all'
    )
    ok(!!shownBar && !!shownStrip && shownStrip.y >= shownBar.b - 1, `and the tabs sit under it (bar ${JSON.stringify(shownBar)}, strip ${JSON.stringify(shownStrip)})`)
    ok(
      (await win.locator('[data-title-bar] [data-panel-toggle]').count()) === 1,
      'the panel toggle is in the bar'
    )

    await setTitleBar(win, 'hidden')
    ok(
      (await win.evaluate(() => localStorage.getItem('prism.window.titleBar'))) === 'hidden',
      'Hidden is remembered under prism.window.titleBar'
    )
    // HIDDEN: one row, toggle first, the strip, the buttons last.
    const row = '[data-title-bar="tabs"]'
    ok(await until(async () => (await win.locator(row).count()) === 1, 5000), 'Hidden draws one row')
    ok((await win.locator('[data-title-bar]').count()) === 1, 'and no title bar beside it')
    ok((await win.locator('[data-wordmark]').count()) === 0, 'with no wordmark')
    const rowBox = await box(row)
    const toggle = await box(`${row} [data-panel-toggle]`)
    const strip = await box(`${row} [role="tablist"]`)
    const winButtons = await win.evaluate((s) =>
      [...document.querySelectorAll(`${s} [data-window-button]`)].map((b) => b.getBoundingClientRect().right), row)
    const cog = await box(`${row} [aria-label="Settings"]`)
    const width = await win.evaluate(() => window.innerWidth)
    ok(!!toggle && !!strip && toggle.r <= strip.x + 1 && toggle.x < 16, `the toggle comes first (${JSON.stringify(toggle)})`)
    ok(!!strip && strip.y <= 1 && strip.b <= rowBox.b + 1, `the tabs are in the top row (${JSON.stringify(strip)})`)
    ok(
      winButtons.length === 3 && Math.max(...winButtons) > width - 20 && !!cog && cog.r <= Math.min(...winButtons),
      `the cog and then the window buttons end the row (${winButtons.join(', ')} of ${width})`
    )
    // The settings page starts right under the row: it kept the 68px of title
    // bar plus tabs and left a band (owner, 2026-10-03).
    await win.click(`${row} [aria-label="Settings"]`)
    const page = await until(async () => {
      const p = await box('[data-settings-page]')
      return p && Math.abs(p.y - rowBox.b) <= 1 ? p : null
    }, 3000, 50)
    ok(!!page, `the settings page starts under the one row (${JSON.stringify(await box('[data-settings-page]'))} vs row bottom ${rowBox.b})`)
    await win.click(`${row} [aria-label="Settings"]`)
    await until(async () => !(await box('[data-settings-page]')), 3000, 50)
    const hiddenWork = await box('.browse-workspace')
    ok(
      !!hiddenWork && !!shownWork && hiddenWork.y < shownWork.y - 20,
      `the workspace gains the bar's height (${shownWork?.y} -> ${hiddenWork?.y})`
    )
    // The handle: the strip's empty space drags the window; a tab, the + and
    // every button do not.
    const plus = await box(`${row} [aria-label="New tab"]`)
    const emptyX = Math.round((plus.r + (cog?.x ?? width)) / 2)
    const emptyY = Math.round(rowBox.y + rowBox.h / 2)
    ok(
      (await win.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('[role="tablist"]'), [emptyX, emptyY])) &&
        (await regionAt(win, emptyX, emptyY)) === 'drag',
      'the row\'s empty space is the window\'s drag handle'
    )
    const firstTab = await box(`${row} [data-tab-role] [role="tab"]`)
    const regions = {
      tab: await regionAt(win, firstTab.x + firstTab.w / 2, firstTab.y + firstTab.h / 2),
      plus: await regionAt(win, plus.x + plus.w / 2, plus.y + plus.h / 2),
      toggle: await regionAt(win, toggle.x + toggle.w / 2, toggle.y + toggle.h / 2),
      cog: await regionAt(win, cog.x + cog.w / 2, cog.y + cog.h / 2),
      close: await regionAt(win, Math.max(...winButtons) - 10, emptyY)
    }
    ok(Object.values(regions).every((r) => r === 'no-drag'), `tabs and buttons are not handles (${JSON.stringify(regions)})`)
    // However many tabs fill the strip, a handle is left before the buttons.
    const spacer = await box(`${row} [data-drag-spacer]`)
    ok(
      !!spacer && spacer.w >= 40 && (await regionAt(win, spacer.x + spacer.w / 2, emptyY)) === 'drag',
      `a handle that tabs never fill sits before the buttons (${JSON.stringify(spacer)})`
    )
    await win.screenshot({ path: join(SHOTS, 'titlebar-hidden.png') })

    // The toggle and Ctrl+B still pin the places panel, from the row.
    const sidebarHidden = async () => String((await win.locator(FOLDER_LIST).getAttribute('data-places-hidden')) === 'true')
    const pressed = () => win.locator(`${row} [data-panel-toggle]`).getAttribute('aria-pressed')
    ok((await sidebarHidden()) === 'false' && (await pressed()) === 'true', 'the panel starts pinned open')
    await win.click(`${row} [data-panel-toggle]`)
    ok(await until(async () => (await sidebarHidden()) === 'true'), 'the row\'s toggle collapses it')
    ok((await pressed()) === 'false', 'and says so (aria-pressed)')
    await win.keyboard.press('Control+b')
    ok(await until(async () => (await sidebarHidden()) === 'false'), 'Ctrl+B pins it open again')
    ok((await pressed()) === 'true', 'and the toggle follows')

    // Reordering still works with the strip in the title row.
    await handoff(OTHER_ROOT)
    const tabRows = () => win.locator(`${row} [data-tab-role]:not([data-pinned]) [role="tab"]`)
    ok(await until(async () => (await tabRows().count()) === 2), 'a second project tab arrives in the row')
    {
      const before = await tabRows().allTextContents()
      const a = await tabRows().first().boundingBox()
      const b = await tabRows().last().boundingBox()
      await win.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
      await win.mouse.down()
      await win.mouse.move(a.x + 6, b.y + b.height / 2, { steps: 12 })
      await win.mouse.up()
      await sleep(400)
      const after = await tabRows().allTextContents()
      ok(after[0] === before[1] && after[1] === before[0], `dragging a tab in the title row reorders it (${before.join('|')} -> ${after.join('|')})`)
    }

    // SHOWN again is the window exactly as before.
    await setTitleBar(win, 'shown')
    ok(await until(async () => (await win.locator(row).count()) === 0, 5000), 'Shown takes the one row away')
    ok((await win.locator('[data-title-bar] [data-wordmark]').count()) === 1, 'and the bar and its wordmark come back')
    const backWork = await box('.browse-workspace')
    ok(!!backWork && Math.abs(backWork.y - shownWork.y) < 1, `with the workspace where it was (${backWork?.y} vs ${shownWork.y})`)
  } finally {
    // The profile is shared: never leave a later scenario a hidden bar.
    await win.evaluate(() => localStorage.removeItem('prism.window.titleBar')).catch(() => {})
    await app.close()
  }
}
