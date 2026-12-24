/** The e2e's scenarios for startup, Win+E, the folder handler and standby. Run through run.mjs, which holds the order. */
import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { connect as netConnect } from 'node:net'
import electronPath from 'electron'
import { mkdirSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import {
  diagHas,
  e2eWindows,
  explorerTab,
  FOLDER_LIST,
  launch,
  MAIN,
  NO_INDEX,
  offscreen,
  ok,
  powershell,
  processCount,
  PROFILE,
  PROFILE_NAME,
  quitForLog,
  readDiag,
  ROOT,
  seedPreferences,
  sessionFile,
  sleep,
  startApp,
  until,
  winEHelper,
  winELaunch,
  writeTabs,
  zipWhere
} from '../harness.mjs'

/**
 * THE WINDOW APPEARS FAST (#189). Every launch used to spend about 900 ms with
 * the main process's UI thread blocked, before the first frame: the window
 * border helper was a PowerShell started with a held-open stdin pipe, and the
 * first such start in Electron's main process stalls that long. Measured on
 * this machine: 1,188 ms from process start to a visible window before, 369 ms
 * after. The bound below sits between the two with room either side, so it
 * does not flake on a slower day and still fails the moment anything puts a
 * stall like that back on the startup path. What is measured is the app's own
 * clocks: process creation (main) to first contentful paint (the page).
 */
export async function startupScenario(fixtures) {
  console.log('startup time')
  const times = []
  for (let i = 0; i < 3; i++) {
    const { app, win } = await launch(join(fixtures, 'README.md'))
    try {
      const t0 = await app.evaluate(() => process.getCreationTime())
      await win.waitForSelector('.browse-viewer-toolbar', { timeout: 45000 })
      const p = await win.evaluate(() => ({
        origin: performance.timeOrigin,
        fcp: performance.getEntriesByType('paint').find((e) => e.name === 'first-contentful-paint')?.startTime ?? -1
      }))
      if (p.fcp >= 0) times.push(Math.round(p.origin - t0 + p.fcp))
    } finally {
      await app.close()
    }
  }
  times.sort((a, b) => a - b)
  const median = times[Math.floor(times.length / 2)]
  ok(times.length === 3, `three launches measured (${times.join(', ')} ms)`)
  ok(median < 800, `the window shows its first frame within 800 ms of the process starting (median ${median} ms; it was about 1,190 before #189)`)
}

/**
 * OPEN FOLDERS FROM OTHER APPS (#393): Windows' folder verb runs the helper,
 * which starts Prism with `--win-e=<id> --browse=<folder>`. Prism answers on
 * the helper's pipe ("started", then the id once the browser shows) and the
 * Explorer lands on that folder: in the pinned Explorer tab when there is one,
 * in a new one when the strip is empty. The pipe here is the helper's
 * stand-in; nothing is registered with Windows.
 */
export async function folderOpenScenario(fixtures) {
  console.log('a folder opened from another app lands in the Explorer (#393)')
  const dir = join(fixtures, 'folderopen', 'a folder & more')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'inside.txt'), 'here\n')
  const helper = winEHelper
  for (const [label, tabs] of [
    ['the pinned Explorer', { active: 0, tabs: [explorerTab('fixture-explorer', fixtures, fixtures, true)] }],
    ['an empty strip', { active: 0, tabs: [] }]
  ]) {
    const id = randomUUID()
    const { lines, server } = await helper(id)
    let app
    try {
      writeTabs(tabs)
      app = await startApp({ args: [`--win-e=${id}`, `--browse=${dir}`], env: NO_INDEX })
      const win = await app.firstWindow()
      await offscreen(app)
      ok(
        await until(async () => (await zipWhere(win).catch(() => '')).toLowerCase() === dir.toLowerCase(), 20000),
        `${label}: the Explorer shows the folder (${await zipWhere(win).catch(() => '?')})`
      )
      ok(await until(async () => lines.includes(id), 15000), `${label}: the helper got started and ready (${lines.map((l) => l.replace(id, '<id>')).join(' / ')})`)
      ok(lines[0] === `${id} started`, `${label}: "started" came first`)
    } finally {
      await app?.close().catch(() => {})
      server.close()
    }
  }
}

/** Prism's own MAIN processes on the e2e profile: an electron.exe whose
 *  command line names the profile and that is no Chromium child (those carry
 *  `--type=`). The retired Win+E windows were one each (their profiles sat
 *  under this one). -1 when PowerShell cannot say. */
function prismMainCount() {
  try {
    return (
      Number(
        powershell(
          `(Get-CimInstance Win32_Process -Filter "Name='electron.exe'" | Where-Object { $_.CommandLine -like '*${PROFILE_NAME}*' -and $_.CommandLine -notlike '*--type=*' } | Measure-Object).Count`
        ).trim()
      ) || 0
    )
  } catch {
    return -1
  }
}

/**
 * WIN+E WHILE PRISM RUNS OPENS A WINDOW IN THE SAME PROCESS (tab tear-off
 * step 2, 2026-10-29; review finding #12). It used to start a whole second
 * Prism on a profile of its own (`explorerWindow.ts`, retired). Now the
 * running Prism opens a new window: the folder verb's at the folder it
 * names, a plain Win+E's at "Folder for new tabs". Its page answers the
 * helper as the second process's did ("started" at once, the id once the
 * folder shows), there is never a second Prism process, and the first
 * window keeps its own folder. The cold start's route is folderOpen's.
 */
export async function folderOpenRunningScenario(fixtures) {
  console.log('Win+E and the folder verb while Prism runs open a window in the same process')
  const dir = join(fixtures, 'folderopen', 'a folder & more')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'inside.txt'), 'here\n')
  const newTabs = join(fixtures, 'folderopen', 'new tabs here')
  mkdirSync(newTabs, { recursive: true })
  writeFileSync(join(newTabs, 'fresh.txt'), 'new\n')
  // A plain Win+E's window lands at the folder for new tabs; put back after.
  seedPreferences(PROFILE, { 'prism.newtab.mode': 'folder', 'prism.newtab.folder': newTabs })
  writeTabs({ active: 0, tabs: [explorerTab('fixture-explorer', fixtures, fixtures, true)] })
  const servers = []
  let app
  try {
    app = await startApp({ env: NO_INDEX })
    const win = await app.firstWindow()
    await win.waitForLoadState('domcontentloaded')
    await offscreen(app)
    ok(
      await until(async () => (await e2eWindows(app)).some((w) => w.first && w.restored), 15000),
      'Prism is up: one window, restored'
    )
    ok(await until(() => prismMainCount() === 1, 8000, 500), `one Prism process to begin with (${prismMainCount()})`)
    for (const [label, browse, expected] of [
      ['the folder verb', dir, dir],
      ['a plain Win+E', null, newTabs]
    ]) {
      const id = randomUUID()
      const { lines, server } = await winEHelper(id)
      servers.push(server)
      const before = (await e2eWindows(app)).length
      const appeared = app.waitForEvent('window', { timeout: 20000 }).catch(() => null)
      await winELaunch(id, browse)
      const page = await appeared
      ok(!!page, `${label}: a new window opened in the running Prism`)
      if (!page) continue
      await page.waitForLoadState('domcontentloaded').catch(() => {})
      await offscreen(app)
      let list = []
      ok(
        await until(async () => {
          list = await e2eWindows(app)
          return list.length === before + 1
        }, 10000),
        `${label}: one window more (${list.length})`
      )
      ok(list.some((w) => w.winE === id && !w.first), `${label}: main holds it as the window for this request`)
      ok(
        await until(async () => (await zipWhere(page).catch(() => '')).toLowerCase() === expected.toLowerCase(), 20000),
        `${label}: the new window shows ${basename(expected)} (${await zipWhere(page).catch(() => '?')})`
      )
      ok(
        await until(async () => lines.includes(id), 15000),
        `${label}: the helper got started and ready (${lines.map((l) => l.replace(id, '<id>')).join(' / ')})`
      )
      ok(lines[0] === `${id} started`, `${label}: "started" came first`)
      ok(await until(() => prismMainCount() === 1, 8000, 500), `${label}: still ONE Prism process, no second one (${prismMainCount()})`)
      ok(
        (await zipWhere(win).catch(() => '')).toLowerCase() === fixtures.toLowerCase(),
        `${label}: the first window keeps its own folder (${await zipWhere(win).catch(() => '?')})`
      )
    }
  } finally {
    await app?.close().catch(() => {})
    for (const server of servers) server.close()
    seedPreferences(PROFILE, { 'prism.newtab.mode': 'folder', 'prism.newtab.folder': join(ROOT, '.e2e', 'fixtures') })
  }
}

/**
 * WIN+E WHILE PRISM RUNS, THE RISKY PATHS (step 2 review, 2026-10-29):
 * - two presses at once (for two folders; the same place rides on one
 *   window since 2026-11-06): two requests pending and two windows loading
 *   together, each answered by its own window;
 * - a window closed before it answers lets go of the helper's pipe at once
 *   (it opened File Explorer 45 s later, with no visible cause);
 * - a Win+E window focused last never becomes what the next cold start
 *   opens: the first window's strip leads the session file after a quit.
 */
export async function winERunningEdgesScenario(fixtures) {
  console.log('Win+E while Prism runs: two at once, a window closed before it answers, the session after a quit')
  const dir = join(fixtures, 'folderopen', 'a folder & more')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'inside.txt'), 'here\n')
  writeTabs({ active: 0, tabs: [explorerTab('fixture-explorer', fixtures, fixtures, true)] })
  const servers = []
  let app
  try {
    app = await startApp({ env: NO_INDEX })
    const win = await app.firstWindow()
    await win.waitForLoadState('domcontentloaded')
    await offscreen(app)
    ok(
      await until(async () => (await e2eWindows(app)).some((w) => w.first && w.restored), 15000),
      'Prism is up: one window, restored'
    )
    // Two presses at once.
    const pair = []
    for (let i = 0; i < 2; i++) {
      const id = randomUUID()
      const helper = await winEHelper(id)
      servers.push(helper.server)
      pair.push({ id, ...helper })
    }
    // Two FOLDERS (2026-11-06): two presses for the same place now ride on
    // one window (hotkeyRepeat), so the two-windows-at-once path is two
    // folder-verb opens of different folders.
    const dir2 = join(fixtures, 'folderopen', 'another folder')
    mkdirSync(dir2, { recursive: true })
    await Promise.all(pair.map(({ id }, i) => winELaunch(id, i ? dir2 : dir)))
    let list = []
    ok(
      await until(async () => {
        list = await e2eWindows(app)
        await offscreen(app)
        return pair.every(({ id }) => list.some((w) => w.winE === id))
      }, 20000),
      `two presses at once: a window for each (${list.length} windows)`
    )
    for (const [i, { id, lines }] of pair.entries())
      ok(
        await until(() => lines.includes(id), 20000),
        `press ${i + 1}: answered by its own window (${lines.map((l) => l.replace(id, '<id>')).join(' / ')})`
      )
    // A window closed before it answers. Closed from main the moment main
    // holds it, before its page can load; if the page still won the race the
    // check says so rather than passing on nothing.
    const id = randomUUID()
    const helper = await winEHelper(id)
    servers.push(helper.server)
    // A third folder: a press for one just opened would ride on its window.
    const dir3 = join(fixtures, 'folderopen', 'a third folder')
    mkdirSync(dir3, { recursive: true })
    const launched = winELaunch(id, dir3)
    let closedAt = 0
    await until(async () => {
      closedAt = await app
        .evaluate(({ BrowserWindow }, request) => {
          const r = globalThis.__e2eWindows().find((w) => w.winE === request)
          if (!r) return 0
          BrowserWindow.fromId(r.id)?.destroy()
          return Date.now()
        }, id)
        .catch(() => 0)
      return closedAt > 0
    }, 15000, 20)
    await launched
    ok(closedAt > 0, 'a window closed before it answers: main held one for the request')
    ok(
      await until(() => helper.pipe.closedAt > 0, 5000, 50),
      `a window closed before it answers: the helper's pipe is let go at once (${helper.pipe.closedAt ? helper.pipe.closedAt - closedAt + ' ms' : 'still open'}; ${helper.lines.includes(id) ? 'the page had answered first' : 'unanswered'})`
    )
    // The session after a quit: a Win+E window focused LAST still ranks
    // below the first window. The windows are unfocusable under --e2e, so the
    // focus is main's own event, as Windows would send it.
    const { id: lastId } = pair[1]
    await app.evaluate(({ BrowserWindow }, request) => {
      const r = globalThis.__e2eWindows().find((w) => w.winE === request)
      if (r) BrowserWindow.fromId(r.id)?.emit('focus')
    }, lastId)
    await sleep(700) // tabs.json saves on a 400ms debounce
    // A REAL quit: the harness's close is app.exit, which skips before-quit,
    // so every window would look closed one by one and drop its entry.
    await quitForLog(app)
    app = null
    const saved = sessionFile()
    ok(
      (saved?.windows?.length ?? 0) >= 3,
      `the quit keeps every window's entry (${saved?.windows?.length ?? 'no file'})`
    )
    ok(
      !!saved?.tabs?.some((t) => t.id === 'fixture-explorer'),
      `a Win+E window focused last does not lead the session file (${(saved?.tabs ?? []).map((t) => t.root).join(', ')})`
    )
  } finally {
    await app?.close().catch(() => {})
    for (const server of servers) server.close()
  }
}

/* ----- startup, the hotkey, standby and the spare (owner, 2026-11-06) ----- */

/** Every Prism process on the e2e profile: how many, and their memory (MB):
 *  the private working set (Task Manager's Memory column) and private bytes. */
function prismMemory() {
  try {
    const out = powershell(
      `$ids = @(Get-CimInstance Win32_Process -Filter "Name='electron.exe'" | Where-Object { $_.CommandLine -like '*${PROFILE_NAME}*' } | ForEach-Object { [int]$_.ProcessId }); ` +
        `$p = @(Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $ids -contains [int]$_.IDProcess }); ` +
        `'{0} {1} {2}' -f $ids.Count, (($p | Measure-Object WorkingSetPrivate -Sum).Sum), (($p | Measure-Object PrivateBytes -Sum).Sum)`
    ).trim()
    const [n, ws, pb] = out.split(/\s+/).map(Number)
    return { processes: n, privateWsMb: Math.round(ws / 1048576), privateMb: Math.round(pb / 1048576) }
  } catch {
    return { processes: -1, privateWsMb: -1, privateMb: -1 }
  }
}
/** Chromium children of the e2e profile of one `--type` (renderer, gpu-process...). */
const childCount = (type) => processCount('electron.exe', `*${PROFILE_NAME}*--type=${type}*`)
/** CPU seconds a process has used so far (kernel + user), or -1. */
function cpuSeconds(pid) {
  try {
    const out = powershell(`$p = Get-CimInstance Win32_Process -Filter "ProcessId=${pid}"; [double]($p.KernelModeTime + $p.UserModeTime) / 1e7`).trim()
    return Number(out)
  } catch {
    return -1
  }
}
/** The hotkey pipe of the e2e profile (src/main/wakePipe.ts names it the same way). */
const wakePipe = () =>
  `\\\\.\\pipe\\PrismWake.${createHash('sha256').update(PROFILE.replace(/[\\/]+$/, '').toLowerCase(), 'utf8').digest('hex').slice(0, 24)}`
/** A request over the hotkey pipe, as the helper sends it: Prism's answer. */
const pipeRequest = (request) =>
  new Promise((resolve) => {
    const s = netConnect(wakePipe(), () => s.write(JSON.stringify(request) + '\n'))
    let text = ''
    s.on('data', (c) => (text += c.toString()))
    s.on('close', () => resolve(text))
    s.on('error', () => resolve('error'))
  })
/** The Close window button of a page's title bar. */
const closeWindowButton = (win) => win.locator('[data-title-bar] [aria-label="Close window"]')

/**
 * STARTUP AND HOTKEY LOGGING (owner, 2026-11-06; the audit: "it doesn't record
 * startup time or the hotkey path"). A cold start on a Win+E request writes a
 * session line with the OS start of the process, the ms before it, and why;
 * one `startup` line with every mark up to the helper told; `win-e` lines for
 * the request. A press while it runs is a `second-instance` line and a warm
 * `win-e`. A launch that loses the lock says so with its pid. A page-stall
 * names its window. A real quit carries its reason.
 */
export async function startupLogScenario(fixtures) {
  console.log('the log says how a start went: session, startup, win-e, lock-lost, quit')
  writeTabs({ active: 0, tabs: [explorerTab('fixture-explorer', fixtures, fixtures, true)] })
  const id = randomUUID()
  const helper = await winEHelper(id)
  const servers = [helper.server]
  let app
  try {
    app = await startApp({ args: [`--win-e=${id}`], env: NO_INDEX })
    const win = await app.firstWindow()
    await offscreen(app)
    ok(await until(() => helper.lines.includes(id), 20000), 'the cold start answers its Win+E request')
    const session = await diagHas((l) => l.k === 'session')
    ok(
      !!session && session.created > 0 && session.bootMs >= 0 && session.reason === 'win-e' && session.winE === id.slice(0, 8),
      `the session line has the OS start, the boot ms and the reason (${JSON.stringify(session && { created: session.created, bootMs: session.bootMs, reason: session.reason, winE: session.winE })})`
    )
    const start = await diagHas((l) => l.k === 'startup' && l.reason === 'win-e')
    const marks = ['ready', 'made', 'readyToShow', 'shown', 'listed', 'winEAck']
    ok(
      !!start && marks.every((m) => typeof start[m] === 'number') && start.from === 0 && !start.partial,
      `one startup line with every mark as up-ms (${JSON.stringify(start && Object.fromEntries(['ready', 'made', 'readyToShow', 'shown', 'listed', 'restored', 'winEAck', 'shownMs', 'listedMs', 'winEMs'].map((k) => [k, start[k]])))})`
    )
    ok(!!start && start.made <= start.shown && start.shown <= start.winEAck, 'its marks are in order: made, shown, then the helper told')
    const short = id.slice(0, 8)
    ok(!!(await diagHas((l) => l.k === 'win-e' && l.ev === 'received' && l.id === short && l.path === 'cold' && l.via === 'argv')), 'the request is a received win-e line, cold, from argv')
    ok(!!(await diagHas((l) => l.k === 'win-e' && l.ev === 'acked' && l.id === short && typeof l.ms === 'number')), 'and an acked line with its ms')
    ok(!!(await diagHas((l) => l.k === 'win-e' && l.ev === 'shown' && l.id === short && typeof l.ms === 'number')), 'and a shown line with its ms')

    // A PRESS WHILE IT RUNS: a second-instance line and a warm win-e line.
    const id2 = randomUUID()
    const helper2 = await winEHelper(id2)
    servers.push(helper2.server)
    await winELaunch(id2, null)
    ok(await until(() => helper2.lines.includes(id2), 20000), 'a press while Prism runs is answered')
    await offscreen(app)
    ok(!!(await diagHas((l) => l.k === 'second-instance' && l.winE === id2.slice(0, 8))), 'it is a second-instance line naming the request')
    ok(!!(await diagHas((l) => l.k === 'win-e' && l.ev === 'received' && l.id === id2.slice(0, 8) && l.path === 'warm')), 'and a warm received line')
    const lost = await diagHas((l) => l.k === 'lock-lost' && l.winE === id2.slice(0, 8))
    ok(!!lost && lost.pid > 0 && lost.pid !== session?.pid, `the process that lost the lock says so with its pid (${lost?.pid})`)

    // A PAGE-STALL NAMES ITS WINDOW: a 1.2 s busy loop in the first window.
    await win.evaluate(() =>
      setTimeout(function startupLogBusy() {
        const end = performance.now() + 1200
        while (performance.now() < end) {
          /* spin */
        }
      }, 0)
    )
    const stall = await diagHas((l) => l.k === 'page-stall' && l.ms >= 1000)
    ok(!!stall && stall.win === 'w1' && stall.hidden === false, `a page-stall says which window, and that it was seen (${JSON.stringify(stall && { win: stall.win, hidden: stall.hidden })})`)

    // A REAL QUIT: its reason.
    await quitForLog(app)
    app = null
    const quit = readDiag().at(-1)
    ok(quit?.k === 'quit' && quit.reason === 'user', `the quit line says why (${JSON.stringify(quit && { k: quit.k, reason: quit.reason })})`)
  } finally {
    await app?.close().catch(() => {})
    for (const s of servers) s.close()
  }
}

/**
 * LOW-RAM STANDBY (owner, 2026-11-06: "maybe stay hidden in a mode that
 * doesnt use much compute ram, but just a state that helps it launch a lot
 * faster"). Closing the last window leaves the process with every page gone,
 * under a memory bound and using no CPU; a Win+E press, then a plain second
 * launch, each brings a window back fast; an explicit quit still quits; with
 * "Keep Prism ready" off the last window's close quits as before. The numbers
 * (RAM before and in standby, press to window and to folder, a cold start's
 * for comparison) are printed for the record.
 */
export async function standbyScenario(fixtures) {
  console.log('standby: the last window closed leaves a light Prism that opens fast')
  writeTabs({ active: 0, tabs: [explorerTab('fixture-explorer', fixtures, fixtures, true)] })
  const env = { ...NO_INDEX, PRISM_E2E_STANDBY: '1' }
  const servers = []
  const helper = async () => {
    const id = randomUUID()
    const h = await winEHelper(id)
    servers.push(h.server)
    return { id, ...h }
  }
  /** A Win+E press: ms to the window shown (main's own line) and to the helper told. */
  const press = async (app) => {
    const h = await helper()
    const t0 = Date.now()
    const appeared = app.waitForEvent('window', { timeout: 20000 }).catch(() => null)
    const launched = winELaunch(h.id, null)
    const page = await appeared
    const windowAt = Date.now()
    await until(() => h.lines.includes(h.id), 20000, 10)
    const ackAt = Date.now()
    await launched
    await offscreen(app)
    const shown = readDiag().find((l) => l.k === 'win-e' && l.ev === 'shown' && l.id === h.id.slice(0, 8))
    return { page, id: h.id, acked: h.lines.includes(h.id), windowMs: windowAt - t0, ackMs: ackAt - t0, shownInPrismMs: shown?.ms }
  }
  let app
  try {
    // A COLD START'S PRESS, for comparison (warm disk: the suite has run Prism).
    const coldHelper = await helper()
    const c0 = Date.now()
    app = await startApp({ args: [`--win-e=${coldHelper.id}`], env })
    await until(() => coldHelper.lines.includes(coldHelper.id), 30000, 10)
    const coldAckMs = Date.now() - c0
    const win = await app.firstWindow()
    await offscreen(app)
    ok(coldHelper.lines.includes(coldHelper.id), `a cold start answers its press (${coldAckMs} ms from launch to the helper told)`)
    await sleep(3000)
    const open = prismMemory()
    console.log(`  (one window open: ${open.processes} processes, ${open.privateWsMb} MB private working set, ${open.privateMb} MB private bytes)`)

    // THE LAST WINDOW CLOSES: the process stays, the pages go.
    const child = app.process()
    await closeWindowButton(win).click()
    ok(await until(async () => (await app.evaluate(() => globalThis.__e2eStandby()).catch(() => null))?.on === true, 10000), 'closing the last window enters standby')
    await sleep(500)
    ok(child.exitCode === null, 'the process stays')
    const st = await app.evaluate(() => globalThis.__e2eStandby())
    ok(st.windows === 0, `no window is left, not even a hidden one (${st.windows})`)
    ok(await until(() => childCount('renderer') === 0, 10000, 300), `no renderer process is left (${childCount('renderer')})`)
    ok(!!(await diagHas((l) => l.k === 'standby' && l.ev === 'enter')), 'a standby line says it entered')
    const rest = await diagHas((l) => l.k === 'standby' && l.ev === 'rest', 15000)
    ok(!!rest, `and its memory once rested (${JSON.stringify(rest && { processes: rest.processes, privateMb: rest.privateMb, mainMb: rest.mainMb, gpuMb: rest.gpuMb })})`)
    await sleep(2000)
    const resting = prismMemory()
    console.log(`  (standby: ${resting.processes} processes, ${resting.privateWsMb} MB private working set, ${resting.privateMb} MB private bytes)`)
    ok(resting.privateWsMb > 0 && resting.privateWsMb < STANDBY_MAX_MB, `standby is under ${STANDBY_MAX_MB} MB private working set (${resting.privateWsMb} MB; ${open.privateWsMb} MB with one window)`)
    const cpu0 = cpuSeconds(child.pid)
    await sleep(10000)
    const cpu1 = cpuSeconds(child.pid)
    const cpuMs = Math.round((cpu1 - cpu0) * 1000)
    ok(cpu0 >= 0 && cpuMs < 300, `resting, main used ${cpuMs} ms of CPU in 10 s`)

    // A WIN+E PRESS WAKES IT.
    const p1 = await press(app)
    ok(!!p1.page && p1.acked, `a Win+E press opens a window from standby (window ${p1.windowMs} ms, folder up ${p1.ackMs} ms after the press; ${p1.shownInPrismMs} ms in Prism)`)
    ok(p1.ackMs < WAKE_MAX_MS, `the folder is up within ${WAKE_MAX_MS} ms of the press (${p1.ackMs} ms; a cold start took ${coldAckMs} ms)`)
    const wake = await diagHas((l) => l.k === 'startup' && l.reason === 'standby-wake')
    ok(!!wake && typeof wake.shownMs === 'number' && typeof wake.winEMs === 'number', `a startup line times the wake (${JSON.stringify(wake && { shownMs: wake.shownMs, listedMs: wake.listedMs, winEMs: wake.winEMs })})`)
    ok(!!(await diagHas((l) => l.k === 'win-e' && l.ev === 'received' && l.path === 'standby')), 'the press is a received line from standby')
    ok((await app.evaluate(() => globalThis.__e2eStandby())).on === false, 'and standby is over')
    const w = await e2eWindows(app)
    ok(w.length === 1 && w[0].first, `one window, as a cold start's first (${JSON.stringify(w.map((x) => ({ first: x.first, winE: x.winE })))})`)

    // OPTION (b), MEASURED FOR THE RECORD: one hidden window with its page kept.
    await app.evaluate(({ BrowserWindow }) => {
      for (const x of BrowserWindow.getAllWindows()) x.hide()
    })
    await sleep(4000)
    const hidden = prismMemory()
    const showMs = await app.evaluate(async ({ BrowserWindow }) => {
      const x = BrowserWindow.getAllWindows()[0]
      const t = Date.now()
      x.showInactive()
      await x.webContents.executeJavaScript('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))')
      return Date.now() - t
    })
    console.log(`  (option b, one hidden window kept: ${hidden.processes} processes, ${hidden.privateWsMb} MB private working set, ${hidden.privateMb} MB private bytes; shown and drawn in ${showMs} ms)`)

    // THE HELPER'S WAY (2026-11-06): the request over the hotkey pipe, no
    // second Prism process at all.
    await closeWindowButton(p1.page).click()
    ok(await until(async () => (await app.evaluate(() => globalThis.__e2eStandby()))?.on === true, 10000), 'closed again: standby')
    await sleep(6000) // rested and trimmed again
    {
      const h = await helper()
      const t = Date.now()
      const appearedP = app.waitForEvent('window', { timeout: 20000 }).catch(() => null)
      const reply = await pipeRequest({ winE: h.id })
      const pageP = await appearedP
      const windowMs = Date.now() - t
      await until(() => h.lines.includes(h.id), 20000, 10)
      const ackMs = Date.now() - t
      await offscreen(app)
      ok(reply === 'ok\n' && !!pageP && h.lines.includes(h.id), `a press over the hotkey pipe wakes it with no second process (window ${windowMs} ms, folder up ${ackMs} ms after the press)`)
      ok(ackMs < PIPE_WAKE_MAX_MS, `the folder is up within ${PIPE_WAKE_MAX_MS} ms of a pipe press (${ackMs} ms)`)
      ok(!!(await diagHas((l) => l.k === 'second-instance' && l.via === 'pipe' && l.winE === h.id.slice(0, 8))), 'it is logged as a launch over the pipe')
      ok((await pipeRequest({ winE: 'not-an-id' })) === 'no\n', 'a request that is not one is refused')
      await closeWindowButton(pageP).click()
      ok(await until(async () => (await app.evaluate(() => globalThis.__e2eStandby()))?.on === true, 10000), 'closed again: standby')
    }

    // A PLAIN SECOND LAUNCH WAKES IT TOO.
    const t0 = Date.now()
    const appeared = app.waitForEvent('window', { timeout: 20000 }).catch(() => null)
    const second = spawn(electronPath, [MAIN, `--user-data-dir=${PROFILE}`, '--e2e'], { stdio: 'ignore' })
    const page2 = await appeared
    await offscreen(app)
    ok(!!page2, `a plain launch opens a window from standby (${Date.now() - t0} ms)`)
    await new Promise((done) => {
      second.on('exit', done)
      setTimeout(done, 6000)
    })
    ok(!!(await diagHas((l) => l.k === 'startup' && l.reason === 'standby-wake' && l.via === 'launch')), 'timed as a wake from a launch')

    // AN EXPLICIT QUIT STILL QUITS.
    await quitForLog(app)
    app = null
    ok(await until(() => child.exitCode !== null, 10000, 100), 'a real quit ends the process')
    const quit = readDiag().at(-1)
    ok(quit?.k === 'quit' && quit.reason === 'user', `with its reason (${quit?.reason})`)
    await sleep(900)

    // "KEEP PRISM READY" OFF: the last window's close quits, as it always did.
    seedPreferences(PROFILE, { 'prism.standby': 'off' })
    app = await startApp({ env })
    const win3 = await app.firstWindow()
    await offscreen(app)
    await win3.waitForSelector('[data-title-bar]', { timeout: 15000 })
    await sleep(800)
    const child3 = app.process()
    await closeWindowButton(win3).click()
    ok(await until(() => child3.exitCode !== null, 10000, 100), 'with Keep Prism ready off, closing the last window quits')
    ok(readDiag().at(-1)?.reason === 'last-window', `the quit says so (${readDiag().at(-1)?.reason})`)
    app = null
  } finally {
    await app?.close().catch(() => {})
    for (const s of servers) s.close()
    seedPreferences(PROFILE, { 'prism.standby': 'on' })
  }
}
/** Standby's bound, from the measurement (2026-11-06; see standbyScenario's output). */
const STANDBY_MAX_MB = Number(process.env.PRISM_E2E_STANDBY_MAX_MB) || 60
/** A pipe press's bound to folder-up: no second process to start. */
const PIPE_WAKE_MAX_MS = Number(process.env.PRISM_E2E_PIPE_WAKE_MAX_MS) || 600
/** A wake's press to folder-up bound (the press's own second process included). */
const WAKE_MAX_MS = Number(process.env.PRISM_E2E_WAKE_MAX_MS) || 1000

/**
 * THE SPARE IS MADE WHEN PRISM IS IDLE (owner, 2026-11-06; the audit: two of
 * three real freezes were inside the spare's constructor, made on a startup
 * timer). None during startup; none while the page is busy with input; one
 * at the next quiet spell, ready; and no `window-slow` watchdog line for it
 * (it is hidden on purpose). The tear-off itself is tabTear's and tabAttach's.
 */
export async function spareScenario(fixtures) {
  console.log('the spare is built when Prism is idle, never during startup')
  writeTabs({ active: 0, tabs: [explorerTab('fixture-explorer', fixtures, fixtures, true)] })
  let app
  try {
    app = await startApp({ env: { ...NO_INDEX, PRISM_E2E_SPARE: '1' } })
    const win = await app.firstWindow()
    await win.waitForLoadState('domcontentloaded')
    await offscreen(app)
    const tear = () => app.evaluate(() => globalThis.__e2eTear())
    ok((await tear()).spare === null, 'no spare while the first window loads')
    ok(await until(async () => (await e2eWindows(app)).some((w) => w.first && w.restored), 20000), 'the first window restored')
    ok((await tear()).spare === null, 'nor the moment it has restored')
    // Busy: input every 300 ms for 3 s.
    await win.waitForSelector(FOLDER_LIST, { timeout: 15000 })
    const box = await win.locator(FOLDER_LIST).boundingBox()
    for (let i = 0; i < 10; i++) {
      await win.mouse.move(box.x + 20 + i * 5, box.y + 20 + i * 3)
      await sleep(300)
    }
    ok((await tear()).spare === null, 'nor while the page has input')
    const made = await until(async () => (await tear()).spare?.ready === true, 15000, 100)
    ok(made, `a quiet spell later, the spare is made and ready (${JSON.stringify((await tear()).spare)})`)
    await sleep(9000)
    const slow = readDiag().filter((l) => l.k === 'window-slow' || l.k === 'spare-slow')
    ok(slow.length === 0, `and no window-slow or spare-slow line about it (${JSON.stringify(slow)})`)
  } finally {
    await app?.close().catch(() => {})
  }
}
