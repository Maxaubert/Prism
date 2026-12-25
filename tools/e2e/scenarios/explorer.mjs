/** The e2e's scenarios for the Explorer: columns, toolbar, search, properties, folder loading. Run through run.mjs, which holds the order. */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import { FFMPEG, OTHER_ROOT } from '../fixtures.mjs'
import {
  explorerAt,
  explorerTab,
  FOLDER_LIST,
  gotoPref,
  handoff,
  HAS_FFMPEG,
  landed,
  launch,
  launchProbed,
  launchWith,
  listRow,
  NO_INDEX,
  ok,
  pickStyleSegment,
  PROFILE,
  ROOT,
  sameDir,
  settingsPage,
  SHOTS,
  shownDir,
  sleep,
  switchStyle,
  toList,
  typePath,
  until,
  ZIP_PNG,
  zipRow
} from '../harness.mjs'

export async function sortScenario(fixtures) {
  console.log('sorting')
  const { app, win } = await launch(join(fixtures, 'README.md'))
  try {
    // THE EXPLORER SORTS (the tree and its sort menu went with the projects,
    // 2026-10-26): the column headers, one direction pair for every field.
    // Back from the viewer to the pinned Explorer's list of the fixtures.
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    const rows = '[data-testid="browse-list"] .browse-row[data-browse-path]'
    await win.waitForSelector(rows, { timeout: 45000 })
    const files = async () =>
      (await win.locator(rows).evaluateAll((els) => els.map((e) => e.getAttribute('data-browse-path') ?? ''))).filter(
        (p) => {
          try {
            return statSync(p).isFile()
          } catch {
            return false
          }
        }
      )
    const initial = await files()
    ok(initial.length >= 9, `the Explorer lists every file, unfiltered (${initial.length})`)
    ok(
      (await win.locator('[aria-label="Navigation filter"]').count()) === 0,
      'the funnel is gone'
    )

    const sizes = (list) => list.map((p) => statSync(p).size)
    const monotone = (xs, dir) => xs.every((x, i) => i === 0 || (dir > 0 ? xs[i - 1] <= x : xs[i - 1] >= x))
    const bySize = win.locator('.browse-columns .browse-column-size')
    await bySize.click()
    await sleep(300)
    const first = sizes(await files())
    const firstDir = monotone(first, 1) ? 1 : monotone(first, -1) ? -1 : 0
    ok(firstDir !== 0 && first[0] !== first[first.length - 1], `Size sorts the files by size (${first.slice(0, 4).join(', ')} ...)`)
    await bySize.click()
    await sleep(300)
    const second = sizes(await files())
    ok(monotone(second, -firstDir), 'a second click flips the direction')
    // Back to the defaults, so the scenarios after this one see the normal order.
    await win.locator('.browse-columns .browse-column-name').click()
    await sleep(300)
    let back = await files()
    if (JSON.stringify(back) !== JSON.stringify(initial)) {
      await win.locator('.browse-columns .browse-column-name').click()
      await sleep(300)
      back = await files()
    }
    ok(JSON.stringify(back) === JSON.stringify(initial), 'Name ascending is back to normal')
    await win.screenshot({ path: join(SHOTS, 'sorting.png') })

    // Settings opens as a TAB on the strip, so it can be flipped to and from.
    await win.click('[aria-label="Settings"]')
    await sleep(400)
    ok(
      await win.locator('[data-tab-role]:not([data-pinned]) [role="tab"]:has-text("Settings")').isVisible().catch(() => false),
      'the cog opens Settings as a tab on the strip'
    )
    // Flip away to the viewer tab and back: the strip is the way around.
    await win.locator('[data-tab-role]:not([data-pinned]) [role="tab"]:not(:has-text("Settings"))').first().click()
    await sleep(300)
    ok(
      await win.locator('.p-md h1').first().isVisible().catch(() => false),
      'flipping to the viewer tab shows the document again'
    )
    await win.locator('[data-tab-role]:not([data-pinned]) [role="tab"]:has-text("Settings")').click()
    await sleep(300)
    ok((await win.locator('[data-settings-page]').count()) === 1, 'and back to Settings')
    // Close it like any tab.
    await win.locator('[data-tab-role]:not([data-pinned]) [role="tab"]:has-text("Settings")').locator('..').locator('[aria-label^="Close"]').click()
    await sleep(300)
    ok(
      (await win.locator('[data-tab-role]:not([data-pinned]) [role="tab"]:has-text("Settings")').count()) === 0,
      'the Settings tab closes like any other'
    )
  } finally {
    await app.close()
  }
}

export async function contextMenuScenario(fixtures) {
  console.log('context menu')
  const { app, win } = await launch(join(fixtures, 'README.md'))
  try {
    // The Explorer's rows are where a file's menu lives now (the tree is gone,
    // 2026-10-26): back from the viewer to the folder list.
    await win.locator('.browse-viewer-toolbar [aria-label="Back"]').click()
    await win.waitForSelector(FOLDER_LIST, { timeout: 45000 })
    const row = listRow(win, 'README.md')
    await row.click({ button: 'right' })
    await win.waitForSelector('[role="menu"]', { timeout: 5000 })

    for (const label of ['Cut', 'Copy', 'Open in', 'Show in File Explorer', 'Copy path', 'Duplicate', 'Rename', 'Delete']) {
      ok((await win.locator(`[role="menuitem"]:has-text("${label}")`).count()) >= 1, `menu has ${label}`)
    }

    // The flyout: hover "Open in", expect the two rows that exist on every
    // machine (the app list between them varies by what is installed).
    // has-text is a substring match and "Open in new tab" sits above "Open in";
    // exclude it rather than exact-match, because the item's text also carries
    // its submenu chevron.
    await win.hover('[role="menuitem"]:has-text("Open in"):not(:has-text("new tab"))')
    await win.waitForSelector('[role="menuitem"]:has-text("Choose another app…")', { timeout: 8000 })
    ok(true, 'Open in flyout opens')
    ok((await win.locator('[role="menuitem"]:has-text("Default app")').count()) === 1, 'flyout offers the default app')
    // Count apps only once the registry walk has resolved.
    await win
      .waitForFunction(
        () => ![...document.querySelectorAll('[role="menuitem"]')].some((el) => /Looking for apps/.test(el.textContent ?? '')),
        undefined,
        { timeout: 10000 }
      )
      .catch(() => {})
    const appRows = await win.locator('[role="menu"]').nth(1).locator('[role="menuitem"]').count()
    console.log(`  info  flyout lists ${appRows - 2} discovered app(s) on this machine`)
    ok(
      (await win.locator('[role="menuitem"]:has-text("split view")').count()) === 0,
      'there is no split view: panes went with the projects'
    )
    ok(
      (await win.locator('[role="menuitem"]:has-text("terminal")').count()) === 0,
      'and no "New terminal here": the terminal is gone'
    )
    await win.screenshot({ path: join(SHOTS, 'context-menu.png') })
    await win.keyboard.press('Escape')
    await sleep(300)

    // The folder half of the same menu.
    await listRow(win, 'code').click({ button: 'right' })
    await win.waitForSelector('[role="menu"]', { timeout: 5000 })
    ok(
      (await win.locator('[role="menuitem"]:has-text("Open in new tab")').count()) === 1,
      'a folder offers Open in new tab'
    )
    ok(
      (await win.locator('[role="menuitem"]:has-text("project")').count()) === 0,
      'and no "Open as project"'
    )
    await win.keyboard.press('Escape')
    await sleep(300)

    // Open in new tab, from the same menu.
    const tabs = '[role="tablist"] [data-tab-role]:not([data-pinned]) [role="tab"]'
    const before = await win.locator(tabs).count()
    await listRow(win, 'notes.txt').click({ button: 'right' })
    await win.waitForSelector('[role="menu"]', { timeout: 5000 })
    await win.locator('[role="menuitem"]:has-text("Open in new tab")').click()
    await sleep(700)
    ok((await win.locator(tabs).count()) === before + 1, 'Open in new tab spawns a tab')
    await win.locator('[role="tablist"] [aria-label^="Close"]').last().click()
    await sleep(400)
    // Closing it lands back on a tab with the folder list (or the viewer).
    if (!(await win.locator(FOLDER_LIST).count())) {
      await win.locator('.browse-viewer-toolbar [aria-label="Back"]').click()
      await win.waitForSelector(FOLDER_LIST, { timeout: 10000 })
    }

    // Duplicate makes "README (2).md" appear in the list. (No Escape first:
    // the menu is already closed, and a bare-window Escape closes Prism.)
    await listRow(win, 'README.md').click({ button: 'right' })
    await win.click('[role="menuitem"]:has-text("Duplicate")')
    await win.waitForSelector('[data-testid="browse-list"] [data-browse-path$="README (2).md" i]', { timeout: 8000 })
    ok(true, 'Duplicate creates README (2).md in the list')

    // Properties: the size sits on the row, the popup knows the kind's facts.
    await listRow(win, 'README.md').click({ button: 'right' })
    const propRow = win.locator('[role="menuitem"]:has-text("Properties")')
    await propRow.click()
    await win.waitForSelector('[role="dialog"]', { timeout: 8000 })
    await win.waitForSelector('dd', { timeout: 8000 })
    const dlg = (await win.textContent('[role="dialog"]')) ?? ''
    ok(/Words/.test(dlg) && /Lines/.test(dlg), 'text properties show lines and words')
    // The text body names the language since 2026-10-12 (the Properties window, per kind).
    ok(/Language\s*Markdown/.test(dlg), 'the language row names the format (Markdown)')
    await win.screenshot({ path: join(SHOTS, 'properties.png') })
    // Escape closes the dialog, not the window (the dialog owns the key).
    await win.keyboard.press('Escape')
    await sleep(200)
    ok((await win.locator('[role="dialog"]').count()) === 0, 'Escape closes the properties dialog')
    ok(!win.isClosed(), 'window survives dialog Escape')
  } finally {
    await app.close()
  }
}
/**
 * A BUSY FOLDER SORTED BY SIZE (owner, 2026-11-18: "C:\Users\Admin\AppData\Local
 * ... loads for a long time and folders pop in ... sometimes i have to go in
 * then out then back into a folder to get it to show the biggest folders").
 * Sixty folders, the two biggest last by name (off screen), and a program
 * writing into one of them every 150 ms the whole time. Sorted by size, the
 * biggest are on top with no scroll: every folder is measured under a size
 * sort, and the writes no longer hold the index back (PRISM_E2E_SIZES stands
 * in for it on the second desktop).
 */
export async function busyFolderSizesScenario(fixtures) {
  console.log('a busy folder sorted by size')
  const GB = 1024 ** 3
  const dir = join(fixtures, 'busy-sizes')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const sizes = {}
  for (let i = 0; i < 60; i++) {
    const name = `f${String(i).padStart(2, '0')}`
    mkdirSync(join(dir, name))
    writeFileSync(join(dir, name, 'a.txt'), 'x')
    sizes[join(dir, name)] = (i + 1) * 1024 ** 2
  }
  sizes[join(dir, 'f59')] = 100 * GB
  sizes[join(dir, 'f58')] = 50 * GB
  writeFileSync(join(dir, 'anchor.txt'), 'anchor')
  const table = join(fixtures, 'busy-sizes.json')
  writeFileSync(table, JSON.stringify(sizes))
  const { app, win } = await launchWith({ ...NO_INDEX, PRISM_E2E_SIZES: table }, join(dir, 'anchor.txt'))
  let tick = 0
  const writer = setInterval(() => {
    try {
      // A new file each time (a rewrite of one does not touch the folder):
      // the folder's watch hears f10 change, as AppData\Local's does.
      rmSync(join(dir, 'f10', `t${tick - 1}.txt`), { force: true })
      writeFileSync(join(dir, 'f10', `t${tick++}.txt`), 'x')
    } catch {
      // A write that lost a race with the app's own read: the next tick goes on.
    }
  }, 150)
  const rows = () =>
    win.locator('[data-testid="browse-list"] .browse-row[data-browse-path]').evaluateAll((els) =>
      els.map((e) => (e.getAttribute('data-browse-path') ?? '').split('\\').pop())
    )
  const cell = (key) => win.locator(`.browse-list-area .browse-columns .browse-column-${key}`)
  try {
    await explorerAt(win, dir)
    ok(
      await until(async () => (await rows()).includes('f00'), 15000),
      'the folder lists'
    )
    await sleep(1500) // the writer is going; the folder's watch has heard it
    await cell('size').click()
    await sleep(200)
    await cell('size').click() // biggest first
    const top = async () => (await rows()).slice(0, 2).join(',')
    ok(
      await until(async () => (await top()) === 'f59,f58', 8000),
      `sorted by size, the biggest two are on top without a scroll (${await top()})`
    )
    // And it stays so while the writes go on.
    await sleep(2500)
    ok((await top()) === 'f59,f58', `and stays so while the folder is written (${await top()})`)
    // Into a folder and out: the order is the tab's, so Size holds.
    await win.locator('[data-testid="browse-list"] .browse-row[data-browse-path$="f59"]').dblclick()
    await until(async () => !(await rows()).includes('f00'), 8000)
    await win.keyboard.press('Backspace')
    ok(await until(async () => (await top()) === 'f59,f58', 8000), `back out, still biggest first (${await top()})`)
  } finally {
    clearInterval(writer)
    await app.close()
  }
}

/**
 * A FILE FROM OUTSIDE OPENS IN THE EXPLORER TAB (owner, 2026-09-22: "that file
 * opened in prism's explorer rather than as a project ... a setting to choose
 * whether to open files maximized or as previews ... default should be
 * preview"). Driven through the real second-instance handoff, the route a
 * double-click, "Open with" and the Explorer menu's "Open file" all take - they
 * carry the same command line. A folder makes an Explorer tab of its own.
 */
export async function openInExplorerScenario(fixtures) {
  console.log('files open in the Explorer')
  const { app, win } = await launch(join(fixtures, 'README.md'))
  const explorerFront = () =>
    win.evaluate(() => document.querySelector('[role="tablist"] [data-pinned] [role="tab"]')?.getAttribute('aria-selected') === 'true')
  const selectedRow = () =>
    win.evaluate(() => document.querySelector('[data-testid="browse-list"] [aria-selected="true"]')?.getAttribute('data-browse-path') ?? '')
  const visible = (sel) => win.evaluate((s) => !!document.querySelector(s)?.getClientRects().length, sel)
  const waitFor = (fn) => until(fn, 10000)
  // Tabs beside the home Explorer tab (`data-pinned` is its invisible home
  // mark since #450 removed tab pins).
  const otherTabs = () => win.locator('[role="tablist"] [data-tab-role]:not([data-pinned]) [role="tab"]').count()
  try {
    ok((await otherTabs()) === 1, 'the launch file is a viewer tab, the Explorer behind it')
    const before = await otherTabs()

    // PREVIEW, the default: the list, walked to the file's folder, the file
    // selected and in the preview pane.
    await handoff(join(OTHER_ROOT, 'bad.json'))
    ok(await waitFor(explorerFront), 'a file handed over brings the Explorer tab to the front')
    ok(await waitFor(async () => /other[\\/]bad\.json$/i.test(await selectedRow())), 'walked to its folder with the file selected')
    ok(await waitFor(() => visible('[data-browse-preview]')), 'and shown in the preview pane (the default)')
    ok((await otherTabs()) === before, 'no new tab was made')

    // Back returns to where the Explorer was.
    await win.keyboard.press('Alt+ArrowLeft')
    ok(
      await waitFor(() => win.evaluate(() => !!document.querySelector('[data-testid="browse-list"] [data-browse-path$="README.md" i]'))),
      'Back returns to the folder the Explorer was showing before'
    )

    // FULL VIEW, once chosen: the file fills the Explorer; Backspace returns
    // to its folder with it selected.
    await win.evaluate(() => localStorage.setItem('prism.open.external', 'full'))
    await handoff(join(fixtures, 'notes.txt'))
    ok(
      await waitFor(async () => (await visible('.cm-editor')) && !(await visible('[data-testid="folder-browser"]'))),
      'with Full view chosen, the file fills the Explorer'
    )
    ok(await explorerFront(), 'still in the Explorer tab')
    await win.locator('[data-testid="browse-toolbar"]').first().click({ position: { x: 4, y: 4 } }).catch(() => {})
    await win.keyboard.press('Alt+ArrowLeft')
    ok(
      await waitFor(async () => (await visible('[data-testid="folder-browser"]')) && /notes\.txt$/i.test(await selectedRow())),
      'Back shows its folder with the file selected'
    )

    // A film plays, both ways: it was picked.
    await win.evaluate(() => localStorage.setItem('prism.open.external', 'preview'))
    await handoff(join(fixtures, 'ep1.mp4'))
    ok(
      await waitFor(() => win.evaluate(() => {
        const v = document.querySelector('[data-browse-preview] video')
        return !!v && /ep1/i.test(v.currentSrc || v.src) && !v.paused
      })),
      'a film handed over plays in the preview pane'
    )
    await win.evaluate(() => document.querySelectorAll('video').forEach((v) => v.pause()))
    ok((await otherTabs()) === before, 'and still no new tab was made')

    // A FOLDER is unchanged: "Open as project".
    await handoff(OTHER_ROOT)
    ok(await waitFor(async () => (await otherTabs()) === before + 1), 'a folder handed over still becomes a tab of its own')
  } finally {
    await app.close()
  }
}

export async function searchQueryScenario(fixtures) {
  console.log('search operators')
  // The Explorer's search popup is where a query is typed now (the sidebar's
  // box went with the tree, 2026-10-26). The walk, not the index: see
  // searchPopupScenario.
  const { app, win } = await launchWith(NO_INDEX, join(fixtures, 'README.md'))
  const popup = win.locator('[data-testid="browse-search-popup"]')
  const field = popup.locator('input[role="combobox"]')
  const read = () => popup.locator('[role="option"]:not([data-show-more]) .browse-search-popup-name').allTextContents()
  try {
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 15000 })
    const names = async (q, none = false) => {
      if (!(await popup.count())) await win.locator('[data-testid="browse-search-button"]').click()
      await field.fill(q)
      if (none) {
        await sleep(2500)
        return read()
      }
      // Settled: the same non-empty answer twice, a beat apart.
      let last = ''
      for (let i = 0; i < 60; i++) {
        await sleep(350)
        const now = await read()
        if (now.length && JSON.stringify(now) === last) return now
        last = JSON.stringify(now)
      }
      return read()
    }
    // Words in any order, which one substring could never do: "mp4 ep1" is
    // not a substring of "ep1.mp4", but both of its words are in there.
    const both = await names('mp4 ep1')
    ok(both.some((n) => n.includes('ep1.mp4')), 'both words match, in either order')
    const other = await names('ep1 mp4')
    ok(other.some((n) => n.includes('ep1.mp4')), 'and the other way round')
    ok((await names('ep1 nowhere', true)).length === 0, 'but ALL of them have to match')
    // A glob over the whole name.
    const globbed = await names('*.mp4')
    ok(globbed.length > 0 && globbed.every((n) => n.includes('.mp4')), '*.mp4 finds the videos')
    ok(!globbed.some((n) => n.includes('.md')), 'and only the videos')
    // ext: and exclusion.
    const all = await names('ext:mp4')
    const kept = await names('ext:mp4 -subbed')
    ok(all.some((n) => n.includes('subbed')), 'ext:mp4 finds every video')
    ok(kept.length > 0 && !kept.some((n) => n.includes('subbed')), 'and a minus leaves one out')
  } finally {
    await app.close()
  }
}

/**
 * A FOLDER handed to Prism from outside (2026-08-25).
 *
 * This is what Explorer's "Open as project", on a folder and on the empty
 * space inside one, actually does: hand over a directory as argv. (It read
 * "Open in Prism" and "Open Prism here" until 2026-09-19, #167; the argv is
 * the same, only the words in the menu moved.)
 * Main used to demand a FILE and drop it on the floor, so the menu entry was
 * there and nothing happened. The tab roots at the folder, and what it shows
 * is the "New projects show" setting (the folder browser by default since
 * #148; it was "New tabs show", shared with the +, before that).
 */
export async function folderArgScenario(fixtures) {
  console.log('a folder from outside')
  // A FOLDER HANDED OVER OPENS AN EXPLORER TAB AT IT (owner, 2026-10-26, with
  // the projects gone): a tab of its own beside the pinned Explorer, on the
  // folder list, with no file picked for you. A folder the pinned Explorer
  // already shows folds into it, so this hands over a different one.
  const { app, win } = await launch(join(fixtures, 'code'))
  try {
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 15000 })
    ok(
      await until(async () => (await listRow(win, 'broken.ts').count()) === 1, 10000),
      'the list shows the folder that was handed over'
    )
    ok(
      await win
        .locator('[data-tab-role]:not([data-pinned]) [role="tab"][aria-selected="true"]', {
          hasText: 'code'
        })
        .waitFor({ timeout: 8000 })
        .then(() => true, () => false),
      'it opens as a tab of its own, in front'
    )
    ok((await win.locator('.browse-viewer-toolbar').count()) === 0, 'on the folder, with no file opened for you')

    // The Explorer menu's own words (2026-09-19, #167): "Open file" and "Open
    // as project", neither naming Prism, and Settings has to teach the words
    // the menu actually shows. The hint reads "Asking Windows…" until main has
    // answered, so this WAITS for the settled text rather than reading once.
    // Nothing here writes the registry: under --e2e the setting is not
    // `automatic`, so it only ever reports what Windows says.
    // The Explorer menu row lives on Explorer, under Windows (#292), and its
    // SUBTEXT says what it does, or what Windows is being asked.
    await gotoPref(win, 'explorer-verb')
    const verbRow = win.locator('label[for="explorer-verb"]')
    await verbRow.waitFor({ timeout: 10000 })
    await verbRow.scrollIntoViewIfNeeded()
    const hint = await win
      .waitForFunction(
        () => {
          const text = document.querySelector('label[for="explorer-verb"]')?.nextElementSibling?.textContent ?? ''
          return text && text !== 'Checking with Windows.' ? text : false
        },
        null,
        { timeout: 10000 }
      )
      .then((h) => h.jsonValue())
      .catch(() => '')
    // Plain words since 2026-09-22 (owner: descriptions say what a setting
    // does, with no symbols but commas and full stops, no keys, no tips), and
    // eight words at most since the grouped cards.
    ok(hint === 'Open files and folders in Prism.', `Settings says what the Explorer menu row does, in plain words (${hint})`)
    // A subtext is ONE line and TRUNCATES. MEASURED rather than eyeballed: at
    // the fresh profile's default window the text must fit its box.
    const clipped = await win.evaluate(() => {
      const p = document.querySelector('label[for="explorer-verb"]')?.nextElementSibling
      return p ? { text: p.scrollWidth, box: p.clientWidth } : null
    })
    ok(!!clipped && clipped.text <= clipped.box, `and the whole subtext fits on its line (${clipped?.text}px in ${clipped?.box}px)`)
    // The switch settles in the same render as the subtext and then ANIMATES
    // there; a screenshot taken on the first frame showed a switch that read
    // as off on a machine where the verb is on. Wait for its transitions to
    // end. Which way it points is this machine's registry and is not asserted.
    await win
      .waitForFunction(
        () => {
          const sw = document.querySelector('[role="switch"][aria-label="Add to the Explorer menu"]')
          return !!sw && sw.getAnimations({ subtree: true }).length === 0
        },
        null,
        { timeout: 5000 }
      )
      .catch(() => {})
    await win.screenshot({ path: join(SHOTS, 'explorer-verb-setting.png') })
  } finally {
    await app.close()
  }
}

/**
 * THE FILE LIST'S SCROLLBAR (#267; owner, 2026-10-04: "its visibility is
 * buggy ... it disappears too abruptly, it should fade quickly but not
 * instantly"). Prism draws its own over the list: hidden at rest, shown while
 * the list scrolls, gone again once it has been still a moment, and it FADES
 * (an opacity transition), where the native one was simply cut. Only scrolling
 * shows it (2026-10-12): the pointer over the list no longer does.
 */
export async function listScrollbarScenario(fixtures) {
  console.log('the file list scrollbar')
  const dir = join(fixtures, 'scrollbar')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  for (let i = 0; i < 80; i++) writeFileSync(join(dir, `s${String(i).padStart(2, '0')}.txt`), 'x\n')
  const { app, win } = await launch(join(dir, 's00.txt'))
  try {
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 10000 })
    if ((await win.locator('[data-testid="browse-list"] [data-browse-path$="s00.txt"]').count()) === 0)
      await win.locator('[data-testid="browse-list"] [data-browse-path$="scrollbar"]').dblclick()
    ok(await until(async () => (await win.locator('[data-testid="browse-list"] [data-browse-path$="s00.txt"]').count()) === 1, 10000), 'the Explorer shows the folder of 80')
    const bar = '.folder-browser .browse-overlay-scroll'
    const look = () =>
      win.evaluate((s) => {
        const el = document.querySelector(s)
        const list = document.querySelector('[data-testid="browse-list"]')
        if (!el || !list) return null
        const cs = getComputedStyle(el)
        return { shown: el.hasAttribute('data-shown'), opacity: Number(cs.opacity), fade: cs.transitionDuration, native: getComputedStyle(list).scrollbarWidth }
      }, bar)
    await win.mouse.move(5, 5)
    await sleep(1500)
    let l = await look()
    ok(!!l && !l.shown && l.opacity === 0, `at rest the scrollbar is hidden (${JSON.stringify(l)})`)
    ok(l?.native === 'none', `and the native one is never drawn (${l?.native})`)
    await win.evaluate(() => { document.querySelector('[data-testid="browse-list"]').scrollTop = 400 })
    ok(await until(async () => (await look())?.shown === true, 2000, 25), 'scrolling shows it')
    l = await look()
    ok(/ms|s/.test(l.fade) && l.fade !== '0s', `and it fades in rather than popping (${l.fade})`)
    ok(await until(async () => (await look())?.shown === false, 3000, 50), 'still a moment, it hides again')
    l = await look()
    ok(l.fade !== '0s', `and fades out rather than being cut (${l.fade})`)
    // ONLY scrolling shows it (owner, 2026-10-12: "only show when actually
    // scrolling"): the pointer resting on the list leaves it hidden.
    const box = await win.locator('[data-testid="browse-list"]').boundingBox()
    await win.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await sleep(1200)
    ok((await look())?.shown === false, 'the pointer over the list does not wake it')
    // A wheel over the list is scrolling: that shows it, and it goes again.
    await win.mouse.wheel(0, 300)
    ok(await until(async () => (await look())?.shown === true, 2000, 25), 'a wheel over the list shows it')
    ok(await until(async () => (await look())?.shown === false, 3000, 50), 'and it hides once the wheel stops')
    await win.mouse.move(5, 5)

    // EVERY SCROLLBAR IS THIS ONE (owner, 2026-10-27: "the sidebar scrollbar
    // should be more minimalistic all scrollbars should be the same"): the
    // places panel draws no native bar, and scrolling it shows the list's
    // thin overlay bar along its right edge, which hides again.
    await win.setViewportSize({ width: 1100, height: 360 })
    const nav = '.folder-browser .browse-places nav'
    const side = () =>
      win.evaluate((n) => {
        const el = document.querySelector(n)
        const bar = document.querySelector('.browse-overlay-scroll.p-overlay-fixed[data-axis="y"]')
        if (!el) return null
        const r = el.getBoundingClientRect()
        const b = bar?.getBoundingClientRect()
        const thumb = bar?.querySelector('.browse-overlay-thumb')
        return {
          native: getComputedStyle(el).scrollbarWidth,
          scrollable: el.scrollHeight > el.clientHeight + 1,
          shown: !!bar?.hasAttribute('data-shown'),
          atEdge: !!b && Math.abs(b.right - (r.left + el.clientLeft + el.clientWidth)) <= 1 && Math.abs(b.top - r.top) <= 2,
          // Flush (owner, 2026-10-28: "theres a small gap between it and the
          // right edge"): the thumb's right IS the element's inner right.
          gap: thumb ? Math.round((r.left + el.clientLeft + el.clientWidth - thumb.getBoundingClientRect().right) * 10) / 10 : null,
          thumbW: thumb ? Math.round(thumb.getBoundingClientRect().width) : 0
        }
      }, nav)
    let s = await side()
    ok(!!s && s.native === 'none', `the sidebar draws no native scrollbar (${s?.native})`)
    ok(!!s?.scrollable, 'the sidebar scrolls at this height')
    await win.evaluate((n) => { document.querySelector(n).scrollTop = 120 }, nav)
    ok(await until(async () => (await side())?.shown === true, 2000, 25), 'scrolling the sidebar shows the overlay bar')
    s = await side()
    ok(s.atEdge && s.thumbW === 3, `along its right edge, the list's 3 px thumb (${JSON.stringify(s)})`)
    ok(s.gap === 0, `with no gap to the edge (${s.gap} px)`)
    await win.screenshot({ path: join(SHOTS, 'sidebar-scrollbar.png') })
    ok(await until(async () => (await side())?.shown === false, 3000, 50), 'and it hides again')
    // REVIEW, 2026-10-28: a scroll that moves only the thumb places it
    // without a render, and it still follows; an element whose style does
    // not let it scroll (overflow: hidden) gets no bar when code scrolls it.
    const thumbTop = () =>
      win.evaluate(() => {
        const t = document.querySelector('.browse-overlay-scroll.p-overlay-fixed[data-axis="y"] .browse-overlay-thumb')
        return t ? Math.round(t.getBoundingClientRect().top) : null
      })
    const topBefore = await thumbTop()
    await win.evaluate((n) => { document.querySelector(n).scrollTop = 0 }, nav)
    ok(await until(async () => (await thumbTop()) !== topBefore, 2000, 25), `the thumb follows the scroll (${topBefore} -> ${await thumbTop()})`)
    ok(await until(async () => (await side())?.shown === false, 3000, 50), 'and hides again')
    await win.evaluate(() => {
      const hidden = document.createElement('div')
      hidden.id = 'e2e-overflow-hidden'
      hidden.style.cssText = 'position:fixed;left:40px;top:40px;width:200px;height:100px;overflow:hidden'
      hidden.innerHTML = '<div style="width:900px;height:900px"></div>'
      document.body.appendChild(hidden)
      hidden.scrollTop = 200
      hidden.scrollLeft = 200
    })
    await sleep(400)
    ok(
      (await win.evaluate(() => document.querySelectorAll('.browse-overlay-scroll.p-overlay-fixed[data-shown]').length)) === 0,
      'an overflow: hidden box scrolled by code shows no bar'
    )
    await win.evaluate(() => document.getElementById('e2e-overflow-hidden')?.remove())
  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * DOWNLOADS SORTS NEWEST FIRST IN FILE EXPLORER'S DATE GROUPS (#285; owner,
 * 2026-10-04: "make the downloads folder in prism in the explorer not have
 * that folders first rule, just like file explorer ... it could have some
 * dividers like today ... or do it like file explorer"). A fixture stands in
 * for Downloads (`PRISM_E2E_DOWNLOADS`, e2e only), filled with files AND
 * folders dated across every group the day allows, named so that name order
 * and date order disagree. Each item's group is set by construction from this
 * run's own calendar (the week starting on the day the app says), never by
 * asking the code under test. Held: Quick access's Downloads is the fixture;
 * the rows are newest first with folders among the files; a divider stands
 * before each group's first row and nowhere else, with File Explorer's names;
 * dividers are not options and take no focus; Down walks every row and never
 * lands on a divider, Home lands on the first row; a sweep across a divider
 * marks only rows; type-ahead finds a row in a later group; Name puts folders
 * first with no dividers, and Date modified brings Downloads' view back,
 * newest first; another folder sorted by date keeps folders first and has no
 * dividers. Shots: .e2e/shots/downloads-date.png and downloads-name.png.
 */
export async function downloadsDateScenario(fixtures) {
  console.log('downloads by date')
  const dl = join(fixtures, 'dl-date')
  rmSync(dl, { recursive: true, force: true })
  mkdirSync(dl, { recursive: true })
  const env = { PRISM_E2E_DOWNLOADS: dl, ...NO_INDEX }
  // Launched on a file elsewhere: the Explorer has to go to Downloads itself.
  const elsewhere = join(fixtures, 'dl-date-other')
  rmSync(elsewhere, { recursive: true, force: true })
  mkdirSync(join(elsewhere, 'zz-folder'), { recursive: true })
  writeFileSync(join(elsewhere, 'a-file.txt'), 'x\n')
  // Older than the file: by date alone it would come second.
  utimesSync(join(elsewhere, 'zz-folder'), new Date(2020, 0, 1), new Date(2020, 0, 1))
  const { app, win } = await launchWith(env, join(elsewhere, 'a-file.txt'))
  const list = '[data-testid="browse-list"]'
  try {
    // THE CALENDAR, from the app's own first day of the week.
    const weekStart = await win.evaluate(() => window.prism.weekStart?.()).catch(() => undefined)
    const ws = typeof weekStart === 'number' ? weekStart : 1
    const now = new Date()
    const dayAt = (offset) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset).getTime()
    const today = dayAt(0)
    const back = (now.getDay() - ws + 7) % 7
    const week = dayAt(-back)
    const lastWeek = dayAt(-back - 7)
    const month = new Date(now.getFullYear(), now.getMonth(), 1).getTime()
    const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime()
    const year = new Date(now.getFullYear(), 0, 1).getTime()
    const H = 3600000
    // [name, folder?, time, group]; a group whose window is empty today is left out.
    const plan = [
      ['m-today.txt', false, Math.max(today + 1000, now.getTime() - 60000), 'Today'],
      ['b-yesterday folder', true, today - 12 * H, 'Yesterday'],
      ['k-yesterday.zip', false, today - 13 * H, 'Yesterday'],
      ...(week + H < today - 24 * H ? [['j-this-week.txt', false, week + H, 'Earlier this week']] : []),
      ['c-last-week folder', true, lastWeek + 3 * 24 * H, 'Last week'],
      ['i-last-week.txt', false, lastWeek + 3 * 24 * H - H, 'Last week'],
      ...(month + H < lastWeek ? [['h-this-month.txt', false, month + H, 'Earlier this month']] : []),
      ['g-last-month.txt', false, Math.min(lastMonth + 14 * 24 * H, lastWeek - H, month - H), 'Last month'],
      ...(year + 24 * H < lastMonth ? [['d-this-year folder', true, year + 24 * H, 'Earlier this year']] : []),
      ['a-long-ago.txt', false, new Date(2023, 4, 1, 12).getTime(), 'A long time ago'],
      ['e-long-ago folder', true, new Date(2022, 1, 1, 12).getTime(), 'A long time ago']
    ]
    for (const [name, folder, t] of plan) {
      const p = join(dl, name)
      if (folder) mkdirSync(p)
      else writeFileSync(p, 'x\n')
      utimesSync(p, new Date(t), new Date(t))
    }
    const order = [...plan].sort((a, b) => b[2] - a[2] || a[0].localeCompare(b[0])).map((p) => p[0])
    const groups = []
    for (const [, , , g] of [...plan].sort((a, b) => b[2] - a[2])) if (groups.at(-1) !== g) groups.push(g)
    // What the list draws, top to bottom: '#Label' for a divider, else a name.
    const drawn = () =>
      win.evaluate((sel) => {
        const space = document.querySelector(`${sel} .browse-row-space > div`)
        return space
          ? [...space.children].map((el) =>
              el.classList.contains('browse-divider')
                ? `#${el.textContent}`
                : (el.getAttribute('data-browse-path') ?? '').split(/[\\/]/).pop()
            )
          : []
      }, list)
    const expected = []
    {
      let last = null
      for (const name of order) {
        const g = plan.find((p) => p[0] === name)[3]
        if (g !== last) expected.push(`#${g}`)
        last = g
        expected.push(name)
      }
    }

    // TO DOWNLOADS: the Known Folder main reports (Quick access's own source;
    // the profile's pins were seeded on an earlier run, so they name the real
    // one), reached by typing its path, as a user would.
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector(`${list} .browse-row`, { timeout: 10000 })
    const reported = await win.evaluate(async () => (await window.prism.browseLocations()).find((l) => l.known === 'downloads')?.path ?? null)
    ok(reported === dl, `main reports the Known Folder Downloads as the fixture (${reported})`)
    // The preview pane narrows the list past the width that shows Date
    // modified; this scenario needs the header, so the pane stays shut.
    const pane = win.locator('[aria-label="Preview pane"]')
    if ((await pane.getAttribute('aria-pressed')) === 'true') await pane.click()
    await typePath(win, dl)
    const settled = await until(async () => (await drawn()).join('|') === expected.join('|'), 10000, 100)
    ok(settled, `newest first, files and folders mixed, a divider before each group (${(await drawn()).join(' | ')})`)
    ok(
      JSON.stringify((await drawn()).filter((x) => x.startsWith('#'))) === JSON.stringify(groups.map((g) => `#${g}`)),
      `the groups, in order, only those with items: ${groups.join(', ')}`
    )
    const rowsShown = (await drawn()).filter((x) => !x.startsWith('#'))
    const firstFolder = rowsShown.findIndex((n) => / folder$/.test(n))
    const firstFile = rowsShown.findIndex((n) => !/ folder$/.test(n))
    ok(
      firstFile >= 0 && firstFolder >= 0 && firstFile < firstFolder && rowsShown.slice(firstFolder).some((n) => !/ folder$/.test(n)),
      'a file comes before a folder, and files follow folders: no folders-first rule'
    )
    const head = await win.locator(`${list} .browse-divider`).first().evaluate((d) => ({
      role: d.getAttribute('role'),
      hidden: d.getAttribute('aria-hidden'),
      tab: d.getAttribute('tabindex'),
      h: d.getBoundingClientRect().height,
      row: document.querySelector('[data-testid="browse-list"] .browse-row')?.getBoundingClientRect().height
    })).catch(() => null)
    ok(!!head && head.hidden === 'true' && head.tab === null && head.role === null, `a divider is not an option and takes no focus (${JSON.stringify(head)})`)
    const told = await win.locator(`${list} [data-browse-path$="${order[0]}"]`).getAttribute('aria-description')
    ok(told === 'Today', `a row tells a screen reader its group instead (${told})`)
    ok(!!head && Math.abs(head.h - head.row) < 0.5, `a divider is one row high, so the virtual list's rows stay where they belong (${head?.h} / ${head?.row})`)
    const listBox = await win.locator(list).boundingBox()
    await win.screenshot({ path: join(SHOTS, 'downloads-date.png'), clip: { x: listBox.x - 4, y: listBox.y - 40, width: listBox.width + 8, height: Math.min(listBox.height + 44, 520) } })

    // THE ARROWS walk the rows and never stop on a divider.
    const selectedName = () =>
      win.evaluate((sel) => (document.querySelector(`${sel} [aria-selected="true"]`)?.getAttribute('data-browse-path') ?? '').split(/[\\/]/).pop(), list)
    await win.locator(`${list} [data-browse-path$="${order[0]}"] .browse-name-text`).click()
    const walked = [await selectedName()]
    for (let i = 1; i < order.length; i++) {
      await win.keyboard.press('ArrowDown')
      await until(async () => (await selectedName()) !== walked.at(-1), 2000, 30)
      walked.push(await selectedName())
    }
    ok(walked.join('|') === order.join('|'), `Down walks every row in order, over the dividers (${walked.join(' | ')})`)
    for (let i = 0; i < order.length; i++) await win.keyboard.press('ArrowUp')
    await sleep(150)
    ok((await selectedName()) === order[0], `Up stops on the first row, not the divider above it (${await selectedName()})`)
    await win.keyboard.press('End')
    await sleep(150)
    await win.keyboard.press('Home')
    await sleep(150)
    ok((await selectedName()) === order[0], 'Home lands on the first row')
    const focusIsRow = await win.evaluate(() => !!document.activeElement?.matches('[role="option"]'))
    ok(focusIsRow, 'and the focus is on a row')
    // TYPE-AHEAD finds a row under a later group.
    await win.keyboard.press('a')
    await until(async () => (await selectedName()) === 'a-long-ago.txt', 2000, 30)
    ok((await selectedName()) === 'a-long-ago.txt', `type-ahead jumps past the dividers to its row (${await selectedName()})`)

    // THE SWEEP across a divider marks rows only.
    const rowsTop = await win.locator(`${list} [data-browse-path$="${order[0]}"]`).boundingBox()
    const rowsBottom = await win.locator(`${list} [data-browse-path$="${order[3]}"]`).boundingBox()
    // From the blank space beside the rows: a row's own cells drag it (#320).
    const x = rowsTop.x + rowsTop.width + 12
    await win.mouse.move(x, rowsTop.y + rowsTop.height / 2)
    await win.mouse.down()
    await win.mouse.move(x - 10, rowsTop.y + 20, { steps: 3 })
    await win.mouse.move(x - 20, rowsBottom.y + rowsBottom.height / 2, { steps: 8 })
    await win.mouse.up()
    await sleep(200)
    const marked = await win.evaluate((sel) => ({
      rows: [...document.querySelectorAll(`${sel} [data-selected]`)].map((r) => (r.getAttribute('data-browse-path') ?? '').split(/[\\/]/).pop()),
      dividers: document.querySelectorAll(`${sel} .browse-divider[data-selected]`).length
    }), list)
    // The row type-ahead selected is under a divider, not touching the
    // sweep, so it does not join (owner, 2026-10-12, `sweepBase`).
    ok(
      marked.dividers === 0 && marked.rows.join('|') === order.slice(0, 4).join('|'),
      `a sweep over a divider marks the four rows and nothing else (${JSON.stringify(marked)})`
    )
    await win.keyboard.press('Escape')

    // NAME: any folder's view. DATE MODIFIED: Downloads' again, newest first.
    const cell = (key) => win.locator(`.browse-list-area .browse-columns .browse-column-${key}`)
    await cell('name').click()
    const byName = [...plan.filter((p) => p[1]), ...plan.filter((p) => !p[1])]
      .map((p) => p[0])
    const nameOrder = [
      ...byName.filter((n) => / folder$/.test(n)).sort((a, b) => a.localeCompare(b)),
      ...byName.filter((n) => !/ folder$/.test(n)).sort((a, b) => a.localeCompare(b))
    ]
    ok(
      await until(async () => (await drawn()).join('|') === nameOrder.join('|'), 5000, 100),
      `Name puts folders first, by name, with no dividers (${(await drawn()).join(' | ')})`
    )
    await win.screenshot({ path: join(SHOTS, 'downloads-name.png'), clip: { x: listBox.x - 4, y: listBox.y - 40, width: listBox.width + 8, height: Math.min(listBox.height + 44, 520) } })
    await cell('modified').click()
    ok(
      await until(async () => (await drawn()).join('|') === expected.join('|'), 5000, 100),
      `Date modified brings Downloads' view back, newest first on the first click (${(await drawn()).join(' | ')})`
    )

    // ANOTHER FOLDER by date: folders first, no dividers.
    await win.locator(`${list}`).focus()
    await win.keyboard.press('Alt+ArrowUp')
    await until(async () => (await win.locator(`${list} [data-browse-path$="dl-date-other"]`).count()) === 1, 8000, 100)
    await win.locator(`${list} [data-browse-path$="dl-date-other"]`).dblclick()
    await until(async () => (await win.locator(`${list} [data-browse-path$="a-file.txt"]`).count()) === 1, 8000, 100)
    await cell('modified').click()
    await sleep(400)
    const other = await drawn()
    ok(
      other.join('|') === 'zz-folder|a-file.txt' && !other.some((x) => x.startsWith('#')),
      `another folder by date keeps folders first and has no dividers (${other.join(' | ')})`
    )
  } finally {
    await app.close().catch(() => {})
    rmSync(dl, { recursive: true, force: true })
    rmSync(elsewhere, { recursive: true, force: true })
  }
}
/**
 * THE COLUMN HEADER IS FILE EXPLORER'S (#274; owner, 2026-10-04, of the
 * Explorer list's header: "if I highlight over name, it doesn't reach all the
 * way out to the edges ... that highlight effect should be inside the whole
 * box", "the size column should also have its name aligned to the left", and
 * of the arrows, "that arrow shows only when you hover over them while the
 * currently sorted item has an arrow at all times"). MEASURED: the visible
 * cells tile the header from its left edge to its right with no gap, each as
 * tall as the header; the hover fill is the cell's own box; Size's label
 * starts where the other labels do; an unsorted column's arrow shows only
 * while hovered and the sorted one's always; a hover never moves a label;
 * focus is the fill and no box. Held at Medium, Small and Large, in the
 * search results' columns and at a narrow window. A screenshot of the header
 * with Type hovered goes to .e2e/shots/column-header-hover.png.
 */
export async function columnHeadersScenario(fixtures) {
  console.log('column headers')
  const dir = join(fixtures, 'colhead')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'b-small.txt'), 'x\n')
  writeFileSync(join(dir, 'a-big.txt'), 'y'.repeat(4000))
  writeFileSync(join(dir, 'c-mid.txt'), 'z'.repeat(400))
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'b-small.txt'))
  const intoFolder = async () => {
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 10000 })
    if ((await win.locator('[data-testid="browse-list"] [data-browse-path$=".txt"]').count()) !== 3)
      await win.locator('[data-testid="browse-list"] [data-browse-path$="colhead"]').dblclick()
    return until(async () => (await win.locator('[data-testid="browse-list"] [data-browse-path$=".txt"]').count()) === 3, 10000)
  }
  const head = '.browse-list-area .browse-columns'
  const cell = (key) => win.locator(`${head} .browse-column-${key}`)
  // The visible cells, left to right, against the header's own box (inside
  // its bottom rule, which the cells sit on).
  const geometry = () =>
    win.evaluate((sel) => {
      const h = document.querySelector(sel)
      if (!h) return null
      const hr = h.getBoundingClientRect()
      const cs = getComputedStyle(h)
      const inner = hr.height - parseFloat(cs.borderBottomWidth)
      const cells = [...h.querySelectorAll('button')]
        .filter((b) => getComputedStyle(b).display !== 'none')
        .map((b) => {
          const r = b.getBoundingClientRect()
          const text = [...b.childNodes].find((n) => n.nodeType === 3)
          const range = document.createRange()
          if (text) range.selectNodeContents(text)
          const t = text ? range.getBoundingClientRect() : null
          return {
            key: b.className.replace('browse-column-', ''),
            left: r.left,
            right: r.right,
            top: r.top,
            h: r.height,
            label: t ? t.left - r.left : null,
            labelX: t ? t.left : null
          }
        })
      // The rows end where the columns do (#320), but the last cell's box runs
      // on to the header's edge and past it (clipped), so a hover fills it all.
      const row = document.querySelector('[data-testid="browse-list"] .browse-row[data-browse-path]')
      return { left: hr.left, right: hr.right, rowRight: row?.getBoundingClientRect().right ?? null, top: hr.top, inner, cells }
    }, head)
  const tiles = (g) => {
    if (!g || !g.cells.length) return false
    const near = (a, b) => Math.abs(a - b) <= 0.6
    return (
      near(g.cells[0].left, g.left) &&
      g.cells[g.cells.length - 1].right >= g.right - 0.6 &&
      g.cells.every((c, i) => i === 0 || near(c.left, g.cells[i - 1].right)) &&
      g.cells.every((c) => near(c.h, g.inner) && near(c.top, g.top))
    )
  }
  const say = (g) => JSON.stringify(g?.cells.map((c) => [c.key, Math.round(c.left), Math.round(c.right), c.h]))
  const arrow = (key) =>
    win.evaluate(
      ([sel, k]) => {
        const a = document.querySelector(`${sel} .browse-column-${k} .browse-sort-arrow`)
        return a ? Number(getComputedStyle(a).opacity) : -1
      },
      [head, key]
    )
  const away = async () => {
    const list = await win.locator('[data-testid="browse-list"]').boundingBox()
    await win.mouse.move(list.x + list.width / 2, list.y + list.height - 4)
    await sleep(250)
  }
  const names = () =>
    win.evaluate(() =>
      [...document.querySelectorAll('[data-testid="browse-list"] [data-browse-path$=".txt"]')].map((r) =>
        r.getAttribute('data-browse-path').split(/[\\/]/).pop()
      )
    )
  try {
    ok(await intoFolder(), 'the Explorer shows the folder of three')
    await away()
    const g = await geometry()
    ok(!!g && g.rowRight !== null && g.right - g.rowRight >= 30, `the rows end short of the header's edge (#320; ${g && Math.round(g.right - g.rowRight)}px)`)
    ok(tiles(g), `the cells tile the header edge to edge, each its full height (${say(g)}; header ${g?.left}-${g?.right}, ${g?.inner}px)`)
    const labels = Object.fromEntries(g.cells.map((c) => [c.key, c.label]))
    ok(
      labels.size !== null && Math.abs(labels.size - labels.type) <= 0.6 && Math.abs(labels.size - labels.modified) <= 0.6,
      `Size's label starts where Type's and Date modified's do (${JSON.stringify(labels)})`
    )
    const sizeHead = await cell('size').evaluate((b) => getComputedStyle(b).justifyContent)
    ok(sizeHead !== 'flex-end', `and the Size header is not pushed right (${sizeHead})`)
    const sizeValue = await win
      .locator('[data-testid="browse-list"] .browse-row .browse-column-size')
      .first()
      .evaluate((s) => getComputedStyle(s).textAlign)
    ok(sizeValue === 'right', `the size VALUES stay right-aligned so digits line up (${sizeValue})`)

    // THE ARROWS: Name is sorted, so its arrow shows; Type's only while hovered.
    ok((await arrow('name')) === 1, 'the sorted column shows its arrow without a hover')
    ok((await arrow('type')) === 0 && (await arrow('size')) === 0, 'an unsorted column shows none')
    const before = await geometry()
    await cell('type').hover()
    await sleep(250)
    ok((await arrow('type')) === 1, 'hovering Type shows its arrow')
    const hovered = await geometry()
    ok(
      hovered.cells.every((c, i) => Math.abs(c.labelX - before.cells[i].labelX) <= 0.1),
      'and no label moves for it'
    )
    // The fill is the cell's own box: the button paints it, and the button is
    // the whole cell, so every corner of the cell is the hovered button.
    const fill = await win.evaluate((sel) => {
      const b = document.querySelector(`${sel} .browse-column-type`)
      const r = b.getBoundingClientRect()
      const at = (x, y) => document.elementFromPoint(x, y)?.closest('button') === b
      return {
        bg: getComputedStyle(b).backgroundColor,
        corners: [at(r.left + 0.5, r.top + 0.5), at(r.right - 0.5, r.top + 0.5), at(r.left + 0.5, r.bottom - 0.5), at(r.right - 0.5, r.bottom - 0.5)]
      }
    }, head)
    ok(
      !/rgba\(0, 0, 0, 0\)|transparent/.test(fill.bg) && fill.corners.every(Boolean),
      `the hover fill covers the whole cell, corner to corner (${JSON.stringify(fill)})`
    )
    const box = await win.locator(head).boundingBox()
    await win.screenshot({
      path: join(SHOTS, 'column-header-hover.png'),
      clip: { x: Math.max(0, box.x - 8), y: Math.max(0, box.y - 8), width: box.width + 16, height: box.height + 60 }
    })
    // The right-most cell reaches the list's own right edge: no strip of
    // header past Date modified that a hover cannot fill.
    await cell('modified').hover()
    await sleep(250)
    const right = await win.evaluate((sel) => {
      const h = document.querySelector(sel).getBoundingClientRect()
      const hit = document.elementFromPoint(h.right - 1, h.top + h.height / 2)?.closest('button')
      return hit?.className ?? null
    }, head)
    ok(right === 'browse-column-modified', `the header's last pixel on the right is Date modified's (${right})`)

    // CLICKS STILL SORT: Size ascending, then descending, then back to Name.
    await cell('size').click()
    ok(await until(async () => (await names()).join() === 'b-small.txt,c-mid.txt,a-big.txt', 5000), `a click on Size sorts smallest first (${await names()})`)
    await away()
    ok((await arrow('size')) === 1 && (await arrow('name')) === 0, 'and the arrow moves to Size, held without a hover')
    await cell('size').click()
    ok(await until(async () => (await names()).join() === 'a-big.txt,c-mid.txt,b-small.txt', 5000), `a second click flips it (${await names()})`)
    ok(
      (await cell('size').locator('.browse-sort-arrow').getAttribute('data-descending')) === 'true',
      'and the arrow turns for descending'
    )
    await cell('name').click()
    ok(await until(async () => (await names()).join() === 'a-big.txt,b-small.txt,c-mid.txt', 5000), 'Name puts the order back')

    // NO FOCUS BOX: a key-driven focus wears the fill, and no outline.
    await win.keyboard.press('Shift')
    await cell('type').focus()
    await away()
    const focus = await cell('type').evaluate((b) => ({
      outline: getComputedStyle(b).outlineStyle,
      bg: getComputedStyle(b).backgroundColor,
      visible: b.matches(':focus-visible')
    }))
    ok(
      focus.visible && focus.outline === 'none' && !/rgba\(0, 0, 0, 0\)/.test(focus.bg),
      `a focused header cell shows the fill and no box (${JSON.stringify(focus)})`
    )
    await win.locator('[data-testid="browse-list"]').focus()

    // EVERY EXPLORER SIZE tiles the same way.
    for (const size of ['Small', 'Large', 'Medium']) {
      await pickStyleSegment(win, 'explorer-size', size)
      ok(await intoFolder(), `${size}: back in the Explorer`)
      await away()
      const gs = await geometry()
      ok(tiles(gs), `${size}: the cells tile the header (${say(gs)}, ${gs?.inner}px tall)`)
    }

    // A NARROW WINDOW hides columns; whatever is last still reaches the edge.
    const sizeBefore = await app.evaluate(({ BrowserWindow }) => (globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0]).getSize())
    await app.evaluate(({ BrowserWindow }) => (globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0]).setSize(760, 560))
    await until(() => win.evaluate(() => window.innerWidth <= 800), 4000, 50)
    await sleep(300)
    const gn = await geometry()
    ok(gn.cells.length < 4 && tiles(gn), `at a narrow window the fewer cells still tile (${say(gn)})`)
    await app.evaluate(({ BrowserWindow }, [w, h]) => (globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0]).setSize(w, h), sizeBefore)
    await until(() => win.evaluate((w) => window.innerWidth >= w - 40, sizeBefore[0]), 4000, 50)
    await sleep(300)

    // THE SEARCH RESULTS' columns (Name, Path, Size) tile too, Size last.
    await win.locator('[data-testid="browse-search-button"]').click()
    const popup = win.locator('[data-testid="browse-search-popup"]')
    await popup.locator('input[role="combobox"]').fill('txt')
    await until(async () => (await popup.locator('[data-show-more]').count()) === 1, 15000)
    await popup.locator('[data-show-more]').click()
    ok(await until(async () => (await win.locator('.browse-list-area[data-searching]').count()) === 1, 15000), 'the full search shows its own columns')
    await away()
    const gq = await geometry()
    ok(
      gq.cells.map((c) => c.key).join() === 'name,path,size' && tiles(gq),
      `and they tile the header, Size reaching the edge (${say(gq)})`
    )
    await win.locator('[data-testid="browse-search-clear"]').click()
  } finally {
    await win.evaluate(() => localStorage.removeItem('prism.explorer.size')).catch(() => {})
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}
/**
 * A PRESSED TOGGLE FILLS ITS GLYPH, NEVER THE ACCENT (owner, 2026-10-12: "instead
 * of having ui buttons turn blue or accent colored when theyre active have them
 * be filled in like the preview button"). The panel toggle and the terminal
 * button wear the same grey pressed as not, and their drawing says which
 * (`data-toggle-glyph`). Settings keeps its line gear (owner, 2026-10-13).
 */
export async function pressedTogglesScenario(fixtures) {
  console.log('pressed toggles')
  const dir = join(fixtures, 'toggles')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'one.txt'), 'toggles\n')
  const { app, win } = await launch(join(dir, 'one.txt'))
  const read = (sel) =>
    win.evaluate((sel) => {
      const probe = document.createElement('span')
      probe.style.color = 'var(--p-accent-hi)'
      document.body.append(probe)
      const accent = getComputedStyle(probe).color
      probe.remove()
      const b = document.querySelector(sel)
      const g = b?.querySelector('[data-toggle-glyph]')
      return b
        ? {
            accent,
            pressed: b.getAttribute('aria-pressed'),
            glyph: g?.getAttribute('data-toggle-glyph') ?? null,
            color: getComputedStyle(b).color
          }
        : null
    }, sel)
  const rest = async () => {
    await win.mouse.move(600, 400)
    await sleep(300)
  }
  const check = async (sel, what) => {
    await rest()
    const a = await read(sel)
    ok(!!a, `${what}: the button is there`)
    if (!a) return
    await win.click(sel)
    await sleep(600)
    await rest()
    const b = await read(sel)
    ok(!!b && b.pressed !== a.pressed, `${what}: a click flips aria-pressed (${a.pressed} -> ${b?.pressed})`)
    const on = [a, b].find((x) => x?.pressed === 'true')
    const off = [a, b].find((x) => x?.pressed === 'false')
    ok(on?.glyph === 'on' && off?.glyph === 'off', `${what}: the glyph is filled pressed, lines not (${on?.glyph} / ${off?.glyph})`)
    ok(on?.color === off?.color, `${what}: the same grey pressed as not (${on?.color} / ${off?.color})`)
    ok(on?.color !== on?.accent, `${what}: never the accent (${on?.color}, accent ${on?.accent})`)
    await win.click(sel)
    await sleep(600)
  }
  try {
    await toList(win, 45000)
    await win.waitForSelector('[data-panel-toggle]', { timeout: 45000 })
    await sleep(700)
    await check('[data-panel-toggle]', 'panel toggle')
    // The gear is the exception (owner, 2026-10-13: "the settings icon when
    // filled looks very ugly ... better if its just not filled"): lines open
    // or shut, and still never the accent.
    {
      const sel = 'button[aria-label="Settings"][aria-pressed]'
      await rest()
      const a = await read(sel)
      await win.click(sel)
      await sleep(600)
      await rest()
      const b = await read(sel)
      ok(!!a && !!b && a.pressed !== b.pressed, `Settings: a click flips aria-pressed (${a?.pressed} -> ${b?.pressed})`)
      const solid = await win.evaluate(
        (sel) => !!document.querySelector(sel)?.querySelector('path[fill="currentColor"]'),
        sel
      )
      ok(!solid, 'Settings: the gear stays lines while Settings is open')
      ok(b?.color === a?.color && b?.color !== b?.accent, `Settings: the same grey, never the accent (${b?.color})`)
      await win.click(sel)
      await sleep(600)
    }
  } finally {
    await app.close()
  }
}

/**
 * A FOLDER'S SIZE, ONCE KNOWN, STAYS ON SCREEN (owner, 2026-10-13: "fix some
 * cache for the sizes so i dont see this calculating all the time"). A listing
 * refresh (a file lands in the folder) and a revisit (into a subfolder and
 * Back) show the size already learned while it refreshes, never "Calculating…".
 * Fails on main, where each new listing started every size over.
 */
export async function sizesKeptScenario(fixtures) {
  console.log('sizes kept')
  const dir = join(fixtures, 'keepsizes')
  rmSync(dir, { recursive: true, force: true })
  for (const sub of ['alpha', 'beta']) {
    mkdirSync(join(dir, sub), { recursive: true })
    writeFileSync(join(dir, sub, 'inside.bin'), Buffer.alloc(sub === 'alpha' ? 4096 : 9000))
  }
  writeFileSync(join(dir, 'z.txt'), 'sizes\n')
  const { app, win } = await launch(join(dir, 'z.txt'))
  const cells = () =>
    win.evaluate(() =>
      ['alpha', 'beta'].map(
        (n) =>
          document
            .querySelector(`[data-testid="browse-list"] .browse-row[data-browse-path$="${n}"] .browse-column-size`)
            ?.textContent.trim() ?? null
      )
    )
  const known = async () => (await cells()).every((c) => !!c && !c.startsWith('Calculating'))
  try {
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 10000 })
    if (!(await win.locator('[data-testid="browse-list"] [data-browse-path$="alpha"]').count()))
      await win.locator('[data-testid="browse-list"] [data-browse-path$="keepsizes"]').dblclick()
    ok(await until(known, 20000), `both folder sizes arrive (${JSON.stringify(await cells())})`)
    // Watch every frame from here on for a cell that falls back.
    await win.evaluate(() => {
      window.__sizeFellBack = []
      const look = () => {
        for (const c of document.querySelectorAll('[data-testid="browse-list"] .browse-row .browse-column-size'))
          if (c.textContent.startsWith('Calculating')) window.__sizeFellBack.push(c.closest('.browse-row')?.dataset.browsePath)
        window.__sizeWatch = requestAnimationFrame(look)
      }
      look()
    })
    for (let i = 0; i < 3; i++) {
      writeFileSync(join(dir, `new-${i}.txt`), `refresh ${i}\n`)
      await until(async () => (await win.locator(`[data-testid="browse-list"] [data-browse-path$="new-${i}.txt"]`).count()) === 1, 10000)
      await sleep(400)
    }
    await win.locator('[data-testid="browse-list"] [data-browse-path$="alpha"]').dblclick()
    await until(async () => (await win.locator('[data-testid="browse-list"] [data-browse-path$="inside.bin"]').count()) === 1, 10000)
    await win.keyboard.press('Alt+ArrowLeft')
    await until(async () => (await win.locator('[data-testid="browse-list"] [data-browse-path$="beta"]').count()) === 1, 10000)
    await sleep(1200)
    const fell = await win.evaluate(() => {
      cancelAnimationFrame(window.__sizeWatch)
      return [...new Set(window.__sizeFellBack.filter(Boolean))]
    })
    ok(fell.length === 0, `a known size never reads "Calculating…" again (${JSON.stringify(fell)})`)
    ok(await known(), `and both are still shown (${JSON.stringify(await cells())})`)
  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

// A TOOLTIP ONLY WHERE IT ADDS SOMETHING (owner, 2026-10-12: "remove tooltips
// that basically duplicate the text already said"). A name drawn whole says
// nothing on hover; a name the panel cut off gives its whole text back.
export async function quietTooltipsScenario(fixtures) {
  console.log('quiet tooltips')
  const dir = join(fixtures, 'quiettips')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const long = `${'a long name the panel cannot hold '.repeat(4).trim()}.txt`
  writeFileSync(join(dir, 'short.txt'), 'short\n')
  writeFileSync(join(dir, long), 'long\n')
  const { app, win } = await launch(join(dir, 'short.txt'))
  const tipOf = async (path) => {
    const label = win.locator(`[data-testid="browse-list"] [data-browse-path="${path.replace(/\\/g, '\\\\')}"] .browse-name-text > span`).first()
    await label.hover()
    await sleep(150)
    // The core's <Tooltips /> moves a hovered title to data-tip-title.
    const tip = await label.evaluate((el) => el.getAttribute('title') ?? el.getAttribute('data-tip-title'))
    return { tip, text: ((await label.textContent()) ?? '').trim() }
  }
  try {
    await toList(win, 45000)
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 45000 })
    await sleep(700)
    const short = await tipOf(join(dir, 'short.txt'))
    ok(short.tip === null, `a name drawn whole has no tooltip (${short.tip})`)
    const cut = await tipOf(join(dir, long))
    ok(cut.tip === long, `a name the column cut off gives its whole name (${cut.tip})`)
  } finally {
    await app.close()
  }
}

// A TOOLTIP SITS BY ITS ITEM (owner, 2026-10-13: "when i hover over settings
// ... they dont appear under it centered, they appear from bottom right of
// that item"). The core's <Tooltips /> draws every title itself: centred under
// the item, and Windows is left none to draw at the pointer.
export async function placedTipsScenario(fixtures) {
  console.log('placed tips')
  const dir = join(fixtures, 'placedtips')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'one.txt'), 'tips\n')
  const { app, win } = await launch(join(dir, 'one.txt'))
  try {
    const gear = win.locator('button[aria-label="Settings"]').first()
    await gear.waitFor({ timeout: 45000 })
    await sleep(500)
    const box = await gear.boundingBox()
    // Off to one side of the button, so a tip at the pointer would show it.
    await win.mouse.move(box.x + box.width - 2, box.y + box.height - 2)
    await until(async () => (await win.locator('[role="tooltip"][data-tip]').count()) === 1, 5000)
    await sleep(150)
    const read = await win.evaluate(() => {
      const b = document.querySelector('button[aria-label="Settings"]')
      const t = document.querySelector('[role="tooltip"][data-tip]')
      const br = b.getBoundingClientRect()
      const tr = t.getBoundingClientRect()
      return {
        text: t.innerText.trim(),
        title: b.getAttribute('title'),
        dx: Math.abs(tr.left + tr.width / 2 - (br.left + br.width / 2)),
        below: tr.top - br.bottom,
        inside: tr.left >= 0 && tr.right <= innerWidth
      }
    })
    ok(read.text === 'Settings', `hovering Settings draws its tip (${read.text})`)
    ok(read.title === null, `and Windows has no title left to draw (${read.title})`)
    ok(read.inside, 'the tip is inside the window')
    ok(read.dx <= 1 || !read.inside, `centred on the button (off by ${read.dx.toFixed(1)}px)`)
    ok(read.below >= 0 && read.below <= 16, `just under it (${read.below.toFixed(1)}px)`)
    await win.mouse.move(5, 400)
    await until(async () => (await win.locator('[role="tooltip"][data-tip]').count()) === 0, 3000)
    ok((await gear.getAttribute('title')) === 'Settings', 'the title is back once the pointer leaves')
  } finally {
    await app.close()
  }
}

/**
 * A PREVIEW BUTTON THAT SHOWS ITS STATE, A QUIET SEARCH, AN ICON ON EVERY TAB
 * (#308; owner, 2026-10-07, of the mockup: "A3 and C2"). The preview toggle
 * and the search button wear Back's grey and no fill in every state, the
 * preview's drawing carrying its state (a solid right column while open); each
 * tab shows what it holds (folder, code brackets, gear) in its own ink, solid
 * on the tab you are on and lines on the rest. Fails on main, where the
 * pressed preview button and a searching search button were the accent and
 * only an Explorer tab had an icon, a folder in the folder colour.
 */
export async function toolbarIconsScenario(fixtures) {
  console.log('toolbar icons')
  const dir = join(fixtures, 'tbicons')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  for (const n of ['one.txt', 'two.txt', 'three.md']) writeFileSync(join(dir, n), `icons ${n}\n`)
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'one.txt'))
  let before
  const current = () => win.evaluate(() => document.querySelector('.folder-browser nav.browse-path button[aria-current]')?.textContent ?? '')
  const preview = win.locator('.folder-browser [data-testid="browse-toolbar"] button[aria-label="Preview pane"]')
  const search = win.locator('[data-testid="browse-search-button"]')
  const popup = win.locator('[data-testid="browse-search-popup"]')
  // Nothing hovered or focused: the pointer to the list's empty foot, the
  // focus off the toolbar, so what is read is each button at rest.
  const rest = async () => {
    await win.mouse.move(5, 300)
    await win.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined))
    await sleep(250)
  }
  const buttons = () =>
    win.evaluate(() => {
      const tb = document.querySelector('.folder-browser [data-testid="browse-toolbar"]')
      const read = (b) => {
        if (!b) return null
        const s = getComputedStyle(b)
        const svg = b.querySelector('svg')
        return { color: s.color, bg: s.backgroundColor, svg: svg ? getComputedStyle(svg).color : null }
      }
      const probe = document.createElement('span')
      probe.style.color = 'var(--p-accent-hi)'
      document.body.append(probe)
      const accent = getComputedStyle(probe).color
      probe.remove()
      const pv = tb.querySelector('button[aria-label="Preview pane"]')
      const glyph = pv?.querySelector('[data-preview-glyph]')
      return {
        accent,
        back: read(tb.querySelector('button[aria-label="Back"]')),
        preview: read(pv),
        pressed: pv?.getAttribute('aria-pressed') ?? null,
        glyph: glyph?.getAttribute('data-preview-glyph') ?? null,
        column: pv?.querySelectorAll('[data-preview-column]').length ?? -1,
        search: read(tb.querySelector('[data-testid="browse-search-button"]')),
        searching: tb.querySelector('[data-testid="browse-search-button"]')?.hasAttribute('data-active') ?? false
      }
    })
  const sameAsBack = (l, b, what) => {
    ok(l[b].color === l.back.color && l[b].bg === l.back.bg, `${what}: it wears Back's grey and ground (${l[b].color} / ${l[b].bg}; Back ${l.back.color} / ${l.back.bg})`)
    ok(l[b].color !== l.accent && l[b].svg !== l.accent, `${what}: never the accent (${l[b].color}, accent ${l.accent})`)
  }
  const tabsLook = () =>
    win.evaluate(() =>
      [...document.querySelectorAll('[role="tablist"] [data-tab-role]')].map((el) => {
        const icon = el.querySelector('[data-tab-icon]')
        const label = el.querySelector('[role="tab"]')
        const close = el.querySelector('[data-tab-close]')
        const box = (n) => (n ? n.getBoundingClientRect() : null)
        const ib = box(icon)
        const lb = box(label)
        const cb = box(close)
        return {
          role: el.getAttribute('data-tab-role'),
          pinned: el.hasAttribute('data-pinned'),
          active: label?.getAttribute('aria-selected') === 'true',
          label: label?.textContent ?? '',
          ink: getComputedStyle(el).color,
          icons: el.querySelectorAll('[data-tab-icon]').length,
          kind: icon?.getAttribute('data-tab-icon') ?? null,
          fill: icon?.getAttribute('data-tab-icon-fill') ?? null,
          iconInk: icon ? getComputedStyle(icon).color : null,
          // Any colour drawn into the icon other than its ink (currentColor)
          // or the mask's black and white is a colour of its own.
          ownColour: icon
            ? [...icon.querySelectorAll('path, rect')].some((p) => {
                if (p.closest('mask')) return false
                const f = p.getAttribute('fill')
                const s = p.getAttribute('stroke')
                return [f, s].some((v) => v && !['none', 'currentColor'].includes(v))
              })
            : false,
          pin: el.querySelectorAll('[data-pin="on"]').length,
          oldFolder: el.querySelectorAll('svg[fill="var(--p-tree-folder)"]').length,
          // Laid out left to right without overlap: icon, label, close.
          order: ib && lb ? ib.right <= lb.left + 0.5 && (!cb || lb.right <= cb.left + 0.5) : false,
          inside: ib ? ib.left >= el.getBoundingClientRect().left && ib.width > 10 && ib.width <= 16 : false
        }
      })
    )
  const wantKind = { explorer: 'explorer', project: 'project', settings: 'settings' }
  const checkTabs = (tabs, where) => {
    ok(tabs.length >= 3, `${where}: an Explorer, a project and a Settings tab (${tabs.map((t) => t.role).join(', ')})`)
    for (const t of tabs) {
      const name = `${where}: ${t.role}${t.pinned ? ' (pinned)' : ''} "${t.label}"`
      ok(t.icons === 1 && t.kind === wantKind[t.role], `${name} wears one ${wantKind[t.role]} icon (${t.icons}, ${t.kind})`)
      ok(t.fill === (t.active ? 'solid' : 'outline'), `${name} is ${t.active ? 'solid, the tab you are on' : 'lines, a tab at rest'} (${t.fill})`)
      ok(t.iconInk === t.ink && !t.ownColour, `${name}: the icon is the tab's own ink (${t.iconInk} on ${t.ink})`)
      ok(t.oldFolder === 0, `${name}: the folder-coloured glyph is gone`)
      ok(t.order && t.inside, `${name}: icon, name and close sit in a row without overlap`)
      // No tab wears a pin (owner, 2026-10-28: "remove the pin"), the home tab included.
      ok(t.pin === 0, `${name} wears no pin (${t.pin})`)
    }
    const active = tabs.filter((t) => t.active)
    const restTab = tabs.find((t) => !t.active)
    ok(active.length === 1 && !!restTab && active[0].ink !== restTab.ink, `${where}: the tab you are on is brighter than the rest (${active[0]?.ink} / ${restTab?.ink})`)
  }
  const shootTabs = (name) => win.locator('[role="tablist"]').first().screenshot({ path: join(SHOTS, `toolbar-icons-tabs-${name}.png`) })
  const shootBar = (name) =>
    win.locator('.folder-browser [data-testid="browse-toolbar"]').first().screenshot({ path: join(SHOTS, `toolbar-icons-${name}.png`) })
  const pickTabWidth = async (name) => {
    const seg = (await gotoPref(win, 'tab-width')).getByRole('button', { name, exact: true })
    await seg.scrollIntoViewIfNeeded()
    await seg.click()
    await sleep(300)
  }
  try {
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 10000 })
    if ((await current()) !== 'tbicons') await win.locator('[data-testid="browse-list"] [data-browse-path$="\\tbicons" i]').dblclick()
    ok(await until(async () => (await current()) === 'tbicons', 10000), 'the Explorer shows the folder')

    for (const style of ['new-void', 'paper']) {
      const was = await switchStyle(win, style)
      if (before === undefined) before = was
      await sleep(500)
      // BOTH STATES of the preview, each at rest.
      if ((await preview.getAttribute('aria-pressed')) !== 'true') await preview.click()
      await rest()
      const open = await buttons()
      ok(open.pressed === 'true' && open.glyph === 'open' && open.column === 1, `${style}: open, the pane's column is drawn solid (${open.pressed}, ${open.glyph}, ${open.column})`)
      sameAsBack(open, 'preview', `${style}: the preview button, pane open`)
      sameAsBack(open, 'search', `${style}: the search button at rest`)
      await shootBar(`${style}-open`)
      await preview.click()
      await rest()
      const hidden = await buttons()
      ok(hidden.pressed === 'false' && hidden.glyph === 'hidden' && hidden.column === 0, `${style}: hidden, the column is empty (${hidden.pressed}, ${hidden.glyph}, ${hidden.column})`)
      sameAsBack(hidden, 'preview', `${style}: the preview button, pane hidden`)
      await shootBar(`${style}-hidden`)
      await preview.click()
      await rest()

      // A hover is the row's grey fill, the same as Back's.
      await win.locator('.folder-browser [data-testid="browse-toolbar"] button[aria-label="Back"]').hover()
      await sleep(200)
      const backHover = (await buttons()).back
      await preview.hover()
      await sleep(200)
      const pvHover = (await buttons()).preview
      ok(pvHover.bg === backHover.bg && pvHover.bg !== open.back.bg, `${style}: a hover fills it as it fills Back (${pvHover.bg} / ${backHover.bg})`)

      // SEARCH: the popup open, then a search shown in the list; never lit.
      await search.click()
      await popup.waitFor({ timeout: 5000 })
      await win.mouse.move(5, 300)
      await sleep(200)
      const asking = await buttons()
      ok(asking.search.color === asking.back.color && asking.search.color !== asking.accent, `${style}: the search button stays grey while its popup is up (${asking.search.color})`)
      await popup.locator('input[role="combobox"]').fill('one')
      await popup.locator('input[role="combobox"]').press('Control+Enter')
      ok(await until(async () => (await popup.count()) === 0 && (await buttons()).searching, 15000), `${style}: a search is shown in the list`)
      await rest()
      const searching = await buttons()
      sameAsBack(searching, 'search', `${style}: the search button while the list shows a search`)
      await shootBar(`${style}-searching`)
      await win.locator('[data-testid="browse-search-clear"]').click()
      await until(async () => !(await buttons()).searching, 8000)
    }

    // THE TABS, on Void and on Paper, with the Explorer in front and then
    // with Settings in front, in both widths.
    await switchStyle(win, 'new-void')
    await settingsPage(win, 'appearance')
    await win.waitForSelector('[data-tab-role="settings"]', { timeout: 10000 })
    for (const width of ['Dynamic', 'Fixed']) {
      await pickTabWidth(width)
      for (const style of ['new-void', 'paper']) {
        await switchStyle(win, style)
        await sleep(500)
        await win.locator('[data-tab-role="settings"] [role="tab"]').click()
        await win.mouse.move(5, 300)
        await sleep(300)
        checkTabs(await tabsLook(), `${style}, ${width}, Settings in front`)
        await shootTabs(`${style}-${width.toLowerCase()}-settings`)
        await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
        await win.mouse.move(5, 300)
        await sleep(300)
        checkTabs(await tabsLook(), `${style}, ${width}, Explorer in front`)
        await shootTabs(`${style}-${width.toLowerCase()}-explorer`)
        const project = win.locator('[data-tab-role="project"] [role="tab"]').first()
        if (await project.count()) {
          await project.click()
          await win.mouse.move(5, 300)
          await sleep(300)
          checkTabs(await tabsLook(), `${style}, ${width}, a project in front`)
          await shootTabs(`${style}-${width.toLowerCase()}-project`)
        }
      }
      await switchStyle(win, 'new-void')
    }
    await pickTabWidth('Dynamic')
  } finally {
    if (before !== undefined) await switchStyle(win, before).catch(() => {})
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * THE ADDRESS IS A DOLPHIN FIELD, AND A FIELD ON BLACK IS A DARK GREY (#267;
 * owner, 2026-10-04, of the Explorer toolbar on Void: "make the url box more
 * visible and for the black theme make the grey colours used in search and in
 * the url bar darker grey", then, showing KDE Dolphin: "the url bar in the
 * image looks really clean too so copy that style"). One rounded, bordered
 * field across the toolbar's middle: a chevron LEADS every name, the folder
 * you are in is bold, a click on a name goes there and a click on the empty
 * part edits the path. On a near-black ground (MEASURED, not read off the
 * style's name) the fill is --p-field's dark step; anywhere else it is
 * --p-control. The toolbar is back, forward, up, refresh, the field, the
 * preview toggle and the search button, in that order. Screenshots of the
 * toolbar on Void and on Paper go to .e2e/shots.
 */
export async function addressFieldScenario(fixtures) {
  console.log('address field')
  const dir = join(fixtures, 'addrfield')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  for (const n of ['a1.txt', 'a2.txt']) writeFileSync(join(dir, n), `field ${n}\n`)
  // Deep enough that the path cannot fit the field.
  const deep = join(dir, 'a-rather-long-folder-name-one', 'another-quite-long-folder-two', 'and-a-third-long-folder-three', 'four-is-also-long', 'five')
  mkdirSync(deep, { recursive: true })
  writeFileSync(join(deep, 'end.txt'), 'deep\n')
  const { app, win } = await launch(join(dir, 'a1.txt'))
  let before
  const rgb = (c) => (c.match(/[\d.]+/g) ?? []).map(Number)
  const lum = ([r, g, b]) => {
    const lin = (v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
  }
  const contrast = (a, b) => {
    const [x, y] = [lum(a), lum(b)]
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
  }
  const look = () =>
    win.evaluate(() => {
      const tb = document.querySelector('.folder-browser [data-testid="browse-toolbar"]')
      const nav = tb?.querySelector('nav.browse-path')
      const s = nav ? getComputedStyle(nav) : null
      const r = nav?.getBoundingClientRect()
      const crumbs = [...(nav?.querySelectorAll('.browse-crumb') ?? [])]
      const current = nav?.querySelector('button[aria-current]')
      const other = nav?.querySelector('.browse-crumb button:not([aria-current])')
      return {
        path: s && r ? { h: r.height, w: r.width, radius: s.borderTopLeftRadius, fill: s.backgroundColor, edge: s.borderTopColor, edgeW: s.borderTopWidth } : null,
        ground: tb ? getComputedStyle(tb).backgroundColor : null,
        // Each name is led by its chevron: the first child of every crumb.
        leading: crumbs.length > 0 && crumbs.every((c) => c.firstElementChild?.tagName.toLowerCase() === 'svg'),
        crumbs: crumbs.length,
        currentWeight: current ? getComputedStyle(current).fontWeight : null,
        current: current?.textContent ?? null,
        crumb: other ? getComputedStyle(other).color : null,
        // The toolbar's own order, left to right.
        order: [...(tb?.children ?? [])].flatMap((el) =>
          el.classList.contains('browse-history')
            ? [...el.children].map((b) => b.getAttribute('aria-label'))
            : el.matches('nav.browse-path')
              ? ['address']
              : [el.getAttribute('aria-label') ?? el.className]
        ),
        inputs: tb?.querySelectorAll('input').length ?? -1
      }
    })
  const intoFolder = async () => {
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 10000 })
    // By NAME, not by counting two .txt rows: the reload scenario leaves
    // reload.txt beside notes.txt, so the fixtures folder has two as well and
    // the old test stayed there (seen in a full gate run, review of #271).
    const inside = async () =>
      (await win.locator('[data-testid="browse-list"] [data-browse-path$="addrfield\\\\a1.txt"]').count()) === 1
    if (!(await inside())) await win.locator('[data-testid="browse-list"] [data-browse-path$="addrfield"]').dblclick()
    return until(inside, 10000)
  }
  const shoot = (name) =>
    win.locator('.folder-browser [data-testid="browse-toolbar"]').first().screenshot({ path: join(SHOTS, `address-field-${name}.png`) })
  try {
    ok(await intoFolder(), 'the Explorer shows the folder')
    before = await switchStyle(win, 'new-void')
    await sleep(500)
    const v = await look()
    console.log('  void', JSON.stringify(v))
    await shoot('void')
    await switchStyle(win, 'paper')
    await sleep(500)
    const p = await look()
    console.log('  paper', JSON.stringify(p))
    await shoot('paper')
    ok(
      JSON.stringify(v.order) === JSON.stringify(['Back', 'Forward', 'Up', 'Refresh folder', 'address', 'Preview pane', 'Search this folder and subfolders']),
      `the toolbar runs back, forward, up, refresh, the field, preview, search (${v.order.join(', ')})`
    )
    ok(v.inputs === 0, 'the toolbar holds no search field any more')
    for (const [name, l] of [['Void', v], ['Paper', p]]) {
      // One CSS pixel, which Chromium reports in device pixels at 112.5%.
      ok(l.path && l.path.h === 36 && parseFloat(l.path.edgeW) > 0.5 && parseFloat(l.path.edgeW) <= 1, `${name}: the address is a 36px field with a 1px edge (${l.path?.h}, ${l.path?.edgeW})`)
      ok(parseFloat(l.path.radius) > 0, `${name}: its corners are rounded (${l.path.radius})`)
      ok(l.leading, `${name}: a chevron leads every name (${l.crumbs} names)`)
      ok(Number(l.currentWeight) >= 600 && l.current === 'addrfield', `${name}: the folder you are in is bold (${l.current}, ${l.currentWeight})`)
      const cr = contrast(rgb(l.crumb), rgb(l.path.fill))
      ok(cr >= 4.5, `${name}: a name reads on the field (${cr.toFixed(2)}:1)`)
    }
    // On Void the fill is only a shade off the row it sits on, and a quiet
    // edge carries the box (owner, 2026-10-04: "the white border stands out
    // too much on the black theme"). Since #306 the row is the sidebar
    // colour, and both step off THAT: a fill stepped off the page sat at
    // 1.01:1 on the row (MEASURED), a field with no shape but its edge.
    const vFill = contrast(rgb(v.path.fill), rgb(v.ground))
    ok(vFill > 1.02 && vFill < 1.1, `Void: the field is a shade off the row, not a slab (${v.path.fill} on ${v.ground}, ${vFill.toFixed(3)}:1)`)
    const edge = contrast(rgb(v.path.edge), rgb(v.ground))
    ok(edge >= 1.5 && edge < 1.9, `Void: the field's edge is a quiet line, not a white frame (${edge.toFixed(2)}:1)`)
    const pFill = contrast(rgb(p.path.fill), rgb(p.ground))
    ok(pFill > 1.1 && lum(rgb(p.path.fill)) < lum(rgb(p.ground)), `Paper: the field wears the control step off the row (${p.path.fill} on ${p.ground}, ${pFill.toFixed(3)}:1)`)
    ok(v.path.fill !== p.path.fill, 'Void and Paper fill the field differently')
    // A hover strengthens the edge and leaves the fill alone.
    const pathBox = win.locator('.folder-browser [data-testid="browse-toolbar"] nav.browse-path')
    await pathBox.hover({ position: { x: Math.round(p.path.w) - 12, y: 18 } })
    await sleep(150)
    const hovered = await look()
    ok(hovered.path.fill === p.path.fill && hovered.path.edge !== p.path.edge, `Paper: a hover strengthens the edge only (${hovered.path.edge}, ${hovered.path.fill})`)
    // A name goes there; the field's empty part edits the path.
    await win.locator('.folder-browser nav.browse-path .browse-crumb button').nth(v.crumbs - 2).click()
    ok(await until(async () => (await look()).current !== 'addrfield', 8000), 'a click on a name goes to that folder')
    await win.keyboard.press('Alt+ArrowLeft')
    ok(await until(async () => (await look()).current === 'addrfield', 8000), 'and Back returns')
    await pathBox.click({ position: { x: Math.round(p.path.w) - 12, y: 18 } })
    const editing = win.locator('.folder-browser input[aria-label="Folder path"]')
    ok(await until(async () => (await editing.count()) === 1, 5000), 'a click on the empty part edits the path')
    await editing.fill(deep)
    await editing.press('Enter')
    ok(await until(async () => (await look()).current === 'five', 8000), 'and a typed path is gone to')
    const clip = await win.evaluate(() => {
      const row = document.querySelector('.folder-browser .browse-crumbs')
      const field = document.querySelector('.folder-browser nav.browse-path').getBoundingClientRect()
      const last = row.querySelector('button[aria-current]').getBoundingClientRect()
      return { clipped: row.hasAttribute('data-clipped'), over: row.scrollWidth > row.clientWidth, inside: last.right <= field.right + 0.5 && last.left >= field.left }
    })
    ok(clip.over && clip.clipped && clip.inside, `a long path keeps its end in view and fades its start (${JSON.stringify(clip)})`)
    await shoot('long-path')
  } finally {
    if (before !== undefined) await switchStyle(win, before).catch(() => {})
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * SEARCH IS A POPUP (#267; owner, 2026-10-04, showing PowerToys Run: "the
 * search field should be a search icon only that displays a search pop up on
 * click like this but centered on screen and blurred background behind ... the
 * most likely ones, and at the bottom there's a show more which essentially
 * does a normal search like before"). The button and Ctrl+F open it centred
 * over a blurred window; typing lists the likely names first, the arrows and
 * Enter open one, Escape puts it away and gives the focus back, and Show more
 * (or Ctrl+Enter) runs the list's full search. Ctrl+F in an editor or a shell
 * is still theirs, and the popup leaves when what is in front changes. Ctrl+F
 * opens it with a folder or nothing selected or a file with no find; a
 * selected PDF, document or text file opens its own find instead (owner,
 * 2026-11-04: "the normal search should only appear if youre not on a
 * searchable file or youre on a folder or you have nothing selected"; e2e
 * ctrlFPreview).
 */
// A SEARCH ENDS WHEN YOU GO SOMEWHERE, AND BACK RETURNS TO IT (#281; owner,
// 2026-10-04: "if you click into a folder from a search you're not in search
// anymore, and if you click back then you're back to the search results. if
// you click something in the sidebar you're not in search anymore, but if you
// click back arrow you go to the search list again"). It used to stay on: the
// query lived on the folder's history entry, so the sidebar place of the
// folder searched (the C drive, in the owner's case) came back filtered.
export async function searchNavScenario(fixtures) {
  console.log('search nav')
  const dir = join(fixtures, 'searchnav')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, 'alpha'), { recursive: true })
  mkdirSync(join(dir, 'beta'), { recursive: true })
  writeFileSync(join(dir, 'alpha-root.txt'), 'a\n')
  writeFileSync(join(dir, 'other.txt'), 'o\n')
  writeFileSync(join(dir, 'alpha', 'inside.txt'), 'i\n')
  writeFileSync(join(dir, 'beta', 'alpha-deep.txt'), 'd\n')
  // The walk, not the index: see searchPopupScenario.
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'other.txt'))
  const popup = win.locator('[data-testid="browse-search-popup"]')
  const field = popup.locator('input[role="combobox"]')
  const list = win.locator('[data-testid="browse-list"]')
  const status = win.locator('[data-testid="browse-search-status"]')
  const button = win.locator('[data-testid="browse-search-button"]')
  const back = win.locator('.folder-browser [data-testid="browse-toolbar"] button[aria-label="Back"]')
  const forward = win.locator('.folder-browser [data-testid="browse-toolbar"] button[aria-label="Forward"]')
  const current = () => win.evaluate(() => document.querySelector('.folder-browser nav.browse-path button[aria-current]')?.textContent ?? '')
  const rows = () => list.locator('[data-browse-path]').evaluateAll((els) => els.map((el) => el.getAttribute('data-browse-path').split('\\').pop()).sort())
  // A CSS backslash is itself escaped: `\a` and `\b` would be hex escapes.
  const row = (name) => list.locator(`[data-browse-path$="\\\\${name}" i]`).first()
  // In the folder named, unfiltered: no search status, the button unlit, and
  // the rows exactly the folder's own.
  const plain = async (name, want) =>
    until(async () => (await current()) === name && (await status.count()) === 0 && (await button.getAttribute('data-active')) === null && JSON.stringify(await rows()) === JSON.stringify(want), 10000)
  const searching = async () =>
    until(async () => (await current()) === 'searchnav' && (await status.count()) === 1 && (await button.getAttribute('data-active')) !== null && JSON.stringify(await rows()) === JSON.stringify(['alpha', 'alpha-deep.txt', 'alpha-root.txt']), 15000)
  const own = ['alpha', 'alpha-root.txt', 'beta', 'other.txt']
  try {
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 10000 })
    if ((await current()) !== 'searchnav') await row('searchnav').dblclick()
    ok(await plain('searchnav', own), 'the Explorer shows the folder')

    // The folder the search runs in, pinned in the sidebar: the owner's C drive.
    await win.locator('.folder-browser [data-testid="browse-toolbar"] button[aria-label="Up"]').click()
    await until(async () => (await current()) !== 'searchnav', 8000)
    await row('searchnav').click({ button: 'right' })
    await win.getByRole('menuitem', { name: 'Pin to Quick access', exact: true }).click()
    const pin = win.locator('.browse-places .quick-access-pin[data-quick-access-path$="\\\\searchnav" i]')
    ok(await until(async () => (await pin.count()) === 1, 5000), 'the folder is pinned in the sidebar')
    await row('searchnav').dblclick()
    ok(await plain('searchnav', own), 'and is shown again')

    // The list's full search.
    await button.click()
    await field.fill('alpha')
    await field.press('Control+Enter')
    ok(await searching(), `a search shows its results (${JSON.stringify(await rows())})`)

    // 1. A FOLDER OPENED FROM THE RESULTS is shown unfiltered.
    await row('alpha').dblclick()
    ok(await plain('alpha', ['inside.txt']), `a folder opened from the results is not searched (${JSON.stringify(await rows())})`)
    await button.click()
    await popup.waitFor({ timeout: 5000 })
    ok((await field.inputValue()) === '', `and the search box is empty there (${await field.inputValue()})`)
    await field.press('Escape')
    await until(async () => (await popup.count()) === 0, 5000)
    // 3. BACK is the search again.
    await back.click()
    ok(await searching(), 'Back returns to the search results')

    // 2. THE SIDEBAR leaves search, even for the folder the search ran in.
    await pin.click()
    ok(await plain('searchnav', own), `a sidebar place shows the folder unfiltered (${JSON.stringify(await rows())})`)
    await back.click()
    ok(await searching(), 'Back returns to the search results again')
    await forward.click()
    ok(await plain('searchnav', own), 'and Forward to the folder')

    // The search is a place: Back from the results is the folder as it was
    // before the search, and Clear search goes there too.
    await back.click()
    ok(await searching(), 'Back to the results')
    await back.click()
    ok(await plain('searchnav', own), 'Back from the results is the folder before the search')
    await forward.click()
    ok(await searching(), 'Forward is the search')
    await win.locator('[data-testid="browse-search-clear"]').click()
    ok(await plain('searchnav', own), 'Clear search shows the folder')
    await win.screenshot({ path: join(SHOTS, 'search-nav.png') })

    await pin.click({ button: 'right' })
    await win.getByRole('menuitem', { name: 'Unpin from Quick access', exact: true }).click()
  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

export async function searchPopupScenario(fixtures) {
  console.log('search popup')
  const dir = join(fixtures, 'searchpop')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, 'sub', 'deep'), { recursive: true })
  mkdirSync(join(dir, 'reports'), { recursive: true })
  writeFileSync(join(dir, 'report-final.txt'), 'final\n')
  writeFileSync(join(dir, 'quarterly report.md'), '# q\n')
  writeFileSync(join(dir, 'notes.txt'), 'notes\n')
  writeFileSync(join(dir, 'sub', 'report.txt'), 'report\n')
  writeFileSync(join(dir, 'sub', 'deep', 'old-report-draft.txt'), 'draft\n')
  writeFileSync(join(dir, 'reports', 'q1.txt'), 'q1\n')
  // THE WALK, NOT THE INDEX. Under --e2e the index is a private engine built
  // on demand, and MEASURED here its first build had not listed these files
  // (only the folder 'reports') after 60 s, for the list's full search as much
  // as the popup's; a later run found them in 270 ms. A root it may not index
  // sends main's search to its bounded walk, which is the same search the
  // popup and the list share, and answers the same way every run.
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'notes.txt'))
  const popup = win.locator('[data-testid="browse-search-popup"]')
  const field = popup.locator('input[role="combobox"]')
  const options = popup.locator('[role="option"]:not([data-show-more])')
  const names = () => popup.locator('[role="option"]:not([data-show-more]) .browse-search-popup-name').allTextContents()
  const current = () => win.evaluate(() => document.querySelector('.folder-browser nav.browse-path button[aria-current]')?.textContent ?? '')
  const open = () => win.locator('[data-testid="browse-search-button"]').click()
  const intoFolder = async () => {
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 10000 })
    if ((await current()) !== 'searchpop') await win.locator('[data-testid="browse-list"] [data-browse-path$="\\searchpop" i]').dblclick()
    return until(async () => (await current()) === 'searchpop', 10000)
  }
  try {
    ok(await intoFolder(), 'the Explorer shows the folder')

    // THE BUTTON: centred, over a blurred window, no shadow, the field focused.
    await open()
    ok(await until(async () => (await popup.count()) === 1, 5000), 'the search button opens the popup')
    const shape = await win.evaluate(() => {
      const box = document.querySelector('[data-testid="browse-search-popup"]')
      const r = box.getBoundingClientRect()
      const scrim = getComputedStyle(box.parentElement)
      return {
        centre: r.left + r.width / 2 - window.innerWidth / 2,
        blur: scrim.backdropFilter,
        shadow: getComputedStyle(box).boxShadow,
        role: box.getAttribute('role'),
        modal: box.getAttribute('aria-modal'),
        focused: document.activeElement?.getAttribute('aria-label')
      }
    })
    ok(Math.abs(shape.centre) <= 1, `it is centred in the window (${shape.centre.toFixed(1)}px off)`)
    ok(/blur\(/.test(shape.blur), `the window behind is blurred (${shape.blur})`)
    ok(shape.shadow === 'none', `no shadow on it (${shape.shadow})`)
    ok(shape.role === 'dialog' && shape.modal === 'true', 'it is a modal dialog')
    ok(shape.focused === 'Search this folder and subfolders', 'and its labelled field has the focus')

    // TYPING lists the likely names, the closest first, each with its folder.
    await field.fill('report')
    ok(await until(async () => (await options.count()) >= 4, 15000), `typing lists the likely matches (${await options.count()})`)
    const listed = await names()
    console.log('  listed', JSON.stringify(listed))
    ok(listed[0] === 'report.txt', `the whole name comes first (${listed[0]})`)
    ok(listed.indexOf('notes.txt') === -1, 'a name that does not match is not listed')
    ok(listed.indexOf('quarterly report.md') > listed.indexOf('report-final.txt'), 'a name that starts with it comes before one with it inside')
    const where = await popup.locator('[role="option"]').first().locator('.browse-search-popup-where').textContent()
    ok(where === 'sub', `each row says its folder (${where})`)
    ok((await popup.locator('[role="listbox"]').count()) === 1 && (await popup.locator('[data-show-more]').count()) === 1, 'a listbox, with Show more at its foot')
    const announced = await popup.locator('[role="status"]').textContent()
    ok(/match/.test(announced ?? ''), `the count is announced (${announced})`)
    await win.screenshot({ path: join(SHOTS, 'search-popup.png') })

    // A PRESS ANYWHERE IN IT keeps the field's focus (review of #268,
    // measured: a press on the magnifier sent the focus to the page, where
    // Escape did nothing and Ctrl+T opened a tab under the popup).
    await popup.locator('.browse-search-popup-field > svg').click()
    await popup.click({ position: { x: 4, y: 4 } })
    ok(await win.evaluate(() => document.activeElement?.getAttribute('role') === 'combobox'), 'a press on the magnifier or the edge keeps the field focused')

    // A MARK BELONGS TO THE WORDS it was made under: one more letter and the
    // old rows, still on screen until the new answer, are marked no more, so
    // Enter cannot open a row picked for the text before.
    await field.press('ArrowDown')
    ok((await popup.locator('[aria-selected="true"]').count()) === 1, 'Down marks a row')
    await field.press('s')
    ok((await popup.locator('[aria-selected="true"]').count()) === 0 && (await field.getAttribute('aria-activedescendant')) === null, 'a letter typed takes the mark away at once')
    await field.press('Backspace')
    ok((await popup.locator('[aria-selected="true"]').count()) === 0, 'and taking the letter back does not bring the old mark back')
    ok(await until(async () => (await popup.locator('.browse-search-popup-spin').count()) === 0 && (await names())[0] === 'report.txt', 15000), 'and the list comes back for the old words')

    // THE ARROWS AND ENTER open the marked file, as a plain open does.
    ok((await popup.locator('[aria-selected="true"]').count()) === 0, 'nothing is marked before the arrows')
    await field.press('ArrowDown')
    ok((await options.first().getAttribute('aria-selected')) === 'true', 'Down marks the first row')
    ok((await field.getAttribute('aria-activedescendant')) === (await options.first().getAttribute('id')), 'and the field points at it')
    await field.press('Enter')
    ok(await until(async () => (await popup.count()) === 0, 5000), 'Enter closes the popup')
    ok(await until(() => win.evaluate(() => /report/.test(document.querySelector('.cm-editor')?.textContent ?? '')), 10000), 'and opens the file')
    // A file opens in its own folder, as a double click there would.
    await win.locator('[data-testid="browse-toolbar"] button[aria-label="Back"]').first().click()
    ok(await until(async () => (await current()) === 'sub', 10000), 'Back shows the file in its own folder')
    await win.locator('.folder-browser [data-testid="browse-toolbar"] button[aria-label="Back"]').click()
    ok(await until(async () => (await current()) === 'searchpop', 10000), 'and Back again returns to where the search began')

    // CTRL+F from the Explorer (no file with a find selected); ESCAPE gives the focus back.
    await win.locator('[data-testid="browse-list"]').focus()
    await win.keyboard.press('Control+f')
    ok(await until(async () => (await popup.count()) === 1, 5000), 'Ctrl+F in the Explorer opens it')
    // Pressed on its own magnifier first: the keys are still the popup's.
    const tabsBefore = await win.locator('[role="tablist"] [role="tab"]').count()
    await popup.locator('.browse-search-popup-field > svg').click()
    await win.keyboard.press('Control+t')
    await sleep(300)
    ok((await win.locator('[role="tablist"] [role="tab"]').count()) === tabsBefore && (await popup.count()) === 1, 'Ctrl+T over it opens no tab underneath')
    await win.keyboard.press('Escape')
    ok(await until(async () => (await popup.count()) === 0, 5000), 'Escape closes it')
    ok(await win.evaluate(() => !!document.activeElement?.closest('[data-testid="browse-list"]')), 'and the focus is back in the list')
    // A click outside closes it too.
    await open()
    await popup.waitFor({ timeout: 5000 })
    // On the status line, where a click lands on nothing that acts.
    const size = await win.evaluate(() => [window.innerWidth, window.innerHeight])
    await win.mouse.click(Math.round(size[0] / 2), size[1] - 8)
    ok(await until(async () => (await popup.count()) === 0, 5000), 'a click outside closes it')

    // A FOLDER is gone into.
    await open()
    await field.fill('reports')
    ok(await until(async () => (await names()).includes('reports'), 15000), 'a folder is listed')
    const at = (await names()).indexOf('reports')
    for (let i = 0; i <= at; i++) await field.press('ArrowDown')
    await field.press('Enter')
    ok(await until(async () => (await current()) === 'reports', 8000), 'Enter on a folder goes into it')
    await win.keyboard.press('Alt+ArrowLeft')
    ok(await until(async () => (await current()) === 'searchpop', 8000), 'Back returns')

    // SHOW MORE runs the full search in the list, Ctrl+Enter the same.
    await open()
    await field.fill('report')
    await until(async () => (await options.count()) >= 4, 15000)
    await popup.locator('[data-show-more]').click()
    ok(await until(async () => (await popup.count()) === 0, 5000), 'Show more closes the popup')
    const searched = () => win.locator('[data-testid="browse-list"] [data-browse-path]').count()
    ok(await until(async () => (await searched()) >= 5 && (await win.locator('[data-testid="browse-search-status"]').count()) === 1, 15000), `and the list shows every match (${await searched()})`)
    ok((await win.locator('[data-testid="browse-search-button"]').getAttribute('data-active')) !== null, 'the search button is marked while it does (marked, never lit: #308)')
    await win.locator('[data-testid="browse-search-clear"]').click()
    ok(await until(async () => (await win.locator('[data-testid="browse-search-status"]').count()) === 0, 8000), 'Clear search goes back to the folder')
    await open()
    await field.fill('draft')
    await field.press('Control+Enter')
    ok(await until(async () => (await popup.count()) === 0 && (await win.locator('[data-testid="browse-list"] [data-browse-path$="old-report-draft.txt"]').count()) === 1, 15000), 'Ctrl+Enter runs the full search too')
    await win.locator('[data-testid="browse-search-clear"]').click()

    // ONE LAYER: it does not open over a question, and leaves with its tab.
    await win.locator('[data-testid="browse-list"] [data-browse-path$="notes.txt"] .browse-name-text').click()
    await win.keyboard.press('Delete')
    await win.getByRole('dialog', { name: 'Delete notes.txt?', exact: true }).waitFor({ timeout: 5000 })
    await win.locator('[data-testid="browse-search-button"]').evaluate((b) => b.click())
    await sleep(300)
    ok((await popup.count()) === 0, 'it does not open over a question')
    await win.getByRole('button', { name: 'Cancel', exact: true }).click()
    await open()
    await popup.waitFor({ timeout: 5000 })
    await win.evaluate(() => document.querySelector('[role="tablist"] [data-tab-role]:not([data-pinned]) [role="tab"]')?.click())
    ok(await until(async () => (await popup.count()) === 0, 5000), 'a tab switch puts it away')
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await sleep(400)
    ok((await popup.count()) === 0, 'and it does not come back with the tab')

    // CTRL+F IN AN EDITOR IS THE EDITOR'S.
    await win.locator('[data-testid="browse-list"] [data-browse-path$="notes.txt"]').dblclick()
    await win.waitForSelector('.cm-content', { timeout: 10000 })
    await win.locator('.cm-content:visible').first().click()
    await win.keyboard.press('Control+f')
    ok(await until(async () => (await win.locator('.cm-search').count()) > 0, 5000), 'Ctrl+F in the editor opens its own find')
    ok((await popup.count()) === 0, 'and not the popup')
    await win.keyboard.press('Escape')

  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

/* ----- never a loading screen (#271) ----- */

/**
 * NEVER A LOADING SCREEN (#271; owner, 2026-10-04: "whenever the app loads, it
 * has to load the files in the file explorer. Like there's a loading screen
 * ... I don't ever want to see that ... not even if you launch it from a
 * restart of the PC, or it's your first time after installing the program").
 * Design: docs/superpowers/specs/2026-10-04-explorer-never-loading-design.md.
 *
 * Every launch here installs TWO probes. `earlyProbe.js` is a frame preload
 * (main registers it under `PRISM_E2E_EARLY_PROBE`), so it watches from before
 * the page's first script and records any loading text ("Loading folder",
 * "Loading…", "Opening Prism") or a word in the boot shell's status line
 * (review of #271: the page probe alone went in after `domcontentloaded`, and
 * missed whatever came and went before). The page probe, put in by the
 * harness, records the same texts from then on and the moment the first
 * Explorer row appears. Timings are
 * taken in the page (performance.now), never from the harness's own clock.
 * Cold-disk timing after a real reboot cannot be done here; it is on the
 * hands-on list.
 */
const NL = join(ROOT, '.e2e', 'never-loading')

function buildNeverLoading() {
  rmSync(NL, { recursive: true, force: true })
  const mk = (rel, files = 0, prefix = 'f') => {
    const dir = join(NL, rel)
    mkdirSync(dir, { recursive: true })
    for (let i = 0; i < files; i++)
      writeFileSync(join(dir, `${prefix}${String(i).padStart(5, '0')}.txt`), 'x'.repeat((i % 97) + 1))
    return dir
  }
  const dirs = {
    empty: mk('empty'),
    one: mk('one', 1),
    deep: mk(join('deep', 'a', 'b', 'c', 'd', 'e', 'f', 'g'), 3),
    unicode: mk('ünïcødé 日本語 ✓', 4),
    cached: mk('cached', 40),
    home: mk('home', 30),
    // More than 30 entries, so nothing here is read ahead at idle: the folders
    // under it are COLD until they are opened.
    cold: mk('cold', 31, 'pad')
  }
  mkdirSync(join(dirs.home, 'Documents'), { recursive: true })
  return {
    ...dirs,
    root: NL,
    big2000: mk(join('cold', 'two-thousand'), 2000),
    big2000b: mk(join('cold', 'two-thousand-b'), 2000),
    big2000c: mk(join('cold', 'two-thousand-c'), 2000),
    big5000: mk(join('cold', 'five-thousand'), 5000),
    slow: mk(join('cold', 'slow-target'), 5)
  }
}

/** What the probes saw, with the first paint of the boot shell for reference. */
const probeOf = (win) =>
  win.evaluate(() => ({
    seen: (() => {
      let early
      try {
        early = JSON.parse(document.documentElement.getAttribute('data-nl-early') ?? 'null')
      } catch {
        early = null
      }
      return [...(early?.installed ? early.seen : ['no early probe']), ...(window.__nl?.seen ?? ['no probe'])]
    })(),
    firstRowAt: window.__nl?.firstRowAt ?? 0,
    firstRows: window.__nl?.firstRows ?? [],
    emptied: !!window.__nl?.emptied,
    fcp: performance.getEntriesByType('paint').find((e) => e.name === 'first-contentful-paint')?.startTime ?? -1
  }))

/** 1. No loading element, ever, at launch or across twenty moves. */
export async function noLoadingEverScenario() {
  console.log('never a loading screen: twenty moves and a relaunch')
  const f = buildNeverLoading()
  const tabs = {
    active: 0,
    tabs: [explorerTab('nl-pinned', f.root), explorerTab('nl-second', f.one, f.one, false)]
  }
  let { app, win } = await launchProbed({ tabs })
  try {
    ok(await landed(win, f.root, 15000), 'the Explorer opens on the fixture folder')
    const moves = [f.empty, f.one, f.big2000, f.big5000, f.deep, f.unicode, f.cold, f.root, f.cached, f.slow]
    let landedAll = 0
    for (const path of moves) {
      await typePath(win, path)
      if (await landed(win, path)) landedAll += 1
    }
    ok(landedAll === moves.length, `ten folders typed in and shown (${landedAll}/${moves.length}: empty, 1, 2000 and 5000 files, a deep path, Unicode names)`)
    const back = async (keys, n) => {
      for (let i = 0; i < n; i++) {
        await win.locator('[data-testid="browse-list"]').focus()
        await win.keyboard.press(keys)
        await sleep(120)
      }
    }
    await back('Alt+ArrowLeft', 4)
    ok(await landed(win, f.unicode), 'four steps back')
    await back('Alt+ArrowRight', 2)
    ok(await landed(win, f.root), 'two forward')
    await back('Alt+ArrowUp', 1)
    ok(await landed(win, join(ROOT, '.e2e')), 'one up')
    await back('Backspace', 1)
    ok(await landed(win, f.root), 'and Backspace goes back')
    // Tabs: the second Explorer tab and back, twice.
    for (let i = 0; i < 2; i++) {
      await win.locator('[role="tablist"] [role="tab"]').nth(1).click()
      ok(await landed(win, f.one), `switch ${i + 1} to the second Explorer tab shows its folder`)
      await win.locator('[role="tablist"] [role="tab"]').nth(0).click()
      ok(await landed(win, f.root), `and back to the first`)
    }
    let probe = await probeOf(win)
    ok(probe.seen.length === 0, `no loading text and no restoring screen in twenty moves (${JSON.stringify(probe.seen.slice(0, 3))})`)
    await win.screenshot({ path: join(SHOTS, 'never-loading-moves.png') })
    await sleep(800)
    await app.close()
    await sleep(900)
    ;({ app, win } = await launchProbed())
    ok(await until(async () => (await win.locator('[data-testid="browse-list"] .browse-row').count()) > 0, 15000, 50), 'a relaunch shows rows')
    probe = await probeOf(win)
    ok(probe.seen.length === 0, `and nothing that reads as loading on the way (${JSON.stringify(probe.seen.slice(0, 3))})`)
  } finally {
    await app.close().catch(() => {})
  }
}

/** 2. A launch with the folder in the listing cache paints the cached rows,
 *  then corrects them in place. */
export async function coldLaunchCachedScenario() {
  console.log('never a loading screen: launch from the listing cache')
  const f = buildNeverLoading()
  const tabs = { active: 0, tabs: [explorerTab('nl-pinned', f.root, f.cached)] }
  rmSync(join(PROFILE, 'listing-cache'), { recursive: true, force: true })
  let { app, win } = await launchProbed({ tabs })
  try {
    ok(await landed(win, f.cached, 15000), 'the first launch shows the saved folder (not the root)')
    // The details finish and the cache is written (its index on a 500 ms delay).
    await sleep(1500)
    await app.close()
    await sleep(900)
    const index = (() => {
      try {
        return JSON.parse(readFileSync(join(PROFILE, 'listing-cache', 'index.json'), 'utf8'))
      } catch {
        return null
      }
    })()
    ok(!!index?.entries?.some((e) => sameDir(e.path, f.cached)), 'the folder went into the listing cache')
    writeFileSync(join(f.cached, 'aaa-new.txt'), 'new')
    const times = []
    for (let i = 0; i < 3; i++) {
      ;({ app, win } = await launchProbed({ tabs }))
      const newKey = join(f.cached, 'aaa-new.txt').toLowerCase()
      const seenNew = () => win.evaluate((key) => window.__nl.rowAt[key] ?? 0, newKey)
      ok(await until(seenNew, 5000, 50), `launch ${i + 1}: the file added since appears`)
      const p = await probeOf(win)
      const fresh = await seenNew()
      times.push({ first: Math.round(p.firstRowAt - p.fcp), fixed: Math.round(fresh - p.firstRowAt) })
      if (i === 0) {
        ok(p.firstRows.length > 0 && p.firstRows.every((r) => r.toLowerCase().startsWith(f.cached.toLowerCase())), 'the first rows painted are the saved folder')
        ok(!p.firstRows.some((r) => r.endsWith('aaa-new.txt')), 'and they are the CACHED rows (the new file is not among them yet)')
        ok(!p.emptied, 'the list never emptied between the cached rows and the fresh ones')
        ok(p.seen.length === 0, `no loading text (${JSON.stringify(p.seen.slice(0, 3))})`)
      }
      await app.close()
      await sleep(900)
    }
    // Launch 1 is the one with a change on disk the cache has not seen; by
    // launch 2 the cache holds it, so only the first-row times are compared.
    const median = times.map((t) => t.first).sort((a, b) => a - b)[1]
    console.log(`  (cached launch, ms after the first paint: first rows ${times.map((t) => t.first).join(', ')}; the new file ${times[0].fixed} ms after them on launch 1)`)
    ok(median < 400, `rows within 400 ms of the window's first paint (median ${median} ms)`)
    ok(times[0].fixed >= 0 && times[0].fixed < 500, `the change on disk is shown within 500 ms of them (${times[0].fixed} ms)`)
  } finally {
    await app.close().catch(() => {})
    rmSync(join(f.cached, 'aaa-new.txt'), { force: true })
  }
}

/** 3. The first run after an install: no cache, no saved tabs. */
export async function coldLaunchNoCacheScenario() {
  console.log('never a loading screen: first run, no cache')
  const f = buildNeverLoading()
  const fresh = `${PROFILE}-firstrun`
  const times = []
  try {
    for (let i = 0; i < 3; i++) {
      rmSync(fresh, { recursive: true, force: true })
      const { app, win } = await launchProbed({ profile: fresh, env: { PRISM_E2E_HOME: f.home } })
      try {
        ok(await until(async () => (await probeOf(win)).firstRowAt > 0, 15000, 50), `first run ${i + 1}: rows appear`)
        const p = await probeOf(win)
        ok(sameDir(await shownDir(win), f.home), `in the home folder (${await shownDir(win)})`)
        ok(p.seen.length === 0, `with nothing that reads as loading (${JSON.stringify(p.seen.slice(0, 3))})`)
        times.push(Math.round(p.firstRowAt - p.fcp))
        if (i === 0) await win.screenshot({ path: join(SHOTS, 'never-loading-first-run.png') })
      } finally {
        await app.close()
        await sleep(900)
      }
    }
    const median = [...times].sort((a, b) => a - b)[1]
    ok(median < 600, `rows within 600 ms of the window's first paint on a first run (${times.join(', ')} ms)`)
  } finally {
    rmSync(fresh, { recursive: true, force: true })
  }
}

/** Time from a double-click on a folder row to its first row in the DOM. */
async function openFolderTimed(win, parent, target) {
  await win.evaluate((dir) => {
    const nl = window.__nl
    nl.click = 0
    nl.marks.length = 0
    nl.marks.push({ test: (rows) => rows.some((r) => r.dataset.browsePath.toLowerCase().startsWith(`${dir}\\`.toLowerCase())), at: 0 })
    nl.marks.push({
      test: (rows) => {
        const mine = rows.filter((r) => r.dataset.browsePath.toLowerCase().startsWith(`${dir}\\`.toLowerCase()))
        const cells = mine.map((r) => r.querySelector('.browse-column-size'))
        return cells.length > 0 && cells.every((c) => c && c.textContent.trim() !== '')
      },
      at: 0
    })
    if (!nl.clickHooked) {
      nl.clickHooked = true
      document.addEventListener('dblclick', () => (window.__nl.click = performance.now()), true)
    }
  }, target)
  await win.locator(`[data-testid="browse-list"] [data-browse-path="${target.replace(/\\/g, '\\\\')}"]`).dblclick()
  await until(() => win.evaluate(() => window.__nl.marks.every((m) => m.at)), 8000, 30)
  return win.evaluate(() => ({
    row: window.__nl.marks[0].at ? Math.round(window.__nl.marks[0].at - window.__nl.click) : -1,
    sizes: window.__nl.marks[1].at ? Math.round(window.__nl.marks[1].at - window.__nl.click) : -1
  }))
}

/** 4. A folder of 2000 files never opened before: rows at once, sizes after. */
export async function newFolder2000Scenario() {
  console.log('never a loading screen: a new folder of 2000 files')
  const f = buildNeverLoading()
  const tabs = { active: 0, tabs: [explorerTab('nl-pinned', f.cold)] }
  let { app, win } = await launchProbed({ tabs })
  try {
    ok(await landed(win, f.cold, 15000), 'the Explorer opens on a folder of 31 files and its subfolders')
    await sleep(600)
    const t = await openFolderTimed(win, f.cold, f.big2000)
    console.log(`  (2000 files: first row ${t.row} ms after the double-click, every visible size ${t.sizes} ms)`)
    ok(t.row >= 0 && t.row < 50, `the first row is in the DOM within 50 ms of the double-click (${t.row} ms)`)
    ok(t.sizes >= 0 && t.sizes < 500, `the size cells fill within 500 ms (${t.sizes} ms)`)
    const p = await probeOf(win)
    ok(p.seen.length === 0, `no loading text (${JSON.stringify(p.seen.slice(0, 3))})`)
    await app.close()
    await sleep(900)
    // The details held back 600 ms, so a select and a scroll land BEFORE them:
    // the patch must keep both.
    ;({ app, win } = await launchProbed({ tabs, env: { PRISM_E2E_DETAILS_DELAY: '600' } }))
    ok(await landed(win, f.cold, 15000), 'again, with the details held back')
    await sleep(600)
    await win.locator(`[data-testid="browse-list"] [data-browse-path="${f.big2000b.replace(/\\/g, '\\\\')}"]`).dblclick()
    ok(await landed(win, f.big2000b), 'into the second folder of 2000')
    const blank = await win.evaluate(() =>
      [...document.querySelectorAll('[data-testid="browse-list"] .browse-row[data-browse-path$=".txt"] .browse-column-size')].every((c) => c.textContent.trim() === '')
    )
    ok(blank, 'its size cells are blank, not "0 B", until the details arrive')
    const pickName = join(f.big2000b, 'f00012.txt')
    await win.locator(`[data-testid="browse-list"] [data-browse-path="${pickName.replace(/\\/g, '\\\\')}"]`).click()
    await win.evaluate(() => {
      const list = document.querySelector('[data-testid="browse-list"]')
      list.scrollTop = 130
      list.dispatchEvent(new Event('scroll'))
    })
    const filled = await until(
      () =>
        win.evaluate(() => {
          const cells = [...document.querySelectorAll('[data-testid="browse-list"] .browse-row[data-browse-path$=".txt"] .browse-column-size')]
          return cells.length > 0 && cells.every((c) => c.textContent.trim() !== '')
        }),
      5000,
      50
    )
    ok(filled, 'the sizes arrive')
    const after = await win.evaluate((name) => ({
      selected: document.querySelector(`[data-browse-path="${CSS.escape(name)}"]`)?.getAttribute('aria-selected'),
      scrollTop: document.querySelector('[data-testid="browse-list"]').scrollTop
    }), pickName)
    ok(after.selected === 'true', 'the selection made before them is kept')
    ok(Math.abs(after.scrollTop - 130) <= 1, `and so is the scroll (${after.scrollTop})`)
    await app.close()
    await sleep(900)
    // SORTED BY SIZE (review of #271): a new folder draws in name order until
    // the last size is known, then re-sorts ONCE, and the selection and the
    // scroll made before that survive it.
    const bySize = {
      active: 0,
      tabs: [
        (() => {
          const t = explorerTab('nl-pinned', f.cold)
          t.browse.history[0].sort = { key: 'size', direction: 'desc' }
          return t
        })()
      ]
    }
    ;({ app, win } = await launchProbed({ tabs: bySize, env: { PRISM_E2E_DETAILS_DELAY: '600' } }))
    ok(await landed(win, f.cold, 15000), 'sorted by size, with the details held back')
    await sleep(600)
    await win.evaluate(() => {
      // The first file row, sampled every frame: how many times the order moved.
      const nl = window.__nl
      nl.orders = []
      const tick = () => {
        const first = document.querySelector('[data-testid="browse-list"] .browse-row[data-browse-path$=".txt"]')?.dataset.browsePath ?? ''
        if (first && nl.orders[nl.orders.length - 1] !== first) nl.orders.push(first)
        nl.sampling = requestAnimationFrame(tick)
      }
      tick()
    })
    await win.locator(`[data-testid="browse-list"] [data-browse-path="${f.big2000c.replace(/\\/g, '\\\\')}"]`).dblclick()
    ok(await landed(win, f.big2000c), 'into a third new folder of 2000')
    const firstNow = await win.evaluate(() => document.querySelector('[data-testid="browse-list"] .browse-row[data-browse-path$=".txt"]')?.dataset.browsePath ?? '')
    ok(/f00000\.txt$/.test(firstNow), `before the sizes it is in name order (${firstNow.split('\\').pop()})`)
    const pickSized = join(f.big2000c, 'f00003.txt')
    await win.locator(`[data-testid="browse-list"] [data-browse-path="${pickSized.replace(/\\/g, '\\\\')}"]`).click()
    await win.evaluate(() => {
      const list = document.querySelector('[data-testid="browse-list"]')
      // A scroll BY HAND (a wheel's input first): it takes the picked row out
      // of view, so the re-sort must not follow it (owner, 2026-11-12).
      list.dispatchEvent(new WheelEvent('wheel', { deltaY: 1, bubbles: true }))
      list.scrollTop = 130
      list.dispatchEvent(new Event('scroll'))
    })
    const resorted = await until(
      () =>
        win.evaluate(() => {
          const first = document.querySelector('[data-testid="browse-list"] .browse-row[data-browse-path$=".txt"]')
          return !!first && first.querySelector('.browse-column-size')?.textContent.trim() !== '' && !/f00000\.txt$/.test(first.dataset.browsePath)
        }),
      5000,
      50
    )
    await sleep(300)
    const sized = await win.evaluate((name) => {
      cancelAnimationFrame(window.__nl.sampling)
      const orders = window.__nl.orders
      const at = orders.findIndex((p) => /two-thousand-c/i.test(p))
      return {
        first: document.querySelector('[data-testid="browse-list"] .browse-row[data-browse-path$=".txt"]')?.dataset.browsePath ?? '',
        moves: at < 0 ? -1 : orders.length - at - 1,
        selected: document.querySelector(`[data-browse-path="${CSS.escape(name)}"]`)?.getAttribute('aria-selected') ?? null,
        scrollTop: document.querySelector('[data-testid="browse-list"]').scrollTop
      }
    }, pickSized)
    // Sizes run 1 to 97 bytes by i % 97, so the biggest files are f00096 and
    // every 97th after it.
    const firstIndex = Number(/f(\d+)\.txt$/.exec(sized.first)?.[1] ?? -1)
    ok(resorted && firstIndex % 97 === 96, `once the sizes are in it is sorted by size, biggest first (${sized.first.split('\\').pop()})`)
    ok(sized.moves === 1, `the order moved exactly once, not with every patch (${sized.moves})`)
    ok(Math.abs(sized.scrollTop - 130) <= 1, `the scroll made before it is kept (${sized.scrollTop})`)
    // The selected row may have scrolled out of the drawn window with its
    // file, so the selection is read where the app keeps it: the tab's saved
    // place (written 400 ms after a change).
    const stillSelected = await until(() => {
      try {
        const saved = JSON.parse(readFileSync(join(PROFILE, 'tabs.json'), 'utf8'))
        const tab = saved.tabs.find((t) => t.role === 'explorer' && t.browse && sameDir(t.browse.path, f.big2000c))
        const at = tab?.browse.history[tab.browse.cursor]
        return !!at && sameDir(at.selected ?? '', pickSized)
      } catch {
        return false
      }
    }, 3000, 100)
    ok(stillSelected, 'and so is the selection, which moved with its file')
  } finally {
    await app.close().catch(() => {})
  }
}

/** 5. A folder slower than 300 ms: old rows first, then the header and a bar. */
export async function slowFolderHintScenario() {
  console.log('never a loading screen: a slow folder')
  const f = buildNeverLoading()
  const tabs = { active: 0, tabs: [explorerTab('nl-pinned', f.root)] }
  const { app, win } = await launchProbed({ tabs, env: { PRISM_E2E_LIST_DELAY: '800' } })
  try {
    ok(await landed(win, f.root, 15000), 'the Explorer shows the fixture folder')
    await until(async () => (await win.locator('[data-testid="browse-list"] .browse-row').count()) > 0, 5000, 50)
    await sleep(1200)
    await typePath(win, f.slow)
    const sample = () =>
      win.evaluate((root) => {
        const rows = [...document.querySelectorAll('[data-testid="browse-list"] .browse-row[data-browse-path]')]
        return {
          old: rows.filter((r) => r.dataset.browsePath.toLowerCase().startsWith(root.toLowerCase() + '\\') && !r.dataset.browsePath.toLowerCase().includes('slow-target')).length,
          rows: rows.length,
          bar: !!document.querySelector('.browse-progress[data-on]'),
          header: !!document.querySelector('.folder-browser .browse-columns'),
          status: document.querySelector('.browse-status')?.textContent ?? '',
          address: document.querySelector('.folder-browser nav.browse-path')?.textContent ?? ''
        }
      }, f.root)
    await sleep(150)
    const early = await sample()
    ok(early.old > 0 && !early.bar, `under 300 ms the old rows stay and there is no bar (${early.old} rows)`)
    ok(early.address.includes('slow-target'), 'the address already says where it is going')
    await sleep(300)
    const late = await sample()
    ok(late.rows === 0 && late.header && late.bar, 'past 300 ms: the header, no rows, and the thin bar under it')
    ok(/Reading folder/.test(late.status), `the status line says what is happening ("${late.status}")`)
    await win.screenshot({ path: join(SHOTS, 'never-loading-slow.png') })
    ok(await until(async () => (await sample()).rows > 0, 5000, 50), 'then the folder arrives')
    ok(!(await sample()).bar, 'and the bar goes')
    const p = await probeOf(win)
    ok(p.seen.length === 0, `no loading text at any point (${JSON.stringify(p.seen.slice(0, 3))})`)
  } finally {
    await app.close().catch(() => {})
  }
}

/** 6. A tab switch draws rows at once, with every read held back 800 ms. */
export async function tabSwitchInstantScenario() {
  console.log('never a loading screen: a tab switch')
  const f = buildNeverLoading()
  const tabs = {
    active: 0,
    tabs: [explorerTab('nl-pinned', f.root), explorerTab('nl-second', f.cold, f.cold, false)]
  }
  const { app, win } = await launchProbed({ tabs, env: { PRISM_E2E_LIST_DELAY: '800' } })
  try {
    ok(await landed(win, f.root, 15000), 'the first Explorer tab shows its folder')
    await sleep(1200)
    const times = []
    for (const [index, dir] of [[1, f.cold], [0, f.root], [1, f.cold]]) {
      await win.evaluate((target) => {
        const nl = window.__nl
        nl.marks.length = 0
        // A row DIRECTLY in the target: `cold` is inside `root`, so a prefix
        // match on root was already true on cold's rows and the mark fired
        // before the click (a negative time, seen in a rerun).
        const base = `${target}\\`.toLowerCase()
        nl.marks.push({
          test: (rows) => rows.some((r) => {
            const p = r.dataset.browsePath.toLowerCase()
            return p.startsWith(base) && !p.slice(base.length).includes('\\')
          }),
          at: 0
        })
        nl.down = 0
        if (!nl.downHooked) {
          nl.downHooked = true
          document.addEventListener('pointerdown', () => (window.__nl.down = performance.now()), true)
        }
      }, dir)
      await win.locator('[role="tablist"] [role="tab"]').nth(index).click()
      await until(() => win.evaluate(() => !!window.__nl.marks[0].at), 3000, 20)
      times.push(await win.evaluate(() => Math.round(window.__nl.marks[0].at - window.__nl.down)))
    }
    console.log(`  (tab switch to rows: ${times.join(', ')} ms, every folder read held 800 ms)`)
    ok(times.every((t) => t >= 0 && t < 100), `each switch draws its rows without waiting on a read (${times.join(', ')} ms, a read would take over 800)`)
    const p = await probeOf(win)
    ok(p.seen.length === 0, `no loading text (${JSON.stringify(p.seen.slice(0, 3))})`)
  } finally {
    await app.close().catch(() => {})
  }
}

/** Settings > General > Remember folders: off deletes the cache, Clear too. */
export async function rememberFoldersScenario() {
  console.log('never a loading screen: the Remember folders setting')
  const f = buildNeverLoading()
  const tabs = { active: 0, tabs: [explorerTab('nl-pinned', f.root, f.cached)] }
  rmSync(join(PROFILE, 'listing-cache'), { recursive: true, force: true })
  const { app, win } = await launchProbed({ tabs })
  const cacheDir = join(PROFILE, 'listing-cache')
  const files = () => (existsSync(cacheDir) ? readdirSync(cacheDir).filter((n) => n.endsWith('.json') && n !== 'index.json').length : 0)
  try {
    ok(await landed(win, f.cached, 15000), 'the Explorer shows a folder')
    ok(await until(() => files() > 0, 5000), `and it is kept on disk (${files()} file(s))`)
    await settingsPage(win, 'explorer')
    const row = win.locator('#remember-folders-clear')
    ok(await until(async () => (await row.count()) === 1, 5000), 'Settings > Explorer has Remember recent folders')
    await row.click()
    ok(await until(() => files() === 0, 5000), 'Clear deletes what was kept')
    const sw = win.locator('button[role="switch"][aria-label="Remember recent folders"]')
    ok((await sw.getAttribute('aria-checked')) === 'true', 'the switch is on by default')
    await sw.click()
    ok(await until(() => !existsSync(cacheDir), 5000), 'off deletes the folder')
    await sw.click()
    ok((await sw.getAttribute('aria-checked')) === 'true', 'and it can be switched back on')
  } finally {
    await win.evaluate(() => localStorage.removeItem('prism.explorer.rememberFolders')).catch(() => {})
    await app.close().catch(() => {})
  }
}

/* ---------- THE PROPERTIES WINDOW (owner, 2026-10-12) ---------- */

/** The open Properties window's facts, label to value. */
const propsFacts = (win) =>
  win.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll('[data-props-window] dt')].map((dt) => [dt.textContent ?? '', dt.nextElementSibling?.textContent ?? ''])
    )
  )

/** Right-click a row of the Explorer and pick Properties. */
async function openRowProps(win, suffix) {
  await zipRow(win, suffix).click({ button: 'right' })
  await win.locator('[role="menu"] [role="menuitem"]:has-text("Properties")').click()
  return until(async () => (await win.locator('[data-props-window]').count()) === 1, 8000)
}

/** Close, the window's own button, and the window is gone. */
async function closeProps(win) {
  await win.locator('[data-props-window] button[data-primary="true"]').click()
  return until(async () => (await win.locator('[data-props-window]').count()) === 0, 5000)
}

/**
 * THE PROPERTIES WINDOW, PER KIND (owner, 2026-10-12; spec
 * `docs/superpowers/specs/2026-10-12-properties-window-design.md`, Tests).
 * Opened from the Explorer's row menu on a CRLF text file, a .py, a folder,
 * a PNG, and (made with the bundled ffmpeg) a film and two songs, one with
 * its cover and one without (the sound bars, audio option D); then the C:
 * drive from This PC: its donut, the legend, a slice's tooltip naming a
 * legend row, Disk Cleanup (never clicked: it opens Windows' own cleaner)
 * and Close. The checksum is held to Node's own SHA-256.
 */
export async function propertiesWindowScenario(fixtures) {
  console.log('properties window (2026-10-12)')
  const dir = join(fixtures, 'propswin')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, 'sub'), { recursive: true })
  writeFileSync(join(dir, 'sub', 'inside.txt'), 'inside the folder\n')
  const notes = join(dir, 'notes.txt')
  writeFileSync(notes, 'First line of the notes\r\nSecond line\r\nThird and last line\r\n')
  writeFileSync(join(dir, 'hello.py'), 'def hello():\n    return 42\n')
  writeFileSync(join(dir, 'pic.png'), ZIP_PNG)
  let media = HAS_FFMPEG
  if (media) {
    const ff = (args) => execFileSync(FFMPEG, ['-y', '-loglevel', 'error', ...args], { windowsHide: true, stdio: 'ignore' })
    try {
      // libopenh264: the bundled ffmpeg is the LGPL build (see fixtures.mjs).
      ff(['-f', 'lavfi', '-i', 'testsrc=duration=1:size=320x240:rate=10', '-pix_fmt', 'yuv420p', '-c:v', 'libopenh264', '-b:v', '300k', join(dir, 'clip.mp4')])
      const cover = join(fixtures, 'propswin-cover.png')
      ff(['-f', 'lavfi', '-i', 'testsrc=size=96x96', '-frames:v', '1', cover])
      ff(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-i', cover, '-map', '0:a', '-map', '1:v', '-c:a', 'flac', '-c:v', 'png', '-disposition:v', 'attached_pic', join(dir, 'song-cover.flac')])
      ff(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-c:a', 'flac', join(dir, 'song-plain.flac')])
      rmSync(cover, { force: true })
    } catch (e) {
      media = false
      console.log(`  (ffmpeg could not make the media fixtures, so the film and song checks are skipped: ${e.message})`)
    }
  } else console.log(`  (no ffmpeg found (tried ${FFMPEG}), so the film and song checks are skipped)`)

  // The drive's donut sizes its folders from the search index; this machine's
  // own Everything has C: indexed already, which a fresh e2e index has not.
  const { app, win } = await launchWith({ PRISM_E2E_EXISTING_INDEX: '1' }, notes)
  try {
    await explorerAt(win, dir)

    // 1. A TEXT FILE: the language, the encoding, the line endings, the counts.
    ok(await openRowProps(win, 'notes.txt'), 'text: Properties opens from the row menu')
    const text = await until(async () => {
      const f = await propsFacts(win)
      return 'Lines' in f && 'Encoding' in f ? f : null
    }, 8000)
    ok(!!text && 'Language' in text, `text: a Language row (${text?.Language})`)
    ok(/^UTF-8/.test(text?.Encoding ?? ''), `text: the encoding is UTF-8 (${text?.Encoding})`)
    ok(/^CRLF/.test(text?.['Line endings'] ?? ''), `text: the line endings are CRLF (${text?.['Line endings']})`)
    ok(text?.Lines === '3', `text: three lines (${text?.Lines})`)

    // The checksum row: Compute, the hash, and it is Node's own SHA-256.
    await win.locator('[data-props-window] [data-props-checksum] button:has-text("Compute")').click()
    const hash = await until(() => win.locator('[data-props-hash]').getAttribute('data-props-hash', { timeout: 200 }).catch(() => null), 10000)
    const want = createHash('sha256').update(readFileSync(notes)).digest('hex')
    ok(hash === want, `checksum: Compute gives Node's SHA-256 (${hash})`)
    ok((await win.locator('[data-props-checksum="done"] [data-props-copy]').count()) === 1, 'checksum: with a copy button')
    await win.screenshot({ path: join(SHOTS, 'props-text.png') })
    ok(await closeProps(win), 'text: Close closes')

    // 2. CODE: the language by name.
    await openRowProps(win, 'hello.py')
    const py = await until(async () => {
      const f = await propsFacts(win)
      return 'Lines' in f ? f : null
    }, 8000)
    ok(/Python/.test(py?.Language ?? ''), `code: the language is Python (${py?.Language})`)
    await closeProps(win)

    // 3. A FOLDER: its own dates, no newest file, Close the only button.
    await openRowProps(win, '\\sub')
    const folder = await until(async () => {
      const f = await propsFacts(win)
      return 'Created' in f ? f : null
    }, 8000)
    ok(!!folder && 'Created' in folder && 'Opened' in folder, `folder: Created and Opened rows (${Object.keys(folder ?? {}).join(', ')})`)
    ok(!/Newest file/.test((await win.locator('[data-props-window]').textContent()) ?? ''), 'folder: no Newest file')
    const buttons = await win
      .locator('[data-props-window] button:not([data-props-copy])')
      .evaluateAll((els) => els.map((b) => b.textContent?.trim() ?? ''))
    ok(buttons.join('|') === 'Close', `folder: Close is the only button (${buttons.join(', ')})`)
    await win.screenshot({ path: join(SHOTS, 'props-folder.png') })
    await closeProps(win)

    // 4. A PICTURE: the picture across the top.
    await openRowProps(win, 'pic.png')
    ok(await until(async () => (await win.locator('[data-props-body="photo"] img').count()) === 1, 5000), 'photo: the picture is the header')
    await closeProps(win)

    if (media) {
      // 5. A FILM: a frame on top, the resolution row.
      await openRowProps(win, 'clip.mp4')
      const film = await until(async () => {
        const f = await propsFacts(win)
        return 'Resolution' in f ? f : null
      }, 15000)
      ok(!!film, `video: a Resolution row (${film?.Resolution})`)
      ok(await until(async () => (await win.locator('[data-props-body="video"] img').count()) === 1, 15000), 'video: a frame is the header')
      await win.screenshot({ path: join(SHOTS, 'props-video.png') })
      await closeProps(win)

      // 6. SONGS: the file's own cover, or the sound bars on its tile.
      await openRowProps(win, 'song-cover.flac')
      ok(await until(async () => (await win.locator('[data-props-cover="art"] img').count()) === 1, 15000), 'song: the cover art is the header')
      await closeProps(win)
      await openRowProps(win, 'song-plain.flac')
      ok(await until(async () => (await win.locator('[data-props-cover="bars"] svg').count()) === 1, 15000), 'song without a cover: the sound bars tile')
      await win.screenshot({ path: join(SHOTS, 'props-song.png') })
      await closeProps(win)
    }

    // On the second desktop (tools/e2e/hidden.mjs) this machine's Everything is
    // out of reach: its IPC is a window on the OWNER's desktop, and a window on
    // another desktop cannot be found (measured 2026-10-28: 0 slices). The
    // drive step needs that index, so it is skipped there, and says so.
    if (process.env.PRISM_E2E_DESKTOP === 'hidden') {
      console.log("  (on the hidden desktop this PC's Everything cannot be reached, so the drive donut checks are skipped)")
      return
    }
    // 7. THE DRIVE, from This PC. The index answers when it has C:; until it
    // does the window asks again, each opening its own question.
    const cDrive = win.locator('.folder-browser .browse-places section[aria-label="This PC"] .browse-drive[title="C:\\\\"]')
    ok(await until(async () => (await cDrive.count()) === 1, 15000), 'drive: C: is in This PC')
    let slices = 0
    const end = Date.now() + 90000
    while (Date.now() < end) {
      await cDrive.click({ button: 'right' })
      await win.locator('[role="menu"] [role="menuitem"]:has-text("Properties")').click()
      await until(async () => (await win.locator('[data-props-body="drive"]').count()) === 1, 8000)
      // Main's answer is in once the ring stops saying Reading.
      await until(async () => (await win.locator('[data-props-body="drive"] .donut-pair').count()) === 1, 20000)
      slices = await win.locator('[data-props-body="drive"] svg circle.donut-slice').count()
      if (slices > 0) break
      await closeProps(win)
      await sleep(3000)
    }
    ok((await win.locator('[data-props-body="drive"] svg').count()) >= 1 && slices > 0, `drive: the donut draws its folders (${slices} slices)`)
    const legend = await win.locator('[data-props-body="drive"] .donut-row .donut-name').evaluateAll((els) => els.map((e) => e.textContent ?? ''))
    ok(legend.length > 0, `drive: the legend has rows (${legend.length})`)
    // A point on the ring over a slice: the circle's own box is the whole
    // ring, and its middle is the hole.
    const spot = await win.evaluate(() => {
      const svg = document.querySelector('[data-props-body="drive"] .donut-ring svg')
      if (!svg) return null
      const r = svg.getBoundingClientRect()
      const cx = r.left + r.width / 2
      const cy = r.top + r.height / 2
      const radius = (r.width / 190) * 84 // the ring's middle (DriveDonut: (190 - 22) / 2)
      for (let a = 0; a < 360; a += 2) {
        const x = cx + radius * Math.cos((a * Math.PI) / 180)
        const y = cy + radius * Math.sin((a * Math.PI) / 180)
        if (document.elementFromPoint(x, y)?.classList.contains('donut-slice')) return { x, y }
      }
      return null
    })
    ok(!!spot, 'drive: a slice is under the pointer somewhere on the ring')
    if (spot) {
      await win.mouse.move(spot.x - 4, spot.y - 4)
      await win.mouse.move(spot.x, spot.y)
      const tip = await until(() => win.locator('.donut-tip b').textContent({ timeout: 200 }).catch(() => null), 3000)
      ok(!!tip && legend.includes(tip), `drive: the slice's tooltip names a legend row (${tip})`)
      ok((await win.locator('[data-props-body="drive"] .donut-row[data-hot]').count()) === 1, 'drive: and lights that row')
      await sleep(200) // the tooltip fades in over 120 ms; the shot shows it settled
      await win.screenshot({ path: join(SHOTS, 'props-drive.png') })
    }
    ok((await win.locator('[data-props-window] button:has-text("Disk Cleanup")').count()) === 1, 'drive: a Disk Cleanup button')
    ok(await closeProps(win), 'drive: Close closes')
  } finally {
    await app.close().catch(() => {})
    // Its files must not outlive it: phoneDocs counts the fixtures' .py files.
    rmSync(dir, { recursive: true, force: true })
  }
}
