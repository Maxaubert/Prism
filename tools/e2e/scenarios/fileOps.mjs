/** The e2e's scenarios for file operations: copy, move, paste, delete, rename, the progress card. Run through run.mjs, which holds the order. */
import { execFileSync, spawn } from 'node:child_process'
import electronPath from 'electron'
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import {
  BIN_LIST,
  binAnswer,
  binApp,
  binPairs,
  DIAG_DIR,
  dragFake,
  explorerAt,
  fakeBin,
  HERE,
  launch,
  launchWith,
  listRow,
  NO_INDEX,
  ok,
  PROFILE_NAME,
  readDiag,
  ROOT,
  SHOTS,
  sleep,
  styleKeeper,
  toList,
  treeOf,
  until,
  zipRow
} from '../harness.mjs'

/**
 * Delete, Enter, Delete at speed (review, 2026-11-09). The keyboard comes back
 * the moment the question closes, while the file is still on its way to the
 * bin and its row is still there: the second Delete must not ask about a file
 * that is already going, and answering must not end in "could not be moved".
 */
export async function deleteFastScenario(fixtures) {
  console.log('delete, enter, delete at speed')
  const dir = join(fixtures, 'delfast')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  for (const n of ['a.txt', 'b.txt', 'c.txt', 'd.txt']) writeFileSync(join(dir, n), n)
  const { app, win } = await launch(join(dir, 'a.txt'))
  const cdp = await win.context().newCDPSession(win)
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  const row = '[data-testid="browse-list"] .browse-row[data-browse-path]'
  const asked = () => win.locator('[role="dialog"]').textContent({ timeout: 300 }).catch(() => '')
  try {
    await toList(win, 45000)
    await win.waitForSelector(row, { timeout: 45000 })
    await sleep(700)
    await win.locator(row).nth(1).click()
    await sleep(400)
    const name = (await win.locator(row).nth(1).getAttribute('data-browse-path')).split('\\').pop()
    await win.keyboard.press('Delete')
    await win.waitForSelector('[role="dialog"]', { timeout: 5000 })
    await win.keyboard.press('Enter')
    await win.waitForSelector('[role="dialog"]', { state: 'detached', timeout: 5000 })
    await win.keyboard.press('Delete')
    await sleep(120)
    const text = await asked()
    ok(!text.includes(name), `a second Delete does not ask about ${name}, already on its way (${text.slice(0, 70)})`)
    if (await win.locator('[role="dialog"] button:text-is("Delete")').count()) {
      await win.locator('[role="dialog"] button:text-is("Delete")').click()
    }
    await sleep(2200)
    const after = await asked()
    ok(!/could not be moved/i.test(after), `and nothing ends in a failure (${after.slice(0, 70)})`)
    ok(!existsSync(join(dir, name)), `and ${name} is in the bin`)
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * Cut or copy, go to another tab, paste, and again (owner, 2026-11-09: "the
 * first time it works, but the second time it does not ... i have to click
 * into the directory"). No press in the destination's rows, in any round.
 */
export async function pasteTabsScenario(fixtures) {
  console.log('paste into another tab, every round, no click in its folder')
  const dir = join(fixtures, 'pastetabs')
  const dst = join(dir, 'dst')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dst, { recursive: true })
  const names = ['a.txt', 'b.txt', 'c.txt', 'd.txt', 'e.txt', 'f.txt', 'g.txt', 'h.txt', 'i.txt', 'j.txt']
  for (const n of names) writeFileSync(join(dir, n), n)
  const { app, win } = await launch(join(dir, 'h.txt'))
  const cdp = await win.context().newCDPSession(win)
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  const tabs = '[role="tablist"] [data-tab-role]:not([data-pinned]) [role="tab"]'
  const has = (p) => () => existsSync(p)
  const where = () =>
    win.evaluate(() => {
      const a = document.activeElement
      const role = a?.getAttribute('role')
      return `${a?.tagName ?? 'none'}${role ? `[${role}]` : ''}${a?.closest('.browse-list') ? ' in the list' : ''}`
    })
  const inList = () => win.evaluate(() => !!document.activeElement?.closest('.browse-list'))
  const front = async (i) => {
    await win.locator(tabs).nth(i).click()
    await until(async () => (await win.locator(tabs).nth(i).getAttribute('aria-selected')) === 'true', 3000)
    await sleep(500)
  }
  const pick = async (name) => {
    await front(0)
    await listRow(win, name).locator('.browse-name-text').click()
    await sleep(300)
  }
  try {
    await toList(win, 45000)
    await win.waitForSelector('[data-testid="browse-list"] .browse-row[data-browse-path]', { timeout: 45000 })
    await sleep(700)
    await listRow(win, 'dst').click({ button: 'right' })
    await win.waitForSelector('[role="menu"]', { timeout: 5000 })
    await win.locator('[role="menuitem"]:has-text("Open in new tab")').click()
    await until(async () => (await win.locator(tabs).count()) === 2, 5000)
    ok((await win.locator(tabs).last().getAttribute('title')) === dst, 'the second tab holds the destination')

    // The rounds. Each one: press a row in the first tab, the chord, the second
    // tab's label, Ctrl+V. A click in the destination is what this may not need.
    let round = 0
    for (const [verb, name] of [['x', 'a.txt'], ['x', 'b.txt'], ['x', 'c.txt'], ['c', 'd.txt'], ['c', 'e.txt'], ['x', 'f.txt']]) {
      round += 1
      await pick(name)
      await win.keyboard.press(`Control+${verb}`)
      await sleep(350)
      await front(1)
      const at = await where()
      await win.keyboard.press('Control+v')
      ok(await until(has(join(dst, name)), 5000), `round ${round}: Ctrl+${verb.toUpperCase()}, tab, Ctrl+V lands ${name} (focus was ${at})`)
      if (verb === 'x') ok(await until(() => !existsSync(join(dir, name)), 5000), `and ${name} left where it was`)
      await sleep(500)
    }

    // The paste landed; the clipboard still holds a copy: the same again.
    await pick('g.txt')
    await win.keyboard.press('Control+c')
    await sleep(350)
    await front(1)
    await win.keyboard.press('Control+v')
    ok(await until(has(join(dst, 'g.txt')), 5000), 'a copy lands')
    await sleep(800)
    const after = await where()
    await win.keyboard.press('Control+v')
    ok(await until(has(join(dst, 'g (2).txt')), 5000), `and Ctrl+V straight after it lands another (focus was ${after})`)

    // By the tab already in front: a press on it changes nothing, and is no
    // reason to lose the keys.
    await sleep(500)
    await win.locator(tabs).nth(1).click()
    await sleep(300)
    await win.keyboard.press('Control+v')
    ok(await until(has(join(dst, 'g (3).txt')), 5000), 'a press on the tab already in front keeps Ctrl+V')

    // By the keyboard, and the other list keys after a tab switch.
    await sleep(500)
    // The strip's every tab: a pinned one is on the way round as well.
    const shown = () => win.locator('[role="tablist"] [role="tab"][aria-selected="true"]').getAttribute('title')
    await win.keyboard.press('Control+Tab')
    await sleep(500)
    ok((await shown()) !== dst, 'Ctrl+Tab goes to another tab')
    for (let i = 0; i < 4 && (await shown()) !== dst; i += 1) {
      await win.keyboard.press('Control+Tab')
      await sleep(500)
    }
    ok((await shown()) === dst, 'and comes back to the destination')
    await win.keyboard.press('Control+v')
    ok(await until(has(join(dst, 'g (4).txt')), 5000), `Ctrl+V lands after Ctrl+Tab (focus ${await where()})`)
    await sleep(500)
    await front(0)
    await front(1)
    ok(await until(inList, 2000), `after a switch by the mouse the keyboard is in the list (${await where()})`)
    const row = '[data-testid="browse-list"] .browse-row[data-browse-path]'
    const second = await win.locator(row).nth(1).getAttribute('data-browse-path')
    await win.keyboard.press('Home')
    await sleep(200)
    await win.keyboard.press('ArrowDown')
    ok(
      await until(() => win.evaluate((p) => document.activeElement?.getAttribute('data-browse-path') === p, second), 3000),
      'and the arrows walk its rows, no click'
    )
    // The focus fallen to the page, and a file in full view with the focus on
    // its tab: Ctrl+V still knows where.
    await win.evaluate(() => document.activeElement?.blur())
    await sleep(200)
    await win.keyboard.press('Control+v')
    ok(await until(has(join(dst, 'g (5).txt')), 5000), `with the focus on the page Ctrl+V lands too (${await where()})`)
    await sleep(800)
    // A press on the toolbar gives the keyboard up on purpose, and leaves the
    // focus on that button: the folder is still the one on show.
    await win.locator('[aria-label="Preview pane"]').click()
    await sleep(300)
    const onBar = await where()
    await win.keyboard.press('Control+v')
    ok(await until(has(join(dst, 'g (6).txt')), 5000), `and with the focus on a toolbar button (${onBar})`)
    await win.locator('[aria-label="Preview pane"]').click()
    await sleep(800)
    await listRow(win, 'g.txt').locator('.browse-name-text').dblclick()
    await win.waitForSelector('.browse-viewer-toolbar', { timeout: 8000 })
    await sleep(500)
    await win.locator(tabs).nth(1).click()
    await sleep(300)
    await win.keyboard.press('Control+v')
    ok(await until(has(join(dst, 'g (7).txt')), 5000), 'and with a file in full view, after a press on its tab')
    await sleep(500)
    await toList(win)
    await sleep(600)
    await front(0)
    await front(1)
    await win.keyboard.press('Home')
    await sleep(200)
    await win.keyboard.press('F2')
    ok(await until(async () => (await win.locator('.browse-list input[aria-label="New name"]').count()) === 1, 3000), 'and F2 asks for a name')
    const before = treeOf(dir).join('|')

    // Never while typing, never under a question, never into a tab not on show.
    await win.keyboard.press('Control+v')
    await sleep(900)
    ok(treeOf(dir).join('|') === before, 'Ctrl+V in the rename field is the field\'s')
    await win.keyboard.press('Escape')
    await sleep(300)
    await win.locator('[data-testid="browse-edit-path"]').click()
    await sleep(300)
    await win.keyboard.press('Control+v')
    await sleep(900)
    ok(treeOf(dir).join('|') === before, 'Ctrl+V in the address field is the field\'s')
    await win.keyboard.press('Escape')
    await sleep(300)
    await win.locator(row).first().click({ position: { x: 30, y: 10 } })
    await sleep(200)
    await win.keyboard.press('Delete')
    await win.waitForSelector('[role="dialog"]', { timeout: 5000 })
    await win.keyboard.press('Control+v')
    await sleep(900)
    ok(treeOf(dir).join('|') === before, 'Ctrl+V under a question pastes nothing')
    await win.keyboard.press('Escape')
    await sleep(300)
    await win.click('[aria-label="Settings"]')
    await sleep(500)
    await win.locator(`${tabs}:has-text("Settings")`).click()
    await sleep(300)
    await win.keyboard.press('Control+v')
    await sleep(900)
    ok(treeOf(dir).join('|') === before, 'Ctrl+V with Settings in front pastes into no hidden folder')
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

/** Delete, then Delete again: the key must still reach the list. */
export async function deleteAgainScenario(fixtures) {
  console.log('delete twice')
  // Its OWN folder, removed afterwards: it used to launch on dragbox and
  // bin whichever row came second, which was anchor.txt - the file the paste
  // scenario later launches on. Fixtures are built once per run.
  const dir = join(fixtures, 'deltwice')
  mkdirSync(dir, { recursive: true })
  for (const n of ['a.txt', 'b.txt', 'c.txt']) writeFileSync(join(dir, n), n)
  for (const n of ['d.txt', 'e.txt']) writeFileSync(join(dir, n), n)
  const { app, win } = await launch(join(dir, 'a.txt'))
  const cdp = await win.context().newCDPSession(win)
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  const rows = () => win.locator('[data-testid="browse-list"] .browse-row[data-browse-path]').count()
  try {
    await toList(win, 45000)
    await win.waitForSelector('[data-testid="browse-list"] .browse-row[data-browse-path]', { timeout: 45000 })
    await sleep(700)
    const before = await rows()
    ok(before >= 5, `the folder has enough to delete twice (${before})`)

    // Click a row so it holds focus the way a user's first Delete does.
    await win.locator('[data-testid="browse-list"] .browse-row[data-browse-path]').nth(1).click()
    await sleep(400)
    await win.keyboard.press('Delete')
    await win.waitForSelector('[role="dialog"]', { timeout: 5000 })
    ok(true, 'Delete on a focused row asks first')
    await win.locator('[role="dialog"] button:text-is("Delete")').click()
    await sleep(900)
    ok((await rows()) === before - 1, 'and the row goes')

    // NO CLICK BETWEEN THE TWO (owner, 2026-11-09: "if i click delte agin
    // nothign happens i ahve to click the next file manually"). The next row
    // is selected already, and the keyboard is on it.
    await win.keyboard.press('Delete')
    ok(
      await until(async () => (await win.locator('[role="dialog"]').count()) === 1, 3000),
      'Delete again asks again with no click between, rather than doing nothing'
    )
    if (await win.locator('[role="dialog"] button:text-is("Delete")').count()) {
      await win.locator('[role="dialog"] button:text-is("Delete")').click()
      ok(await until(async () => (await rows()) === before - 2, 5000), 'and that second Delete really takes a row')
    } else ok(false, 'and that second Delete really takes a row (no question to answer)')
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * A CUT PASTED BACK INTO ITS OWN FOLDER DOES NOTHING (audit 2026-11-18,
 * #533). Its own name was "taken" by itself, so the paste picked
 * "name (2)" and renamed it. Explorer leaves it alone; so does Prism now.
 */
export async function cutSameFolderScenario(fixtures) {
  console.log('cut and paste into the same folder')
  const dir = join(fixtures, 'cut-same')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'keep.txt'), 'keep')
  writeFileSync(join(dir, 'other.txt'), 'other')
  const { app, win } = await launch(join(dir, 'other.txt'))
  const menuItem = (label) => win.locator(`[role="menu"] [role="menuitem"]:has-text("${label}")`).first()
  try {
    await toList(win, 45000)
    await win.waitForSelector('[data-testid="browse-list"] .browse-row[data-browse-path]', { timeout: 45000 })
    await sleep(500)
    await listRow(win, 'keep.txt').click({ button: 'right' })
    await win.waitForSelector('[role="menu"]', { timeout: 5000 })
    await menuItem('Cut').click()
    await win.waitForFunction(() => window.prism.clipboardHasFiles(), undefined, { timeout: 10000 })
    await listRow(win, 'other.txt').click({ button: 'right' })
    await win.waitForSelector('[role="menu"]', { timeout: 5000 })
    await until(async () => !(await menuItem('Paste').isDisabled()), 6000, 100)
    await menuItem('Paste').click()
    await sleep(2000)
    const names = readdirSync(dir).sort()
    ok(names.join(',') === 'keep.txt,other.txt', `the folder is as it was (${names.join(', ')})`)
    ok(readFileSync(join(dir, 'keep.txt'), 'utf-8') === 'keep', 'and keep.txt is untouched')
  } finally {
    await app.close()
  }
}
/**
 * PASTE BELONGS ON A ROW, and deleting the last file must not close the tab.
 *
 * A full folder has no dead space to right-click, and the one strip that is
 * left pasted into the ROOT rather than where you were looking. So the row menu
 * carries Paste: a FOLDER row takes it, a FILE row means its folder. It is
 * drawn only when the clipboard actually holds files, because a verb that
 * cannot work is noise.
 *
 * And deleting the last file used to close the TAB - the same failure Ctrl+W's
 * rule exists to prevent. Prism is resident, and a tab that vanishes takes its
 * root, its tree and its terminal with it.
 */
export async function rowPasteScenario(fixtures) {
  console.log('paste on a row')
  const dir = join(fixtures, 'dragbox')
  const { app, win } = await launch(join(dir, 'anchor.txt'))
  const rowFor = (name) => listRow(win, name)
  const paste = () => win.locator('[role="menu"] [role="menuitem"]:has-text("Paste")').first()
  try {
    await toList(win, 45000)
    await win.waitForSelector('[data-testid="browse-list"] .browse-row[data-browse-path]', { timeout: 45000 })
    await sleep(700)

    // NOTHING ON THE CLIPBOARD: the Paste row is there but dead.
    await win.evaluate(() => navigator.clipboard.writeText('not a file').catch(() => {}))
    await rowFor('movable.txt').click({ button: 'right' })
    await win.waitForSelector('[role="menu"]', { timeout: 5000 })
    ok(await paste().isDisabled(), 'the Paste row is disabled when the clipboard holds no files')
    await win.keyboard.press('Escape')
    await sleep(300)

    // Put a real file on the clipboard the way the user would: the row's own
    // Copy file verb, which goes through the same CF_HDROP route.
    await rowFor('movable.txt').click({ button: 'right' })
    await win.waitForSelector('[role="menu"]', { timeout: 5000 })
    await win.locator('[role="menu"] [role="menuitem"]:has-text("Copy")').first().click()
    await win.waitForFunction(
      () => window.prism.clipboardHasFiles(),
      undefined,
      { timeout: 10000 }
    )

    // NOW it is live, on a FILE row, and near the top.
    await rowFor('anchor.txt').click({ button: 'right' })
    await win.waitForSelector('[role="menu"]', { timeout: 5000 })
    await until(async () => !(await paste().isDisabled()), 6000, 100)
    ok(!(await paste().isDisabled()), 'Paste is live on a FILE row once the clipboard holds files')
    const order = await win.evaluate(() =>
      [...document.querySelectorAll('[role="menu"] [role="menuitem"], [role="menu"] button')]
        .map((e) => (e.textContent ?? '').trim())
        .filter(Boolean)
    )
    // startsWith: the clipboard rows carry keybind hints in their text now
    // (PasteCtrl+V), and Cut and Copy sit above Paste since 2026-09-03.
    const pasteAt = order.findIndex((t) => t.startsWith('Paste'))
    const cutAt = order.findIndex((t) => t.startsWith('Cut'))
    const copyAt = order.findIndex((t) => t.startsWith('Copy') && !t.startsWith('Copy path'))
    const pathAt = order.findIndex((t) => t.startsWith('Copy path'))
    const renameAt = order.findIndex((t) => t.startsWith('Rename'))
    // Copy path joined them (owner, 2026-10-12: the clipboard rows together).
    ok(
      cutAt >= 0 && copyAt === cutAt + 1 && pathAt === copyAt + 1 && pasteAt === pathAt + 1 && renameAt > pasteAt,
      `and Cut/Copy/Copy path/Paste stay together before Rename (cut ${cutAt}, paste ${pasteAt} of ${order.length})`
    )

    // WAITED FOR, NOT SLEPT FOR (2026-09-21). The paste is a PowerShell read
    // of the clipboard, a copy and a list refresh: each step waits for its own
    // condition, bounded, and says what it saw.
    // The list SETTLED first (2026-10-28): under the full suite's load it was
    // still filling in (3 of 5 rows) when `before` was read, and the paste's
    // row then only made up for a row not drawn yet (3 -> 3).
    // The FOLDER's count, from the status line, not the rows drawn
    // (2026-10-29): the list draws only the rows that fit, and in the full
    // suite the window was small enough that 3 of 5 fit, so a new row did
    // not change how many were drawn (3 -> 3).
    const itemCount = async () =>
      Number(/(\d+) items?/.exec((await win.locator('.browse-status').textContent()) ?? '')?.[1] ?? -1)
    let before = await itemCount()
    for (let still = 0, i = 0; still < 5 && i < 100; i += 1) {
      await sleep(100)
      const n = await itemCount()
      still = n === before ? still + 1 : 0
      before = n
    }
    await paste().click()
    await until(async () => (await itemCount()) > before, 20000, 100)
    const after = await itemCount()
    ok(before > 0 && after > before, `pasting on a file row lands in ITS folder (${before} -> ${after} items)`)
    // AND IT NEVER BLINKS BACK (2026-10-29): the paste's row went when the job
    // ended, a few ms before the refresh brought the real file, so the count
    // read 6, 5, 6 (4 runs in 5). The row is held now until the listing has it.
    let lowest = after
    for (let t = Date.now(); Date.now() - t < 1500; ) lowest = Math.min(lowest, await itemCount())
    ok(lowest >= after, `and the count never falls back while the listing catches up (lowest ${lowest})`)
    ok(
      await until(async () => (await rowFor('movable (2).txt').count()) === 1, 10000, 100),
      'and the pasted copy is in the list'
    )

    // CUT AND PASTE FROM THE KEYBOARD (2026-09-03, owner): Ctrl+X dims the
    // row, a menu Paste on a folder MOVES it there.
    await rowFor('anchor.txt').click()
    await sleep(400)
    await win.keyboard.press('Control+x')
    const dimmed = () => rowFor('anchor.txt').getAttribute('data-cut')
    await until(async () => (await dimmed()) !== null, 8000, 50)
    ok((await dimmed()) !== null, 'Ctrl+X dims the cut row')
    // The row menu's Paste on the folder row (explicit, so it means "into
    // this folder") puts the cut file in.
    await rowFor('into').click({ button: 'right' })
    await win.waitForSelector('[role="menu"]', { timeout: 6000 })
    await until(async () => !(await paste().isDisabled()), 6000, 100)
    await paste().click()
    for (let i = 0; i < 100 && !existsSync(join(dir, 'into', 'anchor.txt')); i++) await sleep(200)
    ok(existsSync(join(dir, 'into', 'anchor.txt')), 'menu Paste on a folder row lands INSIDE it, and a cut moves')
    ok(!existsSync(join(dir, 'anchor.txt')), 'so it left where it was')
    await sleep(800)

    // Now the keyboard: inside `into`, Ctrl+C on anchor.txt then Ctrl+V with
    // the list showing the PARENT folder pastes into the folder being shown.
    await rowFor('into').dblclick()
    await listRow(win, 'anchor.txt').waitFor({ timeout: 8000 })
    await rowFor('anchor.txt').click()
    await sleep(400)
    await win.keyboard.press('Control+c')
    await sleep(400)
    await win.locator('.browse-toolbar [aria-label="Up"]').click()
    await listRow(win, 'movable.txt').waitFor({ timeout: 8000 })
    await rowFor('movable.txt').click()
    await sleep(300)
    await win.keyboard.press('Control+v')
    for (let i = 0; i < 100 && !existsSync(join(dir, 'anchor.txt')); i++) await sleep(200)
    ok(existsSync(join(dir, 'anchor.txt')), 'Ctrl+V pastes into the folder being shown')
    ok(existsSync(join(dir, 'into', 'anchor.txt')), 'and a copy leaves the original where it was')
  } finally {
    await app.close()
  }
}

/** Deleting the last file leaves the tab open and empty, not closed. */
export async function deleteLastScenario(fixtures) {
  console.log('delete the last file')
  const dir = join(fixtures, 'lastfile')
  const { app, win } = await launch(join(dir, 'only.txt'))
  const cdp = await win.context().newCDPSession(win)
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  try {
    await toList(win, 45000)
    await win.waitForSelector('[data-testid="browse-list"] .browse-row[data-browse-path]', { timeout: 45000 })
    await sleep(700)
    const tabs = () => win.locator('[data-tab-role]:not([data-pinned]) [role="tab"]').count()
    const before = await tabs()
    ok(before >= 1, `the tab is there to begin with (${before})`)

    await win.locator('[data-testid="browse-list"] .browse-row[data-browse-path]').first().click()
    await sleep(400)
    await win.keyboard.press('Delete')
    await win.waitForSelector('[role="dialog"]', { timeout: 5000 })
    await win.locator('[role="dialog"] button:text-is("Delete")').click()
    await sleep(1500)

    ok(!win.isClosed(), 'the window survives deleting the only file')
    ok((await tabs()) === before, `and the TAB is still open (${await tabs()})`)
    ok(
      (await win.locator('[data-testid="browse-list"] .browse-row[data-browse-path]').count()) === 0,
      'with an empty list, which is the point: the folder is still the tab root'
    )
    ok(
      await until(() => win.evaluate(() => !!document.activeElement?.closest('.browse-list')), 3000),
      'and the keyboard is still in the list, with no row left to sit on'
    )
    await win.keyboard.press('Delete')
    await sleep(400)
    ok((await win.locator('[role="dialog"]').count()) === 0, 'where Delete has nothing to ask about')
    ok(!win.isClosed(), 'and nothing fell over')
  } finally {
    await app.close()
  }
}

/**
 * A DELETE LEAVES THE KEYBOARD IN THE LIST (owner, 2026-11-09: "it deltes tehn
 * selects the next file by dfeault which is good but if i click delte agin
 * nothign happens"). Every way a delete ends, from the list: the question
 * answered by Enter or the mouse, or cancelled, the last row, marks, the
 * right-click menu, the preview pane open. It leaves the keyboard alone when
 * the owner has gone somewhere else meanwhile (a field, another window).
 * Told it has the focus, as the owner's window has; the e2e's never does.
 */
export async function deleteFocusScenario(fixtures) {
  console.log('after a delete the keyboard is back in the list')
  const dir = join(fixtures, 'delfocus')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const names = Array.from({ length: 16 }, (_, i) => `f${String(i + 1).padStart(2, '0')}.txt`)
  for (const n of names) writeFileSync(join(dir, n), `${n}\n`)
  const { app, win } = await launch(join(dir, names[0]))
  const cdp = await win.context().newCDPSession(win)
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  const there = (n) => existsSync(join(dir, n))
  const dialogs = () => win.locator('[role="dialog"]').count()
  const asks = () => until(async () => (await dialogs()) === 1, 4000)
  const closed = () => until(async () => (await dialogs()) === 0, 4000)
  const button = (label) => win.locator(`[role="dialog"] button:text-is("${label}")`)
  const leaf = (p) => /[^\\]*$/.exec(p ?? '')?.[0] ?? ''
  const where = () =>
    win.evaluate(() => {
      const a = document.activeElement
      return {
        tag: a?.tagName ?? '',
        inList: !!a?.closest?.('.browse-list'),
        row: a?.getAttribute?.('data-browse-path') ?? '',
        selected: document.querySelector('.browse-row[data-browse-path][aria-selected="true"]')?.getAttribute('data-browse-path') ?? ''
      }
    })
  const onRow = (name) =>
    until(async () => {
      const w = await where()
      return leaf(w.row) === name && leaf(w.selected) === name
    }, 4000)
  const said = async () => JSON.stringify(await where())
  const pick = async (name) => {
    await listRow(win, name).click()
    await sleep(300)
  }
  // Counts the row losing the focus to nothing. Being back on the row a moment
  // later is not enough: a press outside dropped it every time, and only
  // whatever React happened to render next could put it back.
  const watchDrop = () =>
    win.evaluate(() => {
      window.__rowDropped = 0
      if (window.__rowDropWatch) return
      window.__rowDropWatch = true
      window.addEventListener(
        'focusout',
        (e) => {
          // The rename field stands in the row (#523): its own blur is the field closing, not the row dropping.
          if (e.target.closest?.('.browse-list') && e.target.tagName !== 'INPUT' && !e.relatedTarget) window.__rowDropped++
        },
        true
      )
    })
  const dropped = () => win.evaluate(() => window.__rowDropped)
  const pressOutside = async (what) => {
    await watchDrop()
    await win.mouse.click(4, 300)
    await closed()
    ok(await onRow('f03.txt'), `a press outside ${what} puts the keyboard back (${await said()})`)
    ok((await dropped()) === 0, `and the press never took it off the row again (${await dropped()} drops)`)
  }
  try {
    await toList(win, 45000)
    await win.waitForSelector('[data-testid="browse-list"] .browse-row[data-browse-path]', { timeout: 45000 })
    await sleep(700)

    // Enter answers the question.
    await pick('f02.txt')
    await win.keyboard.press('Delete')
    ok(await asks(), 'Delete asks')
    await win.keyboard.press('Enter')
    ok(await until(() => !there('f02.txt'), 5000), 'Enter takes the file')
    ok(await onRow('f03.txt'), `and the keyboard is on the next row, which is selected (${await said()})`)
    await win.keyboard.press('ArrowDown')
    ok(await onRow('f04.txt'), `the arrows work at once (${await said()})`)
    await win.keyboard.press('ArrowUp')
    ok(await onRow('f03.txt'), 'both ways')
    await win.keyboard.press('F2')
    const renameBox = win.locator('.browse-list input[aria-label="New name"]')
    ok(await until(async () => (await renameBox.count()) === 1, 4000), 'F2 works at once too (the field stands in the row, #523)')
    await win.keyboard.press('Escape')
    ok(await until(async () => (await renameBox.count()) === 0, 4000), 'Escape ends it')
    ok(await onRow('f03.txt'), `and leaving the rename puts the keyboard back (${await said()})`)

    // Cancel, three ways: nothing goes and the keyboard comes back.
    await win.keyboard.press('Delete')
    ok(await asks(), 'Delete asks again')
    await button('Cancel').click()
    await closed()
    ok(there('f03.txt'), 'Cancel keeps the file')
    ok(await onRow('f03.txt'), `and the keyboard stays on its row (${await said()})`)
    await win.keyboard.press('Delete')
    ok(await asks(), 'Delete asks after a Cancel with no click')
    await win.keyboard.press('Escape')
    await closed()
    ok(await onRow('f03.txt'), `Escape on the question puts it back too (${await said()})`)
    await win.keyboard.press('Delete')
    ok(await asks(), 'Delete asks after an Escape with no click')
    await watchDrop()
    await win.mouse.click(4, 300)
    await closed()
    ok(there('f03.txt'), 'a press outside the question keeps the file')
    ok(await onRow('f03.txt'), `and puts the keyboard back (${await said()})`)
    ok((await dropped()) === 0, `and the press never took it off the row again (${await dropped()} drops)`)

    // The other things a press outside closes, each on the same road.
    await win.keyboard.press('F2')
    ok(await until(async () => (await renameBox.count()) === 1, 4000), 'F2 opens the field after a press outside')
    await pressOutside('the rename')
    await listRow(win, 'f03.txt').click({ button: 'right' })
    await win.waitForSelector('[role="menu"]', { timeout: 5000 })
    await win.getByRole('menuitem', { name: /^Properties/ }).first().click()
    ok(await asks(), 'Properties opens from the menu')
    await pressOutside('Properties')
    await win.keyboard.press('Control+f')
    ok(await until(async () => (await win.locator('[data-search-popup]').count()) === 1, 5000), 'Ctrl+F opens the folder search')
    await pressOutside('the folder search')

    // The question answered by the mouse.
    await win.keyboard.press('Delete')
    ok(await asks(), 'Delete asks again')
    await button('Delete').click()
    ok(await until(() => !there('f03.txt'), 5000), 'the mouse takes the file')
    ok(await onRow('f04.txt'), `the keyboard is on the next row (${await said()})`)

    // The last row: the selection moves UP.
    await win.keyboard.press('End')
    ok(await onRow('f16.txt'), `End reaches the last row (${await said()})`)
    await win.keyboard.press('Delete')
    ok(await asks(), 'Delete on the last row asks')
    await win.keyboard.press('Enter')
    ok(await until(() => !there('f16.txt'), 5000), 'the last row goes')
    ok(await onRow('f15.txt'), `and the keyboard moves up with the selection (${await said()})`)

    // Started from the right-click menu.
    await listRow(win, 'f10.txt').click({ button: 'right' })
    await win.waitForSelector('[role="menu"]', { timeout: 5000 })
    await win.getByRole('menuitem', { name: /^Delete/ }).first().click()
    ok(await asks(), 'the menu\'s Delete asks')
    await button('Delete').click()
    ok(await until(() => !there('f10.txt'), 5000), 'and takes the file')
    ok(await onRow('f11.txt'), `a delete from the menu comes back to the list too (${await said()})`)

    // Marks: several rows at once.
    await pick('f05.txt')
    await listRow(win, 'f06.txt').click({ modifiers: ['Control'] })
    await sleep(300)
    await win.keyboard.press('Delete')
    ok(await asks(), 'Delete on two marked rows asks once')
    await win.keyboard.press('Enter')
    ok(await until(() => !there('f05.txt') && !there('f06.txt'), 5000), 'and both go')
    ok(await until(async () => (await where()).inList, 4000), `the keyboard is in the list after marks (${await said()})`)
    ok(await onRow('f07.txt'), `on the row the selection moved to (${await said()})`)
    await win.keyboard.press('Delete')
    ok(await asks(), 'and Delete asks with no click')
    await button('Cancel').click()
    await closed()

    // With the preview pane open.
    await win.locator('[data-testid="folder-browser"] button[aria-label="Preview pane"]').first().click()
    await win.waitForSelector('[data-testid="folder-browser"][data-preview]', { timeout: 8000 })
    await sleep(500)
    await pick('f08.txt')
    await sleep(600)
    await win.keyboard.press('Delete')
    ok(await asks(), 'Delete asks with the preview open')
    await win.keyboard.press('Enter')
    ok(await until(() => !there('f08.txt'), 5000), 'the previewed file goes')
    ok(await onRow('f09.txt'), `and the keyboard stays with the list, not the preview (${await said()})`)
    await sleep(700)
    ok(await onRow('f09.txt'), `still there once the next preview has come (${await said()})`)
    await win.keyboard.press('Delete')
    ok(await asks(), 'Delete asks with no click, the preview open')
    await button('Cancel').click()
    await closed()
    await win.locator('[data-testid="folder-browser"] button[aria-label="Preview pane"]').first().click()
    await until(async () => !(await win.locator('[data-testid="folder-browser"][data-preview]').count()), 8000)
    await sleep(400)

    // The owner went to a field while the delete ran: the focus stays there.
    await pick('f11.txt')
    await win.keyboard.press('Delete')
    ok(await asks(), 'Delete asks before the address bar')
    await win.evaluate(() => {
      const yes = [...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent === 'Delete')
      yes.click()
      // The same tick: the delete is still on its way when the field opens.
      document.querySelector('[data-testid="browse-edit-path"]').click()
    })
    ok(await until(() => !there('f11.txt'), 5000), 'the file goes')
    ok(
      await until(async () => (await where()).tag === 'INPUT', 4000),
      `the address bar has the keyboard (${await said()})`
    )
    await sleep(800)
    ok((await where()).tag === 'INPUT', `and the finished delete does not take it (${await said()})`)
    await win.keyboard.press('Escape')
    await sleep(300)

    // The owner went to another window: the same (document.hasFocus is what
    // says so, stubbed: the e2e's windows cannot really be left).
    await pick('f12.txt')
    await win.keyboard.press('Delete')
    ok(await asks(), 'Delete asks before leaving the window')
    await win.evaluate(() => {
      document.hasFocus = () => false
      ;[...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent === 'Delete').click()
    })
    ok(await until(() => !there('f12.txt'), 5000), 'the file goes with the window left')
    await sleep(800)
    ok(!(await where()).inList, `and nothing moved the focus back into the list (${await said()})`)
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

// WHAT AN ACTION MAKES IS MARKED, EXPLORER'S WAY (#101). A paste, a
// dropped move, Duplicate, Extract here (the folder it makes) and what an
// undo puts back or a redo makes again: the rows that landed are selected
// and scrolled into view.
export async function landingMarksScenario(fixtures) {
  console.log('landing marks: what an action makes is selected and in view')
  const dir = join(fixtures, 'landing-marks')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, 'into'), { recursive: true })
  // Enough rows that the last one is off screen from the top of the list.
  for (let i = 0; i < 80; i += 1) writeFileSync(join(dir, `f${String(i).padStart(2, '0')}.txt`), `row ${i}\n`)
  copyFileSync(join(fixtures, 'zips', 'wrapped.zip'), join(dir, 'pack.zip'))
  // Where the drops come from: outside the folder on screen.
  const outside = join(fixtures, 'landing-marks-outside')
  rmSync(outside, { recursive: true, force: true })
  mkdirSync(outside, { recursive: true })
  for (const n of ['win-copy.txt', 'own-move.txt']) writeFileSync(join(outside, n), `dropped ${n}\n`)
  const { app, win } = await launch(join(dir, 'f00.txt'))
  const list = '[data-testid="browse-list"]'
  /** Drop real files on the list itself (the folder on screen), as Windows
   *  delivers a drop: the same simulation as dropBackScenario's. */
  const dropOnList = async (paths) => {
    await win.evaluate(() => {
      document.getElementById('e2e-drop-input')?.remove()
      const input = document.createElement('input')
      input.type = 'file'
      input.multiple = true
      input.id = 'e2e-drop-input'
      input.style.display = 'none'
      document.body.append(input)
    })
    await win.setInputFiles('#e2e-drop-input', paths)
    return win.evaluate((sel) => {
      const input = document.getElementById('e2e-drop-input')
      const dt = new DataTransfer()
      for (const f of input.files) dt.items.add(f)
      dt.effectAllowed = 'copyLink'
      const el = document.querySelector(sel)
      if (!el) return false
      const r = el.getBoundingClientRect()
      const opts = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + 20, clientY: r.top + r.height / 2 }
      el.dispatchEvent(new DragEvent('dragenter', opts))
      el.dispatchEvent(new DragEvent('dragover', opts))
      el.dispatchEvent(new DragEvent('drop', opts))
      input.remove()
      return true
    }, list)
  }
  const row = (suffix) => win.locator(`${list} [data-browse-path$="${suffix}" i]`).first()
  const marked = () =>
    win.evaluate(
      (l) =>
        [...document.querySelectorAll(`${l} [data-browse-path][aria-selected="true"]`)].map(
          (r) => /[^\\]*$/.exec(r.getAttribute('data-browse-path') ?? '')?.[0]
        ),
      list
    )
  /** The row is drawn and inside the list's box. */
  const inView = (name) =>
    win.evaluate(
      ([l, n]) => {
        const box = document.querySelector(l)?.getBoundingClientRect()
        const r = [...document.querySelectorAll(`${l} [data-browse-path]`)].find((x) =>
          (x.getAttribute('data-browse-path') ?? '').toLowerCase().endsWith('\\' + n.toLowerCase())
        )
        if (!box || !r) return false
        const b = r.getBoundingClientRect()
        return b.top >= box.top - 1 && b.bottom <= box.bottom + 1
      },
      [list, name]
    )
  const toTop = () =>
    win.evaluate((l) => {
      const scroller = [...document.querySelectorAll(`${l}, ${l} *`)].find((e) => e.scrollHeight > e.clientHeight + 4)
      if (scroller) scroller.scrollTop = 0
    }, list)
  const toEnd = () =>
    win.evaluate((l) => {
      const scroller = [...document.querySelectorAll(`${l}, ${l} *`)].find((e) => e.scrollHeight > e.clientHeight + 4)
      if (scroller) scroller.scrollTop = scroller.scrollHeight
    }, list)
  const menuRow = async (suffix, label) => {
    await row(suffix).locator('.browse-name-text').click({ button: 'right' })
    await win.waitForSelector('[role="menu"]', { timeout: 5000 })
    await win.getByRole('menuitem', { name: new RegExp(`^${label}`) }).first().click()
  }
  const landed = async (names, what) => {
    const want = JSON.stringify([...names].sort())
    ok(
      await until(async () => JSON.stringify((await marked()).sort()) === want, 15000, 100),
      `${what}: marked (${JSON.stringify(await marked())})`
    )
    ok(await until(() => inView(names[0]), 3000, 100), `${what}: and in view`)
  }
  try {
    await toList(win)
    ok(await until(async () => (await row('f00.txt').count()) === 1, 10000), 'the Explorer shows the folder')

    // DUPLICATE: the copy is marked.
    await menuRow('f01.txt', 'Duplicate')
    ok(await until(() => readdirSync(dir).some((n) => /^f01 .*copy.*\.txt$/i.test(n) || /^f01 \(\d\)\.txt$/i.test(n)), 8000), 'Duplicate makes a copy')
    const copy = readdirSync(dir).find((n) => n.startsWith('f01') && n !== 'f01.txt')
    await landed([copy], 'Duplicate')

    // UNDO puts a deleted file back: marked, and scrolled to from the top.
    const last = 'f79.txt'
    await toEnd()
    await sleep(300)
    await row(last).locator('.browse-name-text').click()
    await win.keyboard.press('Delete')
    const ask = win.getByRole('dialog', { name: `Delete ${last}?`, exact: true })
    ok(await until(async () => (await ask.count()) === 1, 5000), 'Del asks')
    await win.getByRole('button', { name: 'Delete', exact: true }).click()
    ok(await until(() => !existsSync(join(dir, last)), 10000), `${last} goes to the Recycle Bin`)
    await sleep(500)
    await toTop()
    await row('f00.txt').locator('.browse-name-text').click()
    await sleep(300)
    ok(!(await inView(last)), `with the list at its top, ${last} is out of view`)
    await win.keyboard.press('Control+z')
    // The Recycle Bin restore is a PowerShell call: seconds, more under load.
    ok(await until(() => existsSync(join(dir, last)), 40000), 'Ctrl+Z puts it back')
    await landed([last], 'what the undo put back')

    // REDO makes it again: Duplicate undone, then redone, marks the new copy.
    await toTop()
    await sleep(300)
    await menuRow('f02.txt', 'Duplicate')
    ok(await until(() => readdirSync(dir).some((n) => n.startsWith('f02') && n !== 'f02.txt'), 8000), 'a second Duplicate')
    const copy2 = readdirSync(dir).find((n) => n.startsWith('f02') && n !== 'f02.txt')
    await landed([copy2], 'the second Duplicate')
    await row('f00.txt').locator('.browse-name-text').click()
    await win.keyboard.press('Control+z')
    ok(await until(() => !existsSync(join(dir, copy2)), 10000), 'Ctrl+Z takes the copy away')
    await sleep(500)
    await row('f00.txt').locator('.browse-name-text').click()
    await win.keyboard.press('Control+y')
    ok(await until(() => readdirSync(dir).some((n) => n.startsWith('f02') && n !== 'f02.txt'), 10000), 'Ctrl+Y makes it again')
    const copy3 = readdirSync(dir).find((n) => n.startsWith('f02') && n !== 'f02.txt')
    await landed([copy3], 'what the redo made')

    // A PASTE of two files: both marked.
    await row('f03.txt').locator('.browse-name-text').click()
    await row('f04.txt').locator('.browse-name-text').click({ modifiers: ['Control'] })
    await win.keyboard.press('Control+c')
    ok(await until(() => win.evaluate(() => window.prism.clipboardHasFiles()), 8000), 'Ctrl+C copies two files')
    await win.keyboard.press('Control+v')
    ok(await until(() => existsSync(join(dir, 'f03 (2).txt')) && existsSync(join(dir, 'f04 (2).txt')), 15000), 'Ctrl+V pastes both')
    await landed(['f03 (2).txt', 'f04 (2).txt'], 'the paste')

    // A DROPPED MOVE into a folder, then undone: back where it was, marked.
    await row('f05.txt').locator('.browse-name-text').dragTo(row('\\into').locator('.browse-name-text'))
    const moved = await until(() => existsSync(join(dir, 'into', 'f05.txt')), 8000)
    ok(moved, 'a drop moves f05 into the folder')
    if (moved) {
      await row('f00.txt').locator('.browse-name-text').click()
      await win.keyboard.press('Control+z')
      ok(await until(() => existsSync(join(dir, 'f05.txt')), 10000), 'Ctrl+Z moves it back')
      await landed(['f05.txt'], 'the move undone')
    }

    // EXTRACT HERE: the folder it makes is marked.
    await toEnd()
    await sleep(300)
    await menuRow('pack.zip', 'Extract here')
    ok(await until(() => existsSync(join(dir, 'Collection')), 20000), 'Extract here makes its folder')
    await landed(['Collection'], 'Extract here')

    // A COPY DROPPED IN FROM WINDOWS onto the folder on screen (#103's copy):
    // marked, and scrolled to (it sorts after f79).
    await toTop()
    await row('f00.txt').locator('.browse-name-text').click()
    ok(await dropOnList([join(outside, 'win-copy.txt')]), 'a file from Windows is dropped on the list')
    ok(await until(() => existsSync(join(dir, 'win-copy.txt')), 10000), 'the drop copies it into the folder on screen')
    await landed(['win-copy.txt'], 'a copy dropped in from Windows')

    // PRISM'S OWN DRAG DROPPED ON THE FOLDER ON SCREEN is a move, and the
    // moved file is marked.
    await toTop()
    await row('f00.txt').locator('.browse-name-text').click()
    ok(!!(await dragFake.start(app, [join(outside, 'own-move.txt')])), 'the fake broadcast an OS drag record')
    await sleep(300)
    ok(await dropOnList([join(outside, 'own-move.txt')]), "Prism's own file is dropped on the list")
    ok(
      await until(() => existsSync(join(dir, 'own-move.txt')) && !existsSync(join(outside, 'own-move.txt')), 10000),
      'the drop moves it into the folder on screen'
    )
    await landed(['own-move.txt'], 'a move dropped on the folder on screen')
    await dragFake.end(app)
    await sleep(1800) // past the renderer's grace for the end message
  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
    rmSync(outside, { recursive: true, force: true })
  }
}

/**
 * THE LOADING BAR (owner, 2026-11-09: "when you delte or paste a lot of images
 * or restore with ctrl z it shoudl show a loading bar unti its done because
 * right now they jstu tickle in and teh files in teh direcotry constantly move
 * making it ahrd to navigate"). A job over one second puts a bar over that tab's
 * list; the list behind cannot be used and does not change; it shows the finished
 * folder once. These scenarios are all on real files: the only seam is
 * PRISM_E2E_SLOW_COPY (ms per chunk, behind --e2e), so one big file has time to
 * be cancelled mid-write.
 */
const BUSY = '[data-busy-bar]'
const busyFiles = (dir, n) => {
  mkdirSync(dir, { recursive: true })
  for (let i = 0; i < n; i += 1) writeFileSync(join(dir, `f${String(i).padStart(4, '0')}.txt`), 'x')
  writeFileSync(join(dir, 'notes.txt'), 'notes')
}
/** Sample every frame (and a timer, for a window that paints rarely): how many
 *  times the bar was up, and every "N items" the status line said while it was. */
const busyWatch = (win) =>
  win.evaluate(() => {
    window.__busy = { up: 0, statuses: [], after: [] }
    const look = () => {
      const up = !!document.querySelector('[data-busy-bar]')
      const said = document.querySelector('.browse-status span')?.textContent ?? ''
      if (up) {
        window.__busy.up += 1
        if (window.__busy.statuses.at(-1) !== said) window.__busy.statuses.push(said)
      } else if (window.__busy.up && window.__busy.after.at(-1) !== said) window.__busy.after.push(said)
    }
    const frame = () => {
      look()
      requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
    setInterval(look, 8)
  })
const busyUp = (win, ms = 15000) => win.waitForSelector(BUSY, { timeout: ms }).then(() => true, () => false)
const busyGone = (win, ms = 120000) =>
  until(async () => (await win.locator(BUSY).count()) === 0, ms, 100)

export async function busyQuickScenario(fixtures) {
  console.log('a job under a second never shows the bar')
  const dir = join(fixtures, 'busyquick')
  rmSync(dir, { recursive: true, force: true })
  busyFiles(dir, 3)
  mkdirSync(join(dir, 'into'))
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'notes.txt'))
  const cdp = await win.context().newCDPSession(win)
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  try {
    await explorerAt(win, dir)
    await busyWatch(win)
    await listRow(win, 'f0000.txt').locator('.browse-name-text').click()
    await win.keyboard.press('Control+c')
    ok(await until(() => win.evaluate(() => window.prism.clipboardHasFiles()), 8000), 'one small file on the clipboard')
    await win.keyboard.press('Control+v')
    ok(await until(() => existsSync(join(dir, 'f0000 (2).txt')), 8000), 'a one-file paste lands')
    await listRow(win, 'f0001.txt').locator('.browse-name-text').click()
    await win.keyboard.press('Delete')
    await win.locator('[role="dialog"] button:text-is("Delete")').click()
    ok(await until(() => !existsSync(join(dir, 'f0001.txt')), 8000), 'a one-file delete goes')
    await sleep(1500)
    ok((await win.evaluate(() => window.__busy.up)) === 0, 'neither showed the bar on any frame')
  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

export async function busyHoldScenario(fixtures) {
  console.log('a job over a second holds the list behind a bar')
  const dir = join(fixtures, 'busyhold')
  const other = join(fixtures, 'busyhold-other')
  rmSync(dir, { recursive: true, force: true })
  rmSync(other, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'notes.txt'), 'notes')
  busyFiles(join(dir, 'many'), 500)
  busyFiles(other, 3)
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'notes.txt'))
  const cdp = await win.context().newCDPSession(win)
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  const state = () =>
    win.evaluate(() => ({
      selected: [...document.querySelectorAll('.browse-row[aria-selected="true"]')].map((r) => r.dataset.browsePath),
      rows: [...document.querySelectorAll('.browse-row[data-browse-path]')].map((r) => r.dataset.browsePath),
      top: document.querySelector('[data-testid="browse-list"]').scrollTop,
      status: document.querySelector('.browse-status span')?.textContent ?? ''
    }))
  try {
    await explorerAt(win, dir)
    await win.locator('[data-testid="browse-edit-path"]').click()
    await win.locator('.browse-path-form input').fill(join(dir, 'many'))
    await win.keyboard.press('Enter')
    ok(await until(async () => (await listRow(win, 'f0000.txt').count()) === 1, 15000), 'into the folder')
    await sleep(600)
    await busyWatch(win)
    await listRow(win, 'f0000.txt').locator('.browse-name-text').click()
    await win.keyboard.press('Control+a')
    await win.keyboard.press('Delete')
    await win.locator('[role="dialog"] button:text-is("Delete")').click()
    ok(await busyUp(win), 'a delete over one second shows the bar')
    if (!(await win.locator(BUSY).count())) return
    // The shared progress card (#501): the title says what, a small count how far.
    const label = await win.locator('[data-job-title]').textContent()
    ok(label === 'Deleting 501 items', `it says what is happening ("${label}")`)
    ok(
      await until(async () => /^\d+ of 501$/.test((await win.locator('[data-job-count]').textContent().catch(() => '')) ?? ''), 5000, 50),
      `and how far, as a small count ("${await win.locator('[data-job-count]').textContent().catch(() => '')}")`
    )
    ok((await win.locator('[data-job-file]').count()) === 1, 'with a line for the file being worked on')
    await win.waitForTimeout(200)
    await win.screenshot({ path: join(SHOTS, 'busy-bar.png') })
    const before = await state()
    const box = await win.locator('[data-testid="browse-list"]').boundingBox()
    // Click on a row, Delete and an arrow, and the wheel: none of them lands.
    await win.mouse.click(box.x + 120, box.y + 80)
    await win.keyboard.press('ArrowDown')
    await win.keyboard.press('Delete')
    await win.mouse.move(box.x + 200, box.y + 200)
    await win.mouse.wheel(0, 900)
    await sleep(350)
    const after = await state()
    ok((await win.locator('[role="dialog"]').count()) === 0, 'Delete on the held list asks nothing')
    ok(JSON.stringify(after.selected) === JSON.stringify(before.selected) && after.top === before.top, 'a click, a key and the wheel change nothing behind it')
    ok(JSON.stringify(after.rows) === JSON.stringify(before.rows) && after.status === before.status, `the list does not change behind it (${before.status} / ${after.status})`)
    ok(await win.evaluate(() => !!document.querySelector('.browse-list-frame').inert), 'the list is inert while held')

    // ANOTHER TAB STAYS USABLE, and the job goes on while you are away.
    await win.keyboard.press('Control+t')
    await sleep(500)
    await win.locator('[data-testid="browse-edit-path"]').click()
    await win.locator('.browse-path-form input').fill(other)
    await win.keyboard.press('Enter')
    ok(await until(async () => (await listRow(win, 'f0001.txt').count()) === 1, 15000), 'a new tab goes to another folder')
    ok((await win.locator(BUSY).count()) === 0, 'another tab on another folder has no bar')
    await listRow(win, 'f0001.txt').locator('.browse-name-text').click()
    ok(await win.evaluate(() => [...document.querySelectorAll('.browse-row[aria-selected="true"]')].some((r) => r.dataset.browsePath.endsWith('f0001.txt'))), 'and its list answers a click')
    await win.keyboard.press('Control+w')
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await sleep(300)
    await win.evaluate(() => {
      window.__busy.after = []
    })

    ok(await busyGone(win), 'the bar ends')
    await sleep(300)
    const seen = await win.evaluate(() => window.__busy)
    ok(seen.statuses.length === 1, `one status while held: the folder never trickled (${JSON.stringify(seen.statuses)})`)
    ok(seen.after.length <= 2 && /^0 items/.test(seen.after.at(-1) ?? ''), `and it shows the finished folder once (${JSON.stringify(seen.after)})`)
    // CTRL+Z PUTS THEM BACK UNDER THE SAME BAR, marked as they arrive.
    await win.evaluate(() => {
      window.__busy.up = 0
      window.__busy.statuses = []
      window.__busy.after = []
    })
    await win.keyboard.press('Control+z')
    ok(await busyUp(win, 20000), 'Ctrl+Z over one second shows the bar')
    const restoring = await win.locator('[data-job-title]').textContent().catch(() => '')
    ok(/^Restoring/.test(restoring ?? ''), `saying it restores ("${restoring}")`)
    ok(await busyGone(win), 'and it ends')
    ok(await until(async () => (await state()).status.startsWith('501'), 30000), 'and the folder is back')
    const marks = await win.locator('.browse-row[aria-selected="true"]').count()
    ok(marks > 1, `what came back is marked (${marks} rows)`)
  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
    rmSync(other, { recursive: true, force: true })
  }
}

export async function busyPasteScenario(fixtures) {
  console.log('a big paste shows the bar and lands marked')
  const dir = join(fixtures, 'busypaste')
  rmSync(dir, { recursive: true, force: true })
  busyFiles(join(dir, 'src'), 3000)
  mkdirSync(join(dir, 'into'))
  writeFileSync(join(dir, 'notes.txt'), 'n')
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'notes.txt'))
  const cdp = await win.context().newCDPSession(win)
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  try {
    await explorerAt(win, dir)
    await listRow(win, '\\src').dblclick()
    ok(await until(async () => (await listRow(win, 'f0000.txt').count()) === 1, 15000), 'into the source folder')
    await listRow(win, 'f0000.txt').locator('.browse-name-text').click()
    await win.keyboard.press('Control+a')
    await win.keyboard.press('Control+c')
    ok(await until(() => win.evaluate(() => window.prism.clipboardHasFiles()), 15000), 'on the clipboard')
    await win.locator('[data-testid="browse-edit-path"]').click()
    await win.locator('.browse-path-form input').fill(join(dir, 'into'))
    await win.keyboard.press('Enter')
    ok(await until(async () => ((await win.locator('.browse-path').getAttribute('data-path')) ?? '').endsWith('into'), 8000), 'into the target')
    await sleep(500)
    await busyWatch(win)
    await win.locator('[data-testid="browse-list"]').click({ position: { x: 300, y: 200 } })
    await win.keyboard.press('Control+v')
    ok(await busyUp(win, 30000), 'a paste over one second shows the bar')
    if (await win.locator(BUSY).count()) {
      const label = await win.locator('[data-job-title]').textContent().catch(() => '')
      ok(/^Copying/.test(label ?? ''), `saying what it does ("${label}")`)
      ok(await busyGone(win), 'the bar ends')
    }
    ok(await until(async () => (await win.locator('.browse-row[aria-selected="true"]').count()) > 1, 15000), 'what arrived is marked')
    ok(await until(() => readdirSync(join(dir, 'into')).length === 3001, 15000), 'every file landed')
    ok(await win.evaluate(() => !!document.activeElement?.closest('.browse-list')), 'the keyboard is back on the list')
  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

export async function busyCancelScenario(fixtures) {
  console.log('Cancel stops the job, leaves no partial, undo is right')
  const dir = join(fixtures, 'busycancel')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, 'into'), { recursive: true })
  writeFileSync(join(dir, 'notes.txt'), 'n')
  const big = join(dir, 'big.bin')
  const chunk = Buffer.alloc(16 * 1024 * 1024, 7)
  for (let i = 0; i < 8; i += 1) appendFileSync(big, chunk)
  busyFiles(join(dir, 'many'), 500)
  const { app, win } = await launchWith({ ...NO_INDEX, PRISM_E2E_SLOW_COPY: '3' }, join(dir, 'notes.txt'))
  const cdp = await win.context().newCDPSession(win)
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  try {
    await explorerAt(win, dir)
    await listRow(win, 'big.bin').locator('.browse-name-text').click()
    await win.keyboard.press('Control+c')
    ok(await until(() => win.evaluate(() => window.prism.clipboardHasFiles()), 8000), 'the big file is on the clipboard')
    await listRow(win, '\\into').dblclick()
    ok(await until(async () => ((await win.locator('.browse-path').getAttribute('data-path')) ?? '').endsWith('into'), 8000), 'into the folder')
    await win.locator('[data-testid="browse-list"]').click({ position: { x: 300, y: 200 } })
    await win.keyboard.press('Control+v')
    ok(await busyUp(win, 20000), 'one slow file over a second shows the bar')
    if (!(await win.locator(BUSY).count())) return
    await win.locator('[data-busy-cancel]').click()
    const t0 = Date.now()
    ok(await busyGone(win, 8000), 'Cancel by the mouse lifts it')
    ok(Date.now() - t0 < 6000, `without waiting for the copy (${Date.now() - t0} ms)`)
    await sleep(800)
    ok(!existsSync(join(dir, 'into', 'big.bin')), 'no partial file is left')
    ok(await until(async () => /Stopped/.test(await win.locator('[data-job-note]').textContent().catch(() => '')), 4000, 80), 'and a quiet line says it stopped')

    await win.locator('[data-testid="browse-edit-path"]').click()
    await win.locator('.browse-path-form input').fill(join(dir, 'many'))
    await win.keyboard.press('Enter')
    ok(await until(async () => (await listRow(win, 'f0000.txt').count()) === 1, 15000), 'to the many files')
    await listRow(win, 'f0000.txt').locator('.browse-name-text').click()
    await win.keyboard.press('Control+a')
    await win.keyboard.press('Delete')
    await win.locator('[role="dialog"] button:text-is("Delete")').click()
    ok(await busyUp(win, 20000), 'the delete shows the bar')
    await sleep(400)
    await win.keyboard.press('Escape')
    ok(await busyGone(win, 20000), 'Escape cancels by the keyboard')
    await sleep(500)
    const left = readdirSync(join(dir, 'many')).length
    ok(left > 1 && left < 501, `some went, some stayed (${left} of 501 left)`)
    await win.keyboard.press('Control+z')
    ok(await until(() => readdirSync(join(dir, 'many')).length === 501, 90000, 200), 'Ctrl+Z brings back exactly what went')
    await sleep(400)
    await win.keyboard.press('Control+z')
    ok(await until(async () => /Nothing to undo/.test(await win.locator('body').innerText()), 4000, 100), 'and nothing is left on the stack')
  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

export async function busyFailScenario(fixtures) {
  console.log('a job that fails still lifts the bar')
  const dir = join(fixtures, 'busyfail')
  rmSync(dir, { recursive: true, force: true })
  busyFiles(dir, 3)
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'notes.txt'))
  const cdp = await win.context().newCDPSession(win)
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  try {
    await explorerAt(win, dir)
    await listRow(win, 'f0000.txt').locator('.browse-name-text').click()
    await listRow(win, 'f0001.txt').locator('.browse-name-text').click({ modifiers: ['Shift'] })
    await win.keyboard.press('Delete')
    await win.waitForSelector('[role="dialog"]', { timeout: 5000 })
    // Gone before the answer: the bin's retries take more than a second, then
    // it says so.
    rmSync(join(dir, 'f0000.txt'))
    rmSync(join(dir, 'f0001.txt'))
    await win.locator('[role="dialog"] button:text-is("Delete")').click()
    ok(await busyUp(win, 8000), 'a failing job over one second shows the bar')
    ok(await busyGone(win, 15000), 'and still lifts it')
    ok(await until(async () => /could not be moved to the Recycle Bin/.test(await win.locator('[role="dialog"]').textContent().catch(() => '')), 6000), 'and the failure says so')
    ok(await win.evaluate(() => !document.querySelector('.browse-list-frame').inert), 'the list is not held')
  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

/** A press on the wash around the panel is no press anywhere: Escape still
 *  cancels, and the keyboard still comes home to the list (review, 2026-11-09). */
export async function busyBackdropScenario(fixtures) {
  console.log('a press beside the panel loses neither Escape nor the keyboard')
  const dir = join(fixtures, 'busyback')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, 'into'), { recursive: true })
  writeFileSync(join(dir, 'notes.txt'), 'n')
  const big = join(dir, 'big.bin')
  const chunk = Buffer.alloc(16 * 1024 * 1024, 7)
  for (let i = 0; i < 8; i += 1) appendFileSync(big, chunk)
  const { app, win } = await launchWith({ ...NO_INDEX, PRISM_E2E_SLOW_COPY: '3' }, join(dir, 'notes.txt'))
  const cdp = await win.context().newCDPSession(win)
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  try {
    await explorerAt(win, dir)
    await listRow(win, 'big.bin').locator('.browse-name-text').click()
    await win.keyboard.press('Control+c')
    ok(await until(() => win.evaluate(() => window.prism.clipboardHasFiles()), 8000), 'on the clipboard')
    await listRow(win, '\\into').dblclick()
    ok(await until(async () => ((await win.locator('.browse-path').getAttribute('data-path')) ?? '').endsWith('into'), 8000), 'into the folder')
    await win.locator('[data-testid="browse-list"]').click({ position: { x: 300, y: 200 } })
    await win.keyboard.press('Control+v')
    ok(await busyUp(win, 20000), 'the bar shows')
    const box = await win.locator('.browse-busy').boundingBox()
    await win.mouse.click(box.x + 12, box.y + 12)
    await sleep(200)
    await win.keyboard.press('Escape')
    ok(await busyGone(win, 6000), 'Escape cancels after a press on the wash')
    await sleep(800)
    ok(!existsSync(join(dir, 'into', 'big.bin')), 'no partial file is left')
    ok(await until(() => win.evaluate(() => !!document.activeElement?.closest('.browse-list')), 3000), 'and the keyboard is back on the list')
  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

/** A cut stopped partway: the rest is still cut, the next paste moves only that
 *  and says nothing about what already went (review, 2026-11-09). */
export async function busyCutCancelScenario(fixtures) {
  console.log('Cancel on a cut and paste, then paste again')
  const dir = join(fixtures, 'busycut')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, 'into'), { recursive: true })
  writeFileSync(join(dir, 'notes.txt'), 'n')
  writeFileSync(join(dir, 'a.txt'), 'a')
  const big = join(dir, 'big.bin')
  const chunk = Buffer.alloc(16 * 1024 * 1024, 7)
  for (let i = 0; i < 8; i += 1) appendFileSync(big, chunk)
  // A second process holds big.bin, so its rename fails and the cut falls to
  // the slow copy, where Cancel can reach it (moveOps.test's lock).
  const holder = spawn(
    'powershell',
    ['-NoProfile', '-Command', `$f = [System.IO.File]::Open('${big}', 'Open', 'Read', 'Read'); [Console]::Out.WriteLine('locked'); [Console]::Out.Flush(); Start-Sleep -Seconds 120`],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
  )
  await new Promise((done) => holder.stdout.once('data', done))
  const { app, win } = await launchWith({ ...NO_INDEX, PRISM_E2E_SLOW_COPY: '3' }, join(dir, 'notes.txt'))
  const cdp = await win.context().newCDPSession(win)
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  try {
    await explorerAt(win, dir)
    await listRow(win, 'a.txt').locator('.browse-name-text').click()
    await listRow(win, 'big.bin').locator('.browse-name-text').click({ modifiers: ['Control'] })
    await win.keyboard.press('Control+x')
    ok(await until(() => win.evaluate(() => window.prism.clipboardHasFiles()), 8000), 'both are cut')
    await listRow(win, '\\into').dblclick()
    ok(await until(async () => ((await win.locator('.browse-path').getAttribute('data-path')) ?? '').endsWith('into'), 8000), 'into the folder')
    await win.locator('[data-testid="browse-list"]').click({ position: { x: 300, y: 200 } })
    await win.keyboard.press('Control+v')
    ok(await busyUp(win, 20000), 'the slow one shows the bar')
    await win.locator('[data-busy-cancel]').click()
    ok(await busyGone(win, 8000), 'Cancel lifts it')
    await sleep(800)
    ok(existsSync(join(dir, 'into', 'a.txt')), 'what moved first stayed moved')
    ok(!existsSync(join(dir, 'into', 'big.bin')), 'no partial file is left')
    ok(statSync(big).size === 128 * 1024 * 1024, 'and the source was not touched')

    holder.kill()
    await sleep(600)
    await win.locator('[data-testid="browse-list"]').click({ position: { x: 300, y: 200 } })
    await win.keyboard.press('Control+v')
    ok(await until(() => existsSync(join(dir, 'into', 'big.bin')) && !existsSync(big), 15000), 'a second paste moves what was left')
    await sleep(500)
    const said = await win.locator('[role="dialog"]').textContent({ timeout: 300 }).catch(() => '')
    ok(!said, `and says nothing about what already went ("${said}")`)
  } finally {
    holder.kill()
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

/** Ctrl+Z on a big move counts on the bar (review, 2026-11-09): undo moves one
 *  item per call, and each call's own "0 of 1" pinned the bar at 0%. */
export async function busyUndoMoveScenario(fixtures) {
  console.log('Ctrl+Z on a big move counts on the bar')
  const dir = join(fixtures, 'busyundomove')
  const many = join(dir, 'many')
  rmSync(dir, { recursive: true, force: true })
  busyFiles(many, 800)
  mkdirSync(join(many, 'into'))
  writeFileSync(join(dir, 'notes.txt'), 'n')
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'notes.txt'))
  const cdp = await win.context().newCDPSession(win)
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  try {
    await explorerAt(win, dir)
    await win.locator('[data-testid="browse-edit-path"]').click()
    await win.locator('.browse-path-form input').fill(many)
    await win.keyboard.press('Enter')
    ok(await until(async () => (await listRow(win, 'f0000.txt').count()) === 1, 15000), 'into the folder')
    await sleep(600)
    await listRow(win, 'f0000.txt').locator('.browse-name-text').click()
    await win.keyboard.press('Control+a')
    await listRow(win, 'into').locator('.browse-name-text').click({ modifiers: ['Control'] })
    const from = await listRow(win, 'f0000.txt').locator('.browse-name-text').boundingBox()
    const onto = await listRow(win, 'into').boundingBox()
    await win.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
    await win.mouse.down()
    await win.mouse.move(onto.x + onto.width / 2, onto.y + onto.height / 2, { steps: 12 })
    await sleep(250)
    await win.mouse.up()
    ok(await until(() => readdirSync(join(many, 'into')).length === 801, 30000, 200), 'all 801 moved')
    await busyGone(win, 30000)
    await sleep(1500)
    await win.evaluate(() => {
      window.__undoBar = { titles: [], labels: [], pcts: [] }
      setInterval(() => {
        const title = document.querySelector('[data-job-title]')?.textContent
        if (title && !window.__undoBar.titles.includes(title)) window.__undoBar.titles.push(title)
        const label = document.querySelector('[data-job-count]')?.textContent
        if (!label) return
        if (!window.__undoBar.labels.includes(label)) window.__undoBar.labels.push(label)
        const pct = document.querySelector('[data-busy-bar] [role="progressbar"]')?.getAttribute('aria-valuenow')
        if (pct) window.__undoBar.pcts.push(parseInt(pct, 10))
      }, 30)
    })
    await win.keyboard.press('Control+z')
    ok(await busyUp(win, 20000), 'the undo shows the bar')
    ok(await busyGone(win), 'and ends')
    ok(await until(() => readdirSync(join(many, 'into')).length === 0, 30000, 200), 'all of it came back')
    const seen = await win.evaluate(() => window.__undoBar)
    const stray = seen.labels.filter((l) => !/^\d+ of 801$/.test(l))
    ok(seen.labels.length > 1 && !stray.length, `it counts the whole step (${seen.labels.length} labels, stray: ${JSON.stringify(stray.slice(0, 3))})`)
    ok(seen.titles.length === 1 && seen.titles[0] === 'Moving 801 items', `under one title (${JSON.stringify(seen.titles)})`)
    ok(seen.pcts.some((p) => p > 0 && p < 100), `and the bar moves (${seen.pcts.filter((p) => p > 0 && p < 100).length} readings between 0 and 100)`)
  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

/** A BIG PASTE SHOWS IN THE LIST (owner, 2026-10-28: "for bigger items or
 *  things that take time to paste it should show a progress bar now nothing
 *  happens and suddenly items just appear"). A 600 MB file pasted from the
 *  list: while it copies, the job chip is up, ON TOP (the point at its centre
 *  is the chip, not a panel over it), with its bar. */
export async function pasteProgressScenario(fixtures) {
  console.log('a big paste shows its progress')
  const dir = join(fixtures, 'pasteprogress')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, 'into'), { recursive: true })
  const big = join(dir, 'big.bin')
  // Real bytes, not a sparse file: a sparse copy finishes before a frame.
  const chunk = Buffer.alloc(16 * 1024 * 1024, 7)
  for (let i = 0; i < 38; i += 1) appendFileSync(big, chunk)
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'into'))
  const row = (suffix) => win.locator(`[data-testid="browse-list"] [data-browse-path$="${suffix}"]`)
  try {
    await explorerAt(win, dir)
    await row('big.bin').locator('.browse-name-text').click()
    await win.keyboard.press('Control+c')
    ok(await until(() => win.evaluate(() => window.prism.clipboardHasFiles()), 8000), 'the file is on the clipboard')
    await row('\\into').dblclick()
    ok(await until(async () => ((await win.locator('.browse-path').getAttribute('data-path')) ?? '').endsWith('into'), 8000), 'into the folder')
    await win.locator('[data-testid="browse-list"]').click({ position: { x: 300, y: 200 } })
    await win.keyboard.press('Control+v')
    // The row is there while it copies: inert, saying Copying, with a bar
    // that fills, and only then a normal row.
    const look = () =>
      win.evaluate(() => {
        const r = document.querySelector('[data-testid="browse-list"] [data-browse-path$="big.bin"]')
        if (!r) return null
        return {
          landing: r.hasAttribute('data-landing'),
          inert: r.inert === true,
          type: r.querySelector('.browse-column-type')?.textContent ?? '',
          pct: Number(r.querySelector('.browse-landing')?.getAttribute('data-pct') ?? -1)
        }
      })
    let first = null
    const end = Date.now() + 20000
    while (Date.now() < end && !first) {
      const l = await look()
      if (l?.landing) first = l
      else await sleep(20)
    }
    ok(!!first && first.inert && first.type === 'Copying…' && first.pct >= 0, `while it copies, the item is a row with its bar (${JSON.stringify(first)})`)
    if (first) await win.screenshot({ path: join(SHOTS, 'paste-landing.png') })
    let moved = false
    const end2 = Date.now() + 20000
    while (Date.now() < end2) {
      const l = await look()
      if (!l?.landing) break
      if (l.pct > (first?.pct ?? 0)) moved = true
      await sleep(40)
    }
    ok(moved, 'and its bar fills as it copies')
    ok(
      await until(async () => {
        const l = await look()
        return !!l && !l.landing && !l.inert
      }, 30000),
      `then it is a normal row (${JSON.stringify(await look())})`
    )
    ok(await until(() => existsSync(join(dir, 'into', 'big.bin')) && statSync(join(dir, 'into', 'big.bin')).size === statSync(big).size, 30000), 'the copy lands whole')
    await win.screenshot({ path: join(SHOTS, 'paste-progress.png') })
  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * EVERY FILE OPERATION SAYS HOW IT WENT, AND PASTE NEVER WAITS ON WINDOWS
 * (#484; owner, 2026-11-06: "i had some issues copying from zip to the main
 * folder outside first i got the that didnt work, then it worked. make sure
 * logs are always on so you can see what happened"). The owner's copy of a
 * zip member sat 10 s on the PowerShell clipboard write and the two pastes
 * after it landed nothing, and the log could only say which calls ran. Now:
 * a member copied from the zip card and pasted in the folder lands, and the
 * log holds an `op` line for the copy (count, zip member, how long, which
 * way) and one for the paste (where, what landed). With the Windows write
 * held for 5 s (`__e2eClipWrite`, the fake clipboard's delay), a paste
 * straight after still lands at once, from Prism's own record. A file that
 * vanished between copy and paste fails: the log has the failed paste with
 * its reason, and the exact note the user was shown, and `npm run diag`
 * lists both as problems.
 */
export async function opOutcomeLogScenario(fixtures) {
  console.log('every file operation logs its outcome; paste never waits on the Windows clipboard (#484)')
  const AdmZip = (await import('adm-zip')).default
  const dir = join(fixtures, 'opoutcomelog')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const zip = new AdmZip()
  for (const n of ['alpha.txt', 'beta.txt', 'gamma.txt']) zip.addFile(n, Buffer.from(`${n} from the zip\n`))
  zip.writeZip(join(dir, 'members.zip'))
  writeFileSync(join(dir, 'notes.txt'), 'beside the zip\n')
  writeFileSync(join(dir, 'gone.txt'), 'about to vanish\n')
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'notes.txt'))
  const cdp = await win.context().newCDPSession(win)
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  const card = '[data-browse-preview] [data-archive-card]'
  const cardRow = (name) => win.locator(`${card} [data-archive-row="${name}"]`)
  const ops = () => readDiag().filter((l) => l.k === 'op')
  const opLine = (fn, ms = 10000) => until(() => ops().find(fn) ?? false, ms, 100)
  const dialogText = async () => (await win.locator('[role="dialog"]').allTextContents().catch(() => [])).join(' | ')
  const showCard = async (why) => {
    await zipRow(win, 'members.zip').click()
    ok(await until(async () => (await cardRow('beta.txt').count()) === 1, 15000), `${why}: the zip previews as its card`)
    await sleep(300)
  }
  const pasteInFolder = async () => {
    await listRow(win, 'notes.txt').locator('.browse-name-text').click()
    await win.keyboard.press('Control+v')
  }
  try {
    await explorerAt(win, dir)
    await showCard('first')

    // A MEMBER COPIED AND PASTED: it lands, and both ends are in the log.
    await cardRow('alpha.txt').click()
    await win.keyboard.press('Control+c')
    ok(await until(() => win.evaluate(() => window.prism.clipboardHasFiles()), 8000), 'Ctrl+C in the card puts the member on the clipboard')
    await pasteInFolder()
    ok(await until(() => existsSync(join(dir, 'alpha.txt')), 20000, 150), 'pasted in the folder, the member lands')
    const copy = await opLine((l) => l.op === 'copy' && l.n === 1 && l.ok === true)
    ok(
      !!copy && copy.source === 'zip-member' && typeof copy.ms === 'number' && !!copy.via && /alpha\.txt$/.test(copy.paths?.[0] ?? ''),
      `the log has the copy: one zip member, how long, which way (${JSON.stringify(copy)})`
    )
    const paste = await opLine((l) => l.op === 'paste' && l.landed === 1)
    ok(
      !!paste && paste.ok === true && paste.to === dir && paste.n === 1 && paste.failed === 0 && !!paste.source,
      `the log has the paste: where to, one asked, one landed, where from (${JSON.stringify(paste)})`
    )

    // THE WINDOWS WRITE HELD FOR 5 s (#484's 10 s hang): paste does not wait.
    await app.evaluate(() => {
      globalThis.__e2eClipWrite = { delayMs: 5000 }
    })
    await showCard('before the slow copy')
    await cardRow('beta.txt').click()
    const pressed = Date.now()
    await win.keyboard.press('Control+c')
    await sleep(150)
    await pasteInFolder()
    const landedFast = await until(() => existsSync(join(dir, 'beta.txt')), 3500, 50)
    ok(landedFast, `while the Windows write is slow, the paste lands the member at once (${Date.now() - pressed} ms after Ctrl+C)`)
    const slowPaste = await opLine((l) => l.op === 'paste' && l.landed === 1 && l.why === 'write-pending')
    ok(
      !!slowPaste && slowPaste.source === 'prism',
      `that paste came from Prism's own record, the write still pending (${JSON.stringify(ops().filter((l) => l.op === 'paste').at(-1))})`
    )
    const slowCopy = await opLine((l) => l.op === 'copy' && l.ok === true && l.ms >= 4500, 12000)
    ok(!!slowCopy, `and the copy's line says how long the write took (${JSON.stringify(ops().filter((l) => l.op === 'copy').at(-1))})`)
    await app.evaluate(() => {
      delete globalThis.__e2eClipWrite
    })

    // A FILE THAT VANISHED between copy and paste: the paste fails, and the
    // log says why and what the user was told.
    await listRow(win, 'gone.txt').locator('.browse-name-text').click()
    await win.keyboard.press('Control+c')
    ok(!!(await opLine((l) => l.op === 'copy' && /gone\.txt$/.test(l.paths?.[0] ?? ''))), 'the copy of gone.txt is logged')
    rmSync(join(dir, 'gone.txt'))
    await sleep(400)
    await pasteInFolder()
    ok(
      await until(async () => (await dialogText()).includes('Nothing could be pasted here.'), 10000),
      `the user is told nothing could be pasted (${await dialogText()})`
    )
    const failed = await opLine((l) => l.op === 'paste' && l.ok === false)
    ok(
      !!failed && failed.failed === 1 && failed.landed === 0 && (failed.failures ?? []).some((f) => f.name === 'gone.txt' && f.reason === 'ENOENT'),
      `the failed paste is logged with its reason (${JSON.stringify(failed)})`
    )
    const note = await until(() => readDiag().find((l) => l.k === 'note' && l.text === 'Nothing could be pasted here.') ?? false, 10000, 100)
    ok(!!note && note.op === 'paste' && note.level === 'error', `and the note's exact text, from the paste (${JSON.stringify(note)})`)
    await win.keyboard.press('Escape')

    // `npm run diag` lists them as problems.
    const out = execFileSync(process.execPath, [join(ROOT, 'tools', 'diag.mjs'), '--dir', DIAG_DIR], { encoding: 'utf8' })
    ok(/op\s+paste FAILED/.test(out), `npm run diag shows the failed paste as a problem (${out.slice(-600)})`)
    ok(/note\s+.*Nothing could be pasted here\./.test(out), 'and the note')
  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * NO ACTION ROW (#267; owner, 2026-10-04: "i think we should remove our quick
 * action buttons"). Open, Open as project, Copy, Rename, Delete and the "..."
 * are gone from above the list, which takes their height; every one of them
 * is still on the row's right-click menu and its key, and this proves each.
 */
export async function explorerVerbsScenario(fixtures) {
  console.log('explorer verbs without the action row')
  const dir = join(fixtures, 'verbs')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, 'sub'), { recursive: true })
  for (const n of ['alpha.txt', 'beta.txt']) writeFileSync(join(dir, n), `verbs ${n}\n`)
  writeFileSync(join(dir, 'sub', 'inner.txt'), 'inner\n')
  const { app, win } = await launch(join(dir, 'alpha.txt'))
  const row = (suffix) => win.locator(`[data-testid="browse-list"] [data-browse-path$="${suffix}" i]`).first()
  const current = () => win.evaluate(() => document.querySelector('.folder-browser nav.browse-path button[aria-current]')?.textContent ?? '')
  const menu = async (suffix, label) => {
    await row(suffix).locator('.browse-name-text').click({ button: 'right' })
    await win.waitForSelector('[role="menu"]', { timeout: 5000 })
    await win.getByRole('menuitem', { name: new RegExp(`^${label}`) }).first().click()
  }
  try {
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 10000 })
    if (!(await row('alpha.txt').count())) await row('\\verbs').dblclick()
    ok(await until(async () => (await row('alpha.txt').count()) === 1, 10000), 'the Explorer shows the folder')

    // THE LIST WEARS NO FOCUS FILL (owner, 2026-10-11: after an install "the main panel is
    // grey/highlighted and i have to click a file"). Focus given by code reads as keyboard
    // focus, and the base layer's grey fill covered the whole listbox; its row says where.
    await win.keyboard.press('Shift')
    const listFocus = await win.evaluate(() => {
      const list = document.querySelector('[data-testid="browse-list"]')
      list.focus()
      return { visible: list.matches(':focus-visible'), fill: getComputedStyle(list).backgroundImage }
    })
    ok(listFocus.visible, 'the list holds keyboard focus')
    ok(listFocus.fill === 'none', `and paints no focus fill over itself (${listFocus.fill})`)

    const shape = await win.evaluate(() => {
      const tb = document.querySelector('.folder-browser [data-testid="browse-toolbar"]').getBoundingClientRect()
      const list = document.querySelector('.folder-browser .browse-list-area').getBoundingClientRect()
      return {
        row: document.querySelectorAll('.folder-browser .browse-actions, .folder-browser [aria-label="File actions"], .folder-browser [aria-label="More file actions"]').length,
        gap: list.top - tb.bottom
      }
    })
    ok(shape.row === 0, 'no action row and no "..." button')
    ok(Math.abs(shape.gap) <= 1, `the list starts right under the toolbar (${shape.gap}px)`)

    // ENTER opens: a folder is gone into.
    await row('\\sub').locator('.browse-name-text').click()
    await win.locator('[data-testid="browse-list"]').focus()
    await win.keyboard.press('Enter')
    ok(await until(async () => (await current()) === 'sub', 8000), 'Enter on a folder goes into it')
    await win.keyboard.press('Alt+ArrowUp')
    ok(await until(async () => (await current()) === 'verbs', 8000), 'Alt+Up comes back')

    // F2 renames.
    await row('beta.txt').locator('.browse-name-text').click()
    await win.keyboard.press('F2')
    const name = win.locator('.browse-list input[aria-label="New name"]')
    ok(await until(async () => (await name.count()) === 1, 5000), 'F2 asks for a new name')
    await name.fill('gamma.txt')
    await name.press('Enter')
    ok(await until(() => existsSync(join(dir, 'gamma.txt')) && !existsSync(join(dir, 'beta.txt')), 8000), 'and the file is renamed')
    ok(await until(async () => (await row('gamma.txt').count()) === 1, 8000), 'and the list shows the new name')

    // Ctrl+C copies the file; Ctrl+V pastes a copy beside it.
    await row('alpha.txt').locator('.browse-name-text').click()
    await win.keyboard.press('Control+c')
    ok(await until(() => win.evaluate(() => window.prism.clipboardHasFiles()), 8000), 'Ctrl+C puts the file on the clipboard')
    await win.keyboard.press('Control+v')
    ok(await until(() => existsSync(join(dir, 'alpha (2).txt')), 15000), 'Ctrl+V pastes a copy')
    // Ctrl+X marks it cut.
    await row('gamma.txt').locator('.browse-name-text').click()
    await win.keyboard.press('Control+x')
    ok(await until(async () => (await row('gamma.txt').getAttribute('data-cut')) !== null, 8000), 'Ctrl+X marks the row cut')
    // And LOOKS cut (owner, 2026-10-28: "the highlight effect should get
    // dimmed"): the selected row wears the dimmed tint, not the full one, and
    // its name fades.
    const cutLook = await row('gamma.txt').evaluate((el) => {
      const probe = document.createElement('div')
      probe.style.backgroundColor = 'var(--p-sel-tint-dim)'
      el.parentElement.appendChild(probe)
      const dim = getComputedStyle(probe).backgroundColor
      probe.style.backgroundColor = 'var(--p-sel-tint)'
      const full = getComputedStyle(probe).backgroundColor
      probe.remove()
      return { bg: getComputedStyle(el).backgroundColor, dim, full, name: Number(getComputedStyle(el.querySelector('.browse-name')).opacity) }
    })
    ok(cutLook.bg === cutLook.dim && cutLook.dim !== cutLook.full, `the cut row's highlight is dimmed (${JSON.stringify(cutLook)})`)
    ok(cutLook.name < 0.8, `and its name fades (${cutLook.name})`)

    // Del asks before anything goes to the Recycle Bin; Cancel keeps it.
    await row('alpha (2).txt').locator('.browse-name-text').click()
    await win.keyboard.press('Delete')
    ok(await until(async () => (await win.getByRole('dialog', { name: 'Delete alpha (2).txt?', exact: true }).count()) === 1, 5000), 'Del asks to delete')
    await win.getByRole('button', { name: 'Cancel', exact: true }).click()
    ok(existsSync(join(dir, 'alpha (2).txt')), 'and Cancel keeps the file')

    // The same verbs from the right-click menu.
    await menu('alpha (2).txt', 'Delete')
    ok(await until(async () => (await win.getByRole('dialog', { name: 'Delete alpha (2).txt?', exact: true }).count()) === 1, 5000), 'the menu\'s Delete asks too')
    await win.keyboard.press('Escape')
    await menu('gamma.txt', 'Rename')
    ok(await until(async () => (await name.count()) === 1, 5000), 'the menu\'s Rename asks for a name')
    await win.keyboard.press('Escape')
    await win.evaluate(() => navigator.clipboard.writeText('').catch(() => {}))
    await menu('gamma.txt', 'Copy')
    ok(await until(() => win.evaluate(() => window.prism.clipboardHasFiles()), 8000), 'the menu\'s Copy puts the file on the clipboard')
    // COPY PATH SITS RIGHT UNDER COPY (#286; owner, 2026-10-04: "copy and
    // copy path should be right under each other not spread out across the
    // menu"), on a file's row and a folder's, and Show in File Explorer is
    // still there below.
    for (const suffix of ['alpha.txt', '\\sub']) {
      await row(suffix).locator('.browse-name-text').click({ button: 'right' })
      await win.waitForSelector('[role="menu"]', { timeout: 5000 })
      const order = await win.evaluate(() =>
        [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map((e) => (e.textContent ?? '').trim())
      )
      const copyAt = order.findIndex((t) => t.startsWith('Copy') && !t.startsWith('Copy path'))
      const pathAt = order.findIndex((t) => t.startsWith('Copy path'))
      ok(
        copyAt >= 0 && pathAt === copyAt + 1 && order.some((t) => t.startsWith('Show in File Explorer')),
        `${suffix}: Copy path is right under Copy (${JSON.stringify(order)})`
      )
      await win.keyboard.press('Escape')
      await until(() => win.evaluate(() => !document.querySelector('[role="menu"]')), 3000)
    }

    await row('\\sub').locator('.browse-name-text').click({ button: 'right' })
    await win.waitForSelector('[role="menu"]', { timeout: 5000 })
    ok((await win.locator('[role="menuitem"]:has-text("project")').count()) === 0, 'a folder\'s menu has no Open as project: the projects are gone')
    await win.keyboard.press('Escape')
    await until(() => win.evaluate(() => !document.querySelector('[role="menu"]')), 3000)
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 10000 })
    await menu('alpha.txt', 'Open')
    ok(await until(() => win.evaluate(() => !!document.querySelector('.cm-editor')?.getClientRects().length), 10000), 'the menu\'s Open opens the file')
  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * THE REAL CLIPBOARD, NEVER THE OWNER'S (Electron 44 replaced its clipboard
 * API, 2026-12-23). Every other scenario has the in-memory fake (#356), so
 * nothing held Prism's calls against Windows. Here Prism's own modules
 * (clipCopy, ownClipboard, fileClipboard) run in a bare Electron on a window
 * station of its own, which has its own clipboard (PrivateStation.cs).
 */
export async function realClipboardScenario(fixtures) {
  console.log("the real clipboard: Prism's calls, on a clipboard of their own")
  const dir = join(fixtures, 'real-clipboard')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const files = [join(dir, 'first.txt'), join(dir, 'second.txt')]
  for (const f of files) writeFileSync(f, 'x')
  const out = join(dir, 'seen.json')
  try {
    const { build } = await import('vite')
    await build({
      root: ROOT,
      configFile: false,
      logLevel: 'error',
      resolve: { alias: { '@shared': join(ROOT, 'src', 'shared') } },
      build: {
        ssr: join(HERE, 'realClipboard.mjs'),
        outDir: join(dir, 'app'),
        rollupOptions: { external: ['electron', 'original-fs'], output: { format: 'cjs', entryFileNames: 'main.cjs' } }
      }
    })
    writeFileSync(join(dir, 'app', 'package.json'), JSON.stringify({ name: 'prism-real-clipboard', main: 'main.cjs' }))
    const env = { ...process.env, PRISM_CLIP_OUT: out, PRISM_CLIP_PROFILE: join(dir, PROFILE_NAME), PRISM_CLIP_FILES: JSON.stringify(files) }
    delete env.ELECTRON_RUN_AS_NODE
    const child = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `Add-Type -Path '${join(HERE, 'PrivateStation.cs')}'; exit [PrivateStation]::Run('"${electronPath}" "${join(dir, 'app')}"', '${dir}', 90000)`
      ],
      { env, windowsHide: true, stdio: ['ignore', 'inherit', 'inherit'] }
    )
    const code = await new Promise((done) => child.once('exit', done))
    const seen = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : { error: `nothing written, exit ${code}` }
    ok(!seen.error, `it ran (${seen.error ?? 'exit ' + code})`)
    ok(seen.pictureSaid === true && seen.picture?.width === 64 && seen.picture?.height === 48, `Copy image puts the picture on the clipboard (${JSON.stringify(seen.picture)}, ${seen.pictureTypes})`)
    ok(seen.textAfterPicture === '', `in place of what was there (${JSON.stringify(seen.textAfterPicture)})`)
    ok(seen.filesWithPicture === false && seen.filesWithFiles === true, `Paste is live for files only (picture ${seen.filesWithPicture}, files ${seen.filesWithFiles})`)
    ok(seen.pending?.why === 'write-pending', `a paste before the write has landed uses Prism's record (${seen.pending?.why})`)
    ok(seen.wrote?.ok && seen.landed?.why === 'clipboard-holds-it', `after it, Prism's token is read back (${JSON.stringify(seen.wrote)}, ${seen.landed?.why})`)
    ok(seen.windows?.paths?.[0] === files[0] && seen.windows?.cut === true, `and Windows has the files and the cut (${JSON.stringify(seen.windows)})`)
    ok(seen.unchanged === true && seen.sameFiles === true, `a clipboard nobody touched is unchanged (${seen.unchanged}, ${seen.sameFiles})`)
    ok(seen.otherFiles?.why === 'changed-outside', `other files copied outside Prism are a change (${seen.otherFiles?.why})`)
    ok(seen.otherText?.why === 'changed-outside', `and so is text (${seen.otherText?.why})`)
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  }
}

/**
 * THE NEW FOLDER IS NAMED IN ITS ROW (owner, 2026-11-10: "when you ctrl shift n
 * to create a new folder it says rename"; owner 2026-11-19, #523: rename is
 * inline everywhere, so no dialog says anything). Ctrl+Shift+N makes the folder
 * and the field stands in its row with "New folder" in it. Escape keeps the
 * folder named "New folder", as File Explorer does; Enter gives the typed name;
 * an unchanged name is a Cancel. F2 on a file opens the same field.
 */
export async function newFolderTitleScenario(fixtures) {
  console.log('the new folder is named in its row')
  const dir = join(fixtures, 'nftitle')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  for (const n of ['alpha.txt', 'bravo.txt']) writeFileSync(join(dir, n), `${n}\n`)
  const { app, win } = await launch(join(dir, 'alpha.txt'))
  const cdp = await win.context().newCDPSession(win)
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  const field = win.locator('.browse-list input[aria-label="New name"]')
  try {
    await toList(win, 45000)
    await win.waitForSelector('[data-testid="browse-list"] .browse-row[data-browse-path]', { timeout: 45000 })
    await sleep(700)
    await listRow(win, 'alpha.txt').click()
    await sleep(300)

    await win.keyboard.press('Control+Shift+N')
    ok(await until(async () => existsSync(join(dir, 'New folder')), 8000), 'Ctrl+Shift+N makes "New folder"')
    ok(await until(async () => (await field.count()) === 1, 5000), 'and its row holds the name field')
    ok((await win.locator('[role="dialog"]').count()) === 0, 'no dialog')
    ok((await field.inputValue()) === 'New folder', 'it starts from "New folder"')
    await win.keyboard.press('Escape')
    ok(await until(async () => (await field.count()) === 0, 4000), 'Escape ends it')
    ok(existsSync(join(dir, 'New folder')), 'and the folder stays named "New folder"')

    await listRow(win, 'alpha.txt').click()
    await sleep(300)
    await win.keyboard.press('Control+Shift+N')
    ok(await until(async () => existsSync(join(dir, 'New folder (2)')), 8000), 'again makes "New folder (2)"')
    ok(await until(async () => (await field.count()) === 1, 5000), 'and asks')
    await field.fill('made-title')
    await win.keyboard.press('Enter')
    ok(await until(async () => existsSync(join(dir, 'made-title')) && !existsSync(join(dir, 'New folder (2)')), 8000), 'Enter gives it the typed name')

    await listRow(win, 'bravo.txt').click()
    await sleep(300)
    await win.keyboard.press('F2')
    ok(await until(async () => (await field.count()) === 1, 5000), 'F2 opens the same field')
    await field.fill('  bravo.txt  ')
    await win.keyboard.press('Enter')
    await sleep(500)
    ok(existsSync(join(dir, 'bravo.txt')) && (await field.count()) === 0, 'an unchanged name (once trimmed) is a Cancel')
  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * CTRL+SHIFT+N FROM THE SIDEBAR (owner, 2026-11-10: "if i click the left
 * sidebar and click documents then ctrl shift n it doesnt open the new folder
 * panel i have to click into the file list"). The folder keys answered only
 * from the list. New folder acts on the folder shown, so it answers from
 * anywhere in the folder browser except a text field; the keys that act on
 * the SELECTED rows (Delete, Ctrl+Shift+C, Alt+Enter) stay the list's, since
 * from the sidebar the user is looking at a place. After the name is given
 * the keyboard is on the list with the new folder selected.
 */
export async function newFolderSidebarScenario(fixtures) {
  console.log('Ctrl+Shift+N after a sidebar click')
  const dir = join(fixtures, 'nfside')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, 'pinme'), { recursive: true })
  writeFileSync(join(dir, 'one.txt'), 'one\n')
  writeFileSync(join(dir, 'pinme', 'inside.txt'), 'inside\n')
  const { app, win } = await launch(join(dir, 'one.txt'))
  const cdp = await win.context().newCDPSession(win)
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  const places = win.locator('.folder-browser .browse-places')
  const dialog = win.locator('[role="dialog"]')
  const clip = () => app.evaluate(({ clipboard }) => clipboard.readText())
  const leaf = (p) => /[^\\]*$/.exec(p ?? '')?.[0] ?? ''
  const where = () =>
    win.evaluate(() => {
      const a = document.activeElement
      return {
        inList: !!a?.closest?.('.browse-list'),
        inPlaces: !!a?.closest?.('.browse-places'),
        selected: [...document.querySelectorAll('.browse-row[data-browse-path][aria-selected="true"]')].map((r) => r.getAttribute('data-browse-path'))
      }
    })
  const pinRow = places.locator('.quick-access-pin[data-quick-access-path$="\\\\pinme" i]')
  let pinned = false
  try {
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 10000 })
    await win.locator('[data-testid="browse-edit-path"]').click()
    await win.locator('.browse-path-form input').fill(dir)
    await win.keyboard.press('Enter')
    await sleep(900)
    await listRow(win, 'pinme').click({ button: 'right' })
    await win.getByRole('menuitem', { name: 'Pin to Quick access', exact: true }).click()
    pinned = true
    ok(await until(async () => (await pinRow.count()) === 1, 5000), 'the fixture folder is pinned')
    await pinRow.click()
    ok(await until(async () => (await listRow(win, 'inside.txt').count()) === 1, 8000), 'a click on the place opens the folder')
    ok((await where()).inPlaces, 'and the keyboard is on the sidebar, not the list')

    // The keys that act on rows stay inert from here.
    await win.keyboard.press('Delete')
    await win.keyboard.press('Control+Shift+C')
    await win.keyboard.press('Alt+Enter')
    await sleep(500)
    ok((await dialog.count()) === 0, 'Delete and Alt+Enter from the sidebar open nothing')
    ok((await clip()) === '', `Ctrl+Shift+C from the sidebar copies nothing (${JSON.stringify(await clip())})`)

    await win.keyboard.press('Control+Shift+N')
    ok(await until(async () => existsSync(join(dir, 'pinme', 'New folder')), 8000), 'Ctrl+Shift+N from the sidebar makes "New folder" in the folder shown')
    const nameField = win.locator('.browse-list input[aria-label="New name"]')
    ok(await until(async () => (await nameField.count()) === 1, 5000), 'and opens the name field in the new folder\'s row')
    await nameField.fill('side-made')
    await win.keyboard.press('Enter')
    ok(await until(async () => existsSync(join(dir, 'pinme', 'side-made')), 8000), 'the name lands')
    ok(await until(async () => (await nameField.count()) === 0, 4000), 'the field closes')
    ok(
      await until(async () => {
        const at = await where()
        return at.inList && at.selected.length === 1 && leaf(at.selected[0]) === 'side-made'
      }, 5000),
      `the keyboard ends on the list with the new folder selected (${JSON.stringify(await where())})`
    )

    // A toolbar button holds the keyboard: the same.
    await win.locator('.folder-browser [aria-label="Preview pane"]').click()
    await win.keyboard.press('Control+Shift+N')
    ok(await until(async () => existsSync(join(dir, 'pinme', 'New folder')), 8000), 'from a toolbar button too')
    ok(await until(async () => (await nameField.count()) === 1, 5000), 'it asks')
    await win.keyboard.press('Escape')
    await win.locator('.folder-browser [aria-label="Preview pane"]').click()

    // A text field keeps it.
    await win.locator('[data-testid="browse-edit-path"]').click()
    await sleep(300)
    await win.keyboard.press('Control+Shift+N')
    await sleep(600)
    ok(!existsSync(join(dir, 'pinme', 'New folder (2)')) && (await dialog.count()) === 0, 'in the address field the chord makes nothing')
  } finally {
    if (pinned) {
      await win.keyboard.press('Escape').catch(() => {})
      await pinRow.click({ button: 'right' }).catch(() => {})
      await win.getByRole('menuitem', { name: 'Unpin from Quick access', exact: true }).click({ timeout: 3000 }).catch(() => {})
    }
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * THE CARET A MAGNIFIER FOLLOWS (owner, 2026-11-10: "the caret dont seem to be
 * tracked in the input field it doesnt work with my magnifier"). Proven from
 * inside Chromium (focus, a collapsed selection at the end of what was typed,
 * no select() or setSelectionRange() on a keystroke, no transform on the box)
 * and from outside, through UI Automation as a magnifier reads it
 * (tools/e2e/uiaCaret.ps1): the selection is ONE collapsed range, not the
 * text from its start to the cursor.
 */
export async function caretTracksScenario(fixtures) {
  console.log('the caret in the name field is where a magnifier looks')
  const dir = join(fixtures, 'caret')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'alpha.txt'), 'alpha\n')
  const { app, win } = await launch(join(dir, 'alpha.txt'))
  const cdp = await win.context().newCDPSession(win)
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  const hwnd = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].getNativeWindowHandle().readBigInt64LE(0).toString()
  )
  const uia = (name) => {
    try {
      const out = execFileSync(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(HERE, 'uiaCaret.ps1'), '-Hwnd', hwnd, '-Name', name],
        { encoding: 'utf8', windowsHide: true, timeout: 60000 }
      )
      return JSON.parse(out.trim().split('\n').pop())
    } catch (e) {
      return { found: false, error: String(e.message ?? e).slice(0, 200) }
    }
  }
  const inside = (field) =>
    win.evaluate((sel) => {
      const el = document.querySelector(sel)
      const a = document.activeElement
      const box = el.closest('[role="dialog"]') ?? el
      let transformed = ''
      for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
        const s = getComputedStyle(n)
        if (s.transform !== 'none' || s.zoom !== '1' || n.getAnimations().length) transformed += `${n.tagName}.${n.className} `
      }
      const r1 = el.getBoundingClientRect()
      return {
        focused: a === el,
        start: el.selectionStart,
        end: el.selectionEnd,
        len: el.value.length,
        transformed,
        rect: [r1.x, r1.y, r1.width, r1.height],
        dpr: window.devicePixelRatio,
        box: !!box
      }
    }, field)
  const probe = async (field, name, what, caretAt) => {
    await win.evaluate(() => {
      window.__selCalls = 0
      for (const m of ['select', 'setSelectionRange']) {
        const orig = HTMLInputElement.prototype[m]
        HTMLInputElement.prototype[m] = function (...a) {
          window.__selCalls++
          return orig.apply(this, a)
        }
      }
    })
    await win.keyboard.type('abc', { delay: 60 })
    await sleep(300)
    const d = await inside(field)
    ok(d.focused, `${what}: the field has the focus`)
    // A rename opens with the stem selected, so typing replaces the stem and the caret sits after it (#523).
    const want = caretAt ?? d.len
    ok(d.start === d.end && d.end === want, `${what}: the caret is collapsed after what was typed (${d.start}-${d.end} of ${d.len}, wanted ${want})`)
    ok((await win.evaluate(() => window.__selCalls)) === 0, `${what}: no select() or setSelectionRange() on a keystroke (${await win.evaluate(() => window.__selCalls)})`)
    ok(d.transformed === '', `${what}: no transform, zoom or animation on the box or above it (${d.transformed})`)
    const text = await win.evaluate((sel) => document.querySelector(sel).value, field)
    const u = uia(name)
    console.log(`  uia ${what}: ${JSON.stringify(u)}`)
    await win.keyboard.type('d', { delay: 60 })
    await sleep(500)
    const u2 = uia(name)
    console.log(`  uia ${what} after one more key: ${JSON.stringify(u2)}`)
    ok(u.found, `${what}: UI Automation finds the field (${u.error ?? ''})`)
    if (!u.found) return
    ok(Array.isArray(u.selection) && u.selection.length === 1, `${what}: one selection range (${u.selection?.length})`)
    const s = u.selection?.[0]
    ok(s && s.text === '', `${what}: and it is collapsed, not the text so far (${JSON.stringify(s?.text)} of ${JSON.stringify(text)})`)
    const [bx, by, bw, bh] = u.box
    const rect = (x) => x?.selection?.[0]?.rects?.[0]
    const caretRects = (s?.rects ?? []).filter((r) => r)
    ok(caretRects.length === 1, `${what}: the caret has a rectangle (${JSON.stringify(s?.rects)})`)
    ok(
      caretRects.every((r) => r[0] >= bx - 2 && r[0] <= bx + bw + 2 && r[1] >= by - 2 && r[1] + r[3] <= by + bh + 2 && r[2] <= 4),
      `${what}: it is a thin bar lying inside the field (${JSON.stringify(caretRects)} in ${JSON.stringify(u.box)})`
    )
    ok(!!rect(u2) && !!rect(u) && rect(u2)[0] > rect(u)[0], `${what}: and it moves right with the next key (${rect(u)?.[0]} to ${rect(u2)?.[0]})`)
  }
  try {
    await toList(win, 45000)
    await win.waitForSelector('[data-testid="browse-list"] .browse-row[data-browse-path]', { timeout: 45000 })
    await sleep(700)
    // The first ask wakes Chromium's accessibility tree, so it finds nothing.
    uia('warm up')
    await listRow(win, 'alpha.txt').click()
    await sleep(300)
    await win.keyboard.press('Control+Shift+N')
    ok(await until(async () => (await win.locator('.browse-list input').count()) === 1, 5000), 'the new folder field is up')
    await sleep(600)
    await probe('.browse-list input', 'New name', 'new folder')
    await win.keyboard.press('Escape')
    await sleep(400)
    await listRow(win, 'alpha.txt').click()
    await sleep(300)
    await win.keyboard.press('F2')
    ok(await until(async () => (await win.locator('.browse-list input').count()) === 1, 5000), 'the rename field is up')
    await sleep(600)
    await probe('.browse-list input', 'New name', 'rename', 3)
    await win.keyboard.press('Escape')
    await sleep(400)
    // The address field and the search popup, the other boxes of the Explorer.
    await win.locator('[data-testid="browse-edit-path"]').click()
    await sleep(500)
    await probe('.browse-path-form input', 'Folder path', 'address')
    await win.keyboard.press('Escape')
    await sleep(400)
    await listRow(win, 'alpha.txt').click()
    await sleep(300)
    await win.keyboard.press('Control+f')
    ok(await until(async () => (await win.locator('[data-search-popup] input').count()) === 1, 5000), 'the search popup is up')
    await sleep(500)
    await probe('[data-search-popup] input', 'Search this folder and subfolders', 'search')
    await win.keyboard.press('Escape')
    await sleep(400)
    // The control: a plain input in the same window, no dialog.
    await win.evaluate(() => {
      const i = document.createElement('input')
      i.setAttribute('aria-label', 'Control')
      i.id = 'caret-control'
      i.style.cssText = 'position:fixed;left:40px;top:120px;width:300px;z-index:9999'
      document.body.appendChild(i)
      i.focus()
    })
    await probe('#caret-control', 'Control', 'control')
  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * THE DELETE QUESTION IS ONE COMPONENT (#500, #503, #504; owner, 2026-11-10:
 * "minimal text"). Against a FAKE bin (PRISM_E2E_BIN_DIRS): nothing touches the
 * owner's real one, and the fixtures are this scenario's own.
 *   - One item: the title names it, the line is its size, three buttons
 *     (Cancel, Delete permanently, Delete), Delete is the default; no
 *     explaining words anywhere.
 *   - A folder: the question opens at once with three buttons and the size
 *     fills in when it is counted.
 *   - Several: "Delete 3 items?", the first two names, "+1", the total.
 *   - The middle button asks once more (the permanent question: Cancel,
 *     Delete permanently, Cancel the default); Delete permanently removes the
 *     files for good (not in the fake bin, nothing to undo).
 *   - Enter on the plain question is Delete, and it lands in the fake bin.
 *   - LOOK: every state in three themes (default, a light one, a high-contrast
 *     one), measured after render and screenshot as delete-question-<state>-<theme>.png.
 */
export async function deleteQuestionScenario(fixtures) {
  console.log('delete question: one component, minimal words, the size filling in, the middle button asks again')
  const base = join(fixtures, 'delete-question')
  rmSync(base, { recursive: true, force: true })
  const orig = join(base, 'orig')
  mkdirSync(join(orig, 'tree'), { recursive: true })
  writeFileSync(join(orig, 'notes.txt'), 'notes')
  writeFileSync(join(orig, 'a.txt'), 'aaa')
  writeFileSync(join(orig, 'b.txt'), 'bbbbbbbb')
  writeFileSync(join(orig, 'c.txt'), 'cc')
  writeFileSync(join(orig, 'd.txt'), 'dddd')
  writeFileSync(join(orig, 'tree', 'one.bin'), Buffer.alloc(600))
  writeFileSync(join(orig, 'tree', 'two.bin'), Buffer.alloc(500))
  const bin = fakeBin(join(base, 'fake'), ['C'])
  const pairs = () => binPairs(bin.dirs[0]).length
  const dq = (win) => win.locator('[data-delete-question]')
  const dqText = async (win) => ((await dq(win).textContent({ timeout: 1000 }).catch(() => '')) ?? '').replace(/\s+/g, ' ').trim()
  const dqButtons = (win) => dq(win).locator('button').allTextContents()
  const dqUp = (win, ms = 6000) => until(async () => (await dq(win).count()) === 1, ms, 50)
  const dqGone = (win, ms = 4000) => until(async () => (await dq(win).count()) === 0, ms, 50)
  const line = async (win) => ((await win.locator('[data-delete-line]').textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim()
  const focusedLabel = (win) => win.evaluate(() => document.activeElement?.textContent ?? null)
  const tones = (win) => dq(win).locator('button').evaluateAll((bs) => bs.map((b) => b.getAttribute('data-tone')))
  const rowName = (win, name) => win.locator(`${BIN_LIST} [data-browse-path$="${name}" i] .browse-name-text`)
  const setStyle = (win, id) =>
    win.evaluate((v) => {
      localStorage.setItem('prism.style', v)
      window.dispatchEvent(new StorageEvent('storage', { storageArea: localStorage, key: 'prism.style' }))
    }, id)
  // The colour a computed style gives, as rgb 0..255 (Chromium writes a colour-mix as color(srgb ...)).
  const lum = (rgb) => {
    const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2])
  }
  const geometry = (win) =>
    win.evaluate(() => {
      const rgbOf = (c) => {
        const m = /color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)/.exec(c)
        if (m) return [m[1], m[2], m[3]].map((v) => Math.round(Number(v) * 255))
        const n = (c.match(/[\d.]+/g) ?? []).map(Number)
        return n.slice(0, 3)
      }
      const box = document.querySelector('[data-delete-question]')
      const r = (el) => el?.getBoundingClientRect()
      const bb = r(box)
      const title = box.querySelector('h2')
      const icon = box.querySelector('[data-delete-icon]')
      const lineEl = box.querySelector('[data-delete-line]')
      const buttons = [...box.querySelectorAll('button')]
      const outline = box.querySelector('[data-tone="outline"]')
      const panel = getComputedStyle(box).backgroundColor
      return {
        box: bb.toJSON(),
        inWindow: bb.left >= 0 && bb.top >= 0 && bb.right <= innerWidth && bb.bottom <= innerHeight,
        titleLeft: r(title).left,
        lineLeft: lineEl ? r(lineEl).left : null,
        iconBox: r(icon).toJSON(),
        titleBox: r(title).toJSON(),
        buttonTops: buttons.map((b) => Math.round(r(b).top)),
        buttonRight: Math.max(...buttons.map((b) => r(b).right)),
        overflow: [title, lineEl].filter(Boolean).map((e) => e.scrollWidth > e.clientWidth + 1),
        panel: rgbOf(panel),
        outlineText: outline ? rgbOf(getComputedStyle(outline).color) : null,
        dangerBg: rgbOf(getComputedStyle(box.querySelector('[data-tone="danger"]')).backgroundColor),
        radius: getComputedStyle(box).borderRadius
      }
    })
  const checkLook = (g, where) => {
    ok(g.inWindow, `${where}: the box is inside the window`)
    ok(Math.abs(g.titleLeft - g.iconBox.right) < 18 && g.titleLeft > g.iconBox.right, `${where}: the title starts just right of the icon (${g.titleLeft} vs ${g.iconBox.right})`)
    ok(g.lineLeft === null || Math.abs(g.lineLeft - g.titleLeft) < 1, `${where}: the line is under the title, same left edge (${g.lineLeft} vs ${g.titleLeft})`)
    const iconMid = (g.iconBox.top + g.iconBox.bottom) / 2
    ok(iconMid > g.titleBox.top && iconMid < g.titleBox.bottom + 4, `${where}: the icon sits beside the first line of the title (${iconMid} in ${g.titleBox.top}..${g.titleBox.bottom})`)
    ok(new Set(g.buttonTops).size === 1, `${where}: the buttons share one row (${JSON.stringify(g.buttonTops)})`)
    ok(Math.abs(g.buttonRight - (g.box.right - 20)) < 2, `${where}: the buttons end at the box padding on the right (${g.buttonRight} vs ${g.box.right - 20})`)
    ok(g.overflow.every((x) => !x), `${where}: nothing runs past its box`)
    if (g.outlineText) {
      const cr = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05)
      ok(cr(g.outlineText, g.panel) >= 3, `${where}: Delete permanently's red reads on the panel (${cr(g.outlineText, g.panel).toFixed(1)}:1)`)
    }
  }
  let app
  let win
  try {
    ;({ app, win } = await binApp(bin, orig, {}, join(orig, 'notes.txt')))
    await explorerAt(win, orig)
    await win.waitForSelector(`${BIN_LIST} [data-browse-path$="a.txt" i]`, { timeout: 10000 })

    // ONE ITEM.
    await rowName(win, 'a.txt').click()
    await win.keyboard.press('Delete')
    ok(await dqUp(win), 'Delete opens the question')
    ok((await dqButtons(win)).length === 3, 'with its three buttons at once, before any size is known')
    ok(await until(async () => (await line(win)) === '3 B', 6000, 50), `the line is the file's size (${await line(win)})`)
    const text = await dqText(win)
    ok(text === 'Delete a.txt?3 BCancelDelete permanentlyDelete', `a title, a size and the buttons: no explaining words (${text})`)
    ok(JSON.stringify(await dqButtons(win)) === JSON.stringify(['Cancel', 'Delete permanently', 'Delete']), 'Cancel, Delete permanently, Delete')
    ok(JSON.stringify(await tones(win)) === JSON.stringify(['plain', 'outline', 'danger']), `plain, red outline, red solid (${JSON.stringify(await tones(win))})`)
    ok((await focusedLabel(win)) === 'Delete', `Delete has the focus: Enter is Delete (${await focusedLabel(win)})`)
    ok((await win.locator('[data-delete-icon="trash"]').count()) === 1, 'a bin icon, not a warning')
    ok((await win.locator('[data-drive-bar]').count()) === 0, 'and no bar: only Empty has one')
    checkLook(await geometry(win), 'one item')
    await win.screenshot({ path: join(SHOTS, 'delete-question-one-aurora.png') })
    await binAnswer(win, 'Cancel')
    ok(await dqGone(win) && existsSync(join(orig, 'a.txt')), 'Cancel keeps the file')

    // A FOLDER: the question is up at once, the size fills in when counted.
    await rowName(win, 'tree').click()
    await win.keyboard.press('Delete')
    ok(await dqUp(win), 'a folder asks too')
    ok((await dqButtons(win)).length === 3, 'with its buttons at once while the folder is counted')
    ok(await until(async () => (await line(win)) === '1.1 KB', 8000, 50), `its size is counted and filled in (${await line(win)})`)
    ok((await dqText(win)).startsWith('Delete tree?'), 'titled with its name')
    await win.keyboard.press('Escape')
    ok(await dqGone(win), 'Escape closes it')

    // SEVERAL.
    await rowName(win, 'a.txt').click()
    await rowName(win, 'b.txt').click({ modifiers: ['Control'] })
    await rowName(win, 'tree').click({ modifiers: ['Control'] })
    await win.keyboard.press('Delete')
    ok(await dqUp(win), 'three marked rows ask once')
    ok((await dq(win).locator('h2').textContent()) === 'Delete 3 items?', 'Delete 3 items?')
    ok(await until(async () => /^[^,]+, [^,]+ \+1 · 1\.1 KB$/.test(await line(win)), 8000, 50), `the first two names, +1 and the total (${await line(win)})`)
    ok(JSON.stringify(await dqButtons(win)) === JSON.stringify(['Cancel', 'Delete permanently', 'Delete']), 'the same three buttons')
    checkLook(await geometry(win), 'several')
    await win.screenshot({ path: join(SHOTS, 'delete-question-several-aurora.png') })
    await win.keyboard.press('Escape')
    ok(await dqGone(win), 'closed')

    // THE MIDDLE BUTTON ASKS ONCE MORE.
    await rowName(win, 'c.txt').click()
    await win.keyboard.press('Delete')
    ok(await dqUp(win), 'c.txt asks')
    await binAnswer(win, 'Delete permanently')
    ok(await until(async () => (await dq(win).locator('h2').textContent().catch(() => '')) === 'Delete c.txt permanently?', 4000, 50), 'it asks again, as the permanent question')
    ok(existsSync(join(orig, 'c.txt')), 'nothing is deleted yet')
    ok(await until(async () => (await line(win)) === '2 B', 6000, 50), `with the size (${await line(win)})`)
    ok(JSON.stringify(await dqButtons(win)) === JSON.stringify(['Cancel', 'Delete permanently']), 'Cancel and Delete permanently: no middle button')
    ok(JSON.stringify(await tones(win)) === JSON.stringify(['plain', 'danger']), 'plain and red')
    ok((await focusedLabel(win)) === 'Cancel', `Cancel has the focus here (${await focusedLabel(win)})`)
    ok((await win.locator('[data-delete-icon="warn"]').count()) === 1, 'a warning icon')
    checkLook(await geometry(win), 'permanent')
    await win.screenshot({ path: join(SHOTS, 'delete-question-permanent-aurora.png') })
    await win.keyboard.press('Enter')
    ok(await dqGone(win), 'Enter closes it')
    await sleep(300)
    ok(existsSync(join(orig, 'c.txt')), 'Enter is Cancel: the file is kept')
    await win.keyboard.press('Delete')
    ok(await dqUp(win), 'asked again')
    await binAnswer(win, 'Delete permanently')
    ok(await until(async () => (await dq(win).locator('h2').textContent().catch(() => '')) === 'Delete c.txt permanently?', 4000, 50), 'again the second question')
    await binAnswer(win, 'Delete permanently')
    ok(await until(() => !existsSync(join(orig, 'c.txt')), 8000, 100), 'Delete permanently removes the file from disk')
    ok(pairs() === 0, `and it never went to the bin (${pairs()} pairs in the fake bin)`)
    await rowName(win, 'a.txt').click()
    await win.keyboard.press('Control+z')
    ok(await until(async () => /Nothing to undo/.test(await win.locator('body').innerText()), 4000, 100), 'Ctrl+Z has nothing to undo: it was deleted for good')

    // SEVERAL, FOR GOOD: the total, one name list.
    await rowName(win, 'a.txt').click()
    await rowName(win, 'b.txt').click({ modifiers: ['Control'] })
    await win.keyboard.press('Delete')
    ok(await dqUp(win), 'two marked rows ask')
    await binAnswer(win, 'Delete permanently')
    ok(await until(async () => (await dq(win).locator('h2').textContent().catch(() => '')) === 'Delete 2 items permanently?', 4000, 50), 'Delete 2 items permanently?')
    ok(await until(async () => (await line(win)) === '11 B', 6000, 50), `the total (${await line(win)})`)
    await binAnswer(win, 'Delete permanently')
    ok(await until(() => !existsSync(join(orig, 'a.txt')) && !existsSync(join(orig, 'b.txt')), 8000, 100), 'both are gone from disk')
    ok(pairs() === 0, 'and neither is in the bin')

    // ENTER ON THE PLAIN QUESTION IS DELETE, to the bin.
    await rowName(win, 'd.txt').click()
    await win.keyboard.press('Delete')
    ok(await dqUp(win), 'd.txt asks')
    await win.keyboard.press('Enter')
    ok(await until(() => !existsSync(join(orig, 'd.txt')) && pairs() === 1, 8000, 100), 'Enter is Delete: d.txt is in the fake bin, and there is one pair')

    // A DOUBLE-CLICK ON THE MIDDLE BUTTON NEVER ANSWERS THE SECOND QUESTION
    // (review, 2026-11-10). Both boxes are 420px with the buttons on the right,
    // so the right part of "Delete permanently" in the first question is where
    // the second question's red "Delete permanently" opens: the double-click's
    // second press landed on it and deleted for good without a second answer.
    writeFileSync(join(orig, 'e.txt'), 'eeeee')
    await win.waitForSelector(`${BIN_LIST} [data-browse-path$="e.txt" i]`, { timeout: 10000 })
    await rowName(win, 'e.txt').click()
    await win.keyboard.press('Delete')
    ok(await dqUp(win), 'e.txt asks')
    const mid = await dq(win).locator('[data-tone="outline"]').boundingBox()
    const px = mid.x + mid.width - 8
    const py = mid.y + mid.height / 2
    await win.mouse.move(px, py)
    await win.mouse.down()
    await win.mouse.up()
    await sleep(90)
    const red = await dq(win).locator('[data-tone="danger"]').boundingBox().catch(() => null)
    ok(red && px >= red.x && px <= red.x + red.width && py >= red.y && py <= red.y + red.height, `the second question's red button sits under the pointer (${JSON.stringify(red)} at ${px},${py})`)
    await win.mouse.down({ clickCount: 2 })
    await win.mouse.up({ clickCount: 2 })
    await sleep(400)
    ok((await dq(win).locator('h2').textContent().catch(() => '')) === 'Delete e.txt permanently?', 'the double-click leaves the second question up')
    ok(existsSync(join(orig, 'e.txt')), 'and e.txt is still on disk: the second press of a double-click answers nothing')
    await binAnswer(win, 'Delete permanently')
    ok(await until(() => !existsSync(join(orig, 'e.txt')), 8000, 100), 'a deliberate click on Delete permanently deletes it')
    ok(pairs() === 1, 'and it never went to the bin')

    // LOOK: the same questions in a light and a high-contrast theme (the default was shot above).
    writeFileSync(join(orig, 'look-one.txt'), 'x'.repeat(4300))
    writeFileSync(join(orig, 'look-two.txt'), 'y'.repeat(100))
    await win.waitForSelector(`${BIN_LIST} [data-browse-path$="look-two.txt" i]`, { timeout: 10000 })
    for (const theme of ['paper', 'midnight-hc', 'daylight-hc']) {
      await setStyle(win, theme)
      await sleep(400)
      await rowName(win, 'look-one.txt').click()
      await win.keyboard.press('Delete')
      ok(await dqUp(win), `${theme}: the question opens`)
      await until(async () => (await line(win)) === '4.2 KB', 6000, 50)
      checkLook(await geometry(win), `${theme} one`)
      await win.screenshot({ path: join(SHOTS, `delete-question-one-${theme}.png`) })
      await binAnswer(win, 'Delete permanently')
      await until(async () => (await dq(win).locator('h2').textContent().catch(() => '')) === 'Delete look-one.txt permanently?', 4000, 50)
      await until(async () => (await line(win)) === '4.2 KB', 6000, 50)
      checkLook(await geometry(win), `${theme} permanent`)
      await win.screenshot({ path: join(SHOTS, `delete-question-permanent-${theme}.png`) })
      await binAnswer(win, 'Cancel')
      await rowName(win, 'look-one.txt').click()
      await rowName(win, 'look-two.txt').click({ modifiers: ['Control'] })
      await win.keyboard.press('Delete')
      ok(await dqUp(win), `${theme}: two rows ask`)
      await until(async () => /4\.3 KB$/.test(await line(win)), 6000, 50)
      checkLook(await geometry(win), `${theme} several`)
      await win.screenshot({ path: join(SHOTS, `delete-question-several-${theme}.png`) })
      await win.keyboard.press('Escape')
      ok(await dqGone(win), `${theme}: closed`)
    }
    await setStyle(win, 'aurora')
  } finally {
    await app?.close().catch(() => {})
    rmSync(base, { recursive: true, force: true })
  }
}

/**
 * THE ONE PROGRESS CARD (#501 and the progress half of #504; owner,
 * 2026-11-10: mockup B cut down to minimal text). One slow copy holds the
 * list, and the card over it is measured: centred over that tab's list only,
 * a title, ONE bar (8px), a file line, a small count and Cancel, fixed row
 * heights through the run, no large percentage and no bytes or time left (a
 * landing row's bar is the same element, thin: `pasteProgress` and the grid's
 * hold scenario hold that). Screenshots in the default theme, a light
 * one and a high-contrast one (progress-card-<theme>.png).
 */
export async function progressCardScenario(fixtures) {
  console.log('the progress card: one component, centred over the list, minimal text, in three themes')
  const dir = join(fixtures, 'progresscard')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, 'into'), { recursive: true })
  writeFileSync(join(dir, 'notes.txt'), 'n')
  const big = join(dir, 'big-holiday-film.bin')
  const chunk = Buffer.alloc(16 * 1024 * 1024, 7)
  for (let i = 0; i < 8; i += 1) appendFileSync(big, chunk)
  const { app, win } = await launchWith({ ...NO_INDEX, PRISM_E2E_SLOW_COPY: '3' }, join(dir, 'notes.txt'))
  const cdp = await win.context().newCDPSession(win)
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  const styles = styleKeeper()
  try {
    await explorerAt(win, dir)
    await listRow(win, 'big-holiday-film.bin').locator('.browse-name-text').click()
    await win.keyboard.press('Control+c')
    ok(await until(() => win.evaluate(() => window.prism.clipboardHasFiles()), 8000), 'the big file is on the clipboard')
    await listRow(win, '\\into').dblclick()
    ok(await until(async () => ((await win.locator('.browse-path').getAttribute('data-path')) ?? '').endsWith('into'), 8000), 'into the folder')
    await win.locator('[data-testid="browse-list"]').click({ position: { x: 300, y: 200 } })
    await win.keyboard.press('Control+v')
    ok(await busyUp(win, 20000), 'a slow copy over a second shows the card')
    if (!(await win.locator(BUSY).count())) return

    const read = () =>
      win.evaluate(() => {
        const panel = document.querySelector('[data-busy-bar]')
        if (!panel) return null
        const wash = panel.parentElement.getBoundingClientRect()
        const area = document.querySelector('.browse-list-area')?.getBoundingClientRect()
        const p = panel.getBoundingClientRect()
        const h = (sel) => panel.querySelector(sel)?.getBoundingClientRect().height ?? -1
        const bar = panel.querySelector('[role="progressbar"]')
        return {
          panel: [Math.round(p.x), Math.round(p.y), Math.round(p.width), Math.round(p.height)],
          centreDx: Math.abs(p.x + p.width / 2 - (wash.x + wash.width / 2)),
          washInsideList: !!area && wash.x >= area.x - 1 && wash.right <= area.right + 1 && wash.y >= area.y - 1 && wash.bottom <= area.bottom + 1,
          titleH: h('[data-job-title]'),
          barH: h('[role="progressbar"]'),
          fileH: h('[data-job-file]'),
          actionsH: h('.job-card-actions'),
          barW: bar.getBoundingClientRect().width,
          cardW: panel.querySelector('.job-card').getBoundingClientRect().width,
          bars: panel.querySelectorAll('[role="progressbar"]').length,
          buttons: panel.querySelectorAll('button').length,
          title: panel.querySelector('[data-job-title]')?.textContent ?? '',
          file: panel.querySelector('[data-job-file]')?.textContent ?? '',
          now: bar.getAttribute('aria-valuenow'),
          countSize: getComputedStyle(panel.querySelector('[data-job-count]') ?? panel).fontSize,
          fileLine: panel.querySelector('[data-job-file]')?.textContent ?? '',
          text: panel.innerText,
          overflow: [...panel.querySelectorAll('[data-job-title],[data-job-file]')].some((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).textOverflow !== 'ellipsis')
        }
      })
    await sleep(500)
    const first = await read()
    ok(first.bars === 1 && first.buttons === 1, `one bar and one button (${first.bars}, ${first.buttons})`)
    ok(first.title === 'Copying big-holiday-film.bin', `the title is the verb and the name (${first.title})`)
    ok(first.centreDx <= 1, `the card is centred over the list (${first.centreDx.toFixed(1)}px off)`)
    ok(first.washInsideList, 'the wash covers that tab\'s list and nothing else')
    ok(first.titleH === 20 && first.barH === 8 && first.fileH === 18 && first.actionsH === 32, `the rows have their fixed heights (${first.titleH}, ${first.barH}, ${first.fileH}, ${first.actionsH})`)
    ok(Math.abs(first.barW - first.cardW) <= 0.5, `the bar is the widest thing in the card (${first.barW} of ${first.cardW})`)
    ok(!/\bleft\b|\bMB\b|\bGB\b/.test(first.text) && first.countSize === '12px' && first.fileLine === '', `no bytes or time left, no big percentage: one small count (${JSON.stringify(first.text.replace(/\s+/g, ' '))}, ${first.countSize})`)
    ok(!first.overflow, 'nothing runs out of the card')
    // Sampled through the run: the card never changes size or place, and the bar only grows.
    const seen = new Set()
    const nows = []
    for (let i = 0; i < 12; i += 1) {
      const r = await read()
      if (!r) break
      seen.add(r.panel.join(','))
      if (r.now !== null) nows.push(Number(r.now))
      await sleep(120)
    }
    ok(seen.size === 1, `the card never moved or changed size (${[...seen].join(' | ')})`)
    ok(nows.length > 3 && nows.every((n, i) => i === 0 || n >= nows[i - 1]) && nows.at(-1) > nows[0], `the bar only grows (${nows.join(', ')})`)

    for (const style of ['aurora', 'paper', 'midnight-hc']) {
      await styles.set(win, style)
      await sleep(400)
      const look = await win.evaluate(() => {
        const panel = document.querySelector('[data-busy-bar]')
        if (!panel) return null
        const probe = (v) => {
          const p = document.createElement('span')
          p.style.color = v
          document.body.appendChild(p)
          const c = getComputedStyle(p).color
          p.remove()
          return c
        }
        const bar = panel.querySelector('[role="progressbar"]')
        return {
          ground: getComputedStyle(bar).backgroundColor,
          control: probe('var(--p-control)'),
          fill: getComputedStyle(bar.querySelector('[data-progress-fill]')).backgroundColor,
          accent: probe('var(--p-accent-solid)')
        }
      })
      ok(!!look && look.ground === look.control && look.fill === look.accent, `${style}: the track is --p-control and the fill --p-accent-solid (${JSON.stringify(look)})`)
      await win.locator('.browse-busy-panel').screenshot({ path: join(SHOTS, `progress-card-${style}.png`) }).catch(() => {})
      await win.screenshot({ path: join(SHOTS, `progress-card-${style}-window.png`) })
    }
    await styles.restore(win)
    await win.locator('[data-busy-cancel]').click()
    ok(await busyGone(win, 8000), 'Cancel lifts the card')
    await sleep(600)
    ok(!existsSync(join(dir, 'into', 'big-holiday-film.bin')), 'and leaves no partial file')
  } finally {
    await styles.restore(win)
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}
