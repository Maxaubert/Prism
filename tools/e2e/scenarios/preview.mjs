/** The e2e's scenarios for the preview pane and the preview window. Run through run.mjs, which holds the order. */
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  clearPng,
  explorerAt,
  explorerTab,
  FOLDER_LIST,
  greyPng,
  handoff,
  landed,
  launchProbed,
  launchWith,
  listRow,
  mainWin,
  NO_INDEX,
  ok,
  pickStyleSegment,
  PROFILE,
  ROOT,
  sameDir,
  seedPreferences,
  SHOTS,
  shownDir,
  sleep,
  THEME_ORDER,
  toList,
  typePath,
  until,
  viewFile,
  zipRow,
  zipRows,
  zipWorld
} from '../harness.mjs'

/**
 * A MENU IS ABOVE EVERY PANEL (owner, 2026-10-27, a screenshot: the address
 * bar's menu dropped over the preview, the preview's text was drawn ON it,
 * and the pointer over its rows was the text caret). The menu rendered inside
 * the toolbar's stacking context, below the preview pane's. Every row must be
 * what the pointer actually hits at its centre, with a pointer cursor.
 */
export async function menuOverPreviewScenario(fixtures) {
  console.log('a menu is above the preview pane')
  const { dir } = await zipWorld(fixtures, 'menuoverpreview')
  writeFileSync(join(dir, 'long.txt'), Array.from({ length: 80 }, (_, i) => `line ${i} of a long text file`).join('\n'))
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'notes.txt'))
  try {
    await explorerAt(win, dir)
    await zipRow(win, 'long.txt').click()
    ok(
      await until(async () => /line 3 of a long/.test((await win.locator('[data-browse-preview]').textContent()) ?? ''), 10000),
      'the text file previews'
    )
    // Right-click the address bar right above the preview pane, so the menu
    // drops over the pane's text.
    const at = await win.evaluate(() => {
      const nav = document.querySelector('.folder-browser [data-testid="browse-toolbar"] nav.browse-path')
      const pane = document.querySelector('[data-browse-preview]')
      const n = nav.getBoundingClientRect()
      const p = pane.getBoundingClientRect()
      return { x: Math.round(Math.max(n.left + 20, Math.min(n.right - 20, p.left + 30))), y: Math.round(n.top + n.height / 2) }
    })
    await win.mouse.click(at.x, at.y, { button: 'right' })
    ok(await until(async () => (await win.locator('[role="menu"]').count()) === 1, 5000), 'the address menu opens')
    const rows = await win.evaluate(() => {
      const menu = document.querySelector('[role="menu"]')
      const pane = document.querySelector('[data-browse-preview]').getBoundingClientRect()
      return [...menu.querySelectorAll('[role="menuitem"]')].map((r) => {
        const b = r.getBoundingClientRect()
        const x = b.left + b.width / 2
        const y = b.top + b.height / 2
        const hit = document.elementFromPoint(x, y)
        return {
          label: r.textContent.trim(),
          overPane: x >= pane.left && x <= pane.right && y >= pane.top && y <= pane.bottom,
          top: !!hit && menu.contains(hit),
          hit: hit ? hit.className || hit.tagName : null,
          cursor: getComputedStyle(hit ?? r).cursor
        }
      })
    })
    ok(rows.some((r) => r.overPane), `the menu really lies over the pane (${JSON.stringify(rows.map((r) => r.overPane))})`)
    for (const r of rows) {
      ok(r.top, `"${r.label}" is on top, not under the preview (hit ${r.hit})`)
      ok(r.cursor !== 'text', `"${r.label}" shows no text caret (${r.cursor})`)
    }
    await win.screenshot({ path: join(SHOTS, 'menu-over-preview.png') })
    await win.keyboard.press('Escape')
    // THE FULL PATH, WHEREVER YOU CLICK (owner, 2026-10-27: inside a sub folder
    // of Downloads, a right-click on the Downloads crumb copied only up to
    // Downloads). In a sub folder, right-click the PARENT's crumb: Copy address
    // as text is still the folder shown. The page's writeText is stubbed, so
    // the machine's clipboard is never touched.
    const deeper = join(dir, 'deeper')
    mkdirSync(deeper, { recursive: true })
    await win.locator('[data-testid="browse-edit-path"]').click()
    await win.locator('.browse-path-form input').fill(deeper)
    await win.keyboard.press('Enter')
    ok(
      await until(async () => (await win.locator('.folder-browser nav.browse-path').getAttribute('data-path')) === deeper, 10000),
      'into the sub folder'
    )
    await win.evaluate(() => {
      globalThis.__copied = []
      navigator.clipboard.writeText = (t) => (globalThis.__copied.push(t), Promise.resolve())
    })
    await win
      .locator(`.folder-browser nav.browse-path .browse-crumb button[data-crumb-path="${dir.replace(/\\/g, '\\\\')}"]`)
      .click({ button: 'right' })
    await win.locator('[role="menu"] [role="menuitem"]:has-text("Copy address as text")').click()
    const copied = await win.evaluate(() => globalThis.__copied)
    ok(copied.length === 1 && copied[0] === deeper, `a parent crumb copies the folder you are in (${JSON.stringify(copied)})`)
  } finally {
    await app.close()
  }
}

/** A SLOW PICTURE OVER ANOTHER SHOWS IT IS LOADING (owner, 2026-10-28: a HEIC
 *  opened while another picture is in the preview "just takes some time then
 *  it switches ... which makes it seem like the image can't be viewed").
 *  PRISM_E2E_SLOW_MEDIA makes slow.png answer 1.5 s late, as a conversion
 *  would: the spinner shows over the old picture and it dims, then the new
 *  one replaces both. */
export async function previewSlowImageScenario(fixtures) {
  console.log('a slow picture shows its loading ring over the last one')
  const dir = join(fixtures, 'previewslow')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  // Far apart in the list: a neighbour is loaded ahead of time, and a picture
  // already loaded is not slow.
  for (const n of ['a.png', 'b.png', 'c.png', 'd.png', 'e.png', 'zslow.png'])
    copyFileSync(join(ROOT, 'build', 'icon.png'), join(dir, n))
  const { app, win } = await launchWith({ ...NO_INDEX, PRISM_E2E_SLOW_MEDIA: 'zslow.png' }, join(dir, 'a.png'))
  const row = (name) => win.locator(`[data-testid="browse-list"] [data-browse-path$="${name}"]`)
  const look = () =>
    win.evaluate(() => {
      const box = document.querySelector('[data-browse-preview]')
      const img = box?.querySelector('img[src^="blob:"], img')
      const layer = img?.parentElement
      return {
        ring: !!box?.querySelector('.delayed-loader'),
        ringShown: (() => {
          const r = box?.querySelector('.delayed-loader')
          return r ? Number(getComputedStyle(r).opacity) : 0
        })(),
        dim: layer ? Number(getComputedStyle(layer).opacity) : null,
        // The picture's own data: the blob url changes only when the new
        // picture is in (the alt follows the selection at once).
        src: img?.getAttribute('src') ?? ''
      }
    })
  try {
    await explorerAt(win, dir)
    await row('a.png').click()
    ok(await until(async () => !!(await look()).src && !(await look()).ring, 10000), 'the first picture is in the preview')
    await sleep(500)
    const first = (await look()).src
    await row('zslow.png').click()
    ok(
      await until(async () => {
        const l = await look()
        return l.ring && l.ringShown > 0.5
      }, 1200, 25),
      `while the next one is slow, the ring shows over the last (${JSON.stringify(await look())})`
    )
    ok(await until(async () => ((await look()).dim ?? 1) < 0.6, 1200, 25), `and the stand-in dims (${JSON.stringify(await look())})`)
    ok(
      await until(async () => {
        const l = await look()
        return l.src !== first && !l.ring && l.dim === 1
      }, 8000, 50),
      `then the new picture replaces both (${JSON.stringify(await look())})`
    )
    // A quick picture back shows neither.
    await row('a.png').click()
    let flashed = false
    const end = Date.now() + 400
    while (Date.now() < end) {
      const l = await look()
      if (l.ringShown > 0.05 || (l.dim ?? 1) < 0.95) flashed = true
      await sleep(20)
    }
    ok(!flashed, 'a quick (cached) picture shows no ring and no dim')
  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

/** CROSSING THE 40 MP LINE NEVER SHOWS AN EMPTY STAGE (#28, 2026-08-05 review).
 *  Past 40 MP a picture is drawn on a canvas from an off-thread bitmap; below
 *  it, by an <img>. Arrowing between the two used to swap the element the
 *  moment the bytes landed, so the stage showed an empty canvas (or an <img>
 *  with nothing decoded) for the whole decode. A watcher samples every frame
 *  after the first picture: the layer in front must always hold a drawn one. */
export async function imageHugeSwapScenario(fixtures) {
  console.log('crossing the 40 MP line never shows an empty stage')
  const dir = join(fixtures, 'hugeswap')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  copyFileSync(join(ROOT, 'build', 'icon.png'), join(dir, 'a.png'))
  writeFileSync(join(dir, 'b.png'), greyPng(7000, 6000)) // 42 MP
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'a.png'))
  // What the visible picture layer holds right now. An unpainted canvas is
  // still its 300x150 default: the bitmap sets its size when handed over.
  const holds = () =>
    win.evaluate(() => {
      const layer = [...document.querySelectorAll('[data-image-layer]')].find((e) => e.getClientRects().length)
      const c = layer?.querySelector('canvas')
      if (c) return c.width === 300 && c.height === 150 ? 'blank-canvas' : 'canvas'
      const img = layer?.querySelector('img')
      if (img) return img.complete && img.naturalWidth > 0 ? 'img' : 'blank-img'
      return 'none'
    })
  try {
    ok(await until(async () => (await holds()) === 'img', 15000), `a.png is drawn (${await holds()})`)
    await win.evaluate(() => {
      globalThis.__blank = []
      const tick = () => {
        const layer = [...document.querySelectorAll('[data-image-layer]')].find((e) => e.getClientRects().length)
        const c = layer?.querySelector('canvas')
        const img = layer?.querySelector('img')
        if (c) {
          if (c.width === 300 && c.height === 150) globalThis.__blank.push('canvas')
        } else if (img) {
          if (!(img.complete && img.naturalWidth > 0)) globalThis.__blank.push('img')
        } else globalThis.__blank.push('none')
        globalThis.__watch = requestAnimationFrame(tick)
      }
      tick()
    })
    // Up and Down page the folder; Left and Right do not (owner, 2026-09-01).
    for (const [key, want] of [
      ['ArrowDown', 'canvas'],
      ['ArrowUp', 'img'],
      ['ArrowDown', 'canvas'],
      ['ArrowUp', 'img']
    ]) {
      await win.keyboard.press(key)
      ok(await until(async () => (await holds()) === want, 20000, 25), `${key} lands on the ${want} (${await holds()})`)
      await sleep(300)
    }
    const blank = await win.evaluate(() => {
      cancelAnimationFrame(globalThis.__watch)
      return globalThis.__blank
    })
    ok(blank.length === 0, `no frame showed an empty stage (${blank.length}: ${[...new Set(blank)].join(', ')})`)
  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * CTRL+F NEVER GOES FULLSCREEN (owner, 2026-11-04: "clicking ctrl f on a
 * preview sometimes opens fullscreen and sometimes opens the find tool like it
 * should. like pdf it opens fullscreen"), AND WHICH FIND IT OPENS (owner, the
 * same day, on that build: "the normal search should only appear if youre not
 * on a searchable file or youre on a folder or you have nothing selected.
 * otherwise when find is available and your on that as the selected file or
 * you just clicked the preview part it should open find. so if you have a pdf
 * open in preview and youre on a folder as selected file then find should only
 * open if you clicked the preview part."). He saw the search first and, after
 * an Escape, the PDF's find for the same selection: the same place must give
 * the same answer every time (lib/findRoute.ts).
 * A PDF, a markdown file and a code file selected: their own find from the
 * list, from nowhere and from the preview, again after an Escape. A folder
 * selected, or nothing, with the PDF still previewed: the Explorer's search
 * from the list, the PDF's find once the preview is clicked. A picture and a
 * film: the Explorer's search, and never fullscreen. F3 follows Ctrl+F.
 * Launched with a picture open in a second tab, which is what a person has
 * and what made the PDF go fullscreen.
 */
export async function ctrlFPreviewScenario(fixtures) {
  console.log("Ctrl+F opens the find the owner's rule names, never fullscreen (2026-11-04)")
  const dir = join(fixtures, 'ctrlf')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, 'sub'), { recursive: true })
  writeFileSync(join(dir, 'sub', 'inside.txt'), 'inside\n')
  writeFileSync(join(dir, 'notes.txt'), 'notes\n')
  writeFileSync(join(dir, 'readme.md'), '# Readme\n\nSome words to find.\n')
  writeFileSync(join(dir, 'code.js'), 'const answer = 42\nconsole.log(answer)\n')
  copyFileSync(join(fixtures, 'sample.pdf'), join(dir, 'doc.pdf'))
  copyFileSync(join(fixtures, 'one.png'), join(dir, 'pic.png'))
  copyFileSync(join(fixtures, 'ep1.mp4'), join(dir, 'film.mp4'))
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'pic.png'))
  const fullscreen = async () => {
    const shown = await win.evaluate(() => !!document.querySelector('[data-testid="folder-browser"]'))
    const covers = await app.evaluate(({ BrowserWindow, screen }) => {
      const w = globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0]
      const b = w.getBounds()
      const d = screen.getDisplayMatching(b).bounds
      return b.width >= d.width && b.height >= d.height && !w.isResizable()
    })
    return !shown || covers
  }
  // What is open: the Explorer's search popup, or a find in the preview (the
  // PDF's bar and DocFind share the label; the code editor's is .cm-search).
  const opened = () =>
    win.evaluate(() => {
      const seen = (el) => !!el && el.getClientRects().length > 0 && !el.closest('[inert]')
      const popup = !!document.querySelector('[data-search-popup]')
      const doc = [...document.querySelectorAll('[data-browse-preview] input[aria-label="Find in document"]')].some(seen)
      const code = [...document.querySelectorAll('[data-browse-preview] .cm-search')].some(seen)
      return popup ? 'search' : doc ? 'doc-find' : code ? 'code-find' : 'none'
    })
  const where = () =>
    win.evaluate(() => {
      const a = document.activeElement
      if (!a || a === document.body) return 'body'
      return `${a.tagName.toLowerCase()}${a.className && typeof a.className === 'string' ? '.' + a.className.split(' ')[0] : ''}`
    })
  const settle = async () => {
    // Whatever opened, closed again, and out of fullscreen if a press put it there.
    for (let i = 0; i < 3 && (await opened()) !== 'none'; i++) {
      await win.keyboard.press('Escape')
      await sleep(300)
    }
    if (await fullscreen()) {
      await win.keyboard.press('F11')
      await until(async () => !(await fullscreen()), 5000)
      await sleep(600)
    }
  }
  const row = (n) => listRow(win, n)
  const focusAt = async (at, preview) => {
    if (at === 'list') {
      const sel = win.locator('[data-testid="browse-list"] [data-browse-path][aria-selected="true"]')
      if (await sel.count()) await sel.first().focus()
      else await win.locator('[data-testid="browse-list"]').first().focus()
    } else if (at === 'preview') await win.locator(preview).first().click({ position: { x: 20, y: 20 } })
    else await win.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined))
    await sleep(300)
  }
  // One press, from one place: never fullscreen, and the find the rule names.
  const press = async (label, key, want) => {
    const focus = await where()
    await win.keyboard.press(key)
    await until(async () => (await opened()) === want, 3000)
    await sleep(want === 'none' ? 600 : 150)
    const got = await opened()
    ok(!(await fullscreen()), `${label} (${focus}): ${key} does not go fullscreen`)
    ok(got === want, `${label} (${focus}): ${key} opens ${want} (${got})`)
    await settle()
  }
  try {
    await explorerAt(win, dir)
    const pdfReady = '[data-browse-preview] [data-doc-scroller] [data-page="1"]'
    const pdfClick = '[data-browse-preview] [data-page="1"]'
    const cases = [
      { name: 'doc.pdf', ready: pdfReady, click: pdfClick, find: 'doc-find' },
      { name: 'readme.md', ready: '[data-browse-preview] [data-doc-scroller]', click: '[data-browse-preview] [data-doc-scroller]', find: 'doc-find' },
      { name: 'code.js', ready: '[data-browse-preview] .cm-editor', click: '[data-browse-preview] .cm-content', find: 'code-find' },
      { name: 'pic.png', ready: '[data-browse-preview] img', click: '[data-browse-preview] img', find: 'search' },
      { name: 'film.mp4', ready: '[data-browse-preview] video', click: '[data-browse-preview] video', find: 'search' }
    ]
    // THE OWNER'S OWN SEQUENCE, by the mouse alone: click the PDF's row,
    // Ctrl+F, Escape, Ctrl+F. The same find both times.
    await row('doc.pdf').click()
    ok(await until(async () => (await win.locator(pdfReady).count()) > 0, 15000), 'doc.pdf: previews')
    await sleep(800)
    for (let i = 1; i <= 3; i++) {
      const focus = await where()
      await win.keyboard.press('Control+f')
      await until(async () => (await opened()) !== 'none', 3000)
      await sleep(150)
      const got = await opened()
      ok(got === 'doc-find', `the PDF's row clicked, Ctrl+F number ${i} (${focus}) opens the PDF's find (${got})`)
      await win.keyboard.press('Escape')
      await sleep(400)
      await settle()
    }
    // The PDF's find already OPEN, the row clicked again: Ctrl+F from the
    // list puts the keyboard back in that find (a press that did nothing
    // left the typing to the list's type-to-jump).
    await win.keyboard.press('Control+f')
    await until(async () => (await opened()) === 'doc-find', 3000)
    await row('doc.pdf').click()
    await sleep(400)
    const inBar = () =>
      win.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Find in document')
    ok((await opened()) === 'doc-find' && !(await inBar()), 'the PDF find stays open with the focus back in the list')
    await win.keyboard.press('Control+f')
    ok(await until(inBar, 3000), `Ctrl+F from the list with the PDF find open focuses that find (${await where()})`)
    await settle()
    for (const c of cases) {
      await row(c.name).click()
      ok(await until(async () => (await win.locator(c.ready).count()) > 0, 15000), `${c.name}: previews`)
      await sleep(800)
      for (const at of ['list', 'body', 'preview']) {
        await focusAt(at, c.click)
        await press(`${c.name} selected, focus in the ${at}`, 'Control+f', c.find)
        // The owner's sequence: Escape out of what opened, then Ctrl+F again
        // from the same place gives the same find.
        await focusAt(at, c.click)
        await press(`${c.name} selected, focus in the ${at}, again after Escape`, 'Control+f', c.find)
      }
      // And straight after the Escape, without putting the focus anywhere.
      await focusAt('list', c.click)
      await press(`${c.name} selected, focus in the list, first`, 'Control+f', c.find)
      await press(`${c.name} selected, wherever the Escape left the focus`, 'Control+f', c.find)
      await focusAt('list', c.click)
      await press(`${c.name} selected, focus in the list`, 'F3', c.find)
    }
    // A FOLDER selected with the PDF still in the preview: the Explorer's
    // search from the list, the PDF's find only once the preview is clicked.
    await row('doc.pdf').click()
    ok(await until(async () => (await win.locator(pdfReady).count()) > 0, 15000), 'doc.pdf previews again')
    await sleep(800)
    await row('sub').click()
    await sleep(800)
    ok((await win.locator(pdfReady).count()) > 0, 'with the folder sub selected, the PDF is still in the preview')
    for (let i = 0; i < 2; i++) {
      await focusAt('list')
      await press(`sub selected (PDF previewed), focus in the list, try ${i + 1}`, 'Control+f', 'search')
      await focusAt('body')
      await press(`sub selected (PDF previewed), focus nowhere, try ${i + 1}`, 'Control+f', 'search')
      await focusAt('preview', pdfClick)
      await press(`sub selected (PDF previewed), the preview clicked, try ${i + 1}`, 'Control+f', 'doc-find')
      await row('sub').click()
      await sleep(400)
    }
    await focusAt('list')
    await press('sub selected (PDF previewed), focus in the list', 'F3', 'search')
    // NOTHING selected (a click on the list's empty space keeps the preview).
    const list = await win.locator('[data-testid="browse-list"]').boundingBox()
    await win.mouse.click(list.x + list.width / 2, list.y + list.height - 12)
    await sleep(600)
    const marked = await win.locator('[data-testid="browse-list"] [data-browse-path][aria-selected="true"]').count()
    ok(marked === 0, `a click on the empty space selects nothing (${marked})`)
    await press('nothing selected, focus in the list', 'Control+f', 'search')
    if ((await win.locator(pdfReady).count()) > 0) {
      await focusAt('preview', pdfClick)
      await press('nothing selected, the PDF preview clicked', 'Control+f', 'doc-find')
    }
    // Plain F still toggles fullscreen, from the preview.
    await row('pic.png').click()
    await until(async () => (await win.locator('[data-browse-preview] img').count()) > 0, 10000)
    await sleep(600)
    await win.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined))
    await win.keyboard.press('f')
    ok(await until(fullscreen, 5000), 'plain F on a picture preview still goes fullscreen')
    await win.keyboard.press('f')
    ok(await until(async () => !(await fullscreen()), 5000), 'and plain F comes back out')
    await win.screenshot({ path: join(SHOTS, 'ctrlf-preview.png') })
  } finally {
    await app.close()
  }
}

/**
 * THE LIST MOVES WITH THE PREVIEW'S SLIDE (owner, 2026-11-08: "can you make
 * the main view content handle the animation better right now it flickers
 * instead of the text in the file list like format, size etc handling the
 * preview incoming properly"). Every frame of a Space toggle is sampled: the
 * header's and the first row's cells may only move one way, and no column
 * may go and come back (or come and go) inside one slide.
 */
export async function previewSlideListScenario(fixtures) {
  console.log('the list moves with the preview slide (owner, 2026-11-08)')
  const dir = join(fixtures, 'previewslide')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'notes.txt'), 'the notes\n')
  for (const n of ['a long enough file name to fill the column.txt', 'bravo.md', 'charlie.json', 'delta.log'])
    writeFileSync(join(dir, n), `${n}\n`)
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'notes.txt'))
  const COLS = ['name', 'type', 'size', 'modified']
  let sideSet = false
  const sample = () =>
    win.evaluate((cols) => {
      const w = window
      w.__slide = []
      const cell = (root, c) => {
        const el = root?.querySelector(`.browse-column-${c}`)
        if (!el || getComputedStyle(el).display === 'none' || !el.getClientRects().length) return null
        const r = el.getBoundingClientRect()
        return { l: Math.round(r.left * 10) / 10, r: Math.round(r.right * 10) / 10 }
      }
      const tick = () => {
        const head = document.querySelector('[data-testid="folder-browser"] .browse-columns')
        const row = document.querySelector('[data-testid="browse-list"] .browse-row[data-browse-path]')
        const area = document.querySelector('.browse-list-area')
        const pane = document.querySelector('[data-browse-preview]')
        w.__slide.push({
          t: Math.round(performance.now()),
          sliding: !!document.querySelector('[data-preview-sliding]'),
          area: Math.round(area?.getBoundingClientRect().width ?? 0),
          pane: pane && pane.getClientRects().length ? Math.round(pane.getBoundingClientRect().width) : 0,
          head: Object.fromEntries(cols.map((c) => [c, cell(head, c)])),
          row: Object.fromEntries(cols.map((c) => [c, cell(row, c)]))
        })
        if (w.__slide.length < 90) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    }, COLS)
  const samples = () => win.evaluate(() => window.__slide)
  const paneOn = async () =>
    (await win.locator('button[aria-label="Preview pane"]').first().getAttribute('aria-pressed')) === 'true'
  /** What went wrong in one slide's frames, '' when it was smooth. The list's
   *  layout (every cell's edges and whether it shows) may change in ONE frame,
   *  the toggle's, and then stands still: no column comes and goes mid-slide,
   *  nothing is re-laid out per frame, nothing lands late at the end. The old
   *  code re-laid every frame and popped Date modified and Type in or out. */
  const judge = (frames) => {
    const bad = []
    const changed = new Set()
    for (const part of ['head', 'row']) {
      for (const c of COLS) {
        const seen = frames.map((f) => !!f[part][c])
        const flips = seen.filter((s, i) => i > 0 && s !== seen[i - 1]).length
        if (flips > 1) bad.push(`${part}.${c} came and went ${seen.map((s) => (s ? 1 : 0)).join('')}`)
        for (let i = 1; i < frames.length; i++) {
          const a = frames[i - 1][part][c]
          const b = frames[i][part][c]
          if (!a !== !b || (a && b && (Math.abs(a.l - b.l) > 0.6 || Math.abs(a.r - b.r) > 0.6))) changed.add(i)
        }
      }
    }
    if (changed.size > 1)
      bad.push(
        `the columns moved in ${changed.size} frames (${[...changed].join(',')}), head.name.r ${frames.map((f) => f.head.name?.r).join(',')}`
      )
    return bad.join('; ')
  }
  try {
    await explorerAt(win, dir)
    await listRow(win, 'notes.txt').click()
    ok(await until(paneOn, 5000), 'the preview pane starts open')
    const slides = async (side, sizes) => {
      for (const [w, h] of sizes) {
        await mainWin(app, 'setSize', w, h)
        await sleep(700)
        for (const step of ['close', 'open']) {
          const at = `${side}, ${w}x${h}, ${step}`
          await listRow(win, 'notes.txt').focus()
          await sample()
          await win.keyboard.press('Space')
          await sleep(900)
          const frames = await samples()
          const moving = frames.filter((f) => f.sliding)
          console.log(`  ${at}: ${frames.length} frames, ${moving.length} sliding, area ${frames[0].area} -> ${frames.at(-1).area}`)
          if (process.env.PRISM_E2E_SLIDE_DUMP) for (const f of frames) console.log('   ', JSON.stringify(f))
          const verdict = judge(frames)
          ok(!verdict, `${at}: the list's columns stand still while the pane slides${verdict ? ` (${verdict})` : ''}`)
          ok(moving.length >= 4, `${at}: and it really slid (${moving.length} frames)`)
          ok((await paneOn()) === (step === 'open'), `${at}: the pane is ${step === 'open' ? 'open' : 'shut'} after`)
        }
      }
    }
    await slides('left', [[1280, 800], [1000, 720], [860, 640]])
    // The sidebar on the right puts the pane on the left (#304): the list's
    // frame rides the right edge there.
    await pickStyleSegment(win, 'explorer-side', 'Right')
    sideSet = true
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 10000 })
    await listRow(win, 'notes.txt').click()
    ok(await until(paneOn, 5000), 'right: the preview pane is open')
    await slides('right', [[1000, 720]])
  } finally {
    if (sideSet) await pickStyleSegment(win, 'explorer-side', 'Left').catch(() => {})
    await app.close()
  }
}

/** The preview window's own page, null when there is none. */
async function previewPage(app, win) {
  for (const p of app.windows()) {
    if (p === win) continue
    if (await p.evaluate(() => !!document.querySelector('[data-preview-window]')).catch(() => false)) return p
  }
  return null
}

/**
 * A ZIP FROM WINDOWS WITH THE PREVIEW IN ITS OWN WINDOW (owner, 2026-11-15:
 * "triggerd the zip bug agian its happenign now"). The arrival brings the
 * pinned Explorer forward with the preview flag on (Preview mode), and window
 * mode puts that flag back off in the next commit. Putting it off moved the
 * tab's open serial, so the zip's read, out at that moment, counted as
 * overtaken: its rows were dropped, the address said the zip, the tab kept the
 * folder before it and the list waited for good. The zip lands, and no wait is
 * left behind.
 */
export async function zipHandoffWindowScenario(fixtures) {
  console.log('a zip from Windows, preview in its own window (owner, 2026-11-15)')
  const dir = join(fixtures, 'ziphandoffwin')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'notes.txt'), 'beside\n')
  const AdmZip = (await import('adm-zip')).default
  const pack = new AdmZip()
  pack.addFile('inside-one.txt', Buffer.from('one\n'))
  pack.addFile('inside-two.txt', Buffer.from('two\n'))
  pack.writeZip(join(dir, 'pack.zip'))
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'notes.txt'))
  let windowMode = false
  const rowsNow = () =>
    win.evaluate(() =>
      [...document.querySelectorAll('[data-testid="browse-list"] .browse-row[data-browse-path]')].map((r) =>
        (r.getAttribute('data-browse-path') ?? '').replace(/^.*\\/, '')
      )
    )
  try {
    await explorerAt(win, dir)
    await pickStyleSegment(win, 'preview-opens', 'Window')
    windowMode = true
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 10000 })
    await sleep(500)
    for (const round of [1, 2]) {
      await handoff(join(dir, 'pack.zip'))
      const landed = await until(async () => (await rowsNow()).includes('inside-one.txt'), 8000)
      ok(landed, `round ${round}: a zip handed over lists its members (${(await rowsNow()).join(', ')})`)
      const at = await win.locator('.browse-path').getAttribute('data-path')
      ok(/pack\.zip$/i.test(at ?? ''), `round ${round}: and the tab is in it (${at})`)
      // Out again for the next round, from the folder it came from.
      await win.locator('[data-testid="browse-list"]').focus()
      await win.keyboard.press('Backspace')
      await until(async () => (await rowsNow()).includes('pack.zip'), 8000)
      await sleep(400)
    }
  } finally {
    if (windowMode) await pickStyleSegment(win, 'preview-opens', 'Panel').catch(() => {})
    await app.close()
  }
}

/**
 * THE PREVIEW IN ITS OWN WINDOW (owner, 2026-11-08: "build a setting to have
 * a preview which opens as a separate window. just like apple does it, space
 * opens and closes that too. it needs to animate and should not disappear on
 * alt tab, only on space"). Settings > Explorer > Preview opens in: Window.
 * Space on the list opens it over the Explorer, inactive (the keyboard stays
 * in the list), faded in; the arrows move the selection and it follows; a
 * blur leaves it; Space, Escape (the list's or its own) and its close button
 * close it, faded out; the pane never opens. Panel puts the pane back.
 */
export async function previewWindowScenario(fixtures) {
  console.log('the preview in its own window, Quick Look style (owner, 2026-11-08)')
  const dir = join(fixtures, 'previewwindow')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'notes.txt'), 'line 1 of the notes\n')
  writeFileSync(join(dir, 'charlie.txt'), 'the charlie text\n')
  copyFileSync(join(fixtures, 'one.png'), join(dir, 'alpha.png'))
  // A real picture (64 px): Copy image in the window's menu decodes it.
  writeFileSync(join(dir, 'bravo.png'), clearPng())
  // After notes.txt in the list, so the arrows below walk the same rows.
  copyFileSync(join(fixtures, 'ep1.mp4'), join(dir, 'video.mp4'))
  writeFileSync(
    join(dir, 'story.md'),
    `# Story\n\n[To the end](#the-end)\n\n${Array.from({ length: 160 }, (_, i) => `Paragraph ${i} of the long middle.`).join('\n\n')}\n\n## The end\n\n${Array.from({ length: 60 }, (_, i) => `Last words, ${i}.`).join('\n\n')}\n`
  )
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'notes.txt'))
  let windowMode = false
  const wins = () => app.evaluate(() => globalThis.__e2ePreviewWindows?.() ?? [])
  const fades = () => app.evaluate(() => globalThis.__e2ePreviewFades?.() ?? [])
  const isOpen = async () => (await wins()).length === 1
  const isShut = async () => (await wins()).length === 0
  /** What the preview window's own document shows, null when there is none. */
  const inside = () =>
    win.evaluate(() => {
      const w = window.__prismPreviewWindow
      if (!w || w.closed) return null
      const body = w.document.querySelector('[data-preview-window-body]')
      const img = body?.querySelector('img')
      const r = img?.getBoundingClientRect()
      return {
        title: w.document.querySelector('.preview-window-title')?.textContent ?? '',
        docTitle: w.document.title,
        text: body?.textContent ?? '',
        img: img ? { src: img.getAttribute('src') ?? '', w: Math.round(r.width), h: Math.round(r.height), ok: img.complete && img.naturalWidth > 0 } : null,
        // The theme came across: the bar wears the sidebar colour.
        bar: getComputedStyle(w.document.querySelector('.preview-window-bar')).backgroundColor,
        bg: w.document.documentElement.style.getPropertyValue('--p-bg')
      }
    })
  const paneShown = () =>
    win.evaluate(() => {
      const b = document.querySelector('[data-browse-preview]')
      return !!b && b.getClientRects().length > 0
    })
  const pressed = async () =>
    (await win.locator('[data-testid="folder-browser"] button[aria-label="Preview pane"]').first().getAttribute('aria-pressed')) === 'true'
  const focusedRow = () =>
    win.evaluate(() => /[^\\]*$/.exec(document.activeElement?.getAttribute('data-browse-path') ?? '')?.[0] ?? '')
  const toExplorer = async () => {
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 10000 })
    await sleep(300)
  }
  const pick = async (name) => {
    const box = await listRow(win, name).boundingBox()
    await listRow(win, name).click({ position: { x: 30, y: box.height / 2 } })
    await sleep(400)
  }
  const childKey = (key) =>
    win.evaluate((k) => {
      const w = window.__prismPreviewWindow
      // Where a real press in the window lands: its focused element, else its body.
      const at = w.document.activeElement ?? w.document.body
      at.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, code: k === ' ' ? 'Space' : k, bubbles: true, cancelable: true }))
    }, key)
  try {
    await explorerAt(win, dir)
    await pickStyleSegment(win, 'preview-opens', 'Window')
    windowMode = true
    ok((await win.evaluate(() => localStorage.getItem('prism.preview.opens'))) === 'window', 'the row stores its own key')
    await toExplorer()
    ok(await until(async () => !(await pressed()), 3000), 'window mode: a preview left on by the panel is put back off')
    await pick('notes.txt')
    await sleep(500)
    ok((await isShut()) && !(await paneShown()), 'a click picks the row and opens nothing')

    // Space opens it, inactive, faded in, showing the file.
    const before = (await fades()).length
    await listRow(win, 'notes.txt').focus()
    await win.keyboard.press('Space')
    ok(await until(isOpen, 5000), 'Space on the list opens the preview window')
    ok(await until(async () => /line 1 of the notes/.test((await inside())?.text ?? ''), 8000), `it shows the file (${JSON.stringify(await inside())})`)
    const look = await inside()
    ok(look.title === 'notes.txt' && look.docTitle === 'notes.txt', `its title is the file's name (${look.title}, ${look.docTitle})`)
    ok(!!look.bg && look.bar !== 'rgba(0, 0, 0, 0)', `the theme came across (bar ${look.bar}, --p-bg ${look.bg})`)
    ok(await until(async () => (await wins())[0]?.visible && (await wins())[0]?.opacity === 1, 3000), 'it is on screen (clear only under --e2e)')
    const opened = (await fades()).slice(before)
    ok(opened.some((f) => f.to === 1 && f.frames > 3), `it faded in (${JSON.stringify(opened)})`)
    ok(!(await paneShown()) && (await pressed()), 'the pane stays shut; the toolbar button reads it as on')
    ok((await focusedRow()) === 'notes.txt', `the keyboard stayed in the list (${await focusedRow()})`)
    // The text editor in the window keeps its Space (a space typed is a
    // space), ahead of the window's own close and every viewer listener.
    const editorFocused = await win.evaluate(() => {
      const ed = window.__prismPreviewWindow?.document.querySelector('[data-preview-window-body] .cm-content')
      ed?.focus()
      return !!ed && ed.ownerDocument.activeElement === ed
    })
    ok(editorFocused, 'the text editor in the window takes the focus')
    await childKey(' ')
    await sleep(400)
    ok(await isOpen(), "Space in the window's text editor leaves the window open")
    await win.evaluate(() => window.__prismPreviewWindow?.document.activeElement?.blur())
    const [state] = await wins()
    const main = await mainWin(app, 'getBounds')
    const cx = (b) => b.x + b.width / 2
    const cy = (b) => b.y + b.height / 2
    ok(
      // Within a few pixels: the window's size is rounded at the display's scale.
      Math.abs(cx(state.bounds) - cx(main)) <= 8 && Math.abs(cy(state.bounds) - cy(main)) <= 8 && Math.abs(state.bounds.width / main.width - 0.66) < 0.03,
      `centred over the Explorer at two thirds of it (${JSON.stringify(state.bounds)} over ${JSON.stringify(main)})`
    )

    // The arrows move the selection and the window follows.
    await win.keyboard.press('ArrowUp')
    ok(await until(async () => /the charlie text/.test((await inside())?.text ?? ''), 8000), 'ArrowUp: it follows to charlie.txt')
    ok((await focusedRow()) === 'charlie.txt', `and the list has the keyboard (${await focusedRow()})`)
    await win.keyboard.press('ArrowUp')
    ok(await until(async () => (await inside())?.img?.ok && (await inside())?.img?.w > 20, 8000), `ArrowUp: a picture, drawn and sized in the window (${JSON.stringify((await inside())?.img)})`)
    ok((await inside())?.title === 'bravo.png', `the title follows (${(await inside())?.title})`)
    // The window as drawn (its own page; clear on the desktop, not in a capture).
    const page = await previewPage(app, win)
    if (page) await page.screenshot({ path: join(SHOTS, 'preview-window.png') }).catch((e) => console.log(`  (no shot: ${e})`))
    else console.log(`  (no preview page among ${app.windows().map((p) => p.url()).join(', ')})`)

    // A blur, the page told it is in the background, another window: it stays.
    await app.evaluate(({ BrowserWindow }) => {
      const w = globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0]
      w.blur()
      w.emit('blur')
      const other = new BrowserWindow({ show: false, x: -4000, y: -4000, width: 300, height: 200, focusable: false, skipTaskbar: true, opacity: 0 })
      other.showInactive()
      setTimeout(() => other.destroy(), 600)
    })
    await win.evaluate(() => {
      window.dispatchEvent(new Event('blur'))
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await sleep(1200)
    ok((await isOpen()) && (await wins())[0].visible && (await inside()) !== null, 'it stays when the Explorer loses the focus and another window comes up')

    // Its own page has its owner's walls (review 2026-11-08): it opens no
    // window and navigates nowhere (a middle-click or a drop lands there).
    const winsBefore = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)
    const walls = await win.evaluate(async () => {
      const w = window.__prismPreviewWindow
      // A link clicked in its own document (its CSP allows no eval), so the
      // request is the child page's own, as a real click's would be.
      const link = (href, target) => {
        const a = w.document.createElement('a')
        a.href = href
        if (target) a.target = target
        w.document.body.appendChild(a)
        a.click()
        a.remove()
      }
      const startHref = w.location.href
      link('about:blank', 'prism-preview-other')
      await new Promise((r) => setTimeout(r, 500))
      link('file:///C:/')
      await new Promise((r) => setTimeout(r, 800))
      let href = 'closed'
      try {
        if (!w.closed) href = w.location.href
      } catch {
        href = 'navigated away (cross-origin now)'
      }
      return { opened: false, href, startHref }
    })
    const winsAfter = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)
    ok(!walls.opened && winsAfter === winsBefore, `the preview window opens no window of its own (${JSON.stringify(walls)}, ${winsBefore} -> ${winsAfter})`)
    // Written, as a standards page must be, so its address is the app's page
    // (#493); what matters is that it is the address it began with.
    ok(walls.href === walls.startHref, `and its page goes nowhere (${walls.href}, began at ${walls.startHref})`)
    ok((await inside()) !== null, 'and it still shows the file')

    // ITS VIEWERS HEAR THEIR OWN WINDOW (owner, 2026-11-08: "Keys and in-page
    // links don't work with focus inside the preview window ... fix that").
    // The keys go to the window's own document, as a press with the keyboard
    // in it would.
    const imageLook = () =>
      win.evaluate(() => {
        const layer = window.__prismPreviewWindow?.document.querySelector('[data-preview-window-body] [style*="rotate("]')
        return layer?.style.transform ?? ''
      })
    const rotOf = (t) => Number(/rotate\((-?\d+)deg\)/.exec(t)?.[1] ?? NaN)
    const scaleOf = (t) => Number(/scale\(([\d.]+)\)/.exec(t)?.[1] ?? NaN)
    const look0 = await imageLook()
    await childKey('r')
    ok(await until(async () => rotOf(await imageLook()) === (rotOf(look0) + 90) % 360, 2000), `R in the window turns its picture (${look0} -> ${await imageLook()})`)
    await childKey('+')
    ok(await until(async () => scaleOf(await imageLook()) > scaleOf(look0) * 1.1, 2000), `+ in the window zooms it (${look0} -> ${await imageLook()})`)
    await childKey('0')
    await childKey('r')
    await childKey('r')
    await childKey('r')
    ok((await focusedRow()) === 'bravo.png' && (await isOpen()), `the picture's keys moved nothing in the list (${await focusedRow()})`)

    // A RIGHT-CLICK IN THE WINDOW OPENS ITS VIEWER'S MENU, IN THE WINDOW
    // (owner, 2026-11-08: "also let me right click the preview to copy or do
    // other actions"). The same rows as the pane's, drawn in the window's own
    // document at the cursor; its actions act on the file shown; Escape (its
    // own or the list's) and a press away close the menu and leave the window.
    /** Right-click `sel` in the window, at its middle. */
    const rightClick = (sel) =>
      win.evaluate((q) => {
        const w = window.__prismPreviewWindow
        const el = w?.document.querySelector(`[data-preview-window-body] ${q}`)
        if (!el) return false
        const r = el.getBoundingClientRect()
        const at = { bubbles: true, cancelable: true, button: 2, buttons: 2, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }
        el.dispatchEvent(new w.PointerEvent('pointerdown', at))
        el.dispatchEvent(new w.PointerEvent('pointerup', { ...at, buttons: 0 }))
        el.dispatchEvent(new w.MouseEvent('contextmenu', at))
        return true
      }, sel)
    /** Where a menu is: the window's document, the Explorer's, its rows. */
    const menuState = () =>
      win.evaluate(() => {
        const w = window.__prismPreviewWindow
        const m = w?.document.querySelector('[role="menu"]')
        const r = m?.getBoundingClientRect()
        return {
          inWindow: !!m,
          inExplorer: !!document.querySelector('[role="menu"]'),
          rows: m ? [...m.querySelectorAll(':scope > [role="menuitem"]')].map((b) => (b.querySelector('.truncate') ?? b).textContent.trim()) : [],
          fits: !!r && r.left >= 0 && r.top >= 0 && r.right <= w.innerWidth && r.bottom <= w.innerHeight,
          // Themed: the panel wears the raised surface, not a bare default.
          bg: m ? getComputedStyle(m).backgroundColor : ''
        }
      })
    const pickRow = (label) =>
      win.evaluate((l) => {
        const m = window.__prismPreviewWindow?.document.querySelector('[role="menu"]')
        const b = m && [...m.querySelectorAll('[role="menuitem"]')].find((x) => x.textContent.trim().startsWith(l))
        b?.click()
        return !!b
      }, label)
    await app.evaluate(({ clipboard }) => clipboard.writeText(''))
    ok(await rightClick('img'), 'the picture is in the window to right-click')
    ok(await until(async () => (await menuState()).inWindow, 2000), `a right-click on the picture opens a menu in the window (${JSON.stringify(await menuState())})`)
    const picMenu = await menuState()
    ok(!picMenu.inExplorer, 'and not in the Explorer behind it')
    ok(['Rotate', 'Copy image', 'Copy path', 'Save a copy', 'Show in File Explorer'].every((l) => picMenu.rows.includes(l)), `the picture's rows (${picMenu.rows.join(', ')})`)
    ok(picMenu.fits && !!picMenu.bg && picMenu.bg !== 'rgba(0, 0, 0, 0)', `inside the window, themed (${JSON.stringify(picMenu)})`)
    await childKey('Escape')
    ok(await until(async () => !(await menuState()).inWindow, 2000), "Escape in the window closes the menu")
    await sleep(300)
    ok(await isOpen(), 'and the window stays open')
    await rightClick('img')
    ok(await until(async () => (await menuState()).inWindow, 2000), 'a right-click opens it again')
    ok(await pickRow('Copy image'), 'Copy image is there to pick')
    const pixels = () =>
      app.evaluate(async ({ clipboard, nativeImage }) => {
        const [item] = await clipboard.read()
        if (!item.types.includes('image/png')) return 0
        const png = await (await item.getType('image/png')).arrayBuffer()
        return nativeImage.createFromBuffer(Buffer.from(png)).getSize().width
      })
    ok(await until(async () => (await pixels()) > 0, 4000), `Copy image puts the picture on the clipboard (${await pixels()} px wide)`)
    ok(!(await menuState()).inWindow && (await isOpen()), 'the menu closes on the pick, the window stays')
    await rightClick('img')
    await until(async () => (await menuState()).inWindow, 2000)
    await pickRow('Copy path')
    ok(await until(async () => /bravo\.png$/.test(await app.evaluate(({ clipboard }) => clipboard.readText())), 3000), `Copy path is the file shown (${await app.evaluate(({ clipboard }) => clipboard.readText())})`)
    // A press away (in the window) and Escape on the list: the menu goes, the window stays.
    await rightClick('img')
    await until(async () => (await menuState()).inWindow, 2000)
    await win.evaluate(() => {
      const w = window.__prismPreviewWindow
      w.document.querySelector('.preview-window-title').dispatchEvent(new w.PointerEvent('pointerdown', { bubbles: true, button: 0 }))
    })
    ok(await until(async () => !(await menuState()).inWindow, 2000), 'a press away in the window closes the menu')
    ok(await isOpen(), 'and leaves the window')
    // A press in the Explorer closes it too.
    await rightClick('img')
    await until(async () => (await menuState()).inWindow, 2000)
    await win.evaluate(() =>
      document.querySelector('[data-testid="browse-list"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
    )
    ok(await until(async () => !(await menuState()).inWindow, 2000), "a press in the Explorer closes the window's menu")
    await rightClick('img')
    await until(async () => (await menuState()).inWindow, 2000)
    await listRow(win, 'bravo.png').focus()
    await win.keyboard.press('Escape')
    ok(await until(async () => !(await menuState()).inWindow, 2000), "Escape on the list closes the window's menu")
    await sleep(300)
    ok(await isOpen(), 'and only the menu')

    // The text editor's menu in the window: its own rows, Copy path the file shown.
    await pick('charlie.txt')
    ok(await until(async () => /the charlie text/.test((await inside())?.text ?? ''), 8000), 'charlie.txt in the window')
    await app.evaluate(({ clipboard }) => clipboard.writeText(''))
    ok(await rightClick('.cm-content'), 'its editor is there to right-click')
    ok(await until(async () => (await menuState()).inWindow, 2000), `a right-click on the text opens its menu in the window (${JSON.stringify(await menuState())})`)
    const textMenu = await menuState()
    ok(!textMenu.inExplorer && ['Cut', 'Copy', 'Paste', 'Copy path', 'Select all', 'Find'].every((l) => textMenu.rows.includes(l)), `the editor's rows (${textMenu.rows.join(', ')})`)
    await pickRow('Copy path')
    ok(await until(async () => /charlie\.txt$/.test(await app.evaluate(({ clipboard }) => clipboard.readText())), 3000), `the text's Copy path is the file shown (${await app.evaluate(({ clipboard }) => clipboard.readText())})`)
    ok((await isOpen()) && !(await menuState()).inWindow, 'the menu closed, the window stays')
    await pick('bravo.png')
    ok(await until(async () => (await inside())?.img?.ok, 8000), 'back on the picture')

    // Markdown's in-page link scrolls the window's own document.
    await pick('story.md')
    const mdState = () =>
      win.evaluate(() => {
        const d = window.__prismPreviewWindow?.document
        const scroller = d?.querySelector('[data-preview-window-body] [data-doc-scroller]')
        const end = d?.getElementById('the-end')
        if (!scroller || !end) return null
        return {
          top: Math.round(scroller.scrollTop),
          endAt: Math.round(end.getBoundingClientRect().top - scroller.getBoundingClientRect().top),
          height: Math.round(scroller.clientHeight)
        }
      })
    ok(await until(async () => (await mdState()) !== null, 8000), `the markdown shows in the window (${JSON.stringify(await mdState())})`)
    await sleep(300)
    const mdBefore = await mdState()
    await win.evaluate(() => {
      const a = window.__prismPreviewWindow.document.querySelector('[data-preview-window-body] a[href="#the-end"]')
      a.click()
    })
    ok(
      await until(async () => {
        const s = await mdState()
        return !!s && s.top > mdBefore.top + 100 && s.endAt >= -2 && s.endAt < s.height / 2
      }, 3000),
      `its #link scrolls the window's own document to the heading (${JSON.stringify(mdBefore)} -> ${JSON.stringify(await mdState())})`
    )
    ok((await isOpen()) && (await focusedRow()) === 'story.md', 'and the window and the list stay put')

    // A film's keys: M mutes it, the arrows are its own (seek), never the list's.
    await pick('video.mp4')
    const film = () =>
      win.evaluate(() => {
        const v = window.__prismPreviewWindow?.document.querySelector('[data-preview-window-body] video')
        return v ? { muted: v.muted, t: v.currentTime, ready: v.readyState, dur: v.duration } : null
      })
    ok(await until(async () => (await film())?.ready >= 1, 8000), `the film is in the window (${JSON.stringify(await film())})`)
    const muted0 = (await film()).muted
    await childKey('m')
    ok(await until(async () => (await film())?.muted === !muted0, 2000), `M in the window mutes its film (${muted0} -> ${(await film())?.muted})`)
    await childKey('m')
    ok(await until(async () => (await film())?.muted === muted0, 2000), 'and M again gives the sound back')
    await win.evaluate(() => {
      const v = window.__prismPreviewWindow.document.querySelector('[data-preview-window-body] video')
      v.pause()
      v.currentTime = 0
    })
    await sleep(200)
    await childKey('ArrowRight')
    ok(await until(async () => (await film())?.t > 0.5, 2000), `ArrowRight in the window seeks the film (${JSON.stringify(await film())})`)
    ok((await focusedRow()) === 'video.mp4' && (await isOpen()), `and moves nothing in the list (${await focusedRow()})`)
    // #492: Up and Down in the window walk the folder, and leave the volume alone.
    const vol0 = await win.evaluate(() => window.__prismPreviewWindow.document.querySelector('[data-preview-window-body] video').volume)
    const shownName = () => win.evaluate(() => window.__prismPreviewWindow.document.title)
    const marked = () =>
      win.evaluate(() => /[^\\]*$/.exec(document.querySelector('[data-testid="browse-list"] [aria-selected="true"]')?.getAttribute('data-browse-path') ?? '')?.[0] ?? '')
    await childKey('ArrowUp')
    ok(await until(async () => (await shownName()) !== 'video.mp4', 3000), `Up in the window on a film goes to the file before it (${await shownName()})`)
    ok(await until(async () => (await marked()) === (await shownName()), 3000), `and the list's row follows (${await marked()})`)
    ok(await isOpen(), 'and the window stays open')
    // A picture walks too, so a run of pictures and films does not stop at the first picture.
    await pick('bravo.png')
    await childKey('ArrowDown')
    ok(await until(async () => (await shownName()) !== 'bravo.png', 3000), `Down in the window on a picture goes on (${await shownName()})`)
    await pick('video.mp4')
    ok(await until(async () => (await film())?.ready >= 1, 8000), 'with the film in the window again')
    const vol1 = await win.evaluate(() => window.__prismPreviewWindow.document.querySelector('[data-preview-window-body] video').volume)
    ok(vol1 === vol0, `and the walk did not touch the volume (${vol0} -> ${vol1})`)
    // Picked again it starts by itself (#491); back to paused, so the Space checks below see only Space.
    const windowFilm = 'window.__prismPreviewWindow.document.querySelector(\'[data-preview-window-body] video\')'
    await until(async () => (await win.evaluate(`!${windowFilm}.paused`)), 4000)
    await win.evaluate(`${windowFilm}.pause()`)
    await sleep(300)

    // Space with the keyboard in the window itself closes it, faded out,
    // a film's too (Space is the window's, never play and pause).
    const beforeClose = (await fades()).length
    await win.evaluate(() => {
      window.__filmToggles = 0
      const v = window.__prismPreviewWindow.document.querySelector('[data-preview-window-body] video')
      for (const t of ['play', 'pause']) v.addEventListener(t, () => (window.__filmToggles += 1))
    })
    // A menu up over the film (review 2026-11-08): Space is the menu's, so it
    // neither closes the window nor plays the film under the menu.
    ok(await rightClick('video'), 'the film is there to right-click')
    ok(await until(async () => (await menuState()).inWindow, 2000), `a right-click on the film opens its menu in the window (${JSON.stringify(await menuState())})`)
    await childKey(' ')
    await sleep(300)
    ok(
      (await isOpen()) && (await win.evaluate(() => window.__filmToggles)) === 0,
      `Space under the film's menu neither closes the window nor plays the film (open ${await isOpen()}, toggles ${await win.evaluate(() => window.__filmToggles)})`
    )
    await childKey('Escape')
    ok(await until(async () => !(await menuState()).inWindow, 2000), "and Escape closes the film's menu")
    await sleep(300)
    await childKey(' ')
    ok(await until(isShut, 3000), 'Space in the preview window closes it')
    ok((await win.evaluate(() => window.__filmToggles)) === 0, `and the film's Space did not play or pause it first (${await win.evaluate(() => window.__filmToggles)})`)
    const closed = (await fades()).slice(beforeClose)
    ok(closed.some((f) => f.to === 0 && f.frames > 3), `it faded out (${JSON.stringify(closed)})`)
    ok(!(await pressed()) && !(await paneShown()), 'the preview is off, and no pane came instead')

    // Space again on the list, then Escape on the list.
    await pick('bravo.png')
    await listRow(win, 'bravo.png').focus()
    await win.keyboard.press('Space')
    ok(await until(isOpen, 5000), 'Space opens it again')
    await sleep(500)
    await win.keyboard.press('Space')
    ok(await until(isShut, 3000), 'and Space on the list closes it')
    await sleep(300)
    await win.keyboard.press('Space')
    ok(await until(isOpen, 5000), 'Space opens it once more')
    await sleep(500)
    await win.keyboard.press('Escape')
    ok(await until(isShut, 3000), 'Escape on the list closes it')
    ok(
      (await win.locator('[data-testid="browse-list"] [data-browse-path][aria-selected="true"]').count()) === 1,
      'and leaves the row picked (the next Escape clears it)'
    )

    // Space, Space, Space quicker than the fade (review 2026-11-08): the
    // third press opens a window that really shows, not a dead one, and
    // only one.
    await listRow(win, 'bravo.png').focus()
    for (let i = 0; i < 3; i++) {
      await win.keyboard.press('Space')
      await sleep(60)
    }
    ok(await until(async () => (await wins()).length === 1 && (await wins())[0].visible && (await wins())[0].opacity === 1, 4000), `three quick Spaces: one window, on screen (${JSON.stringify((await wins()).map((x) => ({ v: x.visible, o: x.opacity })))})`)
    ok(await until(async () => (await inside())?.img?.ok, 5000), 'and it shows the file')
    await sleep(400)
    ok((await wins()).length === 1 && (await pressed()), 'it stays open, the button pressed')
    await win.keyboard.press('Space')
    ok(await until(isShut, 3000), 'and the next Space closes it')
    await sleep(300)

    // Its own close button, and Escape in it.
    await listRow(win, 'bravo.png').focus()
    await win.keyboard.press('Space')
    ok(await until(isOpen, 5000), 'open for the close button')
    await until(async () => (await inside()) !== null, 3000)
    await win.evaluate(() => window.__prismPreviewWindow.document.querySelector('[data-preview-window-close]').click())
    ok(await until(isShut, 3000), 'its close button closes it')
    await listRow(win, 'bravo.png').focus()
    await win.keyboard.press('Space')
    ok(await until(isOpen, 5000), 'open for Escape inside')
    await until(async () => (await inside()) !== null, 3000)
    await childKey('Escape')
    ok(await until(isShut, 3000), 'Escape in the window closes it')

    // Panel again: Space is the pane's toggle, and no window opens.
    await pickStyleSegment(win, 'preview-opens', 'Panel')
    windowMode = false
    await toExplorer()
    await pick('notes.txt')
    const wasPane = await paneShown()
    await listRow(win, 'notes.txt').focus()
    await win.keyboard.press('Space')
    ok(await until(async () => (await paneShown()) !== wasPane, 3000), `Panel: Space toggles the pane again (${wasPane} -> ${!wasPane})`)
    await sleep(600)
    ok(await isShut(), 'and no window opens')
    if (!(await paneShown())) {
      await listRow(win, 'notes.txt').focus()
      await win.keyboard.press('Space')
      await sleep(600)
    }
  } finally {
    if (windowMode) await pickStyleSegment(win, 'preview-opens', 'Panel').catch(() => {})
    await app.close()
  }
}

/**
 * THE APP'S PAGE STAYS WHERE IT IS (ownPage.ts): a link to another file is
 * refused, and the refusal costs the window nothing: its preview window stays
 * and it still takes files from outside. On a profile of its own, and nothing
 * is located after a refusal: Playwright waits for ever for a navigation that
 * was refused.
 */
export async function pageWallsScenario(fixtures) {
  console.log("the app's page stays where it is")
  const dir = join(fixtures, 'pagewalls')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'notes.txt'), 'the notes\n')
  writeFileSync(join(dir, 'other.html'), '<h1>another page</h1>')
  const profile = `${PROFILE}-walls`
  rmSync(profile, { recursive: true, force: true })
  seedPreferences(profile, { 'prism.onboarded': '1', 'prism.sidebar': '1', 'prism.newtab.mode': 'folder', 'prism.newtab.folder': dir, 'prism.preview.opens': 'window' })
  const { app, win } = await launchProbed({ profile, env: NO_INDEX, tabs: { active: 0, tabs: [explorerTab('walls-explorer', dir)] } })
  try {
    // The page's process as Windows runs it, not only as the options say.
    const renderers = () =>
      app.evaluate(({ app: a, BrowserWindow }) => {
        const pids = new Set(BrowserWindow.getAllWindows().map((w) => w.webContents.getOSProcessId()))
        return a.getAppMetrics().filter((m) => pids.has(m.pid)).map((m) => m.sandboxed)
      })
    const before = await renderers()
    ok(before.length > 0 && before.every((s) => s === true), `every window's page runs in the sandbox (${JSON.stringify(before)})`)
    await listRow(win, 'notes.txt').click()
    await listRow(win, 'notes.txt').focus()
    await win.keyboard.press('Space')
    const inside = () => win.evaluate(() => window.__prismPreviewWindow?.document.querySelector('[data-preview-window-body]')?.textContent ?? '').catch(() => '')
    ok(await until(async () => (await inside()).includes('the notes'), 8000), 'the preview window shows the file')
    const withPreview = await renderers()
    ok(withPreview.length === before.length && withPreview.every((s) => s === true), `and the preview window shares it (${JSON.stringify(withPreview)})`)
    // A page that left would lose the mark.
    const stays = async (href) => {
      await win.evaluate((h) => {
        window.__stillHere = true
        const a = document.createElement('a')
        a.href = h
        document.body.appendChild(a)
        a.click()
        a.remove()
      }, href)
      await sleep(800)
      return win.evaluate(() => window.__stillHere === true).catch(() => false)
    }
    ok(await stays('phone.html'), 'it does not go to another file beside it')
    ok(await stays(pathToFileURL(join(dir, 'other.html')).href), 'nor to a file elsewhere')
    ok((await inside()).includes('the notes'), 'its preview window is still there')
    const kept = await app.evaluate(() => globalThis.__e2eWindows().map((w) => w.restored))
    ok(kept.length === 1 && kept[0] === true, `and it still takes files from outside (${JSON.stringify(kept)})`)
  } finally {
    await app.close()
    await sleep(600)
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    rmSync(dir, { recursive: true, force: true })
  }
}

/** A FILE'S PATH IN THE ADDRESS FIELD OPENS THE FILE (owner, 2026-11-09: "cant
 *  open this path directly in prism"), in its folder with its row selected,
 *  as a double-click would. Pasted spellings too. */
export async function openByPathScenario(fixtures) {
  console.log("a file's path in the address field opens the file (owner, 2026-11-09)")
  const dir = join(fixtures, 'openbypath')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, 'inside folder'), { recursive: true })
  writeFileSync(join(dir, 'notes.txt'), 'the notes\n')
  writeFileSync(join(dir, 'guide.md'), '# The guide\n\nA paragraph of the guide.\n')
  writeFileSync(join(dir, 'inside folder', 'deep.md'), '# Deep\n\nA paragraph from deep inside.\n')
  writeFileSync(join(dir, 'inside folder', 'page.txt'), 'the page text\n')
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'notes.txt'))
  const body = () => win.evaluate(() => document.body.innerText)
  const inViewer = () => until(async () => (await win.locator(FOLDER_LIST).count()) === 0 && (await win.locator('.browse-viewer-toolbar').count()) > 0, 8000)
  const selected = () =>
    win.evaluate(() => document.querySelector('[data-testid="browse-list"] [aria-selected="true"]')?.getAttribute('data-browse-path') ?? '')
  const opens = async (typed, file, text, how) => {
    await typePath(win, typed)
    ok(await inViewer(), `${how}: the file opens in the viewer (${JSON.stringify((await body()).slice(0, 120))})`)
    ok(await until(async () => (await body()).includes(text), 8000), `${how}: it shows the file (${JSON.stringify((await body()).slice(0, 120))})`)
    await toList(win)
    ok(sameDir(await shownDir(win), dirname(file)), `${how}: its folder is behind it (${await shownDir(win)})`)
    ok(await until(async () => sameDir(await selected(), file), 5000), `${how}: its row is selected (${await selected()})`)
  }
  try {
    await explorerAt(win, dir)
    await opens(join(dir, 'guide.md'), join(dir, 'guide.md'), 'A paragraph of the guide', 'a markdown file')
    // Elsewhere than the folder on screen, and through the spellings a paste has.
    const deep = join(dir, 'inside folder', 'deep.md')
    await opens(deep, deep, 'A paragraph from deep inside', 'another folder')
    await explorerAt(win, dir)
    await opens(`"${deep}"`, deep, 'A paragraph from deep inside', "Windows' Copy as path")
    await explorerAt(win, dir)
    await opens(deep.replace(/\\/g, '/'), deep, 'A paragraph from deep inside', 'forward slashes')
    await explorerAt(win, dir)
    await opens(`  ${deep}   `, deep, 'A paragraph from deep inside', 'spaces around it')
    await explorerAt(win, dir)
    // A file's name in another case is the same file.
    await opens(deep.toUpperCase(), deep, 'A paragraph from deep inside', 'another case')
    await explorerAt(win, dir)
    // A folder still goes there, and a path that is nothing still says so.
    await typePath(win, join(dir, 'inside folder'))
    ok(await landed(win, join(dir, 'inside folder')), 'a folder path still goes to the folder')
    await explorerAt(win, dir)
    await typePath(win, join(dir, 'nothing here.md'))
    ok(await until(async () => (await body()).includes('nothing here.md cannot be opened'), 5000), `a path that is nothing says so (${JSON.stringify((await body()).slice(0, 160))})`)
    ok((await win.locator(FOLDER_LIST).count()) > 0, 'and the list stays')
    ok((await listRow(win, 'notes.txt').count()) === 1, 'with its rows')
    const field = win.locator('.folder-browser input[aria-label="Folder path"]')
    ok(
      await until(async () => (await field.count()) === 1 && (await field.inputValue()) === join(dir, 'nothing here.md'), 3000),
      'and the typed path is back in the field to be put right'
    )
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

/** A workbook written by hand: the library's own writer drops every fill. */
async function colourBook() {
  const AdmZip = (await import('adm-zip')).default
  const zip = new AdmZip()
  const add = (name, text) => zip.addFile(name, Buffer.from(text, 'utf8'))
  add('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>')
  add('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>')
  add('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Colours" sheetId="1" r:id="rId1"/></sheets></workbook>')
  add('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>')
  add('xl/styles.xml', '<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFC00000"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFC000"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="0" fillId="2" borderId="0" xfId="0" applyFill="1"/><xf numFmtId="0" fontId="0" fillId="3" borderId="0" xfId="0" applyFill="1"/></cellXfs></styleSheet>')
  const text = (r, s, t) => `<c r="${r}" t="inlineStr"${s ? ` s="${s}"` : ''}><is><t>${t}</t></is></c>`
  add('xl/worksheets/sheet1.xml', `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1">${text('A1', 0, 'plain words')}<c r="B1"><v>4242</v></c></row><row r="2">${text('A2', 1, 'dark fill')}</row><row r="3">${text('A3', 2, 'light fill')}</row></sheetData></worksheet>`)
  return zip.toBuffer()
}

/** A one-table Word document and a one-table book, the other kinds that pour
 *  a file's tables into the same sheet. */
async function colourDocx() {
  const AdmZip = (await import('adm-zip')).default
  const zip = new AdmZip()
  const add = (name, text) => zip.addFile(name, Buffer.from(text, 'utf8'))
  add('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
  add('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
  add('word/document.xml', '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>word paragraph</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>word cell</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>')
  return zip.toBuffer()
}

async function colourEpub() {
  const AdmZip = (await import('adm-zip')).default
  const zip = new AdmZip()
  const add = (name, text) => zip.addFile(name, Buffer.from(text, 'utf8'))
  add('mimetype', 'application/epub+zip')
  add('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
  add('book.opf', '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0"><metadata/><manifest><item id="c" href="c.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c"/></spine></package>')
  add('c.xhtml', '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><body><p>book paragraph</p><table><tr><td>book cell</td></tr></table></body></html>')
  return zip.toBuffer()
}

/**
 * THE SAME FILE HAS THE SAME COLOURS ON EVERY SURFACE (owner, 2026-11-09, #493:
 * "the amu report has black letters normally but in the preview the text is
 * white"). Reads the computed colours in the pane, the preview window and the
 * full view, in every theme: text with no colour of its own is the paper's
 * dark ink, and a real dark fill keeps its light text.
 */
export async function sheetColoursScenario(fixtures) {
  console.log('a document has the same colours in the pane, the window and the full view (#493)')
  const INK = 'rgb(31, 33, 38)'
  const WHITE = 'rgb(255, 255, 255)'
  const WANT = { 'plain words': INK, 4242: INK, 'light fill': INK, 'dark fill': WHITE }
  const dir = join(fixtures, 'sheetcolours')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'notes.txt'), 'the notes\n')
  writeFileSync(join(dir, 'book.xlsx'), await colourBook())
  writeFileSync(join(dir, 'letter.docx'), await colourDocx())
  writeFileSync(join(dir, 'novel.epub'), await colourEpub())
  writeFileSync(join(dir, 'table.md'), '# Table\n\nmark paragraph\n\n| Head |\n|---|\n| mark cell |\n')
  copyFileSync(join(fixtures, 'sample.pdf'), join(dir, 'paper.pdf'))
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'notes.txt'))
  let windowMode = false
  const startStyle = await win.evaluate(() => localStorage.getItem('prism.style'))
  const startGround = await win.evaluate(() => document.documentElement.style.getPropertyValue('--p-bg'))
  const groundNow = () => win.evaluate(() => document.documentElement.style.getPropertyValue('--p-bg'))
  const storedStyle = () => win.evaluate(() => localStorage.getItem('prism.style'))
  const setStyle = (id) =>
    win.evaluate((v) => {
      if (v === null) localStorage.removeItem('prism.style')
      else localStorage.setItem('prism.style', v)
      window.dispatchEvent(new StorageEvent('storage', { storageArea: localStorage, key: 'prism.style' }))
    }, id)
  const wins = () => app.evaluate(() => globalThis.__e2ePreviewWindows?.() ?? [])
  /** The colours a surface shows: `pane`, `window` or `full`. Null until the
   *  document is drawn there. */
  const read = (where) =>
    win.evaluate((at) => {
      const w = window.__prismPreviewWindow
      const box =
        at === 'window'
          ? !w || w.closed
            ? null
            : w.document.querySelector('[data-preview-window-body]')
          : at === 'pane'
            ? document.querySelector('[data-browse-preview]')
            : document
      if (!box) return null
      const view = box.ownerDocument?.defaultView ?? window
      const colour = (el) => view.getComputedStyle(el).color
      const cell = (text) => [...box.querySelectorAll('td')].find((el) => el.textContent.trim() === text)
      const para = (text) => [...box.querySelectorAll('p')].find((el) => el.textContent.trim() === text)
      const out = {}
      for (const t of ['plain words', '4242', 'light fill', 'dark fill', 'word cell', 'book cell', 'mark cell']) {
        const el = cell(t)
        if (el) out[t] = colour(el)
      }
      for (const t of ['word paragraph', 'book paragraph', 'mark paragraph']) {
        const el = para(t)
        if (el) out[t] = colour(el)
      }
      const span = box.querySelector('.p-pdf-textlayer span')
      if (span) out.pdfText = colour(span)
      return out
    }, where)
  const drawn = async (where, key) => (await read(where))?.[key] !== undefined
  const row = (name) => listRow(win, name)
  const pick = async (name) => {
    const box = await row(name).boundingBox()
    await row(name).click({ position: { x: 30, y: box.height / 2 } })
    await sleep(250)
  }
  /** Back to the theme it began on, and staying there: the readings below
   *  compare one surface with another, so they need the same theme. Forcing
   *  18 themes in a second can leave a later write of the old one behind. */
  const putBack = () =>
    until(
      async () => {
        if ((await storedStyle()) === startStyle && (await groundNow()) === startGround) return true
        await setStyle(startStyle)
        return false
      },
      4000,
      200
    )
  /** Every shipped theme, the sheet's colours read in each. */
  const everyTheme = async (where) => {
    const wrong = []
    const grounds = new Set()
    for (const id of THEME_ORDER) {
      await setStyle(id)
      await win.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
      grounds.add(await win.evaluate(() => document.documentElement.style.getPropertyValue('--p-bg')))
      const got = await read(where)
      for (const [text, want] of Object.entries(WANT)) if (got?.[text] !== want) wrong.push(`${id}: "${text}" is ${got?.[text]}`)
    }
    ok(wrong.length === 0, `${where}: the sheet's ink and light text in all ${THEME_ORDER.length} themes (${wrong.slice(0, 6).join('; ') || 'all right'})`)
    ok(grounds.size > 4, `${where}: the themes really changed (${grounds.size} grounds)`)
    await putBack()
    ok((await groundNow()) === startGround, `${where}: the theme is put back`)
  }
  const OTHERS = [
    { file: 'letter.docx', keys: ['word cell', 'word paragraph'] },
    { file: 'novel.epub', keys: ['book cell', 'book paragraph'] },
    { file: 'table.md', keys: ['mark cell', 'mark paragraph'] },
    { file: 'paper.pdf', keys: ['pdfText'] }
  ]
  try {
    await explorerAt(win, dir)

    // The pane.
    const toggle = win.locator('[data-testid="folder-browser"] button[aria-label="Preview pane"]').first()
    if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click()
    await pick('book.xlsx')
    ok(await until(() => drawn('pane', 'plain words'), 15000), 'the workbook is drawn in the pane')
    await everyTheme('pane')
    const inPane = {}
    for (const { file, keys } of OTHERS) {
      await pick(file)
      ok(await until(() => drawn('pane', keys[0]), 15000), `${file} is drawn in the pane`)
      inPane[file] = await read('pane')
    }

    // The window.
    await pickStyleSegment(win, 'preview-opens', 'Window')
    windowMode = true
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 10000 })
    await sleep(300)
    const openWindow = async (file, key) => {
      await pick(file)
      await row(file).focus()
      await win.keyboard.press('Space')
      ok(await until(async () => (await wins()).length === 1, 5000), `Space opens ${file} in the window`)
      ok(await until(() => drawn('window', key), 15000), `${file} is drawn in the window`)
    }
    const shutWindow = async () => {
      await win.keyboard.press('Space')
      ok(await until(async () => (await wins()).length === 0, 3000), 'Space closes the window')
    }
    await openWindow('book.xlsx', 'plain words')
    const mode = await win.evaluate(() => window.__prismPreviewWindow.document.compatMode)
    ok(mode === 'CSS1Compat', `the window's page is in standards mode, as the app's is (${mode})`)
    // What standards mode changes, the layout that took quirks for granted.
    const fit = await win.evaluate(() => {
      const w = window.__prismPreviewWindow
      const r = w.document.querySelector('[data-preview-window]').getBoundingClientRect()
      const s = w.document.querySelector('.p-sheet').getBoundingClientRect()
      return { h: Math.round(r.height), inner: w.innerHeight, sheetW: Math.round(s.width), sheetH: Math.round(s.height) }
    })
    ok(fit.h === fit.inner && fit.sheetW > 100 && fit.sheetH > 50, `the window still fills its frame and the sheet its window (${JSON.stringify(fit)})`)
    await everyTheme('window')
    const looked = await previewPage(app, win)
    if (looked) await looked.screenshot({ path: join(SHOTS, 'sheet-colours-window.png') }).catch(() => {})
    await shutWindow()
    for (const { file, keys } of OTHERS) {
      await putBack()
      await openWindow(file, keys[0])
      const got = await read('window')
      for (const k of keys) ok(got[k] === inPane[file][k], `${file}: "${k}" in the window is the pane's (${got[k]} and ${inPane[file][k]})`)
      await shutWindow()
    }
    await pickStyleSegment(win, 'preview-opens', 'Panel')
    windowMode = false
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 10000 })

    // The full view.
    await viewFile(win, 'book.xlsx')
    ok(await until(() => drawn('full', 'plain words'), 15000), 'the workbook is drawn in the full view')
    await everyTheme('full')
    for (const { file, keys } of OTHERS) {
      await viewFile(win, file)
      ok(await until(() => drawn('full', keys[0]), 15000), `${file} is drawn in the full view`)
      await putBack()
      const got = await read('full')
      for (const k of keys) ok(got[k] === inPane[file][k], `${file}: "${k}" in the full view is the pane's (${got[k]} and ${inPane[file][k]})`)
    }
  } finally {
    await setStyle(startStyle).catch(() => {})
    if (windowMode) await pickStyleSegment(win, 'preview-opens', 'Panel').catch(() => {})
    await app.close().catch(() => {})
    await sleep(600)
    rmSync(dir, { recursive: true, force: true })
  }
}

/** A MARKDOWN FILE PREVIEWS (owner, 2026-11-09: "it cant be previewd only viewd
 *  normally"), in the pane and in the window, and stays open. */
export async function markdownPreviewScenario(fixtures) {
  console.log('a markdown file previews and stays open (owner, 2026-11-09)')
  const dir = join(fixtures, 'mdpreview')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'notes.txt'), 'the notes\n')
  writeFileSync(
    join(dir, 'README.md'),
    '# Readme fixture\n\nThe readme paragraph.\n\n| | | Kode |\n|---|---|---|\n| **A** | words | [`src/`](src/) |\n\n## Changelog\n\n**0.2.3** (09.11.2026): A line.\n'
  )
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'notes.txt'))
  let windowMode = false
  const wins = () => app.evaluate(() => globalThis.__e2ePreviewWindows?.() ?? [])
  const inWindow = () =>
    win.evaluate(() => {
      const w = window.__prismPreviewWindow
      return !w || w.closed ? '' : (w.document.querySelector('[data-preview-window-body]')?.textContent ?? '')
    })
  const inPane = () =>
    win.evaluate(() => {
      const b = document.querySelector('[data-browse-preview]')
      return b && b.getClientRects().length ? b.innerText : ''
    })
  const pick = async (name) => {
    const box = await listRow(win, name).boundingBox()
    await listRow(win, name).click({ position: { x: 30, y: box.height / 2 } })
    await sleep(300)
  }
  const toggleBtn = () => win.locator('[data-testid="folder-browser"] button[aria-label="Preview pane"]').first()
  const pressed = async () => (await toggleBtn().getAttribute('aria-pressed')) === 'true'
  try {
    await explorerAt(win, dir)
    // The window, Space on the markdown row, the first opening of this window.
    await pickStyleSegment(win, 'preview-opens', 'Window')
    windowMode = true
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 10000 })
    // A path that failed just before (the row selection it leaves is not the file's).
    await typePath(win, join(dir, 'nothing here'))
    await until(async () => (await win.evaluate(() => document.body.innerText)).includes('nothing here cannot be opened'), 5000)
    await typePath(win, dir)
    await landed(win, dir)
    await pick('README.md')
    await listRow(win, 'README.md').focus()
    await win.keyboard.press('Space')
    ok(await until(async () => (await wins()).length === 1, 5000), 'Space on the markdown row opens the window')
    ok(await until(async () => (await inWindow()).includes('The readme paragraph'), 8000), `the window shows the markdown (${JSON.stringify((await inWindow()).slice(0, 120))})`)
    await sleep(800)
    ok((await wins()).length === 1 && (await pressed()), `and the window stays open (${(await wins()).length} window(s), toggle ${await pressed()})`)
    ok((await inWindow()).includes('The readme paragraph'), 'still showing the markdown')
    await listRow(win, 'README.md').focus()
    await win.keyboard.press('Space')
    ok(await until(async () => (await wins()).length === 0, 3000), 'Space closes it')
    await pickStyleSegment(win, 'preview-opens', 'Panel')
    windowMode = false
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 10000 })
    // The pane first.
    await pick('README.md')
    if (await pressed()) {
      await toggleBtn().click()
      await until(async () => !(await pressed()), 3000)
    }
    await listRow(win, 'README.md').focus()
    await win.keyboard.press('Space')
    ok(await until(async () => (await inPane()).includes('The readme paragraph'), 8000), `the pane shows the markdown (${JSON.stringify((await inPane()).slice(0, 120))})`)
    await sleep(800)
    ok((await pressed()) && (await inPane()).includes('The readme paragraph'), 'and the pane stays open')
    await listRow(win, 'README.md').focus()
    await win.keyboard.press('Space')
    ok(await until(async () => !(await pressed()), 3000), 'Space shuts the pane')
    // A flag nobody asked for in Window mode: put back off, and no window is ever made.
    await listRow(win, 'README.md').focus()
    await win.keyboard.press('Space')
    ok(await until(async () => await pressed(), 3000), 'the pane is on again')
    const opensBefore = await app.evaluate(() => globalThis.__e2ePreviewOpens?.() ?? -1)
    await pickStyleSegment(win, 'preview-opens', 'Window')
    windowMode = true
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 10000 })
    ok(await until(async () => !(await pressed()), 3000), 'Window mode: the flag left on by the panel is put back off')
    await sleep(500)
    const opensAfter = await app.evaluate(() => globalThis.__e2ePreviewOpens?.() ?? -1)
    ok(opensBefore >= 0 && opensAfter === opensBefore, `and no window was made for it (${opensBefore} before, ${opensAfter} after)`)
  } finally {
    if (windowMode) await pickStyleSegment(win, 'preview-opens', 'Panel').catch(() => {})
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * GOING INTO A FOLDER CLEARS THE PREVIEW (#300 review; owner, 2026-10-06, of a
 * zip opened from Downloads whose card stayed in the pane beside its contents:
 * "what should we do about the double view"). From a SELECTED item, so the
 * pane is open: into the zip (double-click) and into a plain folder (Enter),
 * the pane stays at its width and says "Select a file to preview"; a file
 * picked there previews as before; Back keeps it empty. Nothing is previewed
 * on its own.
 */
export async function previewClearsScenario(fixtures) {
  console.log('going into a folder clears the preview (#300 review)')
  const { dir } = await zipWorld(fixtures, 'previewclears')
  mkdirSync(join(dir, 'sub'), { recursive: true })
  writeFileSync(join(dir, 'sub', 'a.txt'), 'inside the sub folder\n')
  writeFileSync(join(dir, 'sub', 'b.txt'), 'the second file\n')
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'notes.txt'))
  const pane = () =>
    win.evaluate(() => {
      const box = document.querySelector('[data-browse-preview]')
      const rect = box?.getClientRects().length ? box.getBoundingClientRect() : null
      return {
        shown: !!rect,
        width: rect ? Math.round(rect.width) : 0,
        empty: !!box?.querySelector('[data-preview-empty]'),
        card: !!box?.querySelector('[data-archive-card]'),
        // What is ON SCREEN: other tabs keep their viewers mounted in the
        // same box, hidden (aria-hidden), and their text is not the pane's.
        text: (() => {
          if (!box) return ''
          const copy = box.cloneNode(true)
          copy.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove())
          return copy.textContent ?? ''
        })()
      }
    })
  const where = async () => (await win.locator('.browse-path').getAttribute('data-path')) ?? ''
  try {
    await explorerAt(win, dir)
    // The zip selected: its card in the pane.
    await zipRow(win, 'Wind-0.2.2.zip').click()
    ok(await until(async () => (await pane()).card, 10000), 'the selected zip previews as its card')
    await sleep(400)
    const open = await pane()
    // Into it: the card goes, the pane stays, at its width.
    await zipRow(win, 'Wind-0.2.2.zip').dblclick()
    ok(await until(async () => (await win.locator('[data-archive-strip]').count()) === 1, 10000), 'double-click goes into the zip')
    ok(await until(async () => (await pane()).empty, 5000), `the pane clears to its empty state (${JSON.stringify(await pane())})`)
    let now = await pane()
    ok(!now.card, 'the zip card is not shown beside its own contents')
    ok(now.shown && Math.abs(now.width - open.width) <= 1, `the pane stays open at its width (${open.width} -> ${now.width})`)
    ok(/Select a file to preview/.test(now.text), `and says what to do (${now.text})`)
    ok(
      (await win.locator('[data-testid="browse-list"] [data-browse-path][aria-selected="true"]').count()) === 0,
      'nothing inside is picked for you'
    )
    await win.screenshot({ path: join(SHOTS, 'preview-empty-zip.png') })
    // Deeper, still empty; then a file there previews.
    await zipRow(win, 'Wind-0.2.2.zip\\Wind').dblclick()
    await until(async () => (await zipRows(win)).some((p) => p.endsWith('package.json')), 10000)
    await sleep(300)
    ok((await pane()).empty, 'one folder further in, still empty')
    await zipRow(win, 'package.json').click()
    ok(await until(async () => /"wind"/.test((await pane()).text), 15000), 'a file picked inside previews as before')
    ok(!(await pane()).empty, 'and the empty state is gone')
    // Back: the place before, the pane empty again.
    await win.locator('[data-testid="browse-list"]').focus()
    await win.keyboard.press('Alt+ArrowLeft')
    ok(await until(async () => (await where()).endsWith('Wind-0.2.2.zip')), 'Back walks out a folder')
    ok(await until(async () => (await pane()).empty, 5000), 'and Back clears the preview too')
    // A plain folder the same way: a file selected, then Enter on the folder.
    await win.keyboard.press('Alt+ArrowLeft')
    ok(await until(async () => (await where()) === dir), 'Back out of the zip')
    await zipRow(win, 'notes.txt').click()
    ok(await until(async () => /beside the zip/.test((await pane()).text), 10000), 'a file beside it previews')
    const before = await pane()
    await zipRow(win, '\\sub').click()
    await sleep(300)
    ok(/beside the zip/.test((await pane()).text), 'selecting the folder keeps the file in the pane')
    await win.keyboard.press('Enter')
    ok(await until(async () => (await where()).endsWith('\\sub')), 'Enter goes into the folder')
    ok(await until(async () => (await pane()).empty, 5000), 'and the pane clears to its empty state')
    now = await pane()
    ok(now.shown && Math.abs(now.width - before.width) <= 1, `at the same width (${before.width} -> ${now.width})`)
    ok(!/beside the zip/.test(now.text), 'the file from the folder before is gone')
    await win.screenshot({ path: join(SHOTS, 'preview-empty-folder.png') })
    await zipRow(win, 'a.txt').click()
    ok(await until(async () => /inside the sub folder/.test((await pane()).text), 10000), 'a file picked there previews')
    // Back out of the folder: the pane is empty again.
    await win.keyboard.press('Alt+ArrowLeft')
    ok(await until(async () => (await pane()).empty, 5000), 'Back out of it, empty once more')
  } finally {
    await app.close()
  }
}
