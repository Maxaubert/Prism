/** The e2e's scenarios for the Recycle Bin (always a fake one). Run through run.mjs, which holds the order. */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  BIN_LIST,
  binAnswer,
  binApp,
  binDialog,
  binPairs,
  explorerAt,
  fakeBin,
  greyPng,
  launchWith,
  mainWin,
  NO_INDEX,
  offscreen,
  ok,
  sameDir,
  SHOTS,
  shownDir,
  sleep,
  startApp,
  toList,
  typePath,
  until,
  writeAsar
} from '../harness.mjs'

/**
 * THE RECYCLE BIN IS A PLACE (Recycle Bin feature, stage 2; owner, 2026-11-10:
 * "add recycle bin to the bottom of the explorer page"). Held, against a FAKE
 * bin of three items on two fake drives (the real bin is never touched):
 * typing `Recycle Bin` in the address field opens it as a list of exactly
 * those items (their ORIGINAL names), the address bar shows one crumb named
 * Recycle Bin, Up is off, Back returns to the folder and Forward to the bin,
 * the tab is titled Recycle Bin, and a restart brings the bin tab back.
 * Part 2 (stage 3): the sidebar row, last in Quick access, measured against
 * the pins, its mark, its menu, a new tab, a refused drop and a screenshot.
 * (The columns are stage 4.)
 */
export async function binRowScenario(fixtures) {
  console.log('recycle bin: the place, its crumb, history, the tab title and a restart')
  const base = join(fixtures, 'bin-row')
  rmSync(base, { recursive: true, force: true })
  const home = join(base, 'home')
  mkdirSync(home, { recursive: true })
  writeFileSync(join(home, 'a-file.txt'), 'x\n')
  const bin = fakeBin(join(base, 'fake'))
  const now = Date.now()
  bin.put(bin.dirs[0], 'AAA.jpg', 'C:\\Users\\m\\Pictures\\cat.jpg', now - 3600e3)
  bin.put(bin.dirs[0], 'BBB', 'C:\\Users\\m\\Docs\\notes', now - 7200e3, 'dir')
  bin.put(bin.dirs[1], 'CCC.txt', 'D:\\work\\todo.txt', now - 86400e3, 'todo')
  const BIN = 'shell:RecycleBinFolder'
  const list = '[data-testid="browse-list"]'
  const names = (win) =>
    win.evaluate(
      (sel) => [...document.querySelectorAll(`${sel} .browse-row .browse-name-text`)].map((e) => e.textContent).sort(),
      list
    )
  let app
  let win
  try {
    ;({ app, win } = await launchWith({ ...bin.env, ...NO_INDEX }, join(home, 'a-file.txt')))
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector(`${list} .browse-row`, { timeout: 10000 })

    await typePath(win, 'Recycle Bin')
    ok(await until(async () => (await shownDir(win)) === BIN, 8000, 50), `typing Recycle Bin opens the bin place (${await shownDir(win)})`)
    const want = ['cat.jpg', 'notes', 'todo.txt']
    ok(
      await until(async () => JSON.stringify(await names(win)) === JSON.stringify(want), 8000, 100),
      `the list holds exactly the fake bin's items under their original names (${JSON.stringify(await names(win))})`
    )
    const crumbs = await win.locator('.folder-browser .browse-crumb').allTextContents()
    ok(crumbs.length === 1 && crumbs[0].trim() === 'Recycle Bin', `one crumb, named Recycle Bin (${JSON.stringify(crumbs)})`)
    ok(await win.locator('button[aria-label="Up"]').isDisabled(), 'Up is off: there is nowhere above the bin')
    const label = await win.locator('[role="tablist"] [data-pinned] [role="tab"]').textContent()
    ok(/Recycle Bin/.test(label ?? ''), `the tab is titled Recycle Bin (${label})`)

    // BACK AND FORWARD: the bin is an ordinary history entry.
    await win.locator('button[aria-label="Back"]').click()
    ok(await until(async () => (await shownDir(win)) !== BIN, 6000, 50), 'Back leaves the bin for the folder before it')
    await win.locator('button[aria-label="Forward"]').click()
    ok(await until(async () => (await shownDir(win)) === BIN, 6000, 50), 'Forward returns to the bin')
    ok(
      await until(async () => JSON.stringify(await names(win)) === JSON.stringify(want), 6000, 100),
      'and the bin lists its items again'
    )
    // THE WATCH: a pair binned while the bin is open shows within two seconds,
    // and one removed disappears (the full live scenario, binLive, is stage 5).
    bin.put(bin.dirs[1], 'DDD.png', 'D:\\work\\new.png', Date.now())
    ok(
      await until(async () => (await names(win)).includes('new.png'), 2500, 100),
      'a pair binned while the bin is open appears within two seconds'
    )
    rmSync(join(bin.dirs[1], '$IDDD.png'), { force: true })
    rmSync(join(bin.dirs[1], '$RDDD.png'), { force: true })
    ok(
      await until(async () => !(await names(win)).includes('new.png'), 2500, 100),
      'and when it leaves the bin it leaves the list'
    )
    // PART 2, THE SIDEBAR ROW (stage 3, D19): the LAST row of Quick access.
    const quick = '.folder-browser .browse-places section[aria-label="Quick access"]'
    const binRow = win.locator(`${quick} [data-bin-place]`)
    const rowFacts = () =>
      win.evaluate((q) => {
        const rows = [...document.querySelectorAll(`${q} > button`)]
        const box = (el) => {
          const r = el.getBoundingClientRect()
          const cs = getComputedStyle(el)
          const icon = el.querySelector('svg')?.getBoundingClientRect()
          const text = el.querySelector('span')?.getBoundingClientRect()
          return {
            h: r.height,
            w: r.width,
            iconX: (icon?.left ?? 0) - r.left,
            iconW: icon?.width ?? 0,
            textX: (text?.left ?? 0) - r.left,
            font: cs.fontSize,
            pad: cs.paddingLeft + '/' + cs.paddingTop,
            cls: el.className
          }
        }
        const last = rows.at(-1)
        const videos = rows.find((r) => r.getAttribute('data-known') === 'videos')
        const pin = videos ?? rows.at(-2)
        return {
          count: rows.length,
          lastIsBin: last?.hasAttribute('data-bin-place') ?? false,
          binCount: document.querySelectorAll('[data-bin-place]').length,
          beforeBin: rows.at(-2)?.getAttribute('data-known') ?? rows.at(-2)?.textContent ?? null,
          hasVideos: !!videos,
          videosIsBefore: !!videos && rows.at(-2) === videos,
          bin: last ? box(last) : null,
          pin: pin ? box(pin) : null,
          draggable: last?.getAttribute('draggable') ?? null,
          pinPath: last?.hasAttribute('data-quick-access-path') ?? false,
          title: last?.getAttribute('title') ?? null,
          icon: last?.querySelector('svg')?.getAttribute('data-place-icon') ?? null,
          scale: window.devicePixelRatio
        }
      }, quick)
    const facts = await rowFacts()
    ok(facts.lastIsBin && facts.binCount === 1, `the Recycle Bin row is the last row of Quick access (${facts.count} rows, bin count ${facts.binCount})`)
    ok(!facts.hasVideos || facts.videosIsBefore, `and it comes right after Videos (${facts.beforeBin} before it)`)
    ok(facts.icon === 'bin' && facts.title === 'Recycle Bin', `with the trash glyph and the tooltip (${facts.icon}, ${facts.title})`)
    ok(facts.draggable === 'false' && !facts.pinPath, `it is not a pin: not draggable, no pin path (${facts.draggable}, ${facts.pinPath})`)
    const same = (a, b) => Math.abs(a - b) < 0.5
    ok(facts.bin.cls === 'browse-place quick-access-pin', `same classes as the pins (${facts.bin.cls})`)
    ok(
      same(facts.bin.h, facts.pin.h) && same(facts.bin.w, facts.pin.w) && same(facts.bin.iconX, facts.pin.iconX) && same(facts.bin.iconW, facts.pin.iconW) && same(facts.bin.textX, facts.pin.textX) && facts.bin.font === facts.pin.font && facts.bin.pad === facts.pin.pad,
      `measured at ${facts.scale}x it has the pins' height, width, icon and text positions, font and padding (bin ${JSON.stringify(facts.bin)} pin ${JSON.stringify(facts.pin)})`
    )
    // THE MARK: the bin is on screen, so its row alone is marked.
    const marked = () => win.evaluate(() => [...document.querySelectorAll('.folder-browser .browse-places [aria-current="location"]')].map((e) => e.getAttribute('data-bin-place') !== null ? 'bin' : e.getAttribute('title')))
    ok(JSON.stringify(await marked()) === '["bin"]', `with the bin on screen the bin row alone is marked (${JSON.stringify(await marked())})`)
    // CLICKING a place leaves the bin; clicking the row comes back and marks it.
    await win.locator(`${quick} [data-known="home"]`).click()
    ok(await until(async () => (await shownDir(win)) !== BIN, 8000, 50), 'clicking Home leaves the bin')
    ok(JSON.stringify(await marked()) !== '["bin"]', `and the bin row is no longer marked (${JSON.stringify(await marked())})`)
    await binRow.click()
    ok(await until(async () => (await shownDir(win)) === BIN, 8000, 50), 'a click on the row opens the bin')
    ok(JSON.stringify(await marked()) === '["bin"]', 'and marks the row')
    ok(
      await until(async () => JSON.stringify(await names(win)) === JSON.stringify(want), 8000, 100),
      'with its items listed'
    )
    // THE MENU: Open, Open in new tab, Empty Recycle Bin, and no pin rows.
    await binRow.click({ button: 'right' })
    await win.waitForSelector('[role="menu"]', { timeout: 5000 })
    const menu = await win.evaluate(() => [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map((e) => e.textContent.trim()))
    ok(JSON.stringify(menu) === JSON.stringify(['Open', 'Open in new tab', 'Empty Recycle Bin']), `the row's menu is Open, Open in new tab, Empty Recycle Bin (${JSON.stringify(menu)})`)
    await win.keyboard.press('Escape')
    ok(await until(async () => (await win.locator('[role="menu"]').count()) === 0, 3000, 50), 'Escape closes the menu')
    // OPEN IN NEW TAB: a second tab, in the bin, with Back leading to Home.
    const tabsBefore = await win.locator('[role="tablist"] [role="tab"]').count()
    await binRow.click({ button: 'right' })
    await win.getByRole('menuitem', { name: 'Open in new tab', exact: true }).click()
    ok(await until(async () => (await win.locator('[role="tablist"] [role="tab"]').count()) === tabsBefore + 1, 8000, 100), 'Open in new tab adds a tab')
    ok(await until(async () => (await shownDir(win)) === BIN, 8000, 100), `the new tab shows the bin (${await shownDir(win)})`)
    ok(
      await until(async () => JSON.stringify(await names(win)) === JSON.stringify(want), 8000, 100),
      'with its items listed'
    )
    ok(await win.locator('button[aria-label="Back"]').isEnabled(), 'and Back is on: the bin is its second place, Home its first')
    await win.locator('[role="tablist"] [data-tab-role]').last().locator('[data-tab-close]').click()
    ok(await until(async () => (await win.locator('[role="tablist"] [role="tab"]').count()) === tabsBefore, 5000, 100), 'the extra tab closes again')
    // A DROP ON THE ROW is refused: no copy, no move, no effect.
    // Closing the new tab leaves the file's tab active; back to the Explorer tab.
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()

    await binRow.waitFor({ timeout: 8000 })
    const dropFacts = await win.evaluate((q) => {
      const row = document.querySelector(`${q} [data-bin-place]`)
      const dt = new DataTransfer()
      dt.setData('text/plain', 'C:\\x\\y.txt')
      dt.effectAllowed = 'all'
      // What the row says the drop would do, caught as it is set (as dragCopy does).
      let seen = null
      Object.defineProperty(dt, 'dropEffect', { configurable: true, get: () => seen ?? 'none', set: (v) => { seen = v } })
      const opts = { bubbles: true, cancelable: true, dataTransfer: dt }
      row.dispatchEvent(new DragEvent('dragenter', opts))
      const over = new DragEvent('dragover', opts)
      row.dispatchEvent(over)
      const effect = seen
      const drop = new DragEvent('drop', opts)
      row.dispatchEvent(drop)
      return { effect, marked: row.hasAttribute('data-drop-before'), dialogs: document.querySelectorAll('[role="dialog"]').length }
    }, quick)
    ok(dropFacts.effect === 'none', `dragging files over the row is told no, explicitly (${dropFacts.effect})`)
    await sleep(300)
    ok(dropFacts.dialogs === 0 && (await win.locator('[role="dialog"]').count()) === 0, 'and dropping asks nothing and does nothing')
    ok(
      JSON.stringify(await names(win)) === JSON.stringify(want),
      'the bin still lists exactly its items after the drop'
    )
    await win.screenshot({ path: join(SHOTS, 'bin-row.png') })
    // The strip is saved on a 400 ms debounce.
    await sleep(900)
  } finally {
    await app?.close()
  }

  // A RESTART brings the bin tab back, in the bin, with its items.
  let again
  try {
    await sleep(900)
    again = await startApp({ env: { ...bin.env, ...NO_INDEX } })
    const w = await again.firstWindow()
    await w.waitForLoadState('domcontentloaded')
    await offscreen(again)
    ok(await until(async () => (await shownDir(w)) === BIN, 15000, 100), `after a restart the tab is back in the bin (${await shownDir(w)})`)
    ok(
      await until(async () => JSON.stringify(await names(w)) === JSON.stringify(['cat.jpg', 'notes', 'todo.txt']), 8000, 100),
      'with its items listed'
    )
  } finally {
    await again?.close()
    rmSync(base, { recursive: true, force: true })
  }
}

/**
 * THE RECYCLE BIN'S LIST (Recycle Bin feature, stage 4; owner, 2026-11-10:
 * newest deleted first). Against a FAKE bin of twelve items on two fake
 * drives (the real bin is never touched): the header reads Name, Original
 * location, Date deleted, Size, Type; the cells say where each item was and
 * when; the default order is newest deleted first; every header sorts, in both
 * directions, with the folders-first rule for Name and Original location and
 * files and folders mixed by Date deleted; a binned folder never opens; the
 * strip is there; nothing in the bin can be searched, renamed, dragged or
 * made; the rows' menu is read-only; an empty bin says so. Screenshots:
 * bin-list.png and bin-list-empty.png.
 */
export async function binListScenario(fixtures) {
  console.log('recycle bin: columns, cells, default and header sorts, read-only keys, the strip, the empty line')
  const base = join(fixtures, 'bin-list')
  rmSync(base, { recursive: true, force: true })
  const home = join(base, 'home')
  mkdirSync(home, { recursive: true })
  writeFileSync(join(home, 'a-file.txt'), 'x\n')
  const bin = fakeBin(join(base, 'fake'))
  const now = Date.now()
  const H = 3600e3
  // dir: which fake drive (0 is C, 1 is D). ago: hours before now.
  const items = [
    { id: 'A01.jpg', name: 'cat.jpg', from: 'C:\\Users\\m\\Pictures', ago: 1, dir: 0, body: 'jpegjpegjpeg' },
    { id: 'A02', name: 'notes', from: 'C:\\Users\\m\\Docs', ago: 2, dir: 0, body: 'dir' },
    { id: 'A03.pdf', name: 'report.pdf', from: 'C:\\Work\\Q3', ago: 5, dir: 0, body: 'pdf' },
    { id: 'A04.txt', name: 'todo.txt', from: 'C:\\Users\\m\\Desktop', ago: 26, dir: 0, body: 'todo' },
    { id: 'A05', name: 'old-logs', from: 'C:\\Temp', ago: 72, dir: 0, body: 'dir' },
    { id: 'A06.md', name: 'readme.md', from: 'C:\\Users\\m\\Docs', ago: 3, dir: 0, body: '# hi' },
    { id: 'B01.png', name: 'holiday.png', from: 'D:\\Photos\\2026', ago: 0.5, dir: 1, body: 'pngpng' },
    { id: 'B02.csv', name: 'data.csv', from: 'D:\\work', ago: 8, dir: 1, body: 'a,b' },
    { id: 'B03', name: 'backup', from: 'D:\\Archive', ago: 200, dir: 1, body: 'dir' },
    { id: 'B04.mp3', name: 'song.mp3', from: 'D:\\Music', ago: 48, dir: 1, body: 'mp3mp3mp3mp3' },
    { id: 'B05.exe', name: 'setup.exe', from: 'D:\\Downloads', ago: 12, dir: 1, body: 'exe' },
    { id: 'B06.docx', name: 'draft.docx', from: 'D:\\work', ago: 4, dir: 1, body: 'docx' }
  ]
  for (const it of items) bin.put(bin.dirs[it.dir], it.id, `${it.from}\\${it.name}`, now - it.ago * H, it.body)
  const BIN = 'shell:RecycleBinFolder'
  const list = '[data-testid="browse-list"]'
  const cells = (win) =>
    win.evaluate(
      (sel) =>
        [...document.querySelectorAll(`${sel} .browse-row`)].map((r) => ({
          name: r.querySelector('.browse-name-text')?.textContent ?? '',
          from: r.querySelector('.browse-column-from')?.textContent ?? null,
          fromTitle: r.querySelector('.browse-column-from')?.getAttribute('title') ?? null,
          deleted: r.querySelector('.browse-column-deleted')?.textContent ?? null,
          size: r.querySelector('.browse-column-size')?.textContent ?? null,
          type: r.querySelector('.browse-column-type')?.textContent ?? null,
          draggable: r.getAttribute('draggable')
        })),
      list
    )
  const order = async (win) => (await cells(win)).map((c) => c.name)
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
  const isDir = (it) => it.body === 'dir'
  const folderFirst = (cmp) => (a, b) => (isDir(b) - isDir(a)) || cmp(a, b)
  const byName = (a, b) => collator.compare(a.name, b.name)
  const byFrom = (a, b) => collator.compare(a.from, b.from) || byName(a, b)
  const byAgo = (a, b) => a.ago - b.ago || byName(a, b)
  const names = (arr) => arr.map((i) => i.name)
  const want = {
    newest: names([...items].sort(byAgo)),
    oldest: names([...items].sort((a, b) => byAgo(b, a) || byName(a, b))),
    nameAsc: names([...items].sort(folderFirst(byName))),
    nameDesc: names([...items].sort(folderFirst((a, b) => byName(b, a)))),
    fromAsc: names([...items].sort(folderFirst(byFrom))),
    // A tie keeps the list's own rule: folders by name ascending, files with the direction.
    fromDesc: names(
      [...items].sort(
        folderFirst((a, b) => collator.compare(b.from, a.from) || (isDir(a) ? byName(a, b) : byName(b, a)))
      )
    )
  }
  const header = (win, label) => win.locator(`.browse-columns button[aria-label^="Sort by ${label.toLowerCase()}"]`)
  const sameOrder = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  const settle = async (win, wanted, what) => {
    const got = await until(async () => sameOrder(await order(win), wanted), 5000, 100)
    ok(got, `${what} (${JSON.stringify(await order(win))})`)
  }
  let app
  let win
  try {
    ;({ app, win } = await launchWith({ ...bin.env, ...NO_INDEX }, join(home, 'a-file.txt')))
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector(`${list} .browse-row`, { timeout: 10000 })
    await typePath(win, 'Recycle Bin')
    ok(await until(async () => (await shownDir(win)) === BIN, 8000, 50), 'typing Recycle Bin opens the bin')
    ok(await until(async () => (await order(win)).length === items.length, 8000, 100), `the list holds the ${items.length} items`)

    // THE HEADER: five columns in this order, none of the folder list's.
    const heads = await win.locator('.folder-browser .browse-columns button').allTextContents()
    ok(
      JSON.stringify(heads.map((h) => h.trim())) === JSON.stringify(['Name', 'Original location', 'Date deleted', 'Size', 'Type']),
      `the header reads Name, Original location, Date deleted, Size, Type (${JSON.stringify(heads)})`
    )
    // THE CELLS: where it was (the folder only, the full path as the title), when, how big, what.
    const rows = await cells(win)
    const cat = rows.find((r) => r.name === 'cat.jpg')
    ok(cat?.from === 'C:\\Users\\m\\Pictures', `Original location is the folder only (${cat?.from})`)
    ok(cat?.fromTitle === 'C:\\Users\\m\\Pictures\\cat.jpg', `and its title is the full original path (${cat?.fromTitle})`)
    ok(/\d/.test(cat?.deleted ?? '') && (cat?.deleted ?? '').length > 4, `Date deleted is a date (${cat?.deleted})`)
    ok(cat?.size === '12 B', `Size is the record's number (${cat?.size})`)
    ok(/jpe?g/i.test(cat?.type ?? ""), `Type is read from the ORIGINAL name (${cat?.type})`)
    const notes = rows.find((r) => r.name === 'notes')
    ok(notes?.type === 'Folder' && notes?.from === 'C:\\Users\\m\\Docs', `a binned folder reads Folder and its place (${notes?.type}, ${notes?.from})`)
    ok(rows.every((r) => r.draggable === 'false'), 'no row can be dragged out')
    ok(
      rows.every((r) => !/\$R|\$I/.test(r.name)),
      'no row shows a $R or $I name'
    )

    // THE DEFAULT: newest deleted first, folders and files mixed.
    await settle(win, want.newest, 'the default order is newest deleted first')
    ok(
      (await header(win, 'Date deleted').getAttribute('aria-label'))?.includes('descending'),
      'and the Date deleted header says descending'
    )

    // EACH HEADER SORTS, both ways.
    await header(win, 'Date deleted').click()
    await settle(win, want.oldest, 'Date deleted again turns it round, oldest first')
    await header(win, 'Original location').click()
    await settle(win, want.fromAsc, 'Original location sorts by place, folders first, ties by name')
    await header(win, 'Original location').click()
    await settle(win, want.fromDesc, 'and again the other way')
    await header(win, 'Name').click()
    await settle(win, want.nameAsc, 'Name sorts, folders first')
    await header(win, 'Name').click()
    await settle(win, want.nameDesc, 'and again the other way')
    await header(win, 'Date deleted').click()
    await settle(win, want.newest, 'a first click on Date deleted is newest first')
    // Size and Type: the click marks the header and the order changes.
    const before = await order(win)
    await header(win, 'Size').click()
    ok((await header(win, 'Size').getAttribute('aria-label'))?.includes('ascending'), 'Size sorts ascending on a first click')
    const sizes = (await cells(win)).filter((r) => r.type !== 'Folder').map((r) => r.size)
    ok(sizes.length > 2 && !sameOrder(await order(win), before), `and the files come in size order (${JSON.stringify(sizes)})`)
    await header(win, 'Type').click()
    ok((await header(win, 'Type').getAttribute('aria-label'))?.includes('ascending'), 'Type sorts too')
    await header(win, 'Date deleted').click()
    await settle(win, want.newest, 'back to newest first')

    // A BINNED FOLDER HAS NO OPEN: a double-click and Enter leave the bin where it is.
    const folderRow = win.locator(`${list} .browse-row`, { hasText: 'notes' }).first()
    await folderRow.dblclick()
    await sleep(500)
    ok((await shownDir(win)) === BIN, 'a double-click on a binned folder opens nothing')
    await win.keyboard.press('Enter')
    await sleep(500)
    ok((await shownDir(win)) === BIN && (await win.locator('[role="dialog"]').count()) === 0, 'neither does Enter')

    // THE STRIP: three buttons, Restore and Delete off until something is marked.
    const strip = win.locator('[data-bin-strip]')
    ok((await strip.count()) === 1, 'the strip is there')
    const verbs = await strip.locator('button').evaluateAll((bs) => bs.map((b) => [b.getAttribute('data-bin-verb'), b.textContent.trim(), b.disabled]))
    ok(
      JSON.stringify(verbs.map((v) => v[1])) === JSON.stringify(['Restore', 'Delete permanently', 'Empty Recycle Bin']),
      `its buttons are Restore, Delete permanently, Empty Recycle Bin (${JSON.stringify(verbs)})`
    )
    ok(verbs[2][2] === false, 'Empty is on: the bin holds items')
    ok(verbs[0][2] === false, 'Restore is on with the folder row picked')
    await win.keyboard.press('Control+Shift+a')
    await win.keyboard.press('Escape')
    await sleep(200)

    // NO SEARCH, NO WRITE: the keys and buttons that make or change things stand down.
    ok((await win.locator('[data-testid="browse-search-button"]').count()) === 0, 'there is no search button in the bin')
    await win.locator(list).focus()
    await win.keyboard.press('Control+f')
    await sleep(300)
    ok((await win.locator('[role="dialog"]').count()) === 0 && (await win.locator('input[aria-label*="earch"]').count()) === 0, 'Ctrl+F opens no search')
    await win.locator(`${list} .browse-row`, { hasText: 'todo.txt' }).first().click()
    await win.keyboard.press('Control+Shift+n')
    await win.keyboard.press('F2')
    await win.keyboard.press('Control+v')
    await sleep(500)
    ok((await win.locator('[role="dialog"]').count()) === 0, 'New folder, Rename and Paste open nothing')
    ok((await order(win)).length === items.length, 'and add nothing to the list')
    ok(
      items.every((it) => existsSync(join(bin.dirs[it.dir], `$R${it.id}`)) && existsSync(join(bin.dirs[it.dir], `$I${it.id}`))),
      'every pair is still on disk: no key changed the bin'
    )

    // THE ROW MENU: read-only. A file: Open, Show in preview, Copy original path; a folder: Copy original path.
    const menuOf = async (name) => {
      await win.locator(`${list} .browse-row`, { hasText: name }).first().click({ button: 'right' })
      await win.waitForSelector('[role="menu"]', { timeout: 5000 })
      // The label without its key hint ("OpenEnter" is Open, hint Enter).
      const labels = await win.evaluate(() => [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map((e) => e.textContent.trim().replace(/Enter$/, '')))
      await win.keyboard.press('Escape')
      await until(async () => (await win.locator('[role="menu"]').count()) === 0, 3000, 50)
      return labels
    }
    const fileMenu = await menuOf('todo.txt')
    ok(JSON.stringify(fileMenu) === JSON.stringify(['Open', 'Show in preview', 'Restore', 'Copy original path', 'Delete permanently']), `a file's menu has Restore and Delete permanently and no write verb of an ordinary row (${JSON.stringify(fileMenu)})`)
    const folderMenu = await menuOf('old-logs')
    ok(JSON.stringify(folderMenu) === JSON.stringify(['Restore', 'Copy original path', 'Delete permanently']), `a folder's menu is Restore, Copy original path, Delete permanently, never Open (${JSON.stringify(folderMenu)})`)

    // THE LOOK: screenshot, to be LOOKED at.
    await win.locator(`${list} .browse-row`, { hasText: 'cat.jpg' }).first().click()
    await win.screenshot({ path: join(SHOTS, 'bin-list.png') })
    await sleep(900)
  } finally {
    await app?.close()
  }

  // AN EMPTY BIN says so, and Empty is off.
  const empty = fakeBin(join(base, 'fake-empty'))
  let again
  try {
    ;({ app: again, win } = await launchWith({ ...empty.env, ...NO_INDEX }, join(home, 'a-file.txt')))
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector(`${list} .browse-row`, { timeout: 10000 })
    await typePath(win, 'Recycle Bin')
    ok(await until(async () => (await shownDir(win)) === BIN, 8000, 50), 'an empty bin opens too')
    ok(
      await until(async () => ((await win.locator(`${list} .browse-message`).textContent().catch(() => '')) ?? '').trim() === 'The Recycle Bin is empty.', 6000, 100),
      `it says The Recycle Bin is empty. (${await win.locator(`${list} .browse-message`).textContent().catch(() => '')})`
    )
    ok(await win.locator('[data-bin-verb="empty"]').isDisabled(), 'and Empty Recycle Bin is off')
    ok(await win.locator('[data-bin-verb="restore"]').isDisabled(), 'with Restore off too')
    await win.screenshot({ path: join(SHOTS, 'bin-list-empty.png') })
  } finally {
    await again?.close()
    rmSync(base, { recursive: true, force: true })
  }
}

/**
 * VIEWING A BINNED FILE (Recycle Bin feature, stage 4, D12). Read-only, through
 * a wall grant for exactly the entries the listing returned: a binned .txt and
 * .png preview in the pane, Enter opens the text in the full viewer under its
 * ORIGINAL name, the editor cannot type or save, a kind Prism cannot show gets
 * its card with the original location and no Open, a request for the `$I`
 * file and for a path outside the grant is refused, and the app's own bin
 * folders (`__prismBinDirs`) are exactly the seam's: the real bin was not read.
 */
export async function binViewScenario(fixtures) {
  console.log('recycle bin: preview, open read-only, the wall, and the real bin never read')
  const base = join(fixtures, 'bin-view')
  rmSync(base, { recursive: true, force: true })
  const home = join(base, 'home')
  mkdirSync(home, { recursive: true })
  writeFileSync(join(home, 'a-file.txt'), 'x\n')
  const outside = join(base, 'outside')
  mkdirSync(outside, { recursive: true })
  writeFileSync(join(outside, 'secret.txt'), 'not in the grant')
  const bin = fakeBin(join(base, 'fake'), ['C'])
  const now = Date.now()
  const text = 'hello from the bin\nline two\n'
  bin.put(bin.dirs[0], 'V01.txt', 'C:\\Users\\m\\Docs\\note.txt', now - 3600e3, text)
  // A real, valid picture (64 x 48), written as the $R body.
  const png = greyPng(64, 48)
  const pngDir = bin.dirs[0]
  bin.put(pngDir, 'V02.png', 'C:\\Users\\m\\Pictures\\pic.png', now - 7200e3, 'x')
  writeFileSync(join(pngDir, '$RV02.png'), png)
  bin.put(bin.dirs[0], 'V03.zzqq', 'C:\\Users\\m\\Stuff\\odd.zzqq', now - 9000e3, 'odd bytes')
  const BIN = 'shell:RecycleBinFolder'
  const list = '[data-testid="browse-list"]'
  const rowOf = (win, name) => win.locator(`${list} .browse-row`, { hasText: name }).first()
  let app
  let win
  try {
    ;({ app, win } = await launchWith({ ...bin.env, ...NO_INDEX }, join(home, 'a-file.txt')))
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector(`${list} .browse-row`, { timeout: 10000 })

    // THE REAL BIN WAS NEVER READ: the app's bin folders are the seam's.
    const dirs = await app.evaluate(async () => (await globalThis.__prismBinDirs?.()) ?? null)
    ok(JSON.stringify(dirs) === JSON.stringify(bin.dirs), `the app reads exactly the seam's bin folders (${JSON.stringify(dirs)})`)

    await typePath(win, 'Recycle Bin')
    ok(await until(async () => (await shownDir(win)) === BIN, 8000, 50), 'the bin opens')
    await rowOf(win, 'note.txt').waitFor({ timeout: 8000 })

    // PREVIEW IN THE PANE: a text file, then a picture.
    // The profile is shared by scenarios: only switch the pane on when it is off.
    const paneButton = win.locator('[data-testid="folder-browser"] button[aria-label="Preview pane"]').first()
    if ((await paneButton.getAttribute('aria-pressed')) !== 'true') await paneButton.click()
    await rowOf(win, 'note.txt').click()
    // The editors that show the binned text (another tab's editor is not ours).
    const binEditors = () =>
      win.evaluate(() =>
        [...document.querySelectorAll('.cm-content')]
          .filter((c) => c.textContent.includes('hello from the bin'))
          .map((c) => c.getAttribute('contenteditable'))
      )
    ok(
      await until(async () => (await binEditors()).length >= 1, 10000, 150),
      'a binned .txt previews in the pane with its text'
    )
    ok(
      (await binEditors()).every((e) => e === 'false'),
      `and the pane cannot edit it (${JSON.stringify(await binEditors())})`
    )
    await rowOf(win, 'pic.png').click()
    ok(
      await until(
        () =>
          win.evaluate(() => {
            const img = document.querySelector('[data-browse-preview] img')
            return !!img && img.naturalWidth > 0
          }),
        10000,
        150
      ),
      'a binned .png previews in the pane as a picture'
    )
    await win.screenshot({ path: join(SHOTS, 'bin-view-preview.png') })

    // THE WALL: the picture's own url loads; a $I record and a path outside the grant do not.
    const status = (path) =>
      win.evaluate(async (p) => {
        try {
          const r = await fetch(window.prism.mediaUrl(p))
          return r.status
        } catch {
          return 'refused'
        }
      }, path)
    const granted = await status(join(bin.dirs[0], '$RV02.png'))
    ok(granted === 200 || granted === 206, `a granted $R entry is served (${granted})`)
    const info = await status(join(bin.dirs[0], '$IV02.png'))
    ok(info !== 200 && info !== 206, `the $I record of the same item is refused (${info})`)
    const away = await status(join(outside, 'secret.txt'))
    ok(away !== 200 && away !== 206, `a path outside the grant is refused (${away})`)
    const readOf = (path) => win.evaluate((p) => window.prism.readText(p), path)
    const t1 = await readOf(join(bin.dirs[0], '$RV01.txt'))
    ok(JSON.stringify(t1).includes('hello from the bin'), 'file:text reads a granted entry')
    const t2 = await readOf(join(bin.dirs[0], '$IV01.txt'))
    ok(!JSON.stringify(t2).includes('C:\\\\Users'), 'file:text refuses its $I record')

    // ENTER OPENS IT IN THE VIEWER, under its ORIGINAL name, read-only.
    await rowOf(win, 'note.txt').click()
    await win.locator(list).focus()
    await win.keyboard.press('Enter')
    await win.waitForSelector('.cm-content', { timeout: 10000 })
    ok(
      await until(async () => ((await win.textContent('.cm-content')) ?? '').includes('hello from the bin'), 8000, 150),
      'Enter opens the binned text in the viewer'
    )
    const title = await win.locator('.browse-viewer-toolbar').textContent()
    ok(/note\.txt/.test(title ?? '') && !/\$R/.test(title ?? ''), `the viewer is titled with the original name (${title})`)
    ok(
      (await binEditors()).length >= 1 && (await binEditors()).every((e) => e === 'false'),
      `the editor is not editable (${JSON.stringify(await binEditors())})`
    )
    await win.locator('.cm-line').first().click()
    await win.keyboard.type('zzz')
    await win.keyboard.press('Control+s')
    await sleep(600)
    ok(!((await win.textContent('.cm-content')) ?? '').includes('zzz'), 'typing changes nothing')
    ok((await win.locator('[aria-label="Unsaved changes"]').count()) === 0, 'no unsaved dot')
    ok(readFileSync(join(bin.dirs[0], '$RV01.txt'), 'utf8') === text, 'Ctrl+S wrote nothing: the binned file is byte for byte as it was')
    await win.screenshot({ path: join(SHOTS, 'bin-view-viewer.png') })
    await toList(win)
    ok(await until(async () => (await shownDir(win)) === BIN, 6000, 100), 'Back returns to the bin list')

    // A KIND PRISM CANNOT SHOW: its card says where it was deleted from and has no Open.
    await rowOf(win, 'odd.zzqq').click()
    await win.locator(list).focus()
    await win.keyboard.press('Enter')
    ok(
      await until(async () => ((await win.locator('[data-bin-from]').textContent().catch(() => '')) ?? '').includes('C:\\Users\\m\\Stuff'), 8000, 150),
      'an unknown kind shows its card with Deleted from <original folder>'
    )
    const buttons = await win.evaluate(() => [...document.querySelectorAll('button')].map((b) => b.textContent.trim()))
    ok(!buttons.includes('Open'), 'and the card has no Open button: nothing is handed to Windows')
    await toList(win)
  } finally {
    await app?.close()
    rmSync(base, { recursive: true, force: true })
  }
}

/* ===== THE RECYCLE BIN'S ACTIONS (Recycle Bin feature, stage 5) =====
 * Restore, Delete permanently, Empty and undo, each against a FAKE bin under
 * the scenario's own fixtures (fakeBin: PRISM_E2E_BIN_DIRS, --e2e only). The
 * owner's real bin is never read, restored from, deleted from or emptied: the
 * app's own deletes land in the fake bin too, and undo's PowerShell fallback is
 * refused under the seam (binRoots.shellBinAllowed). */
const BIN_ID = 'shell:RecycleBinFolder'
const BIN_QUICK = '.folder-browser .browse-places section[aria-label="Quick access"]'
const binNames = (win) =>
  win.evaluate(
    (sel) => [...document.querySelectorAll(`${sel} .browse-row .browse-name-text`)].map((e) => e.textContent).sort(),
    BIN_LIST
  )
const binRowOf = (win, name) =>
  win
    .locator(`${BIN_LIST} .browse-row`)
    .filter({ has: win.locator('.browse-name-text', { hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) })
    .first()
const binDialogText = async (win) =>
  ((await binDialog(win).textContent({ timeout: 1000 }).catch(() => '')) ?? '').replace(/\s+/g, ' ').trim()
const binVerb = (win, verb) => win.locator(`[data-bin-strip] [data-bin-verb="${verb}"]`)
const binVerbText = async (win, verb) => ((await binVerb(win, verb).textContent()) ?? '').trim()
const binDialogUp = (win, re, ms = 6000) => until(async () => re.test(await binDialogText(win)), ms, 100)
const binNoDialog = (win, ms = 4000) => until(async () => (await binDialog(win).count()) === 0, ms, 100)
const selectedNames = (win) =>
  win.evaluate(
    (l) =>
      [...document.querySelectorAll(`${l} [data-browse-path][aria-selected="true"]`)].map(
        (r) => /[^\\]*$/.exec(r.getAttribute('data-browse-path') ?? '')?.[0]
      ),
    BIN_LIST
  )
const binIsGone = (dir, id) => !existsSync(join(dir, `$R${id}`)) && !existsSync(join(dir, `$I${id}`))

/** Type the bin into the address field and wait for it (and `count` rows, when given). */
async function binOpen(win, count) {
  await typePath(win, 'Recycle Bin')
  ok(await until(async () => (await shownDir(win)) === BIN_ID, 8000, 50), 'the bin opens')
  if (count !== undefined)
    ok(await until(async () => (await binNames(win)).length === count, 8000, 100), `the bin lists ${count} items (${JSON.stringify(await binNames(win))})`)
}

/**
 * RESTORE (stage 5, D13; owner, 2026-11-10). A fake bin of five items on two
 * fake drives: one file back to its place (nothing asked, the pair leaves the
 * bin and the list), a folder with its contents and a file whose folder is gone
 * (made again) restored together under "Restore 2 items", the item left behind
 * untouched, the row menu's Restore, and what landed marked in the original
 * folder. Screenshot bin-restore-strip.png.
 */
export async function binRestoreScenario(fixtures) {
  console.log('recycle bin: Restore puts files and folders back, makes the missing folder, marks what landed')
  const base = join(fixtures, 'bin-restore')
  rmSync(base, { recursive: true, force: true })
  const home = join(base, 'home')
  const orig = join(base, 'orig')
  mkdirSync(home, { recursive: true })
  mkdirSync(orig, { recursive: true })
  writeFileSync(join(home, 'a-file.txt'), 'x\n')
  const bin = fakeBin(join(base, 'fake'))
  const now = Date.now()
  bin.put(bin.dirs[0], 'R01.txt', join(orig, 'f.txt'), now - 1000, 'file body')
  bin.put(bin.dirs[0], 'R02', join(orig, 'docs'), now - 2000, 'dir')
  writeFileSync(join(bin.dirs[0], '$RR02', 'in.txt'), 'inside')
  bin.put(bin.dirs[1], 'R03.txt', join(orig, 'newdir', 'sub', 'x.txt'), now - 3000, 'deep')
  bin.put(bin.dirs[1], 'R04.txt', join(orig, 'stay.txt'), now - 4000, 'stay')
  bin.put(bin.dirs[1], 'R05.txt', join(orig, 'm.txt'), now - 5000, 'mark me')
  let app
  let win
  try {
    ;({ app, win } = await binApp(bin, home))
    await binOpen(win, 5)

    // ONE FILE: back at its original path, nothing asked, the pair leaves the bin and the list.
    await binRowOf(win, 'f.txt').click()
    ok((await binVerbText(win, 'restore')) === 'Restore', `one row marked: the strip says Restore (${await binVerbText(win, 'restore')})`)
    await binVerb(win, 'restore').click()
    ok(await until(() => existsSync(join(orig, 'f.txt')), 8000, 100), 'f.txt is back at its original path')
    ok(readFileSync(join(orig, 'f.txt'), 'utf8') === 'file body', 'with its contents')
    ok(binIsGone(bin.dirs[0], 'R01.txt'), 'its $R and $I left the bin')
    ok(await until(async () => !(await binNames(win)).includes('f.txt'), 6000, 100), 'its row left the list')
    ok((await binDialog(win).count()) === 0, 'and nothing was asked: there was no clash')

    // A FOLDER AND A FILE WHOSE FOLDER IS GONE, together.
    await binRowOf(win, 'docs').click()
    await binRowOf(win, 'x.txt').click({ modifiers: ['Control'] })
    ok((await binVerbText(win, 'restore')) === 'Restore 2 items', `two rows marked: Restore 2 items (${await binVerbText(win, 'restore')})`)
    await win.screenshot({ path: join(SHOTS, 'bin-restore-strip.png') })
    await binVerb(win, 'restore').click()
    ok(
      await until(() => existsSync(join(orig, 'docs', 'in.txt')) && existsSync(join(orig, 'newdir', 'sub', 'x.txt')), 8000, 100),
      'the folder (with what is in it) and the file are back, and the missing folders were made'
    )
    ok(readFileSync(join(orig, 'newdir', 'sub', 'x.txt'), 'utf8') === 'deep', 'the file in the made folder has its contents')
    ok(
      await until(async () => JSON.stringify(await binNames(win)) === JSON.stringify(['m.txt', 'stay.txt']), 6000, 100),
      `the list holds only what stayed (${JSON.stringify(await binNames(win))})`
    )
    ok(existsSync(join(bin.dirs[1], '$RR04.txt')) && existsSync(join(bin.dirs[1], '$IR04.txt')), 'the item left behind is untouched in the bin')

    // THE ROW MENU: Restore, and the delete row last.
    await binRowOf(win, 'm.txt').click({ button: 'right' })
    await win.waitForSelector('[role="menu"]', { timeout: 5000 })
    // The Open row carries its Enter hint after the label.
    const menu = await win.evaluate(() => [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map((e) => e.textContent.trim().replace(/^OpenEnter$/, 'Open')))
    ok(
      JSON.stringify(menu) === JSON.stringify(['Open', 'Show in preview', 'Restore', 'Copy original path', 'Delete permanently']),
      `a file's menu: Open, Show in preview, Restore, Copy original path, Delete permanently (${JSON.stringify(menu)})`
    )
    await win.getByRole('menuitem', { name: 'Restore', exact: true }).click()
    ok(await until(() => existsSync(join(orig, 'm.txt')), 8000, 100), 'the row menu restores too')

    // MARKED WHERE IT LANDS: the original folder shows it selected.
    await typePath(win, orig)
    ok(await until(async () => sameDir(await shownDir(win), orig), 8000, 50), 'to the original folder')
    ok(await until(async () => (await selectedNames(win)).includes('m.txt'), 6000, 100), `what was restored is marked where it landed (${JSON.stringify(await selectedNames(win))})`)
  } finally {
    await app?.close().catch(() => {})
    rmSync(base, { recursive: true, force: true })
  }
}

/**
 * A RESTORE ONTO A TAKEN NAME (stage 5, D13). The existing move question is
 * reused: it names the item, Cancel changes nothing, Keep both lands it as
 * "name (2)", Replace sends what is there to the (fake) bin first. Several
 * clashes ask once for all. A name that is free asks nothing.
 */
export async function binClashScenario(fixtures) {
  console.log('recycle bin: a taken name asks, Cancel changes nothing, Keep both and Replace do what they say')
  const base = join(fixtures, 'bin-clash')
  rmSync(base, { recursive: true, force: true })
  const home = join(base, 'home')
  const orig = join(base, 'orig')
  mkdirSync(home, { recursive: true })
  mkdirSync(orig, { recursive: true })
  writeFileSync(join(home, 'a-file.txt'), 'x\n')
  writeFileSync(join(orig, 'c.txt'), 'existing c')
  writeFileSync(join(orig, 'd.txt'), 'existing d')
  writeFileSync(join(orig, 'e.txt'), 'existing e')
  const bin = fakeBin(join(base, 'fake'))
  const now = Date.now()
  bin.put(bin.dirs[0], 'C01.txt', join(orig, 'c.txt'), now - 1000, 'binned c')
  bin.put(bin.dirs[0], 'C02.txt', join(orig, 'd.txt'), now - 2000, 'binned d')
  bin.put(bin.dirs[0], 'C03.txt', join(orig, 'e.txt'), now - 3000, 'binned e')
  bin.put(bin.dirs[1], 'C04.txt', join(orig, 'free.txt'), now - 4000, 'no clash')
  let app
  let win
  try {
    ;({ app, win } = await binApp(bin, home))
    await binOpen(win, 4)

    // ONE CLASH: the question names the item; Cancel changes nothing.
    await binRowOf(win, 'c.txt').click()
    await binVerb(win, 'restore').click()
    ok(await binDialogUp(win, /c\.txt is already there/), `the move question names the item (${await binDialogText(win)})`)
    const buttons = await binDialog(win).locator('button').allTextContents()
    ok(JSON.stringify(buttons) === JSON.stringify(['Cancel', 'Keep both', 'Replace']), `with Cancel, Keep both, Replace (${JSON.stringify(buttons)})`)
    await win.screenshot({ path: join(SHOTS, 'bin-clash.png') })
    await binAnswer(win, 'Cancel')
    ok(await binNoDialog(win), 'Cancel closes it')
    await sleep(500)
    ok(readFileSync(join(orig, 'c.txt'), 'utf8') === 'existing c', 'the file in the way is untouched')
    ok(!binIsGone(bin.dirs[0], 'C01.txt') && existsSync(join(bin.dirs[0], '$IC01.txt')), 'the binned one is still in the bin')
    ok((await binNames(win)).includes('c.txt'), 'and still listed')

    // KEEP BOTH: name (2).
    await binVerb(win, 'restore').click()
    ok(await binDialogUp(win, /c\.txt is already there/), 'asked again')
    await binAnswer(win, 'Keep both')
    ok(await until(() => existsSync(join(orig, 'c (2).txt')), 8000, 100), 'Keep both lands it as c (2).txt')
    ok(readFileSync(join(orig, 'c (2).txt'), 'utf8') === 'binned c' && readFileSync(join(orig, 'c.txt'), 'utf8') === 'existing c', 'both files keep their contents')
    ok(binIsGone(bin.dirs[0], 'C01.txt'), 'the pair left the bin')

    // SEVERAL CLASHES ASK ONCE; REPLACE sends the old ones to the bin.
    await binRowOf(win, 'd.txt').click()
    await binRowOf(win, 'e.txt').click({ modifiers: ['Control'] })
    await binVerb(win, 'restore').click()
    ok(await binDialogUp(win, /2 names are already taken/), `two clashes ask once (${await binDialogText(win)})`)
    await binAnswer(win, 'Replace')
    ok(
      // The old file is trashed before the binned one is renamed in, so a read can find nothing for a moment.
      await until(() => {
        const read = (n) => { try { return readFileSync(join(orig, n), 'utf8') } catch { return null } }
        return read('d.txt') === 'binned d' && read('e.txt') === 'binned e'
      }, 8000, 100),
      'Replace puts the binned ones in place'
    )
    const inBin = binPairs(bin.dirs[0]).map((n) => readFileSync(join(bin.dirs[0], n), 'utf8')).sort()
    ok(JSON.stringify(inBin) === JSON.stringify(['existing d', 'existing e']), `and the old ones are in the bin, not gone (${JSON.stringify(inBin)})`)
    ok(
      await until(async () => JSON.stringify(await binNames(win)) === JSON.stringify(['d.txt', 'e.txt', 'free.txt']), 6000, 100),
      `the list shows them (${JSON.stringify(await binNames(win))})`
    )

    // A FREE NAME asks nothing.
    await binRowOf(win, 'free.txt').click()
    await binVerb(win, 'restore').click()
    ok(await until(() => existsSync(join(orig, 'free.txt')), 8000, 100), 'a free name is restored')
    ok((await binDialog(win).count()) === 0, 'without a question')
  } finally {
    await app?.close().catch(() => {})
    rmSync(base, { recursive: true, force: true })
  }
}

/**
 * DELETE PERMANENTLY (stage 5, D14). Delete asks the new final question: the
 * wording, Cancel the primary (Enter keeps), Cancel and Enter change nothing,
 * Delete removes the $R (a folder's whole tree) and the $I from disk and
 * restores nothing; several marked say "3 items"; the strip and the row menu
 * ask too; and none of it is on the undo stack. Screenshot bin-delete-dialog.png.
 */
export async function binDeleteScenario(fixtures) {
  console.log('recycle bin: Delete permanently asks in the shared delete question, Cancel keeps, Delete permanently removes for good')
  const base = join(fixtures, 'bin-delete')
  rmSync(base, { recursive: true, force: true })
  const home = join(base, 'home')
  const orig = join(base, 'orig')
  mkdirSync(home, { recursive: true })
  mkdirSync(orig, { recursive: true })
  writeFileSync(join(home, 'a-file.txt'), 'x\n')
  const bin = fakeBin(join(base, 'fake'))
  const now = Date.now()
  bin.put(bin.dirs[0], 'D01.txt', join(orig, 'a.txt'), now - 1000, 'aaa')
  bin.put(bin.dirs[0], 'D02.txt', join(orig, 'b.txt'), now - 2000, 'bbb')
  bin.put(bin.dirs[1], 'D03.txt', join(orig, 'c.txt'), now - 3000, 'ccc')
  bin.put(bin.dirs[1], 'D04', join(orig, 'tree'), now - 4000, 'dir')
  mkdirSync(join(bin.dirs[1], '$RD04', 'deep', 'er'), { recursive: true })
  writeFileSync(join(bin.dirs[1], '$RD04', 'deep', 'er', 'leaf.txt'), 'leaf')
  bin.put(bin.dirs[1], 'D05.txt', join(orig, 'keep.txt'), now - 5000, 'keep')
  let app
  let win
  try {
    ;({ app, win } = await binApp(bin, home))
    await binOpen(win, 5)

    // ONE ITEM: the wording, Cancel the primary.
    await binRowOf(win, 'a.txt').click()
    await win.keyboard.press('Delete')
    ok(await binDialogUp(win, /Delete a\.txt permanently\?/), `Delete opens the final question (${await binDialogText(win)})`)
    const text = await binDialogText(win)
    ok(text === 'Delete a.txt permanently?3 BCancelDelete permanently', `the name and the size, no explaining words (${text})`)
    const buttons = await binDialog(win).locator('button').allTextContents()
    ok(JSON.stringify(buttons) === JSON.stringify(['Cancel', 'Delete permanently']), `Cancel, then Delete permanently (${JSON.stringify(buttons)})`)
    ok((await binDialog(win).getByRole('button', { name: 'Cancel', exact: true }).getAttribute('data-primary')) === 'true', 'Cancel is the default: the safe answer is the one Enter picks')
    ok((await binDialog(win).getByRole('button', { name: 'Delete permanently', exact: true }).getAttribute('data-primary')) === null, 'and Delete permanently is not')
    await win.screenshot({ path: join(SHOTS, 'bin-delete-dialog.png') })
    await win.keyboard.press('Enter')
    ok(await binNoDialog(win), 'Enter closes it')
    await sleep(400)
    ok(existsSync(join(bin.dirs[0], '$RD01.txt')) && existsSync(join(bin.dirs[0], '$ID01.txt')), 'and kept the item: Enter is Cancel')
    await win.keyboard.press('Delete')
    ok(await binDialogUp(win, /Delete a\.txt permanently\?/), 'asked again')
    await binAnswer(win, 'Cancel')
    ok(await binNoDialog(win), 'Cancel closes it')
    await sleep(400)
    ok(existsSync(join(bin.dirs[0], '$RD01.txt')), 'Cancel keeps it too')
    await win.keyboard.press('Delete')
    ok(await binDialogUp(win, /Delete a\.txt permanently\?/), 'asked a third time')
    await binAnswer(win, 'Delete permanently')
    ok(await until(() => binIsGone(bin.dirs[0], 'D01.txt'), 8000, 100), 'Delete removes the $R and the $I from disk')
    ok(!existsSync(join(orig, 'a.txt')), 'and restores nothing')
    ok(await until(async () => !(await binNames(win)).includes('a.txt'), 6000, 100), 'its row left the list')

    // SEVERAL (a file, a file and a folder tree on the other drive): "3 items".
    await binRowOf(win, 'b.txt').click()
    await binRowOf(win, 'c.txt').click({ modifiers: ['Control'] })
    await binRowOf(win, 'tree').click({ modifiers: ['Control'] })
    ok((await binVerbText(win, 'delete')) === 'Delete 3 items permanently', `the strip says Delete 3 items permanently (${await binVerbText(win, 'delete')})`)
    await win.keyboard.press('Delete')
    ok(await binDialogUp(win, /Delete 3 items permanently\?/), `the question counts them (${await binDialogText(win)})`)
    ok(/ 6 B$|6 BCancel/.test(await binDialogText(win)), `and says how big they are together (${await binDialogText(win)})`)
    await binAnswer(win, 'Delete permanently')
    ok(
      await until(() => binIsGone(bin.dirs[0], 'D02.txt') && binIsGone(bin.dirs[1], 'D03.txt') && binIsGone(bin.dirs[1], 'D04'), 8000, 100),
      'all three are gone from disk, the folder with its whole tree'
    )
    ok(await until(async () => JSON.stringify(await binNames(win)) === JSON.stringify(['keep.txt']), 6000, 100), `the list holds only keep.txt (${JSON.stringify(await binNames(win))})`)
    ok(existsSync(join(bin.dirs[1], '$RD05.txt')), 'keep.txt is untouched')

    // THE STRIP AND THE ROW MENU ask too; Cancel keeps.
    await binRowOf(win, 'keep.txt').click()
    await binVerb(win, 'delete').click()
    ok(await binDialogUp(win, /Delete keep\.txt permanently\?/), 'the strip button asks')
    await binAnswer(win, 'Cancel')
    await binRowOf(win, 'keep.txt').click({ button: 'right' })
    await win.waitForSelector('[role="menu"]', { timeout: 5000 })
    const items = await win.evaluate(() => [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map((e) => e.textContent.trim()))
    ok(items[items.length - 1] === 'Delete permanently', `the row menu ends with Delete permanently (${JSON.stringify(items)})`)
    await win.getByRole('menuitem', { name: 'Delete permanently', exact: true }).click()
    ok(await binDialogUp(win, /Delete keep\.txt permanently\?/), 'the menu row asks')
    await binAnswer(win, 'Cancel')
    await sleep(300)
    ok(existsSync(join(bin.dirs[1], '$RD05.txt')), 'and Cancel keeps keep.txt')

    // NOT UNDOABLE: nothing was put on the stack.
    await binRowOf(win, 'keep.txt').click()
    await win.keyboard.press('Control+z')
    ok(await until(async () => /Nothing to undo/.test(await win.locator('body').innerText()), 4000, 100), 'Ctrl+Z has nothing to undo: a permanent delete is not on the stack')
  } finally {
    await app?.close().catch(() => {})
    rmSync(base, { recursive: true, force: true })
  }
}

/**
 * EMPTY RECYCLE BIN (stage 5, D15). Asked from the strip, from the list's empty
 * space and from the sidebar row (the count shown when the bin is open, absent
 * when it is not); Cancel changes nothing; Empty clears the pairs of BOTH fake
 * drives and leaves desktop.ini; the list then says the bin is empty and the
 * strip's Empty is off. Screenshot bin-empty-dialog.png.
 */
export async function binEmptyScenario(fixtures) {
  console.log('recycle bin: Empty asks from the strip, the list and the sidebar, and clears every drive')
  const base = join(fixtures, 'bin-empty')
  rmSync(base, { recursive: true, force: true })
  const home = join(base, 'home')
  const orig = join(base, 'orig')
  mkdirSync(home, { recursive: true })
  mkdirSync(orig, { recursive: true })
  writeFileSync(join(home, 'a-file.txt'), 'x\n')
  const bin = fakeBin(join(base, 'fake'))
  const now = Date.now()
  bin.put(bin.dirs[0], 'E01.txt', join(orig, 'one.txt'), now - 1000, '1')
  bin.put(bin.dirs[0], 'E02', join(orig, 'two'), now - 2000, 'dir')
  bin.put(bin.dirs[0], 'E03.png', join(orig, 'three.png'), now - 3000, '3')
  bin.put(bin.dirs[1], 'E04.txt', join(orig, 'four.txt'), now - 4000, '4')
  bin.put(bin.dirs[1], 'E05.txt', join(orig, 'five.txt'), now - 5000, '5')
  for (const d of bin.dirs) writeFileSync(join(d, 'desktop.ini'), '[.ShellClassInfo]')
  const pairs = () => binPairs(bin.dirs[0]).length + binPairs(bin.dirs[1]).length
  const binRow = (win) => win.locator(`${BIN_QUICK} [data-bin-place]`)
  let app
  let win
  try {
    ;({ app, win } = await binApp(bin, home))
    await binOpen(win, 5)
    ok(await binVerb(win, 'empty').isEnabled(), 'the strip has Empty Recycle Bin on')

    // FROM THE STRIP: the question, with the count; Cancel changes nothing.
    await binVerb(win, 'empty').click()
    ok(await binDialogUp(win, /Empty the Recycle Bin\?/), `the strip asks (${await binDialogText(win)})`)
    const text = await binDialogText(win)
    ok(await binDialogUp(win, /5 items · 4 B/), `the count and the size, from main (${text})`)
    const buttons = await binDialog(win).locator('button').allTextContents()
    ok(JSON.stringify(buttons) === JSON.stringify(['Cancel', 'Empty Recycle Bin']), `Cancel, then Empty Recycle Bin (${JSON.stringify(buttons)})`)
    ok((await binDialog(win).getByRole('button', { name: 'Cancel', exact: true }).getAttribute('data-primary')) === 'true', 'Cancel is the default')
    // THE BAR (#503): one per drive the bin spans. The two fake bins are folders on ONE real drive, so one bar.
    ok(await until(async () => (await win.locator('[data-drive-bar]').count()) === 1, 6000, 100), 'one bar for the one real drive both fake bins sit on')
    const bar = await win.evaluate(() => {
      const el = document.querySelector('[data-drive-bar]')
      const w = (sel) => el.querySelector(sel)?.getBoundingClientRect().width ?? -1
      return {
        drive: el.getAttribute('data-drive'),
        free: el.querySelector('[data-bar-free]')?.textContent,
        freed: el.querySelector('[data-bar-freed-text]')?.textContent,
        stays: w('[data-bar-stays]'),
        freedW: w('[data-bar-freed]'),
        track: el.querySelector('[role="img"]')?.getBoundingClientRect().width ?? -1,
        box: document.querySelector('[data-delete-question]').getBoundingClientRect().toJSON(),
        trackBox: el.querySelector('[role="img"]')?.getBoundingClientRect().toJSON()
      }
    })
    ok(/^[A-Z]:$/.test(bar.drive), `the bar names its drive (${bar.drive})`)
    ok(/ free$/.test(bar.free ?? ''), `the left says how much is free now (${bar.free})`)
    ok(bar.freed === '+4 B', `the right says how much Empty gives back (${bar.freed})`)
    ok(bar.track > 100 && bar.stays >= 0 && bar.freedW >= 0 && bar.stays + bar.freedW <= bar.track + 0.5, `the used and freed parts sit inside the track (${JSON.stringify([bar.stays, bar.freedW, bar.track])})`)
    ok(bar.trackBox.left >= bar.box.left && bar.trackBox.right <= bar.box.right, 'and the track is inside the question box')
    await win.screenshot({ path: join(SHOTS, 'bin-empty-dialog.png') })
    for (const theme of ['paper', 'midnight-hc', 'daylight-hc']) {
      await win.evaluate((v) => {
        localStorage.setItem('prism.style', v)
        window.dispatchEvent(new StorageEvent('storage', { storageArea: localStorage, key: 'prism.style' }))
      }, theme)
      await sleep(400)
      const fits = await win.evaluate(() => {
        const box = document.querySelector('[data-delete-question]').getBoundingClientRect()
        const t = document.querySelector('[data-drive-bar] [role="img"]').getBoundingClientRect()
        return t.left >= box.left && t.right <= box.right && t.height >= 6
      })
      ok(fits, `${theme}: the bar is inside the question and has height`)
      await win.screenshot({ path: join(SHOTS, `bin-empty-dialog-${theme}.png`) })
    }
    await win.evaluate(() => {
      localStorage.setItem('prism.style', 'aurora')
      window.dispatchEvent(new StorageEvent('storage', { storageArea: localStorage, key: 'prism.style' }))
    })
    await binAnswer(win, 'Cancel')
    ok(await binNoDialog(win), 'Cancel closes it')
    await sleep(300)
    ok(pairs() === 5, `and empties nothing (${pairs()} pairs)`)

    // FROM THE LIST'S EMPTY SPACE.
    const box = await win.locator(BIN_LIST).boundingBox()
    await win.locator(BIN_LIST).click({ button: 'right', position: { x: Math.round(box.width / 2), y: Math.round(box.height - 14) } })
    await win.waitForSelector('[role="menu"]', { timeout: 5000 })
    const blank = await win.evaluate(() => [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map((e) => e.textContent.trim()))
    ok(JSON.stringify(blank) === JSON.stringify(['Empty Recycle Bin']), `the list's empty space offers only Empty Recycle Bin (${JSON.stringify(blank)})`)
    await win.getByRole('menuitem', { name: 'Empty Recycle Bin', exact: true }).click()
    ok(await binDialogUp(win, /Empty the Recycle Bin\?/), 'and asks')
    await win.keyboard.press('Escape')
    ok(await binNoDialog(win), 'Escape cancels it')
    ok(pairs() === 5, 'with nothing emptied')

    // FROM THE SIDEBAR ROW, bin open (count) and bin not open (no count).
    await binRow(win).click({ button: 'right' })
    await win.getByRole('menuitem', { name: 'Empty Recycle Bin', exact: true }).click()
    ok(await binDialogUp(win, /5 items · 4 B/), 'the sidebar row asks with the count and the size while the bin is open')
    await binAnswer(win, 'Cancel')
    await win.locator(`${BIN_QUICK} [data-known="home"]`).click()
    ok(await until(async () => (await shownDir(win)) !== BIN_ID, 8000, 50), 'to Home, off the bin')
    await binRow(win).click({ button: 'right' })
    await win.getByRole('menuitem', { name: 'Empty Recycle Bin', exact: true }).click()
    ok(await binDialogUp(win, /Empty the Recycle Bin\?/), 'the sidebar row asks from any folder')
    ok(await binDialogUp(win, /5 items · 4 B/), `the same count and size when the bin is not on screen: main counts it (${await binDialogText(win)})`)
    await binAnswer(win, 'Empty Recycle Bin')
    ok(await until(() => pairs() === 0, 10000, 100), 'Empty clears the pairs of both fake drives')
    // The $R goes first and its $I a moment later, so wait for the folders to settle.
    ok(await until(() => readdirSync(bin.dirs[0]).join() === 'desktop.ini' && readdirSync(bin.dirs[1]).join() === 'desktop.ini', 5000, 100), 'and leaves desktop.ini alone, nothing else')
    ok(!existsSync(join(orig, 'one.txt')), 'nothing was restored')
    await binOpen(win)
    ok(await until(async () => ((await win.locator(BIN_LIST).innerText().catch(() => '')) ?? '').includes('The Recycle Bin is empty.'), 6000, 100), 'the bin says it is empty')
    ok(await binVerb(win, 'empty').isDisabled(), 'and the strip\'s Empty is off')
    await win.screenshot({ path: join(SHOTS, 'bin-empty.png') })
  } finally {
    await app?.close().catch(() => {})
    rmSync(base, { recursive: true, force: true })
  }
}

/**
 * A BINNED FOLDER HOLDING AN .asar IS DELETED (owner, 2026-11-11: "4 of 4
 * could not be deleted", an installed Electron app and two node projects in
 * the bin). Electron's fs reads an .asar file as a folder, so the recursive
 * remove failed on it and left only the .asar behind. Against a FAKE bin:
 * three binned folders, each holding an .asar where the owner's did, plus a
 * file. Delete permanently on two removes them whole, and Empty removes the
 * third.
 */
export async function binAsarScenario(fixtures) {
  console.log('recycle bin: folders holding an .asar are deleted permanently and by Empty')
  const base = join(fixtures, 'bin-asar')
  rmSync(base, { recursive: true, force: true })
  const home = join(base, 'home')
  const orig = join(base, 'orig')
  mkdirSync(home, { recursive: true })
  mkdirSync(orig, { recursive: true })
  writeFileSync(join(home, 'a-file.txt'), 'x\n')
  const bin = fakeBin(join(base, 'fake'))
  const now = Date.now()
  const app1 = { 'package.json': '{"name":"stable"}', 'main.js': 'm'.repeat(400) }
  bin.put(bin.dirs[0], 'A01', join(orig, 'PrismTerminalStable'), now - 1000, 'dir')
  writeAsar(join(bin.dirs[0], '$RA01', 'resources', 'app.asar'), app1)
  bin.put(bin.dirs[0], 'A02', join(orig, 'project-one'), now - 2000, 'dir')
  writeAsar(join(bin.dirs[0], '$RA02', 'node_modules', 'electron', 'dist', 'resources', 'default_app.asar'), app1)
  writeFileSync(join(bin.dirs[0], '$RA02', 'package.json'), '{}')
  bin.put(bin.dirs[1], 'A03', join(orig, 'project-two'), now - 3000, 'dir')
  writeAsar(join(bin.dirs[1], '$RA03', 'dist', 'win-unpacked', 'resources', 'app.asar'), app1)
  bin.put(bin.dirs[1], 'A04.txt', join(orig, 'note.txt'), now - 4000, 'note')
  const pairs = () => binPairs(bin.dirs[0]).length + binPairs(bin.dirs[1]).length
  let app
  let win
  try {
    ;({ app, win } = await binApp(bin, home))
    await binOpen(win, 4)
    // Let the bin's sizes be counted first: the count walks into the folders,
    // and that walk is what used to open (and hold) each .asar as an archive.
    await sleep(1500)

    await binRowOf(win, 'PrismTerminalStable').click()
    await binRowOf(win, 'project-one').click({ modifiers: ['Control'] })
    await win.keyboard.press('Delete')
    ok(await binDialogUp(win, /Delete 2 items permanently\?/), `asks for the two folders (${await binDialogText(win)})`)
    await binAnswer(win, 'Delete permanently')
    ok(
      await until(() => binIsGone(bin.dirs[0], 'A01') && binIsGone(bin.dirs[0], 'A02'), 10000, 100),
      `both folders are gone from disk, .asar and all (left: ${JSON.stringify(readdirSync(bin.dirs[0]))})`
    )
    ok(!/could not be deleted/.test(await win.locator('body').innerText()), 'and nothing says it could not be deleted')
    ok(await until(async () => (await binNames(win)).length === 2, 6000, 100), `two rows are left (${JSON.stringify(await binNames(win))})`)

    await binVerb(win, 'empty').click()
    ok(await binDialogUp(win, /Empty the Recycle Bin\?/), 'Empty asks')
    await binAnswer(win, 'Empty Recycle Bin')
    ok(await until(() => pairs() === 0, 10000, 100), `Empty clears the rest (${pairs()} pairs left)`)
    ok(
      await until(() => !existsSync(join(bin.dirs[1], '$RA03')), 5000, 100),
      `the folder holding dist\\win-unpacked\\resources\\app.asar is gone too (left: ${JSON.stringify(readdirSync(bin.dirs[1]))})`
    )
    ok(!/could not be deleted/.test(await win.locator('body').innerText()), 'and Empty did not say any could not be deleted')
  } finally {
    await app?.close().catch(() => {})
    rmSync(base, { recursive: true, force: true })
  }
}

/**
 * UNDO OF A RESTORE (stage 5, D18): the exact mirror of a delete. Delete a file
 * with Prism (it lands in the fake bin), restore it from the bin view, Ctrl+Z
 * puts it back in the bin, Ctrl+Z again restores it through the old path,
 * Ctrl+Y twice walks forward again. After an Empty, undoing the delete says the
 * existing "emptied" text.
 */
export async function binUndoScenario(fixtures) {
  console.log('recycle bin: undo of a restore puts it back in the bin, and meets the old undo')
  const base = join(fixtures, 'bin-undo')
  rmSync(base, { recursive: true, force: true })
  const orig = join(base, 'orig')
  mkdirSync(orig, { recursive: true })
  writeFileSync(join(orig, 'notes.txt'), 'notes')
  writeFileSync(join(orig, 'u.txt'), 'undo me')
  const bin = fakeBin(join(base, 'fake'), ['C'])
  const dir = bin.dirs[0]
  const u = join(orig, 'u.txt')
  const inBin = () => binPairs(dir).filter((n) => readFileSync(join(dir, n), 'utf8') === 'undo me').length
  let app
  let win
  try {
    ;({ app, win } = await binApp(bin, orig, {}, join(orig, 'notes.txt')))
    await explorerAt(win, orig)
    ok(await until(async () => (await win.locator(`${BIN_LIST} [data-browse-path$="u.txt" i]`).count()) === 1, 10000), `the folder lists u.txt (${await shownDir(win)})`)

    // DELETE WITH PRISM: it lands in the FAKE bin.
    await win.locator(`${BIN_LIST} [data-browse-path$="u.txt" i] .browse-name-text`).click()
    await win.keyboard.press('Delete')
    await win.waitForSelector('[role="dialog"]', { timeout: 5000 })
    await binAnswer(win, 'Delete')
    ok(await until(() => !existsSync(u) && inBin() === 1, 10000, 100), 'Prism deleted u.txt into the fake bin, not the real one')

    // RESTORE FROM THE BIN VIEW.
    await binOpen(win)
    ok(await until(async () => (await binNames(win)).includes('u.txt'), 8000, 100), 'the bin lists u.txt')
    await binRowOf(win, 'u.txt').click()
    await binVerb(win, 'restore').click()
    ok(await until(() => existsSync(u) && inBin() === 0, 8000, 100), 'Restore puts u.txt back')
    ok(await until(async () => !(await binNames(win)).includes('u.txt'), 6000, 100), 'and the row leaves the bin list')

    // CTRL+Z: back into the bin.
    await win.locator(BIN_LIST).focus()
    await win.keyboard.press('Control+z')
    ok(await until(() => !existsSync(u) && inBin() === 1, 10000, 100), 'Ctrl+Z puts it back in the bin (the restore is undone)')
    ok(await until(async () => (await binNames(win)).includes('u.txt'), 8000, 100), 'and the bin view lists it again')
    ok(await until(async () => /Undid restoring u\.txt/.test(await win.locator('body').innerText()), 4000, 100), 'the quiet line says "Undid restoring u.txt"')
    // CTRL+Z AGAIN: the old delete is undone through the old path.
    await sleep(500)
    await win.keyboard.press('Control+z')
    ok(await until(() => existsSync(u) && inBin() === 0, 10000, 100), 'Ctrl+Z again restores it through the old undo (the delete is undone)')
    // CTRL+Y TWICE: forward again.
    await sleep(500)
    await win.keyboard.press('Control+y')
    ok(await until(() => !existsSync(u) && inBin() === 1, 10000, 100), 'Ctrl+Y deletes it again')
    await sleep(500)
    await win.keyboard.press('Control+y')
    ok(await until(() => existsSync(u) && inBin() === 0, 10000, 100), 'Ctrl+Y again restores it again')

    // AFTER AN EMPTY: undoing the delete says the existing "emptied" text.
    await sleep(500)
    await win.keyboard.press('Control+z')
    ok(await until(() => !existsSync(u) && inBin() === 1, 10000, 100), 'Ctrl+Z puts it back in the bin once more')
    await binVerb(win, 'empty').click()
    ok(await binDialogUp(win, /Empty the Recycle Bin\?/), 'Empty asks')
    await binAnswer(win, 'Empty Recycle Bin')
    ok(await until(() => binPairs(dir).length === 0, 10000, 100), 'the bin is emptied')
    await sleep(500)
    await win.keyboard.press('Control+z')
    ok(
      await binDialogUp(win, /Windows would not give those back\. They may have been emptied from the Recycle Bin\./, 10000),
      `undoing the delete says the existing emptied text (${await binDialogText(win)})`
    )
    ok(!existsSync(u), 'and brings nothing back')
  } finally {
    await app?.close().catch(() => {})
    rmSync(base, { recursive: true, force: true })
  }
}

/**
 * UNDO OF A RESTORE INTO A FOLDER NO TAB HAS OPENED (review, 2026-11-10). The
 * usual Restore: the bin is opened straight from the sidebar and the item goes
 * back to a folder nobody browsed this run. Ctrl+Z must still put it back in
 * the bin and Ctrl+Y restore it again; the old guards asked only for folders a
 * tab had visited, so the undo said "1 of 1 could not be moved back".
 */
export async function binUndoAwayScenario(fixtures) {
  console.log('recycle bin: undo of a restore into a folder no tab has opened')
  const base = join(fixtures, 'bin-undo-away')
  rmSync(base, { recursive: true, force: true })
  const home = join(base, 'home')
  const away = join(base, 'away', 'deep')
  mkdirSync(home, { recursive: true })
  mkdirSync(away, { recursive: true })
  writeFileSync(join(home, 'a-file.txt'), 'x\n')
  const bin = fakeBin(join(base, 'fake'), ['C'])
  const dir = bin.dirs[0]
  const target = join(away, 'far.txt')
  bin.put(dir, 'AW1.txt', target, Date.now() - 1000, 'far away')
  const inBin = () => binPairs(dir).filter((n) => readFileSync(join(dir, n), 'utf8') === 'far away').length
  let app
  let win
  try {
    ;({ app, win } = await binApp(bin, home))
    await binOpen(win, 1)
    await binRowOf(win, 'far.txt').click()
    await binVerb(win, 'restore').click()
    ok(await until(() => existsSync(target) && inBin() === 0, 8000, 100), 'Restore puts far.txt back in a folder no tab has opened')
    await win.locator(BIN_LIST).focus()
    await win.keyboard.press('Control+z')
    ok(
      await until(() => !existsSync(target) && inBin() === 1, 10000, 100),
      `Ctrl+Z puts it back in the bin (${JSON.stringify(await binDialogText(win))})`
    )
    ok((await binDialog(win).count()) === 0, 'and nothing says it failed')
    await sleep(500)
    await win.keyboard.press('Control+y')
    ok(
      await until(() => existsSync(target) && inBin() === 0, 10000, 100),
      `Ctrl+Y restores it again (${JSON.stringify(await binDialogText(win))})`
    )
  } finally {
    await app?.close().catch(() => {})
    rmSync(base, { recursive: true, force: true })
  }
}

/**
 * A BIG RESTORE (stage 5, D17). 500 pairs written by the scenario and
 * PRISM_E2E_SLOW_BIN (ms per item, --e2e only) so the job lasts: the loading bar
 * appears after about a second and shows a count, Cancel stops it with
 * "Stopped. Restored N of 500.", what was restored is on disk and the rest is
 * still in the bin and the list.
 */
export async function binBigScenario(fixtures) {
  console.log('recycle bin: a big restore shows the bar with a count, and Cancel stops it where it is')
  const base = join(fixtures, 'bin-big')
  rmSync(base, { recursive: true, force: true })
  const home = join(base, 'home')
  const orig = join(base, 'orig')
  mkdirSync(home, { recursive: true })
  mkdirSync(orig, { recursive: true })
  writeFileSync(join(home, 'a-file.txt'), 'x\n')
  const bin = fakeBin(join(base, 'fake'), ['C'])
  const now = Date.now()
  const N = 500
  for (let i = 0; i < N; i += 1) {
    const id = `B${String(i).padStart(4, '0')}`
    bin.put(bin.dirs[0], `${id}.txt`, join(orig, `f${String(i).padStart(4, '0')}.txt`), now - i * 1000, 'b')
  }
  let app
  let win
  try {
    ;({ app, win } = await binApp(bin, home, { PRISM_E2E_SLOW_BIN: '10' }))
    await typePath(win, 'Recycle Bin')
    ok(await until(async () => (await shownDir(win)) === BIN_ID, 8000, 50), 'the bin opens')
    ok(await until(async () => /500 items/.test(await win.locator('[data-bin-strip]').innerText().catch(() => '')), 10000, 150), 'the strip counts 500 items')
    await win.locator(`${BIN_LIST} .browse-row`).first().click()
    await win.keyboard.press('Control+a')
    ok((await binVerbText(win, 'restore')) === 'Restore 500 items', `Ctrl+A marks them all: ${await binVerbText(win, 'restore')}`)
    const t0 = Date.now()
    await binVerb(win, 'restore').click()
    ok(await win.waitForSelector('[data-busy-bar]', { timeout: 15000 }).then(() => true, () => false), 'the bar appears')
    const late = Date.now() - t0
    ok(late >= 800, `not before about a second (${late} ms)`)
    ok(await until(async () => /^\d+ of 500$/.test((await win.locator('[data-job-count]').textContent().catch(() => '')) ?? '') && (await win.locator('[data-job-title]').textContent().catch(() => '')) === 'Restoring 500 items', 4000, 100), `and shows its title and a count (${await win.locator('[data-job-title]').textContent().catch(() => '')}, ${await win.locator('[data-job-count]').textContent().catch(() => '')})`)
    await win.screenshot({ path: join(SHOTS, 'bin-big.png') })
    await sleep(700)
    await win.locator('[data-busy-cancel]').click()
    ok(await until(async () => (await win.locator('[data-busy-bar]').count()) === 0, 15000, 100), 'Cancel lifts the bar')
    const said = await until(async () => /Stopped\. Restored \d+ of 500\./.test(await win.locator('[data-job-note]').textContent().catch(() => '')), 6000, 100)
    const note = (await win.locator('[data-job-note]').textContent().catch(() => '')) ?? ''
    ok(said, `the quiet line says where it stopped (${note})`)
    const n = Number(/Restored (\d+) of 500/.exec(note)?.[1] ?? -1)
    ok(n > 0 && n < N, `some were restored, not all (${n})`)
    const onDisk = readdirSync(orig).filter((f) => /^f\d{4}\.txt$/.test(f)).length
    ok(onDisk === n, `exactly what the line says is on disk (${onDisk})`)
    ok(binPairs(bin.dirs[0]).length === N - n, `and the rest are still in the bin (${binPairs(bin.dirs[0]).length})`)
    // The same check, with what the strip said last in its failure line: a red
    // run (seen once in a full run, never alone in 18 loaded runs, 2026-11-10)
    // then says whether the list was stale (the old count), empty or still held.
    let stripSaid = ''
    let stripCount = null
    const listed = await until(async () => {
      stripSaid = await win.locator('[data-bin-strip]').innerText().catch(() => '')
      stripCount = await win.locator('[data-bin-strip]').getAttribute('data-bin-count').catch(() => null)
      return stripCount === String(N - n)
    }, 8000, 150)
    const bars = await win.locator('[data-busy-bar]').count().catch(() => -1)
    const rows = await win.locator(`${BIN_LIST} .browse-row`).count().catch(() => -1)
    const width = await win.locator('[data-bin-strip]').evaluate((e) => Math.round(e.getBoundingClientRect().width)).catch(() => -1)
    ok(listed, `and the list still holds them (strip said ${JSON.stringify(stripSaid.replace(/\s+/g, ' ').slice(0, 60))}, count ${stripCount}, want ${N - n}, rows ${rows}, bars ${bars}, ${width} px wide)`)
  } finally {
    await app?.close().catch(() => {})
    rmSync(base, { recursive: true, force: true })
  }
}

/**
 * THE STRIP'S COUNT SURVIVES A NARROW WINDOW (#508). Under 560 px the strip
 * hides its "N items" text (a container query, like the zip strip), so a check
 * that reads the strip's innerText sees no count while the list is right. The
 * strip carries the count as data-bin-count, and the check reads that.
 */
export async function binNarrowScenario(fixtures) {
  console.log('recycle bin: the strip keeps its count as data when a narrow window hides the text')
  const base = join(fixtures, 'bin-narrow')
  rmSync(base, { recursive: true, force: true })
  const home = join(base, 'home')
  const orig = join(base, 'orig')
  mkdirSync(home, { recursive: true })
  mkdirSync(orig, { recursive: true })
  writeFileSync(join(home, 'a-file.txt'), 'x\n')
  const bin = fakeBin(join(base, 'fake'))
  const now = Date.now()
  for (let i = 0; i < 7; i += 1) bin.put(bin.dirs[0], `N${i}.txt`, join(orig, `n${i}.txt`), now - i * 1000, 'n')
  let app
  let win
  try {
    ;({ app, win } = await binApp(bin, home))
    await mainWin(app, 'setSize', 520, 600)
    await binOpen(win, 7)
    const shown = await until(async () => (await win.locator('[data-bin-strip]').getAttribute('data-bin-count').catch(() => null)) === '7', 6000, 100)
    const text = await win.locator('[data-bin-strip]').innerText().catch(() => '')
    const width = await win.locator('[data-bin-strip]').evaluate((e) => e.getBoundingClientRect().width).catch(() => -1)
    ok(shown, `the count is on the strip as data (${JSON.stringify(text.replace(/\s+/g, ' ').slice(0, 60))}, ${Math.round(width)} px wide)`)
  } finally {
    await app?.close().catch(() => {})
    rmSync(base, { recursive: true, force: true })
  }
}

/**
 * THE BIN SAYS HOW MUCH IT HOLDS (#502; owner, 2026-11-10: "how many GB are
 * stored in it"). Against a FAKE bin of known sizes (PRISM_E2E_BIN_DIRS; the
 * real bin is never touched): the strip's size is the sum of the listed sizes
 * ("4 items · 13.9 KB", and data-bin-bytes), and it follows a Restore, a
 * Delete permanently and an Empty.
 */
export async function binBytesScenario(fixtures) {
  console.log('recycle bin: the strip shows the total size, and it follows Restore, Delete permanently and Empty')
  const base = join(fixtures, 'bin-bytes')
  rmSync(base, { recursive: true, force: true })
  const home = join(base, 'home')
  const orig = join(base, 'orig')
  mkdirSync(home, { recursive: true })
  mkdirSync(orig, { recursive: true })
  writeFileSync(join(home, 'a-file.txt'), 'x\n')
  const bin = fakeBin(join(base, 'fake'))
  const now = Date.now()
  bin.put(bin.dirs[0], 'B01.txt', join(orig, 'a.txt'), now - 1000, 'a'.repeat(1500))
  bin.put(bin.dirs[0], 'B02.txt', join(orig, 'b.txt'), now - 2000, 'b'.repeat(2500))
  bin.put(bin.dirs[1], 'B03.txt', join(orig, 'c.txt'), now - 3000, 'c'.repeat(10 * 1024))
  bin.put(bin.dirs[1], 'B04', join(orig, 'tree'), now - 4000, 'dir')
  const strip = (win) =>
    win
      .locator('[data-bin-strip]')
      .evaluate((e) => ({
        count: e.getAttribute('data-bin-count'),
        bytes: e.getAttribute('data-bin-bytes'),
        text: e.querySelector('.browse-place-strip-facts')?.textContent ?? ''
      }))
      .catch(() => ({ count: null, bytes: null, text: '' }))
  const stripIs = (win, count, bytes) =>
    until(async () => {
      const s = await strip(win)
      return s.count === String(count) && s.bytes === String(bytes)
    }, 8000, 100)
  let app
  let win
  try {
    ;({ app, win } = await binApp(bin, home))
    await binOpen(win, 4)
    ok(await stripIs(win, 4, 14240), `the strip carries 4 items and 14240 bytes, the sum of the listed sizes (${JSON.stringify(await strip(win))})`)
    ok((await strip(win)).text === '4 items · 13.9 KB', `and says so quietly: "${(await strip(win)).text}"`)
    await win.screenshot({ path: join(SHOTS, 'bin-strip-size.png') })

    await binRowOf(win, 'a.txt').click()
    await binVerb(win, 'restore').click()
    ok(await until(() => existsSync(join(orig, 'a.txt')), 8000, 100), 'Restore puts a.txt back')
    ok(await stripIs(win, 3, 12740), `after a Restore the strip says 3 items and 12740 bytes (${JSON.stringify(await strip(win))})`)

    await binRowOf(win, 'b.txt').click()
    await win.keyboard.press('Delete')
    ok(await binDialogUp(win, /Delete b\.txt permanently\?/), 'Delete asks the final question')
    await binAnswer(win, 'Delete permanently')
    ok(await stripIs(win, 2, 10240), `after Delete permanently it says 2 items and 10240 bytes (${JSON.stringify(await strip(win))})`)

    await binVerb(win, 'empty').click()
    ok(await binDialogUp(win, /Empty the Recycle Bin\?/), 'Empty asks')
    await binAnswer(win, 'Empty Recycle Bin')
    ok(await stripIs(win, 0, 0), `after Empty it says 0 items and 0 bytes (${JSON.stringify(await strip(win))})`)
    ok(!(await strip(win)).text.includes('·'), 'and an empty bin shows no size')
  } finally {
    await app?.close().catch(() => {})
    rmSync(base, { recursive: true, force: true })
  }
}

/**
 * THE BIN IS LIVE, AND STILL DURING A JOB (stage 5, D9 and D17). A pair written
 * into either fake drive while the bin is open shows within two seconds, one
 * removed disappears; and while a held Restore is running the list does not
 * trickle: a pair added meanwhile waits until the job ends, then shows.
 */
export async function binLiveScenario(fixtures) {
  console.log('recycle bin: the list follows the bin, and holds still during a job')
  const base = join(fixtures, 'bin-live')
  rmSync(base, { recursive: true, force: true })
  const home = join(base, 'home')
  const orig = join(base, 'orig')
  mkdirSync(home, { recursive: true })
  mkdirSync(orig, { recursive: true })
  writeFileSync(join(home, 'a-file.txt'), 'x\n')
  const bin = fakeBin(join(base, 'fake'))
  const now = Date.now()
  for (let i = 0; i < 30; i += 1) bin.put(bin.dirs[0], `L${String(i).padStart(2, '0')}.txt`, join(orig, `r${String(i).padStart(2, '0')}.txt`), now - i * 1000, 'l')
  let app
  let win
  try {
    ;({ app, win } = await binApp(bin, home, { PRISM_E2E_SLOW_BIN: '80' }))
    await binOpen(win, 30)
    // LIVE, either drive.
    bin.put(bin.dirs[1], 'LD1.png', 'D:\\work\\drive-d.png', Date.now(), 'x')
    ok(await until(async () => (await binNames(win)).includes('drive-d.png'), 2500, 100), 'a pair written to the second drive shows within two seconds')
    rmSync(join(bin.dirs[1], '$ILD1.png'), { force: true })
    rmSync(join(bin.dirs[1], '$RLD1.png'), { force: true })
    ok(await until(async () => !(await binNames(win)).includes('drive-d.png'), 2500, 100), 'and one removed disappears')

    // HELD: a Restore of 30 at 80 ms each lasts about 2.4 s.
    await binRowOf(win, 'r00.txt').click()
    await win.keyboard.press('Control+a')
    await binVerb(win, 'restore').click()
    ok(await win.waitForSelector('[data-busy-bar]', { timeout: 15000 }).then(() => true, () => false), 'the bar appears')
    bin.put(bin.dirs[1], 'LATE.txt', 'D:\\work\\late.txt', Date.now(), 'late')
    await sleep(900)
    const during = await binNames(win)
    const barUp = (await win.locator('[data-busy-bar]').count()) === 1
    ok(barUp && !during.includes('late.txt'), `while the bar is up the list does not trickle (bar ${barUp}, late.txt listed: ${during.includes('late.txt')})`)
    ok(
      await until(async () => (await win.locator('[data-busy-bar]').count()) === 0, 20000, 100),
      'the job ends'
    )
    ok(
      await until(async () => JSON.stringify(await binNames(win)) === JSON.stringify(['late.txt']), 6000, 100),
      `then the list shows the finished bin, with the late pair (${JSON.stringify(await binNames(win))})`
    )
    ok(readdirSync(orig).filter((f) => /^r\d\d\.txt$/.test(f)).length === 30, 'all thirty are back on disk')
  } finally {
    await app?.close().catch(() => {})
    rmSync(base, { recursive: true, force: true })
  }
}
