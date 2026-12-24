/** The e2e's scenarios for the hotkeys. Run through run.mjs, which holds the order. */
import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  e2eWindows,
  explorerTab,
  inZip,
  launch,
  NO_INDEX,
  offscreen,
  ok,
  readDiag,
  SHOTS,
  sleep,
  startApp,
  until,
  viewing,
  winEHelper,
  winELaunch,
  writeTabs
} from '../harness.mjs'

/**
 * LEFT AND RIGHT BELONG TO THE VIEWER (owner, 2026-09-01).
 *
 * They used to page the folder and drive the tree, which meant a viewer that
 * wanted them had to be FOCUSED first - click into the video, then scrub - and
 * the two kinds that did want them had to be carved out of App by hand. App
 * does not handle them at all now: nothing is preventDefaulted and the keys
 * reach whichever viewer is mounted, with no click first.
 *
 * The folder is paged with Up and Down instead, which is the half of this that
 * has to keep working.
 */
export async function arrowKeysScenario(fixtures) {
  console.log('arrow keys')
  const { app, win } = await launch(join(fixtures, 'ep1.mp4'))
  const at = () => win.evaluate(() => document.querySelector('video')?.currentTime ?? -1)
  const selected = () => viewing(win)
  try {
    await win.waitForSelector('video', { timeout: 15000 })
    await win.waitForFunction(() => (document.querySelector('video')?.readyState ?? 0) >= 1, undefined, {
      timeout: 15000
    })
    // Park at the start, and PAUSED, so the clock cannot drift under the
    // assertion. The fixture clip is about 1.5s - SHORTER than one 5-second
    // seek step - so the test is that the clock MOVED, not by how much: a seek
    // past the end clamps to the duration.
    await win.evaluate(() => {
      const v = document.querySelector('video')
      v.pause()
      v.currentTime = 0
    })
    await sleep(400)
    const start = await at()
    ok(start === 0, `parked at the start (${start})`)

    // NO CLICK FIRST. This is the whole point: the video has never been
    // focused, and the key still reaches it.
    await win.keyboard.press('ArrowRight')
    await sleep(500)
    const fwd = await at()
    ok(fwd > start, `Right seeks a video forward without focusing it (${start} -> ${fwd})`)

    await win.keyboard.press('ArrowLeft')
    await sleep(500)
    const back = await at()
    ok(back < fwd, `and Left seeks it back (${fwd} -> ${back})`)

    // Up and Down walk the folder with a film in front (#492; owner,
    // 2026-11-08), and never the volume. `filmKeys` holds it every way.
    const before = await selected()
    const volume = () => win.evaluate(() => document.querySelector('video')?.volume ?? -1)
    const loud = await volume()
    await win.keyboard.press('ArrowDown')
    ok(await until(async () => (await selected()) !== before, 8000), `Down pages the folder under a film (${before} -> ${await selected()})`)
    ok((await volume()) === loud, `and the volume did not move (${loud} -> ${await volume()})`)
  } finally {
    await app.close()
  }
}

/**
 * THE COMMON FILE KEYS (#330; owner, 2026-10-07: "add common hotkeys to the
 * explorer and project so that for example ctrl + A selects all"). Every key
 * of the chosen list, in the project tree and in the Explorer's list, against
 * a folder of its own: select all and clear, Shift to extend (opening
 * nothing), Ctrl to move without marking and Ctrl+Space to mark (a film
 * marked does not play), Ctrl+Shift+N making and naming a folder that one
 * Ctrl+Z takes away, Ctrl+D and Shift+Delete to the bin and back, Alt+Up to
 * the parent row, type-to-jump in the tree, F3 to the search over an open PDF,
 * Alt+Enter Properties, Ctrl+Shift+C the paths (read back in main, the owner's
 * clipboard put back), Ctrl+Enter a new tab; and none of it while typing.
 */
export async function hotkeysScenario(fixtures) {
  console.log('the common file keys (#330)')
  const dir = join(fixtures, 'hotkeys')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, 'golf'), { recursive: true })
  mkdirSync(join(dir, 'hotel'), { recursive: true })
  for (const n of ['alpha.txt', 'bravo.txt', 'charlie.txt', 'foxtrot.txt', '01 one.txt'])
    writeFileSync(join(dir, n), `${n}\n`)
  // inner.txt has a row above it that is not golf, so Alt+Up cannot pass
  // for the parent by landing on the row above (review of #330).
  writeFileSync(join(dir, 'golf', 'early.txt'), 'early\n')
  writeFileSync(join(dir, 'golf', 'inner.txt'), 'inner\n')
  copyFileSync(join(fixtures, 'ep1.mp4'), join(dir, 'delta.mp4'))
  copyFileSync(join(fixtures, 'sample.pdf'), join(dir, 'echo.pdf'))
  const AdmZip = (await import('adm-zip')).default
  const kilo = new AdmZip()
  kilo.addFile('member.txt', Buffer.from('member\n'))
  kilo.writeZip(join(dir, 'kilo.zip'))
  const top = readdirSync(dir).length
  const { app, win } = await launch(join(dir, 'alpha.txt'))
  // The app's clipboard is main's in-memory one under --e2e (#356): what is
  // read here is what the app wrote, and the owner's clipboard is never it.
  const clip = () => app.evaluate(({ clipboard }) => clipboard.readText())
  const base = (p) => /[^\\]*$/.exec(p ?? '')?.[0] ?? ''
  const playing = () =>
    win.evaluate(() => [...document.querySelectorAll('video,audio')].filter((v) => !v.paused).length)
  const dialogs = () => win.locator('[role="dialog"]').count()
  const tabs = () => win.locator('[role="tablist"] [role="tab"]').count()
  const focusedRow = () =>
    win.evaluate(() => {
      const a = document.activeElement
      return /[^\\]*$/.exec(a?.getAttribute('data-row') ?? a?.getAttribute('data-browse-path') ?? '')?.[0] ?? ''
    })
  const confirmDelete = async () => {
    ok(await until(async () => (await dialogs()) === 1, 5000), 'the bin key asks first, as Delete does')
    await win.locator('[role="dialog"] button:text-is("Delete")').click()
    await sleep(300)
  }
  const back = (rel) => until(async () => existsSync(join(dir, rel)), 10000)
  const gone = (rel) => until(async () => !existsSync(join(dir, rel)), 10000)
  try {
    /* ================= the Explorer's list ================= */
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"]', { timeout: 10000 })
    await win.locator('[data-testid="browse-edit-path"]').click()
    await win.locator('.browse-path-form input').fill(dir)
    await win.keyboard.press('Enter')
    const list = win.locator('[data-testid="browse-list"]')
    const exRow = (name) => list.locator(`[data-browse-path$="\\\\${name}"]`).first()
    const exMarked = () =>
      win.evaluate(() => [...document.querySelectorAll('[data-testid="browse-list"] [data-browse-path][aria-selected="true"]')].map((r) => /[^\\]*$/.exec(r.getAttribute('data-browse-path') ?? '')?.[0]))
    const status = async () => (await win.locator('.browse-status').textContent()) ?? ''
    const paneFilm = () => win.evaluate(() => !!document.querySelector('[data-browse-preview] video'))
    ok(await until(async () => (await list.locator('.browse-row[data-browse-path]').count()) === top, 10000), 'explorer: the folder is listed')
    const click = async (name) => {
      const box = await exRow(name).boundingBox()
      await exRow(name).click({ position: { x: 30, y: box.height / 2 } })
      await sleep(400)
    }
    await click('alpha.txt')

    await win.keyboard.press('Control+a')
    await sleep(400)
    ok((await exMarked()).length === top, `explorer: Ctrl+A marks every row (${await exMarked()})`)
    ok(new RegExp(`${top} selected`).test(await status()), `explorer: the status line counts them (${await status()})`)
    await win.keyboard.press('Escape')
    await sleep(400)
    ok((await exMarked()).length === 0, `explorer: Escape clears them (${await exMarked()})`)
    await click('alpha.txt')
    await win.keyboard.press('Control+a')
    await sleep(200)
    await win.keyboard.press('Control+Shift+A')
    await sleep(400)
    ok((await exMarked()).length === 0, 'explorer: and so does Ctrl+Shift+A')

    await click('alpha.txt')
    await win.keyboard.press('Shift+ArrowDown')
    await win.keyboard.press('Shift+ArrowDown')
    await win.keyboard.press('Shift+ArrowDown')
    await sleep(700)
    ok((await exMarked()).sort().join() === 'alpha.txt,bravo.txt,charlie.txt,delta.mp4', `explorer: Shift+Down marks a run (${await exMarked()})`)
    ok(!(await paneFilm()) && (await playing()) === 0, 'explorer: landing on the film by Shift previews and plays nothing')
    await win.keyboard.press('Shift+ArrowUp')
    await sleep(400)
    ok((await exMarked()).sort().join() === 'alpha.txt,bravo.txt,charlie.txt', `explorer: Shift+Up gives a row back (${await exMarked()})`)

    await win.keyboard.press('Control+ArrowDown')
    await sleep(400)
    ok((await focusedRow()) === 'delta.mp4', `explorer: Ctrl+Down moves the keyboard (${await focusedRow()})`)
    ok((await exMarked()).length === 3, 'explorer: and leaves the marks alone')
    await win.keyboard.press('Control+Space')
    await sleep(900)
    ok((await exMarked()).sort().join() === 'alpha.txt,bravo.txt,charlie.txt,delta.mp4', `explorer: Ctrl+Space marks the film (${await exMarked()})`)
    ok(!(await paneFilm()) && (await playing()) === 0, 'explorer: and the film neither previews nor plays')
    await win.keyboard.press('Control+Space')
    await sleep(400)
    ok((await exMarked()).length === 3, 'explorer: Ctrl+Space again takes it back out')

    await win.keyboard.press('Control+Shift+C')
    await sleep(400)
    const exClip = (await clip()).split(/\r?\n/)
    ok(
      exClip.map(base).join() === 'alpha.txt,bravo.txt,charlie.txt' &&
        exClip.every((p) => p.toLowerCase().startsWith(dir.toLowerCase() + '\\')),
      `explorer: Ctrl+Shift+C copies the full paths, one per line (${exClip.join(' | ')})`
    )
    await win.keyboard.press('Escape')
    await sleep(300)

    // Ctrl+Home/End move the keyboard only; Shift+Home/End mark to the edge.
    const exNames = () =>
      win.evaluate(() => [...document.querySelectorAll('[data-testid="browse-list"] .browse-row[data-browse-path]')].map((r) => /[^\\]*$/.exec(r.getAttribute('data-browse-path') ?? '')?.[0]))
    await click('alpha.txt')
    const exAll = await exNames()
    const ai = exAll.indexOf('alpha.txt')
    await win.keyboard.press('Control+End')
    await sleep(400)
    ok((await focusedRow()) === exAll[exAll.length - 1] && (await exMarked()).join() === 'alpha.txt', `explorer: Ctrl+End moves the keyboard to the last row only (${await focusedRow()}, ${await exMarked()})`)
    await win.keyboard.press('Control+Home')
    await sleep(400)
    ok((await focusedRow()) === exAll[0] && (await exMarked()).join() === 'alpha.txt', `explorer: Ctrl+Home to the first (${await focusedRow()}, ${await exMarked()})`)
    await win.keyboard.press('Shift+End')
    await sleep(500)
    ok((await exMarked()).sort().join() === exAll.slice(ai).sort().join(), `explorer: Shift+End marks from the anchor to the end (${await exMarked()})`)
    ok(!(await paneFilm()) && (await playing()) === 0, 'explorer: and previews and plays nothing')
    await win.keyboard.press('Shift+Home')
    await sleep(500)
    ok((await exMarked()).sort().join() === exAll.slice(0, ai + 1).sort().join(), `explorer: Shift+Home from the top to the anchor (${await exMarked()})`)
    await win.keyboard.press('Escape')
    await sleep(300)

    // Ctrl+Shift+N, its name, nothing from the rename field, one Ctrl+Z.
    await click('alpha.txt')
    await win.keyboard.press('Control+Shift+N')
    ok(await until(async () => existsSync(join(dir, 'New folder')), 8000), 'explorer: Ctrl+Shift+N makes "New folder" in the folder shown')
    const exNew = win.locator('input[aria-label="New name"]')
    const exRename = win.locator('input[aria-label="New name"]')
    ok(await until(async () => (await exNew.count()) === 1, 5000), 'explorer: and asks for its name')
    ok((await exNew.inputValue()) === 'New folder', 'explorer: starting from "New folder"')
    await win.keyboard.press('Control+d')
    await win.keyboard.press('Control+Shift+N')
    await sleep(500)
    ok(!existsSync(join(dir, 'New folder (2)')) && existsSync(join(dir, 'New folder')), 'explorer: no key in the rename field reaches the list')
    await exNew.fill('made-ex')
    await win.keyboard.press('Enter')
    ok(await back('made-ex'), 'explorer: the name lands')
    await sleep(800)
    await click('alpha.txt')
    await win.keyboard.press('Control+z')
    ok(await gone('made-ex'), 'explorer: one Ctrl+Z takes the new folder away')
    await sleep(900)

    await click('bravo.txt')
    await win.keyboard.press('Control+d')
    await confirmDelete()
    ok(await gone('bravo.txt'), 'explorer: Ctrl+D sends it to the Recycle Bin')
    await click('alpha.txt')
    await win.keyboard.press('Control+z')
    ok(await back('bravo.txt'), 'explorer: and Ctrl+Z brings it back')
    await sleep(900)
    await until(async () => (await exRow('charlie.txt').count()) === 1, 5000)
    await click('charlie.txt')
    await win.keyboard.press('Shift+Delete')
    await confirmDelete()
    ok(await gone('charlie.txt'), 'explorer: Shift+Delete goes to the bin too')
    await click('alpha.txt')
    await win.keyboard.press('Control+z')
    ok(await back('charlie.txt'), 'explorer: and Ctrl+Z brings that back')
    await sleep(900)

    // F3 FOLLOWS CTRL+F'S RULE (owner, 2026-11-04: "the normal search should
    // only appear if youre not on a searchable file or youre on a folder or you
    // have nothing selected"): the PDF's row selected, its find; a folder's row
    // selected with the PDF still previewed, the folder search.
    await until(async () => (await exRow('echo.pdf').count()) === 1, 5000)
    await click('echo.pdf')
    await sleep(1500)
    await exRow('echo.pdf').focus()
    await win.keyboard.press('F3')
    ok(await until(async () => (await win.locator('input[aria-label="Find in document"]').count()) === 1, 5000), "explorer: F3 on the PDF's row opens the PDF's find")
    ok((await win.locator('[data-search-popup]').count()) === 0, 'explorer: and not the folder search')
    await win.keyboard.press('Escape')
    await sleep(400)
    await click('golf')
    await sleep(600)
    await exRow('golf').focus()
    await win.keyboard.press('F3')
    ok(await until(async () => (await win.locator('[data-search-popup]').count()) === 1, 5000), "explorer: F3 on a folder's row opens the folder search")
    ok((await win.locator('input[aria-label="Find in document"]').count()) === 0, 'explorer: and the PDF find bar stays shut')
    // Nothing while typing in the search field.
    const marksBefore = (await exMarked()).length
    await win.keyboard.type('a')
    await win.keyboard.press('Control+a')
    await win.keyboard.press('Control+d')
    await sleep(300)
    ok(
      (await exMarked()).length === marksBefore &&
        (await win.locator('[role="dialog"] button:text-is("Delete")').count()) === 0,
      'explorer: Ctrl+A and Ctrl+D in the search field act on no rows'
    )
    await win.keyboard.press('Escape')
    await sleep(400)

    await click('alpha.txt')
    await win.keyboard.press('Alt+Enter')
    ok(await until(async () => /alpha\.txt/.test((await win.locator('[role="dialog"]').textContent().catch(() => '')) ?? ''), 5000), 'explorer: Alt+Enter opens Properties')
    await win.keyboard.press('Escape')
    await sleep(400)

    // SPACE TOGGLES THE PREVIEW PANE (owner, 2026-11-08: "can you bind
    // preview to space bar", then "Toggle the preview panel"): the toolbar
    // button's own toggle, from the list only; a field, the search and the
    // preview keep their Space.
    const paneOn = async () =>
      (await win.locator('button[aria-label="Preview pane"]').first().getAttribute('aria-pressed')) === 'true'
    await click('alpha.txt')
    ok(await paneOn(), 'space: the preview pane starts open')
    await exRow('alpha.txt').focus()
    await win.keyboard.press('Space')
    ok(await until(async () => !(await paneOn()), 3000), 'space: Space on the list hides the preview pane')
    await sleep(500)
    await win.keyboard.press('Space')
    ok(await until(async () => await paneOn(), 3000), 'space: Space again shows it')
    await sleep(500)
    // A held Space flips the pane once: the repeats are taken and do nothing.
    await exRow('alpha.txt').focus()
    await win.keyboard.down('Space')
    for (let i = 0; i < 4; i++) await win.keyboard.down('Space')
    await win.keyboard.up('Space')
    await sleep(500)
    ok(!(await paneOn()), 'space: a held Space hides the pane once, the repeats do nothing')
    await win.keyboard.press('Space')
    ok(await until(async () => await paneOn(), 3000), 'space: and a fresh Space shows it again')
    await sleep(500)
    // A menu opened with the mouse leaves the focus on its row: Space then
    // changes nothing behind the menu.
    await exRow('alpha.txt').click({ button: 'right' })
    ok(await until(async () => (await win.locator('[role="menu"]').count()) > 0, 3000), 'space: the row menu is open')
    await win.keyboard.press('Space')
    await sleep(500)
    ok(await paneOn(), 'space: Space with a menu open leaves the pane alone')
    await win.keyboard.press('Escape')
    await sleep(400)
    await exRow('alpha.txt').focus()
    await win.keyboard.press('F2')
    ok(await until(async () => (await exRename.count()) === 1, 5000), 'space: F2 opens the rename field')
    await win.keyboard.press('End')
    await win.keyboard.press('Space')
    await sleep(400)
    const renameText = await exRename.inputValue()
    ok(/ $/.test(renameText) && (await paneOn()), `space: Space in the rename field types a space and leaves the pane (${JSON.stringify(renameText)})`)
    await win.keyboard.press('Escape')
    await sleep(500)
    ok(existsSync(join(dir, 'alpha.txt')), 'space: the rename was cancelled')
    await click('golf')
    await exRow('golf').focus()
    await win.keyboard.press('F3')
    ok(await until(async () => (await win.locator('[data-search-popup]').count()) === 1, 5000), 'space: F3 opens the folder search')
    await win.keyboard.type('a')
    await win.keyboard.press('Space')
    await sleep(400)
    const searchText = await win.evaluate(() => document.activeElement?.value ?? null)
    ok(/a $/.test(searchText ?? '') && (await paneOn()), `space: Space in the search types a space and leaves the pane (${JSON.stringify(searchText)})`)
    await win.keyboard.press('Escape')
    await sleep(400)
    await win.keyboard.press('Escape')
    await sleep(400)
    await click('delta.mp4')
    ok(await until(paneFilm, 8000), 'space: the film is in the preview')
    const inPane = await win.evaluate(() => {
      const b = document.querySelector('[data-browse-preview] button[title="Play/Pause (Space)"]')
      b?.focus()
      return !!b && document.activeElement === b
    })
    ok(inPane, 'space: the keyboard is in the preview')
    // A FILM IN THE PREVIEW HAS NO COG AND NO FULLSCREEN (owner, 2026-11-08):
    // its controls are up (the play button is focused), and only full view's
    // player carries those two.
    const extras = await win.evaluate(() => {
      const pane = document.querySelector('[data-browse-preview]')
      return {
        cog: !!pane?.querySelector('[aria-label="Player settings"]'),
        full: !!pane?.querySelector('button[title="Fullscreen (F)"]')
      }
    })
    ok(!extras.cog && !extras.full, `the film in the preview has no cog and no fullscreen button (${JSON.stringify(extras)})`)
    await win.keyboard.press('Space')
    await sleep(500)
    ok((await paneOn()) && (await paneFilm()), "space: Space in the preview leaves the pane open (it is the player's)")
    await win.evaluate(() => document.querySelectorAll('video,audio').forEach((v) => v.pause()))
    await sleep(300)

    const exBefore = await tabs()
    await click('alpha.txt')
    await win.keyboard.press('Control+Enter')
    await sleep(800)
    ok((await tabs()) === exBefore, 'explorer: Ctrl+Enter on a file opens no tab')
    await click('golf')
    await win.keyboard.press('Control+Enter')
    ok(await until(async () => (await tabs()) === exBefore + 1, 8000), `explorer: Ctrl+Enter opens the folder in a new tab (${exBefore} -> ${await tabs()})`)
    await win.screenshot({ path: join(SHOTS, 'hotkeys.png') })

    // INSIDE A ZIP the keys that make, bin or describe are inert (#300 rules).
    await inZip(win, join(dir, 'kilo.zip'))
    const member = list.locator('[data-browse-path$="member.txt"]').first()
    await member.click({ position: { x: 30, y: 8 } })
    await sleep(500)
    for (const k of ['Control+d', 'Control+Shift+N', 'Alt+Enter']) {
      await member.focus()
      await win.keyboard.press(k)
      await sleep(500)
      ok((await dialogs()) === 0 && (await win.locator('input[aria-label="New name"]').count()) === 0, `zip: ${k} does nothing`)
    }
    ok(!existsSync(join(dir, 'New folder')) && new AdmZip(join(dir, 'kilo.zip')).getEntries().length === 1, 'zip: no folder was made and the member is still there')
  } finally {
    await win.evaluate(() => document.querySelectorAll('video,audio').forEach((v) => v.pause())).catch(() => {})
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * REPEAT PRESSES OPEN ONE WINDOW (owner, 2026-11-06; on Nov 5 four presses
 * during one slow start opened four windows). Four presses at once while
 * Prism runs: one new window, every helper answered. The same four at a cold
 * start: the first window only. A press well after the window showed opens
 * its own. Listing is held 1.5 s, so the window is still opening while the
 * presses land, as on a cold disk.
 */
export async function hotkeyRepeatScenario(fixtures) {
  console.log('repeat Win+E presses while a window opens bring that window forward, opening no more')
  writeTabs({ active: 0, tabs: [explorerTab('fixture-explorer', fixtures, fixtures, true)] })
  const env = { ...NO_INDEX, PRISM_E2E_LIST_DELAY: '1500' }
  const servers = []
  const helpers = async (n) => {
    const out = []
    for (let i = 0; i < n; i++) {
      const id = randomUUID()
      const h = await winEHelper(id)
      servers.push(h.server)
      out.push({ id, ...h })
    }
    return out
  }
  let app
  try {
    // WHILE PRISM RUNS.
    app = await startApp({ env })
    const win = await app.firstWindow()
    await win.waitForLoadState('domcontentloaded')
    await offscreen(app)
    ok(await until(async () => (await e2eWindows(app)).some((w) => w.first && w.restored), 20000), 'Prism is up')
    const four = await helpers(4)
    await Promise.all(four.map(({ id }, i) => sleep(i * 120).then(() => winELaunch(id, null))))
    ok(
      await until(() => four.every(({ id, lines }) => lines.includes(id)), 25000),
      `every press is answered (${four.map(({ id, lines }) => (lines.includes(id) ? 'ready' : lines.length ? 'started' : 'nothing')).join(', ')})`
    )
    await offscreen(app)
    const list = await e2eWindows(app)
    ok(list.length === 2, `four presses opened ONE window (${list.length} windows)`)
    const repeats = readDiag().filter((l) => l.k === 'win-e' && l.ev === 'repeat')
    ok(repeats.length === 3, `three presses rode on the first (${repeats.map((r) => r.action).join(', ')})`)
    // Well after it showed: a press opens its own window.
    await sleep(1500)
    const [later] = await helpers(1)
    await winELaunch(later.id, null)
    ok(await until(() => later.lines.includes(later.id), 20000), 'a press a while later is answered')
    ok(await until(async () => (await e2eWindows(app)).length === 3, 5000), 'by a window of its own')
    await app.close()
    app = null
    await sleep(900)

    // AT A COLD START (the Nov 5 case).
    const cold = await helpers(4)
    app = await startApp({ args: [`--win-e=${cold[0].id}`], env })
    await Promise.all(cold.slice(1).map(({ id }, i) => sleep(150 + i * 120).then(() => winELaunch(id, null))))
    await app.firstWindow()
    await offscreen(app)
    ok(
      await until(() => cold.every(({ id, lines }) => lines.includes(id)), 25000),
      `every cold-start press is answered (${cold.map(({ id, lines }) => (lines.includes(id) ? 'ready' : lines.length ? 'started' : 'nothing')).join(', ')})`
    )
    await offscreen(app)
    const coldList = await e2eWindows(app)
    ok(coldList.length === 1, `four presses at a cold start opened ONE window (${coldList.length})`)
  } finally {
    await app?.close().catch(() => {})
    for (const s of servers) s.close()
  }
}
