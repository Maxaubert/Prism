/** The e2e's scenarios for archives: browse, write, extract, passwords. Run through run.mjs, which holds the order. */
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { BIG, buildBigFixtures } from '../fixtures.mjs'
import {
  armExtractProbe,
  BIN_LIST,
  binApp,
  carryOver,
  explorerAt,
  explorerTab,
  fakeBin,
  inZip,
  launch,
  launchWith,
  listRow,
  listSpace,
  markedNames,
  NO_INDEX,
  offscreen,
  ok,
  processCount,
  ROOT,
  SHOTS,
  shownDir,
  sleep,
  startApp,
  switchStyle,
  throughTheWindow,
  toList,
  treeOf,
  typePath,
  until,
  viewing,
  writeAsar,
  writeTabs,
  XWIN,
  zipGo,
  zipRow,
  zipRows,
  zipWhere,
  zipWorld
} from '../harness.mjs'

/** Inside a zip too: Delete, the row goes, the next row takes over, Delete again. */
export async function deleteZipScenario(fixtures) {
  console.log('delete twice inside a zip')
  const dir = join(fixtures, 'delzip')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const AdmZip = (await import('adm-zip')).default
  const pack = new AdmZip()
  for (const n of ['a.txt', 'b.txt', 'c.txt', 'd.txt']) pack.addFile(n, Buffer.from(n))
  pack.writeZip(join(dir, 'pack.zip'))
  const { app, win } = await launch(join(dir, 'pack.zip'))
  const cdp = await win.context().newCDPSession(win)
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  const rows = () => win.locator('[data-testid="browse-list"] .browse-row[data-browse-path]').count()
  const confirm = async () => {
    await win.waitForSelector('[role="dialog"]', { timeout: 5000 })
    // A zip member is always permanent: the question has no middle button.
    await win.locator('[role="dialog"] button:text-is("Delete permanently")').click()
  }
  try {
    await inZip(win, join(dir, 'pack.zip'))
    await sleep(600)
    const before = await rows()
    ok(before === 4, `the zip lists its four members (${before})`)
    await listRow(win, 'b.txt').click({ position: { x: 30, y: 10 } })
    await sleep(300)
    await win.keyboard.press('Delete')
    await confirm()
    ok(await until(async () => (await rows()) === 3, 5000), 'the member goes')
    await sleep(300)
    await win.keyboard.press('Delete')
    ok(
      await until(async () => (await win.locator('[role="dialog"]').count()) === 1, 3000),
      'Delete again asks again with no click between'
    )
    await confirm().catch(() => {})
    ok(await until(async () => (await rows()) === 2, 5000), 'and the second Delete takes a member too')
    ok(new AdmZip(join(dir, 'pack.zip')).getEntries().length === 2, 'and the zip really lost two')
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

/** Main's folder picker, answered: "Extract to..." asks in a native dialog,
 *  which nothing can drive, so the answer is planted in main instead. */
async function answerFolderDialog(app, dir) {
  await app.evaluate(({ dialog }, d) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] })
  }, dir)
}

/** The row menu of one archive member, opened. */
async function openMemberMenu(win, name) {
  await win.locator('[data-testid="browse-list"] .browse-row', { hasText: name }).first().click({ button: 'right' })
  await win.waitForSelector('[role="menu"]', { timeout: 5000 })
}

/**
 * EVERY WAY OF EXTRACTING, ONE WINDOW (2026-09-19, #166).
 *
 * Owner: "there are so many options to extract, and some use different
 * methods. I would like it to just be one kind of view that appears." Each
 * route is driven through the control a person uses (the verb row, the row
 * menus, the panel's own menu, main's folder dialog answered for the two that
 * ask), on BOTH engines, and each is held to the same five things. The tree
 * row's verb is in `treeVerbs` and the drag onto a sidebar folder is in
 * `drag`, beside the rest of what those scenarios prove.
 */
export async function extractWindowScenario(fixtures) {
  console.log('one extraction window, every route')
  const zips = join(fixtures, 'zips')
  const picked = join(fixtures, 'zips', 'picked')
  const leftovers = () =>
    readdirSync(zips).filter((n) => n.startsWith('.prism-extract-'))
  const clean = () => {
    rmSync(picked, { recursive: true, force: true })
    for (const n of readdirSync(zips))
      if (/^(Collection|one|sub|note|wrapped|read-only)( \(\d+\))?(\.txt)?$/.test(n))
        rmSync(join(zips, n), { recursive: true, force: true })
  }
  clean()
  mkdirSync(picked, { recursive: true })

  // ---- a zip: the in-process engine ------------------------------------
  {
    const { app, win } = await launch(join(zips, 'wrapped.zip'))
    try {
      await inZip(win, join(zips, 'wrapped.zip'))
      await answerFolderDialog(app, picked)

      await throughTheWindow(win, 'zip, Extract to… on the verb row', 'wrapped.zip', () =>
        win.click('[data-archive-strip] [data-archive-verb="extract-to"]')
      )
      ok(
        existsSync(join(picked, 'Collection', 'sub', 'two.txt')),
        'and the archive landed in the folder that was picked'
      )

      // The panel's own menu, on its dead space.
      const list = await win.locator('[data-testid="browse-list"]').boundingBox()
      await throughTheWindow(win, "zip, Extract here on the panel's menu", 'wrapped.zip', async () => {
        await win.mouse.click(list.x + list.width / 2, list.y + list.height - 12, { button: 'right' })
        await win.waitForSelector('[role="menu"]', { timeout: 5000 })
        await win.locator('[role="menu"] >> text="Extract here"').click()
      })
      ok(existsSync(join(zips, 'Collection', 'one.txt')), 'and it landed beside the archive')

      // A FOLDER row: "Extract folder here" stages beside the archive and
      // renames across, which is a different route from the members' one.
      await throughTheWindow(win, 'zip, Extract folder here', 'wrapped.zip', async () => {
        await openMemberMenu(win, 'Collection')
        await win.locator('[role="menu"] >> text="Extract this folder"').click()
      })
      ok(
        existsSync(join(zips, 'Collection (2)', 'sub', 'two.txt')),
        'the folder landed beside the first, never over it'
      )

      // Into an EMPTY picked folder, so what is asserted is the route and not
      // how a name that is already taken gets resolved.
      rmSync(join(picked, 'Collection'), { recursive: true, force: true })
      await throughTheWindow(win, 'zip, Extract folder to…', 'wrapped.zip', async () => {
        await openMemberMenu(win, 'Collection')
        await win.locator('[role="menu"] >> text="Extract this folder to…"').click()
      })
      ok(
        existsSync(join(picked, 'Collection', 'sub', 'two.txt')),
        'and the folder landed in the picked one, shape intact'
      )

      // A FILE row, both verbs. Walk into the folder first.
      await win.locator('[data-testid="browse-list"] .browse-row', { hasText: 'Collection' }).first().dblclick()
      await win.waitForSelector('[data-testid="browse-list"] .browse-row:has-text("one.txt")', { timeout: 5000 })
      await throughTheWindow(win, 'zip, Extract here on a member', 'wrapped.zip', async () => {
        await openMemberMenu(win, 'one.txt')
        await win.locator('[role="menu"] >> text="Extract this file"').click()
      })
      ok(
        readFileSync(join(zips, 'one.txt'), 'utf8') === 'first',
        'the member landed beside the archive, byte for byte'
      )
      await throughTheWindow(win, 'zip, Extract to… on a member', 'wrapped.zip', async () => {
        await openMemberMenu(win, 'one.txt')
        await win.locator('[role="menu"] >> text="Extract this file to…"').click()
      })
      ok(existsSync(join(picked, 'one.txt')), 'and in the picked folder')
      ok(leftovers().length === 0, `no staging folder is left behind (${leftovers().join(', ')})`)
      ok(
        (await win.locator('[data-job-chip]').count()) === 0,
        'and none of it went near the job chip, which is for pastes now'
      )
    } finally {
      await app.close()
    }
  }
  await sleep(900)

  // ---- a 7z: the bundled 7-Zip -----------------------------------------
  clean()
  mkdirSync(picked, { recursive: true })
  {
    const { app, win } = await launch(join(zips, 'read-only.7z'))
    try {
      await inZip(win, join(zips, 'read-only.7z'))
      await answerFolderDialog(app, picked)

      await throughTheWindow(win, '7z, Extract here on the verb row', 'read-only.7z', () =>
        win.click('[data-archive-strip] [data-archive-verb="extract-here"]')
      )
      ok(
        existsSync(join(zips, 'read-only', 'note.txt')) &&
          existsSync(join(zips, 'read-only', 'sub', 'deep.txt')),
        'the whole 7z landed in a folder named after it'
      )

      await throughTheWindow(win, '7z, Extract to… on the verb row', 'read-only.7z', () =>
        win.click('[data-archive-strip] [data-archive-verb="extract-to"]')
      )
      ok(existsSync(join(picked, 'read-only', 'sub', 'deep.txt')), 'and in the picked folder')

      await throughTheWindow(win, '7z, Extract folder here', 'read-only.7z', async () => {
        await openMemberMenu(win, 'sub')
        await win.locator('[role="menu"] >> text="Extract this folder"').click()
      })
      ok(existsSync(join(zips, 'sub', 'deep.txt')), 'the folder landed beside the archive')

      // The members' route on 7-Zip stages INSIDE the destination and lands by
      // rename, so what is checked is the file AND that the staging has gone.
      await throughTheWindow(win, '7z, Extract here on a member', 'read-only.7z', async () => {
        await openMemberMenu(win, 'note.txt')
        await win.locator('[role="menu"] >> text="Extract this file"').click()
      })
      ok(
        /hello from inside a 7z/.test(readFileSync(join(zips, 'note.txt'), 'utf8')),
        'the member landed beside the archive'
      )
      await throughTheWindow(win, '7z, Extract folder to…', 'read-only.7z', async () => {
        await openMemberMenu(win, 'sub')
        await win.locator('[role="menu"] >> text="Extract this folder to…"').click()
      })
      ok(existsSync(join(picked, 'sub', 'deep.txt')), 'and a folder in the picked one')
      ok(leftovers().length === 0, `no staging folder is left behind (${leftovers().join(', ')})`)
      ok(
        readdirSync(picked).filter((n) => n.startsWith('.prism-extract-')).length === 0,
        'in the picked folder either'
      )

      // The temp extraction that VIEWS a member stays silent: no window.
      await armExtractProbe(win)
      await win.locator('[data-testid="browse-list"] .browse-row', { hasText: 'note.txt' }).first().dblclick()
      await win.waitForFunction(() => /hello from inside a 7z/.test(document.body.innerText), null, {
        timeout: 15000
      })
      ok(
        (await win.evaluate(() => !window.__xw.mounted)) === true,
        'viewing a member raises no extraction window: that one is not a write the user can see'
      )
    } finally {
      await app.close()
      clean()
    }
  }
}

/** Our own 7-Zip children: the ones working on the big box, not every 7z on
 *  the machine. */
function sevenZipsOnTheBox() {
  return processCount('7z.exe', '*e2e*big*box*')
}

/**
 * CANCEL, AND THE ERROR (2026-09-19, #166), on archives slow enough to be
 * caught in the act (`buildBigFixtures`: PPMd, twenty seconds to extract).
 *
 * Owner, of the button asked for the same day: no X, Escape and clicking
 * outside do nothing, and Cancel stops the extraction and cleans up what was
 * half written. So with REAL keys and a REAL mouse this time: the window
 * shows real progress, shrugs off Escape, a click outside and the shortcuts
 * that would have reached the app behind it; then Cancel, on each of the three
 * shapes of clean-up (a landing folder, a staging folder beside the archive, a
 * staging folder inside a picked destination) and on the in-process engine;
 * and after each one the 7-Zip process is gone and the folder is, path for
 * path, what it was before, the user's own files included.
 */
export async function extractCancelScenario() {
  console.log('cancelling an extraction, and one that fails')
  const { big, many, corrupt, locked7z, lockedZip } = await buildBigFixtures()
  const box = join(BIG, 'box')
  rmSync(box, { recursive: true, force: true })
  mkdirSync(join(box, 'Big'), { recursive: true })
  mkdirSync(join(box, 'picked', 'Big'), { recursive: true })
  // The user's OWN files, under the very names the archives are about to use.
  writeFileSync(join(box, 'keep.txt'), 'mine, and staying')
  writeFileSync(join(box, 'Big', 'mine.txt'), 'in a folder the archive also has')
  writeFileSync(join(box, 'picked', 'Big', 'mine.txt'), 'and one in the picked folder')
  for (const [from, name] of [
    [big, 'big.7z'],
    [many, 'many.zip'],
    [corrupt, 'corrupt.7z'],
    [locked7z, 'locked.7z'],
    [lockedZip, 'locked.zip']
  ])
    copyFileSync(from, join(box, name))
  const before = treeOf(box)
  const untouched = (label) => {
    const now = treeOf(box)
    const extra = now.filter((p) => !before.includes(p))
    const lost = before.filter((p) => !now.includes(p))
    ok(extra.length === 0, `${label}: nothing half-written is left (${extra.slice(0, 4).join(', ')})`)
    ok(lost.length === 0, `${label}: and nothing that was there is gone (${lost.join(', ')})`)
    ok(
      readFileSync(join(box, 'keep.txt'), 'utf8') === 'mine, and staying' &&
        readFileSync(join(box, 'Big', 'mine.txt'), 'utf8') === 'in a folder the archive also has' &&
        readFileSync(join(box, 'picked', 'Big', 'mine.txt'), 'utf8') === 'and one in the picked folder',
      `${label}: the files that were there before are byte for byte what they were`
    )
  }
  const pctNow = (win) =>
    win.evaluate((sel) => Number(document.querySelector(sel)?.getAttribute('data-extract-pct') || -1), XWIN)
  /** Wait until the window is up and the bar has MOVED, then press Cancel and
   *  wait for the window to go. Answers the phases it went through. */
  const cancelMidFlight = async (win, label, { seven }) => {
    await win.waitForSelector(`${XWIN}[data-phase="running"]`, { timeout: 20000 })
    await win.waitForFunction(
      (sel) => Number(document.querySelector(sel)?.getAttribute('data-extract-pct') || 0) >= 1,
      XWIN,
      { timeout: 30000 }
    )
    if (seven)
      ok((await until(() => sevenZipsOnTheBox() > 0, 8000)) > 0, `${label}: 7-Zip is running`)
    const at = await pctNow(win)
    ok(at >= 1 && at < 100, `${label}: caught mid-flight, at ${at}%`)
    // The cancelling state, caught at the commit that draws it however short
    // it is: the file line says so and Cancel dims (the open sheet, #336).
    await win.evaluate((sel) => {
      const c = (window.__xc = { seen: false })
      const obs = new MutationObserver(() => {
        const el = document.querySelector(sel)
        if (!el) return obs.disconnect()
        if (c.seen || el.getAttribute('data-phase') !== 'cancelling') return
        const b = el.querySelector('[data-extract-cancel]')
        c.seen = true
        c.file = el.querySelector('[data-job-file]')?.textContent ?? ''
        c.disabled = !!b?.disabled
        c.opacity = b ? getComputedStyle(b).opacity : ''
      })
      obs.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true })
    }, XWIN)
    await win.locator('[data-extract-cancel]').click()
    // The window says it is cancelling until main has finished cleaning up,
    // or goes at once when that took no time at all: either is right, and
    // what must NOT appear is an error.
    await win.waitForSelector(XWIN, { state: 'detached', timeout: 30000 })
    const xc = await win.evaluate(() => window.__xc)
    ok(
      xc.seen && xc.file === 'Cancelling' && xc.disabled && Number(xc.opacity) < 1,
      `${label}: while it cleans up the file line says Cancelling and Cancel dims (${JSON.stringify(xc)})`
    )
    ok(
      (await win.locator('[role="dialog"]').count()) === 0,
      `${label}: Cancel closes the window, with no error in its place`
    )
    if (seven)
      ok(
        (await until(() => sevenZipsOnTheBox() === 0, 8000)) === true,
        `${label}: and the 7-Zip process is gone (${sevenZipsOnTheBox()} left)`
      )
    untouched(label)
  }

  const { app, win } = await launch(join(box, 'big.7z'))
  try {
    await inZip(win, join(box, 'big.7z'))
    await answerFolderDialog(app, join(box, 'picked'))
    const tabs = () => win.locator('[role="tablist"] [role="tab"]').count()
    const tabsBefore = await tabs()
    // The Explorer's places panel, which Ctrl+B toggles there (#300: the archive is
    // walked in the Explorer now, where the project's aside is not drawn).
    const panelsBefore = await win.locator('aside, .browse-places').count()

    // ---- it cannot be dismissed: real keys, a real mouse ------------------
    // THE OPEN SHEET (#336) is sampled every 25ms from before it mounts: the
    // box and the well must never change size or place through a run (the
    // archive panel's rule), the number and the file line are read at every
    // change.
    await win.evaluate((sel) => {
      const x = (window.__xs = { boxes: [], wells: [], files: [], numbers: [], samples: 0 })
      const note = (list, v) => {
        if (list[list.length - 1] !== v) list.push(v)
      }
      x.timer = setInterval(() => {
        const el = document.querySelector(sel)
        if (!el || el.getAttribute('data-phase') !== 'running') return
        const b = el.getBoundingClientRect()
        const w = el.querySelector('[role="progressbar"]').getBoundingClientRect()
        if (!x.boxes.includes(`${b.width}x${b.height}`)) x.boxes.push(`${b.width}x${b.height}`)
        const well = `${w.x - b.x},${w.y - b.y} ${w.width}x${w.height}`
        if (!x.wells.includes(well)) x.wells.push(well)
        note(x.files, el.querySelector('[data-job-file]')?.textContent ?? '')
        note(x.numbers, el.querySelector('[data-job-count]')?.textContent ?? '')
        x.samples++
      }, 25)
    }, XWIN)
    await win.click('[data-archive-strip] [data-archive-verb="extract-here"]')
    await win.waitForSelector(`${XWIN}[data-phase="running"]`, { timeout: 20000 })
    // Progress is REAL: a number, that grows, and the member being written.
    await win.waitForFunction(
      (sel) => Number(document.querySelector(sel)?.getAttribute('data-extract-pct') || 0) >= 1,
      XWIN,
      { timeout: 30000 }
    )
    const first = await pctNow(win)
    await win.waitForFunction(
      ([sel, was]) => Number(document.querySelector(sel)?.getAttribute('data-extract-pct') || 0) > was,
      [XWIN, first],
      { timeout: 30000 }
    )
    ok(true, `the percentage is real and it grows (${first}% -> ${await pctNow(win)}%)`)
    const fileLine = (await win.locator('[data-job-file]').textContent()) ?? ''
    ok(/part-\d+\.txt/.test(fileLine), `the member being written is named (${fileLine})`)
    const fill = await win.evaluate(() => {
      const f = document.querySelector('[data-progress-fill]').getBoundingClientRect()
      const t = document.querySelector('[role="progressbar"]').getBoundingClientRect()
      return f.width / t.width
    })
    ok(fill > 0 && fill < 1, `and the bar is part full (${(fill * 100).toFixed(0)}% of its track)`)

    // ---- the open sheet's look (#336) --------------------------------------
    await until(() => win.evaluate(() => window.__xs.files.filter(Boolean).length >= 3), 8000, 50)
    const xs = await win.evaluate(() => {
      clearInterval(window.__xs.timer)
      // The interval id does not cross to the runner; the rest does.
      const rest = { ...window.__xs }
      delete rest.timer
      return rest
    })
    ok(xs.samples > 10, `the sheet was sampled through the run (${xs.samples} samples)`)
    ok(xs.boxes.length === 1, `the window never changed size (${xs.boxes.join(' | ')})`)
    ok(xs.wells.length === 1, `nor did the bar's box, or move (${xs.wells.join(' | ')})`)
    const files = xs.files.filter(Boolean)
    ok(
      files.length >= 3 && files.every((f) => /part-\d+\.txt/.test(f)),
      `the file line ticks through the members being written (${files.slice(0, 4).join(' > ')})`
    )
    ok(
      xs.numbers.every((n) => /^(\d{1,3}%)?$/.test(n)) && /^\d{1,3}%$/.test(xs.numbers[xs.numbers.length - 1]),
      `the small count is a percentage and nothing else (${xs.numbers.slice(0, 5).join(', ')})`
    )
    const sheet = await win.evaluate((sel) => {
      const el = document.querySelector(sel)
      const num = el.querySelector('[data-job-count]')
      const title = el.querySelector('[data-job-title]')
      const well = el.querySelector('[role="progressbar"]')
      const cs = getComputedStyle(el)
      const probe = (v) => {
        const p = document.createElement('span')
        p.style.color = v
        document.body.appendChild(p)
        const c = getComputedStyle(p).color
        p.remove()
        return c
      }
      const fill = getComputedStyle(el.querySelector('[data-progress-fill]'))
      return {
        size: getComputedStyle(num).fontSize,
        weight: getComputedStyle(num).fontWeight,
        title: title.textContent,
        titleSize: getComputedStyle(title).fontSize,
        bars: el.querySelectorAll('[role="progressbar"]').length,
        wellH: well.getBoundingClientRect().height,
        wellW: well.getBoundingClientRect().width,
        widest: Math.max(...[...el.querySelectorAll('*')].map((n) => n.getBoundingClientRect().width)),
        wellGround: getComputedStyle(well).backgroundColor,
        control: probe('var(--p-control)'),
        fill: fill.backgroundColor,
        accent: probe('var(--p-accent-solid)'),
        pad: [cs.paddingTop, cs.paddingBottom],
        fileFont: getComputedStyle(el.querySelector('[data-job-file]')).fontFamily,
        ui: getComputedStyle(document.body).fontFamily
      }
    }, XWIN)
    // #501 (owner, 2026-11-10): the extract window draws the shared progress
    // card: a title, ONE bar, the file line and a small count. No large number.
    ok(
      sheet.size === '12px' && /^Extracting /.test(sheet.title) && sheet.titleSize === '14.5px' && sheet.bars === 1,
      `the shared card: a title, one bar and a small count (${sheet.title}, count ${sheet.size}, bars ${sheet.bars})`
    )
    ok(
      sheet.wellH === 8 && sheet.wellW >= sheet.widest - 0.5,
      `the bar is the card's 8px well, the widest thing in the window (${sheet.wellH}px, ${sheet.wellW} of ${sheet.widest})`
    )
    ok(
      sheet.wellGround === sheet.control && sheet.fill === sheet.accent,
      `the well is --p-control and its fill --p-accent-solid (${sheet.wellGround}, ${sheet.fill})`
    )
    ok(sheet.pad[0] === '20px' && sheet.pad[1] === '20px', `equal padding top and bottom (${sheet.pad.join(', ')})`)
    ok(sheet.fileFont === sheet.ui, `the file line is in the UI face (${sheet.fileFont})`)

    await win.screenshot({ path: join(SHOTS, 'extract-window-running.png') })
    {
      // In a dark and a light style, cropped to the window so it can be held
      // against the mockup. Switched the way another window's change arrives,
      // and put back.
      const was = await switchStyle(win, 'aurora')
      for (const style of ['aurora', 'sand']) {
        await switchStyle(win, style)
        await sleep(350)
        await win.locator(XWIN).screenshot({ path: join(SHOTS, `extract-sheet-running-${style}.png`) })
      }
      await switchStyle(win, was)
      await sleep(200)
    }

    const size = await win.evaluate(() => ({ w: innerWidth, h: innerHeight }))
    await win.keyboard.press('Escape')
    await win.mouse.click(12, size.h - 12)
    await win.mouse.click(size.w - 12, size.h - 12)
    await win.keyboard.press('Escape')
    // The shortcuts that would have reached the app behind it: close the tab,
    // bin the row, open a new tab, hide the sidebar.
    for (const k of ['Control+w', 'Delete', 'Control+t', 'Control+b', 'Backspace'])
      await win.keyboard.press(k)
    ok(
      (await win.locator(`${XWIN}[data-phase="running"]`).count()) === 1,
      'Escape, clicks outside and the app shortcuts leave it up and running'
    )
    ok((await tabs()) === tabsBefore, 'Ctrl+W and Ctrl+T did not reach the tabs behind it')
    ok((await win.locator('aside, .browse-places').count()) === panelsBefore, 'and Ctrl+B did not hide the sidebar')
    ok((await win.locator('[role="dialog"]').count()) === 1, 'Delete raised no question behind it')
    ok(
      await win.evaluate(() => document.getElementById('root').hasAttribute('inert')),
      'the app behind it is inert'
    )
    // The verb row is under the scrim: a click aimed at "Extract to…" lands
    // on the scrim and starts nothing.
    const under = await win.evaluate((sel) => {
      const b = [...document.querySelectorAll('button')].find((x) => /Extract to/.test(x.textContent))
      const r = b.getBoundingClientRect()
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
      return !!hit?.closest(sel)?.parentElement || !!hit?.querySelector(sel)
    }, XWIN)
    ok(under, 'a click aimed at a verb behind it lands on the window instead')
    ok(
      (await win.locator(`${XWIN} button`).count()) === 1 &&
        (await win.locator(`${XWIN} button`).textContent()) === 'Cancel',
      'and its one control is Cancel: no X'
    )

    // ---- Cancel: the landing folder (Extract here, whole archive) ---------
    await cancelMidFlight(win, 'Extract here', { seven: true })

    // ---- Cancel: staging beside the archive (Extract folder here) ---------
    await openMemberMenu(win, 'Big')
    await win.locator('[role="menu"] >> text="Extract this folder"').click()
    await win.waitForSelector(`${XWIN}[data-phase="running"]`, { timeout: 20000 })
    ok(
      (await until(() => readdirSync(box).some((n) => n.startsWith('.prism-extract-')), 8000)) === true,
      'Extract folder here: it stages beside the archive while it works'
    )
    await cancelMidFlight(win, 'Extract folder here', { seven: true })

    // ---- Cancel: staging inside the picked folder (Extract folder to…) ----
    await openMemberMenu(win, 'Big')
    await win.locator('[role="menu"] >> text="Extract this folder to…"').click()
    await win.waitForSelector(`${XWIN}[data-phase="running"]`, { timeout: 20000 })
    ok(
      (await until(
        () => readdirSync(join(box, 'picked')).some((n) => n.startsWith('.prism-extract-')),
        8000
      )) === true,
      'Extract folder to…: it stages inside the destination while it works'
    )
    await cancelMidFlight(win, 'Extract folder to…', { seven: true })

    // ---- Cancel: the in-process engine, slow by count ---------------------
    await inZip(win, join(box, 'many.zip'))
    await win.waitForSelector('[data-testid="browse-list"] .browse-row:has-text("Many")', { timeout: 15000 })
    await win.click('[data-archive-strip] [data-archive-verb="extract-here"]')
    await cancelMidFlight(win, 'a zip, Extract here', { seven: false })

    // ---- a FAILURE turns the same window into the error -------------------
    await inZip(win, join(box, 'corrupt.7z'))
    await win.waitForSelector('[data-testid="browse-list"] .browse-row:has-text("b-bad.txt")', { timeout: 15000 })
    await win.click('[data-archive-strip] [data-archive-verb="extract-here"]')
    await win.waitForSelector(`${XWIN}[data-phase="failed"]`, { timeout: 30000 })
    const failedLook = await win.evaluate((sel) => {
      const el = document.querySelector(sel)
      const well = el.querySelector('[role="progressbar"]')
      return {
        label: el.getAttribute('aria-label'),
        title: el.querySelector('[data-job-title]')?.textContent ?? '',
        headings: el.querySelectorAll('h1, h2, h3').length,
        stopped: well.hasAttribute('data-stopped'),
        hatch: getComputedStyle(el.querySelector('[data-progress-fill]')).backgroundImage,
        wellH: well.getBoundingClientRect().height
      }
    }, XWIN)
    const said = (await win.locator('[data-job-error]').textContent()) ?? ''
    ok(
      failedLook.title === "Couldn't extract corrupt.7z" && failedLook.headings === 0,
      `a failure is the same card: "Couldn't extract <name>" as its title (${failedLook.title})`
    )
    ok(failedLook.label === "Couldn't extract corrupt.7z", `and its label says which (${failedLook.label})`)
    ok(
      failedLook.stopped && /repeating-linear-gradient/.test(failedLook.hatch) && failedLook.wellH === 8,
      `the well stays, its fill stopped and hatched (${failedLook.hatch.slice(0, 40)})`
    )
    ok(/ERROR|CRC|Data Error/i.test(said), `the file line is the reason, 7-Zip's own line (${said})`)
    ok(!/couldn't be extracted/i.test(said), 'and does not say it failed a second time')
    ok(
      (await win.locator(`${XWIN} button`).count()) === 1 &&
        (await win.locator(`${XWIN} button`).textContent()) === 'Close',
      'its one control is Close'
    )
    // Close reads as a button from the FIRST frame. The first screenshot of
    // this state showed grey text on the accent: the node had been Cancel a
    // moment before, and its colour was still fading across.
    const closeLook = await win.evaluate(() => {
      const b = document.querySelector('[data-extract-close]')
      const probe = document.createElement('span')
      probe.style.color = 'var(--p-on-accent)'
      document.body.appendChild(probe)
      const want = getComputedStyle(probe).color
      probe.style.color = 'var(--p-sel-bg)'
      const fill = getComputedStyle(probe).color
      probe.remove()
      return { got: getComputedStyle(b).color, want, bg: getComputedStyle(b).backgroundColor, fill }
    })
    ok(
      closeLook.got === closeLook.want,
      `Close wears the on-accent colour at once, not Cancel's fading out (${closeLook.got} vs ${closeLook.want})`
    )
    ok(closeLook.bg === closeLook.fill, `on the accent fill, --p-sel-bg (${closeLook.bg} vs ${closeLook.fill})`)
    await win.screenshot({ path: join(SHOTS, 'extract-window-error.png') })
    {
      const was = await switchStyle(win, 'aurora')
      for (const style of ['aurora', 'sand', 'jade', 'midnight-hc']) {
        await switchStyle(win, style)
        await sleep(350)
        await win.locator(XWIN).screenshot({ path: join(SHOTS, `extract-sheet-failed-${style}.png`) })
      }
      await switchStyle(win, was)
      await sleep(200)
    }
    await win.keyboard.press('Escape')
    await win.mouse.click(12, size.h - 12)
    ok(
      (await win.locator(`${XWIN}[data-phase="failed"]`).count()) === 1,
      'Escape and a click outside leave the error up as well'
    )
    await win.locator('[data-extract-close]').click()
    await win.waitForSelector(XWIN, { state: 'detached', timeout: 5000 })
    ok(
      !(await win.evaluate(() => document.getElementById('root').hasAttribute('inert'))),
      'Close takes it away, and the app is live again'
    )
    // A failure keeps what came out before it: that file is good.
    ok(
      existsSync(join(box, 'corrupt', 'a-good.txt')),
      'the member that extracted before the failure is kept'
    )

    // ---- and the error can be closed FROM THE KEYBOARD --------------------
    // Cancel and Close are two elements, so a failure arriving while the focus
    // was on Cancel dropped it onto `body`, where the key guard swallows Tab,
    // Enter and Space: an error only a mouse could close. The corrupt archive
    // fails inside a few milliseconds, far too fast to Tab in by hand, so the
    // focus is planted on Cancel from inside the page at the instant it
    // mounts, which is where a person's Tab would have put it.
    await win.evaluate(() => {
      window.__cancelHadFocus = false
      const obs = new MutationObserver(() => {
        const b = document.querySelector('[data-extract-cancel]')
        // Cancel has gone: that is the failure, and the last word on where
        // the focus was stays as it is.
        if (!b) return window.__cancelHadFocus ? obs.disconnect() : undefined
        if (document.activeElement !== b) b.focus()
        window.__cancelHadFocus = document.activeElement === b
      })
      obs.observe(document.body, { childList: true, subtree: true, attributes: true })
    })
    await win.click('[data-archive-strip] [data-archive-verb="extract-here"]')
    await win.waitForSelector(`${XWIN}[data-phase="failed"]`, { timeout: 30000 })
    ok(
      (await win.evaluate(() => window.__cancelHadFocus)) === true,
      'the second failure arrived with the focus on Cancel'
    )
    ok(
      (await win.waitForFunction(
        (sel) => !!document.activeElement?.closest(sel),
        XWIN,
        { timeout: 5000 }
      ).then(() => true, () => false)) === true,
      'and the focus is back inside the window, not lost on the body'
    )
    await win.keyboard.press('Tab')
    ok(
      (await win.evaluate(() => document.activeElement?.hasAttribute('data-extract-close'))) === true,
      'Tab reaches Close'
    )
    await win.keyboard.press('Enter')
    await win.waitForSelector(XWIN, { state: 'detached', timeout: 5000 })
    ok(true, 'and Enter closes the error: no mouse needed')

    // ---- A PASSWORD, on both engines (found missing in review) -------------
    // The window answers a password two ways, on purpose. A route that cannot
    // ask (the verb row's Extract here) shows the ERROR, with the sentence
    // that says where a password is typed. A route that asks and tries again
    // (a member row) must see the window close QUIETLY, so the question is
    // not put up on top of an error. The 7z half is also the proof that
    // 7-Zip is never left waiting at its own "Enter password" prompt, which
    // with stdin open it did for ever: the window would sit in `running`
    // until the waits below timed out.
    const PASS = 'input[aria-label="Archive password"]'
    for (const name of ['locked.7z', 'locked.zip']) {
      const mark = treeOf(box)
      await inZip(win, join(box, name))
      await win.waitForSelector('[data-testid="browse-list"] .browse-row:has-text("vault")', { timeout: 15000 })

      await win.click('[data-archive-strip] [data-archive-verb="extract-here"]')
      await win.waitForSelector(`${XWIN}[data-phase="failed"]`, { timeout: 30000 })
      const why = (await win.locator('[data-job-error]').textContent()) ?? ''
      ok(
        /password protected/i.test(why),
        `${name}, Extract here with no password: the window says it is protected (${why})`
      )
      await win.locator('[data-extract-close]').click()
      await win.waitForSelector(XWIN, { state: 'detached', timeout: 5000 })
      const strays = treeOf(box).filter((p) => !mark.includes(p))
      ok(
        strays.length === 0,
        `${name}: and the refused extraction left nothing behind (${strays.join(', ')})`
      )

      await win.locator('[data-testid="browse-list"] .browse-row', { hasText: 'vault' }).first().dblclick()
      await win.waitForSelector('[data-testid="browse-list"] .browse-row:has-text("secret.txt")', { timeout: 5000 })
      await armExtractProbe(win)
      await openMemberMenu(win, 'secret.txt')
      await win.locator('[role="menu"] >> text="Extract this file"').click()
      await win.waitForSelector(PASS, { timeout: 30000 })
      const seen = await win.evaluate(() => window.__xw.phases)
      ok(
        !seen.includes('failed'),
        `${name}, a member's Extract here: the password is ASKED, with no error under the question (${seen.join(' > ')})`
      )
      ok(
        (await win.locator(XWIN).count()) === 0 && (await win.locator('[role="dialog"]').count()) === 1,
        `${name}: and the question is the only thing up`
      )
      await win.fill(PASS, 'nope')
      await win.keyboard.press('Enter')
      await win.waitForFunction(() => /didn't open/.test(document.body.innerText), null, {
        timeout: 30000
      })
      ok(true, `${name}: a wrong password asks again, and says so`)
      ok(
        !existsSync(join(box, 'secret.txt')),
        `${name}: and nothing was written with the wrong one`
      )
      await win.fill(PASS, 'letmein')
      await win.keyboard.press('Enter')
      const landed = await until(
        () =>
          existsSync(join(box, 'secret.txt')) &&
          /the secret, out in the open/.test(readFileSync(join(box, 'secret.txt'), 'utf8')),
        30000
      )
      ok(landed === true, `${name}: the right password extracts the member`)
      await win.waitForSelector(XWIN, { state: 'detached', timeout: 10000 })
      ok(
        (await win.locator('[role="dialog"]').count()) === 0,
        `${name}: and the window closes by itself afterwards, with nothing in its place`
      )
      rmSync(join(box, 'secret.txt'), { force: true })
    }
  } finally {
    await app.close()
    rmSync(box, { recursive: true, force: true })
  }
}

/**
 * Extract-all, and the ONE-FOLDER RULE (2026-08-31).
 *
 * A zip whose whole content is a single top-level folder is what every
 * "download as zip" produces, and it used to land as
 * `chosen/archive-name/TheFolder` - one level deeper than anybody wanted.
 * Uses "Extract here", which needs no dialog: the archive's own folder is
 * already inside a root, so there is nothing to consent to.
 */
export async function extractScenario(fixtures) {
  console.log('extracting')
  const zip = join(fixtures, 'zips', 'wrapped.zip')
  const landed = join(fixtures, 'zips', 'Collection')
  rmSync(landed, { recursive: true, force: true })
  const { app, win } = await launch(zip)
  try {
    await inZip(win, zip)
    ok(
      (await win.locator('[data-archive-strip] [data-archive-verb="extract-here"]').count()) === 1,
      'the verb row offers a one-click Extract here'
    )
    ok(
      (await win.locator('[data-archive-strip] [data-archive-verb="extract-to"]').count()) === 1,
      'and Extract to... beside it'
    )
    // The inline track is GONE (2026-09-03, owner), and since 2026-09-19
    // (#166) extraction progress is ONE window over the app, whichever verb
    // started it, so the layout has nothing to move. Still measured, because
    // "it looks fine" is exactly how the jump got shipped the first time.
    const listTop = async () =>
      win.evaluate(() => document.querySelector('[data-testid="browse-list"] .browse-row').getBoundingClientRect().top)
    const beforeTop = await listTop()
    ok(
      (await win.locator('[role="progressbar"]').count()) === 0,
      'no inline progress track: the extraction window is the one look'
    )
    await throughTheWindow(win, 'zip, Extract here on the verb row', 'wrapped.zip', () =>
      win.click('[data-archive-strip] [data-archive-verb="extract-here"]')
    )
    ok(
      (await win.locator('button:has-text("Extracting")').count()) === 0,
      'no button reads "Extracting...": the window is the one thing that says so'
    )
    const afterTop = await listTop()
    ok(
      Math.abs(afterTop - beforeTop) < 0.5,
      `the member list never moved (${beforeTop.toFixed(1)} -> ${afterTop.toFixed(1)})`
    )
    ok(
      (await win.locator('[role="dialog"]').count()) === 0,
      'and finishing raises no popup'
    )
    ok(existsSync(landed), 'the single top-level folder landed directly, not wrapped')
    ok(
      existsSync(join(landed, 'one.txt')) && existsSync(join(landed, 'sub', 'two.txt')),
      'with its shape intact'
    )
    ok(
      !existsSync(join(fixtures, 'zips', 'wrapped')),
      'and no folder named after the archive was left behind'
    )
    // Every OTHER extract route, driven through the same preload API the menu
    // rows call. The menus themselves are asserted above; this proves the
    // handlers behind them actually put files on disk.
    const zipPath = zip.split(String.fromCharCode(92)).join('/')

    // A folder member, to a temp copy - what "Copy folder" puts on the
    // clipboard. It used to extract the members one at a time and copy the
    // loose FILES, so the shape is the thing to check.
    const toTemp = await win.evaluate(
      (z) => window.prism.archiveExtractDir(z, 'Collection'),
      zipPath
    )
    ok(toTemp.ok === true, `a folder member extracts to a temp copy (${JSON.stringify(toTemp)})`)
    if (toTemp.ok) {
      ok(statSync(toTemp.path).isDirectory(), 'and it really is a FOLDER, not a pile of files')
      ok(
        existsSync(join(toTemp.path, 'one.txt')) &&
          existsSync(join(toTemp.path, 'sub', 'two.txt')),
        'with the whole shape under it'
      )
      rmSync(dirname(toTemp.path), { recursive: true, force: true })
    }

    // The same folder, beside the archive - "Extract folder here".
    const here1 = await win.evaluate(
      (z) => window.prism.archiveExtractDir(z, 'Collection', true),
      zipPath
    )
    ok(here1.ok === true, 'a folder member extracts beside the archive')
    if (here1.ok) {
      ok(
        dirname(here1.path) === join(fixtures, 'zips'),
        `landing beside the archive, not in temp (${here1.path})`
      )
      ok(existsSync(join(here1.path, 'sub', 'two.txt')), 'shape intact there too')
    }
    // A second time: beside the first, never over it. The name is whatever is
    // free - Extract here has already taken "Collection" earlier in this
    // scenario - so what matters is that it is a DIFFERENT folder and the
    // first still has its contents.
    const here2 = await win.evaluate(
      (z) => window.prism.archiveExtractDir(z, 'Collection', true),
      zipPath
    )
    ok(
      here2.ok === true && here1.ok === true && here2.path !== here1.path,
      `a second extract lands beside the first (${here2.ok ? here2.path : 'failed'})`
    )
    ok(
      here2.ok === true && existsSync(join(here2.path, 'one.txt')),
      'and carries the same contents'
    )
    ok(
      here1.ok === true && existsSync(join(here1.path, 'one.txt')),
      'while the first is untouched'
    )
    if (here1.ok) rmSync(here1.path, { recursive: true, force: true })
    if (here2.ok) rmSync(here2.path, { recursive: true, force: true })
  } finally {
    await app.close()
    rmSync(landed, { recursive: true, force: true })
    for (const n of ['Collection', 'Collection (2)', 'Collection (3)'])
      rmSync(join(fixtures, 'zips', n), { recursive: true, force: true })
  }
}

/**
 * A zip with NO directory records (2026-08-31).
 *
 * Directory entries are optional in a zip and plenty of writers leave them
 * out - Google Takeout is the one that found this. The panel lists one level
 * at a time by matching each member's parent, so such an archive showed
 * NOTHING at its root: every member's parent was two levels down and the
 * folders those names imply did not exist to be listed.
 */
export async function flatZipScenario(fixtures) {
  console.log('a zip that records no folders')
  const { app, win } = await launch(join(fixtures, 'zips', 'nodirs.zip'))
  try {
    await inZip(win, join(fixtures, 'zips', 'nodirs.zip'))
    const names = async () =>
      (await win.locator('[data-testid="browse-list"] .browse-row').allTextContents()).join(' | ')
    ok((await win.locator('[data-testid="browse-list"] .browse-row').count()) > 0, 'the archive does not read as empty')
    ok((await names()).includes('Deep'), 'the folder its member names imply is listed')
    await win.locator('[data-testid="browse-list"] .browse-row:has-text("Deep")').first().dblclick()
    await sleep(500)
    ok((await names()).includes('Inner'), 'and so is the one below that')
    ok((await names()).includes('other.txt'), 'beside the real member at that level')
  } finally {
    await app.close()
  }
}

export async function sevenZipScenario(fixtures) {
  console.log('archives beyond zip')
  const { app, win } = await launch(join(fixtures, 'zips', 'read-only.7z'))
  try {
    // A 7z is a read-only FOLDER in the Explorer now (#300).
    await inZip(win, join(fixtures, 'zips', 'read-only.7z'))
    const row = (name) => win.locator('[role="listbox"] [role="option"]', { hasText: name })
    await win.waitForSelector('[role="listbox"] [role="option"]', { timeout: 15000 })
    const names = await win.locator('[role="listbox"] [role="option"]').allTextContents()
    ok(
      names.some((n) => n.includes('note.txt')),
      'a 7z lists its members (saw: ' + names.map((n) => n.trim().split(/\s+/)[0]).join(', ').slice(0, 50) + ')'
    )
    ok(names.some((n) => n.includes('sub')), 'folders included')

    // Read-only: the verbs that would rewrite the container are not offered.
    await row('note.txt').first().click({ button: 'right' })
    await win.waitForSelector('[role="menu"]', { timeout: 5000 })
    const items = (await win.locator('[role="menu"] [role="menuitem"]').allTextContents()).join(' ')
    ok(/Open/.test(items) && /Copy file/.test(items), 'open and copy are offered')
    ok(!/Rename|Delete/.test(items), 'rename and delete are not, since 7z is never rewritten')
    await win.keyboard.press('Escape')

    // And a member really opens, which means 7-Zip extracted it.
    await row('note.txt').first().dblclick()
    await win.waitForFunction(() => /hello from inside a 7z/.test(document.body.innerText), undefined, {
      timeout: 15000
    })
    ok(true, 'and a member opens, extracted by the bundled 7-Zip')

    // A whole FOLDER out of a 7z, in one 7-Zip call rather than one per
    // member: the per-member route re-opened the container each time, which
    // is what "Extract folder here" was failing on for a big archive.
    const sevenPath = join(fixtures, 'zips', 'read-only.7z')
      .split(String.fromCharCode(92))
      .join('/')
    const sub = await win.evaluate(
      // The folder is called "sub"; the row's TEXT reads "subFolder1"
      // because it concatenates the name, the type and the item count.
      (z) => window.prism.archiveExtractDir(z, 'sub'),
      sevenPath
    )
    ok(sub.ok === true, `a folder extracts out of a 7z (${JSON.stringify(sub)})`)
    if (sub.ok) {
      ok(statSync(sub.path).isDirectory(), 'and it is a folder')
      ok(readdirSync(sub.path).length > 0, 'with its contents under it')
      rmSync(dirname(sub.path), { recursive: true, force: true })
    }
  } finally {
    await app.close()
  }
}

export async function zipFolderScenario(fixtures) {
  console.log('zips are folders (#300)')
  const { dir, zipPath } = await zipWorld(fixtures, 'zipfolder')
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'notes.txt'))
  const consoleErrors = []
  win.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text())
  })
  try {
    await explorerAt(win, dir)
    ok((await win.locator('.browse-list-area[data-in-archive]').count()) === 0, 'outside a zip there is no Packed column')
    // Double-click goes in, like a folder.
    await zipRow(win, 'Wind-0.2.2.zip').dblclick()
    ok(await until(async () => (await win.locator('[data-archive-strip]').count()) === 1, 10000), 'double-click goes in and the strip shows')
    const strip = (await win.locator('[data-archive-strip]').textContent()) ?? ''
    ok(/Wind-0\.2\.2\.zip/.test(strip) && /\d+ files/.test(strip) && /compressed/.test(strip), `the strip names the zip, its files and size (${strip})`)
    ok((await win.locator('.browse-crumb button[data-crumb-archive]').count()) === 1, 'the zip crumb wears the archive icon')
    ok((await win.locator('.browse-crumb button[data-crumb-archive] svg').count()) === 1, 'and draws it')
    ok((await win.locator('.browse-list-area[data-in-archive] .browse-columns .browse-column-packed').count()) === 1, 'inside, a Packed column')
    ok((await zipRows(win)).some((p) => /Wind-0\.2\.2\.zip\\Wind$/.test(p)), 'the top folder is a row')
    ok(/In Wind-0\.2\.2\.zip/.test((await win.locator('.browse-status').textContent()) ?? ''), 'the status bar says where you are')
    await win.screenshot({ path: join(SHOTS, 'zip-root.png') })
    // Into the folder: every row the plain ground (no stripes).
    await zipRow(win, 'Wind-0.2.2.zip\\Wind').dblclick()
    await until(async () => (await zipRows(win)).some((p) => p.endsWith('package.json')), 10000)
    // Away from every row, so no hover fill is measured as a stripe.
    await win.mouse.move(5, 5)
    await sleep(250)
    const grounds = await win.evaluate(() =>
      [...document.querySelectorAll('[data-testid="browse-list"] .browse-row[data-browse-path]')].map((r) => getComputedStyle(r).backgroundColor)
    )
    ok(grounds.length >= 5 && new Set(grounds).size === 1, `every row is the same ground, no zebra (${[...new Set(grounds)]})`)
    // Folders show their totals; files their packed size.
    const sizeOf = async (suffix, col) => ((await zipRow(win, suffix).locator(`.browse-column-${col}`).textContent()) ?? '').trim()
    ok(/B|KB/.test(await sizeOf('\\src', 'size')), `a folder says how much is in it (${await sizeOf('\\src', 'size')})`)
    ok(/B/.test(await sizeOf('package.json', 'packed')), `a file has a packed size (${await sizeOf('package.json', 'packed')})`)
    // Sort by Packed, both ways.
    await win.locator('.browse-columns .browse-column-packed').click()
    const asc = (await zipRows(win)).filter((p) => !/\\(src|assets|docs)$/.test(p))
    await win.locator('.browse-columns .browse-column-packed').click()
    const desc = (await zipRows(win)).filter((p) => !/\\(src|assets|docs)$/.test(p))
    ok(asc.length > 1 && asc.join() === [...desc].reverse().join(), 'sorting by Packed turns round on a second click')
    await win.locator('.browse-columns .browse-column-name').click()
    // Two folders down, Back, Forward, Alt+Up.
    await zipRow(win, 'Wind\\src').dblclick()
    await until(async () => (await zipRows(win)).some((p) => p.endsWith('\\main')), 10000)
    await zipRow(win, 'src\\main').dblclick()
    await until(async () => (await zipRows(win)).some((p) => p.endsWith('caret.ts')), 10000)
    const where = async () => (await win.locator('.browse-path').getAttribute('data-path')) ?? ''
    ok((await where()).endsWith('Wind-0.2.2.zip\\Wind\\src\\main'), `one path through the zip (${await where()})`)
    await win.locator('[data-testid="browse-list"]').focus()
    await win.keyboard.press('Alt+ArrowLeft')
    ok(await until(async () => (await where()).endsWith('Wind\\src')), 'Back walks the one history')
    await win.keyboard.press('Alt+ArrowRight')
    ok(await until(async () => (await where()).endsWith('src\\main')), 'Forward too')
    // A text member previews after the unpack, read-only, with its text.
    await zipRow(win, 'caret.ts').click()
    ok(await until(async () => /caret follows typing/.test((await win.textContent('body')) ?? ''), 15000), 'a text member previews with its text')
    await win.screenshot({ path: join(SHOTS, 'zip-member-preview.png') })
    // Up to the zip root, then out: the zip is marked.
    await win.keyboard.press('Alt+ArrowUp')
    await win.keyboard.press('Alt+ArrowUp')
    await win.keyboard.press('Alt+ArrowUp')
    ok(await until(async () => (await where()) === zipPath), `Alt+Up climbs to the zip root (${await where()})`)
    await win.keyboard.press('Alt+ArrowUp')
    ok(await until(async () => (await where()) === dir), 'and once more out of it')
    ok(await until(async () => (await zipRow(win, 'Wind-0.2.2.zip').getAttribute('data-selected')) === 'true'), 'with the zip marked')
    // The zip row outside previews as the archive card.
    await zipRow(win, 'Wind-0.2.2.zip').click()
    ok(await until(async () => (await win.locator('[data-archive-card]').count()) === 1, 10000), 'the zip row previews as the archive card')
    ok(await until(async () => /Inside, in Wind/.test((await win.locator('[data-archive-card]').textContent()) ?? '')), 'which shows the one top folder')
    await win.screenshot({ path: join(SHOTS, 'zip-card.png') })
    // An image member draws.
    await zipRow(win, 'Wind-0.2.2.zip').dblclick()
    await until(async () => (await win.locator('[data-archive-strip]').count()) === 1, 10000)
    await zipRow(win, 'Wind-0.2.2.zip\\Wind').dblclick()
    await until(async () => (await zipRows(win)).some((p) => p.endsWith('\\assets')), 10000)
    await zipRow(win, 'Wind\\assets').dblclick()
    await until(async () => (await zipRows(win)).some((p) => p.endsWith('pic.png')), 10000)
    await zipRow(win, 'pic.png').click()
    const drawn = await until(async () =>
      win.evaluate(() => !document.querySelector('[data-member-gate]') && [...document.querySelectorAll('img')].some((i) => i.complete && i.naturalWidth > 0))
    , 15000)
    const membersRoot = join(tmpdir(), 'prism-members')
    const unpacked = existsSync(membersRoot) && readdirSync(membersRoot, { recursive: true }).some((f) => String(f).endsWith('pic.png'))
    ok(unpacked, 'the picture was unpacked into the run\'s member folder')
    ok(
      drawn,
      `an image member draws, from the run's member folder (${drawn ? '' : await win.evaluate(() => [...document.querySelectorAll('img')].map((i) => `${decodeURIComponent(i.src).slice(-80)} ${i.naturalWidth}`).join(' | ') + ' gate=' + (document.querySelector('[data-member-gate]')?.getAttribute('data-member-gate') ?? 'none'))})`
    )
    await win.screenshot({ path: join(SHOTS, 'zip-image.png') })
    // Search finds a member three folders down; Enter opens it.
    await win.locator('[data-testid="browse-list"]').focus()
    await win.keyboard.press('Backspace')
    await until(async () => (await where()).endsWith('\\Wind'))
    await win.keyboard.press('Control+f')
    await win.waitForSelector('[data-search-popup] input', { timeout: 5000 })
    await win.keyboard.type('needle')
    ok(await until(async () => /needle-in-zip\.txt/.test((await win.locator('[data-search-popup]').textContent()) ?? ''), 10000), 'the search finds a member three folders down')
    await win.keyboard.press('ArrowDown')
    await win.keyboard.press('Enter')
    ok(await until(async () => /found me/.test((await win.textContent('body')) ?? ''), 15000), 'and Enter opens it')
    // A zip inside the zip is a folder too.
    await win.keyboard.press('Escape')
    await win.locator('[data-testid="browse-edit-path"]').click().catch(() => {})
    await win.locator('.browse-path-form input').fill(`${zipPath}\\Wind\\nested.zip\\docs`)
    await win.keyboard.press('Enter')
    ok(await until(async () => (await zipRows(win)).some((p) => p.endsWith('inside-inner.txt')), 10000), 'a zip inside a zip opens as a folder, typed into the address')
    ok((await win.locator('.browse-crumb button[data-crumb-archive]').count()) === 2, 'both archives in the path wear the icon')
    await win.screenshot({ path: join(SHOTS, 'zip-nested.png') })
    ok(!consoleErrors.some((e) => !/Autofill|DevTools/.test(e)), `nothing in the console (${consoleErrors.slice(0, 3)})`)
  } finally {
    await app.close()
  }
}

/**
 * THE ZIP CARD ANSWERS A CLICK (#483; owner, 2026-11-05: with a zip selected
 * "nothing in the preview panel responds to a click", neither Open / Extract
 * here / Extract to... nor the rows inside). Built to the owner's shape: a
 * "download as zip" of a repo, one top folder holding .claude .git .github app
 * docs scripts and six files, 837 files in about a hundred folders, tens of MB,
 * with a PDF beside it previewed first and in between (the owner's log: pdf,
 * zip, pdf, zip). The window is told it has the focus (the owner's has; the
 * e2e's is unfocusable, and Chromium fires focus and blur only in a focused
 * page). What is ON TOP at each control's centre is checked every frame from
 * the press on the zip's row, then each verb is pressed there and held as a
 * person holds a click, and does its work.
 *
 * THE ROWS ARE A SMALL BROWSER THAT STAYS IN THE PREVIEW (owner, 2026-11-06,
 * of rows that walked the Explorer into the zip: "on clicking an item in the
 * zip preview opens it in main view dont do that i wanna use it while its in
 * the preview, select files drag them into the main view to extract and so
 * on"). A click selects (Ctrl toggles, Shift ranges) and the Explorer never
 * moves; a double-click on a folder goes into it INSIDE the card (Up and
 * Backspace come back), on a file opens the viewer with the Explorer still at
 * the zip's folder; selected rows dragged onto the list or a folder row there
 * are extracted into it, marked where they landed; the zip's own row and the
 * card take nothing; a right-click has the zip's member verbs.
 */
export async function zipPreviewClicksScenario(fixtures) {
  console.log('the zip card is a browser that stays in the preview (#483)')
  const AdmZip = (await import('adm-zip')).default
  const dir = join(fixtures, 'zippreviewclicks')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, 'target'), { recursive: true })
  const top = 'web-application-project'
  const zip = new AdmZip()
  let files = 0
  const add = (name, body) => {
    zip.addFile(`${top}/${name}`, Buffer.isBuffer(body) ? body : Buffer.from(body))
    files++
  }
  for (const f of ['.gitattributes', '.gitignore', '.node-version', 'AGENTS.md', 'CLAUDE.md', 'README.md'])
    add(f, `# ${f}\n`)
  // 102 folders under the top one, the six top-level ones among them.
  const folders = []
  for (const f of ['.claude', '.git', '.github', 'app', 'docs', 'scripts'])
    for (let i = 0; i < 17; i++) folders.push(i ? `${f}/sub${i}` : f)
  // A few big members that do not compress, so the zip is tens of megabytes.
  const noise = randomBytes(4 * 1024 * 1024)
  let n = 0
  while (files < 837) {
    add(`${folders[n % folders.length]}/file-${n}.${n % 3 ? 'ts' : 'md'}`, n < 12 ? noise : `// member ${n}\n`.repeat(40))
    n++
  }
  const zipName = 'W-13-studentmarkedet.zip'
  const zipPath = join(dir, zipName)
  zip.writeZip(zipPath)
  writeFileSync(join(dir, 'notes.txt'), 'beside the zip\n')
  copyFileSync(join(fixtures, 'sample.pdf'), join(dir, 'W-13-rapport.pdf'))
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'notes.txt'))
  const cdp = await win.context().newCDPSession(win)
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  const card = '[data-browse-preview] [data-archive-card]'
  const verb = (name) => `${card} [data-archive-verb="${name}"]`
  const row = (name) => `${card} [data-archive-row="${name}"]`
  const cardRow = (name) => win.locator(row(name))
  /** What is on top at the centre of `selector`, and whether it is (inside) it. */
  const hit = (selector) =>
    win.evaluate((sel) => {
      const el = document.querySelector(sel)
      if (!el) return { found: false, ok: false }
      const r = el.getBoundingClientRect()
      const x = r.left + r.width / 2
      const y = r.top + r.height / 2
      const on = document.elementFromPoint(x, y)
      const chain = []
      for (let p = on; p && chain.length < 4; p = p.parentElement)
        chain.push(`${p.tagName.toLowerCase()}${[...p.classList].map((c) => '.' + c).join('')}`)
      return {
        found: true,
        ok: !!on && (on === el || el.contains(on)) && !el.closest('[inert]'),
        on: chain.join(' < '),
        at: [Math.round(x), Math.round(y)]
      }
    }, selector)
  /** A person's click at the control's centre: down, held, up. */
  const press = async (selector) => {
    const h = await hit(selector)
    ok(h.ok, `${selector.slice(card.length + 1)}: a click at its centre lands on it (${h.on ?? 'not found'})`)
    if (!h.found) return
    await win.mouse.move(h.at[0], h.at[1])
    await win.mouse.down()
    await sleep(120)
    await win.mouse.up()
  }
  const where = async () => (await win.locator('.browse-path').getAttribute('data-path').catch(() => '')) ?? ''
  const caption = async () => ((await win.locator(`${card} .archive-card-caption`).textContent({ timeout: 1500 }).catch(() => '')) ?? '').trim()
  const rowsShown = () =>
    win.evaluate((c) => [...document.querySelectorAll(`${c} [data-archive-row]`)].map((r) => r.getAttribute('data-archive-row')), card)
  const picked = () =>
    win.evaluate(
      (c) => [...document.querySelectorAll(`${c} [data-archive-row][aria-selected="true"]`)].map((r) => r.getAttribute('data-archive-row')),
      card
    )
  const shown = () => until(async () => (await caption()) === `Inside, in ${top}`, 15000)
  const pdfShown = () =>
    until(async () => (await win.locator('[data-browse-preview] canvas').count()) > 0, 15000)
  const pickZip = async (why) => {
    await zipRow(win, zipName).click()
    ok(await shown(), `${why}: the zip previews as its card, inside its one top folder`)
    await sleep(300)
  }
  /** The Explorer is still at the folder holding the zip, the zip marked. */
  const explorerStays = async (why) => {
    ok((await where()) === dir, `${why}: the Explorer stays at the zip's folder (${await where()})`)
    ok((await markedNames(win)).join('|') === zipName, `${why}: and the zip stays the selection (${await markedNames(win)})`)
  }
  const menuRowsOf = async (name) => {
    await cardRow(name).click({ button: 'right' })
    await win.waitForSelector('[role="menu"] [role="menuitem"]', { timeout: 5000 })
    return menuLabels(win)
  }
  const closeMenu = async () => {
    await win.keyboard.press('Escape')
    await until(async () => (await win.locator('[role="menu"]').count()) === 0, 3000)
  }
  try {
    await explorerAt(win, dir)
    await zipRow(win, 'W-13-rapport.pdf').click()
    ok(await pdfShown(), 'the PDF beside the zip previews first')
    await pickZip('after the PDF')
    await zipRow(win, 'W-13-rapport.pdf').click()
    ok(await pdfShown(), 'the PDF again')
    // Every frame for three seconds from the press on the zip's row.
    const sampling = win.evaluate(async (sels) => {
      const out = []
      const t0 = performance.now()
      while (performance.now() - t0 < 3000) {
        await new Promise((r) => requestAnimationFrame(r))
        for (const sel of sels) {
          const el = document.querySelector(sel)
          if (!el) continue
          const r = el.getBoundingClientRect()
          const on = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
          if (!on || !(on === el || el.contains(on)) || el.closest('[inert]'))
            out.push(`${Math.round(performance.now() - t0)} ms ${sel}: ${on?.tagName ?? 'nothing'}.${on?.className ?? ''}`)
        }
      }
      return out
    }, [verb('open'), verb('extract-here'), verb('extract-to'), row('app'), row('README.md')])
    await zipRow(win, zipName).click()
    const covered = await sampling
    ok(covered.length === 0, `nothing covers the card's controls while it comes up (${covered.slice(0, 4).join('; ')})`)
    ok(await shown(), 'the zip again, its card up')
    // A window-drag region over the card would take its presses at the OS,
    // where elementFromPoint and the e2e's mouse never see it.
    const dragOver = await win.evaluate((sel) => {
      const c = document.querySelector(sel)?.getBoundingClientRect()
      if (!c) return ['no card']
      const out = []
      for (const el of document.querySelectorAll('*')) {
        const s = getComputedStyle(el)
        if ((s.getPropertyValue('app-region') || s.getPropertyValue('-webkit-app-region')) !== 'drag') continue
        const r = el.getBoundingClientRect()
        if (r.width && r.height && r.left < c.right && r.right > c.left && r.top < c.bottom && r.bottom > c.top)
          out.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')} ${Math.round(r.top)}-${Math.round(r.bottom)}`)
      }
      return out
    }, card)
    ok(dragOver.length === 0, `no window-drag region overlaps the card (${dragOver.slice(0, 3).join('; ')})`)
    await win.screenshot({ path: join(SHOTS, 'zip-preview-clicks.png') })

    // A CLICK SELECTS, nothing moves.
    await press(row('app'))
    ok(await until(async () => (await picked()).join('|') === 'app', 3000), `a click selects the row (${await picked()})`)
    await sleep(500)
    ok(!(await viewing(win)), 'and nothing opens')
    await explorerStays('a click on a folder row')
    await cardRow('docs').click({ modifiers: ['Control'] })
    ok((await picked()).join('|') === 'app|docs', `Ctrl+click adds a row (${await picked()})`)
    await cardRow('app').click({ modifiers: ['Control'] })
    ok((await picked()).join('|') === 'docs', `Ctrl+click on a selected row takes it out (${await picked()})`)
    await cardRow('README.md').click({ modifiers: ['Shift'] })
    const order = await rowsShown()
    const range = order.slice(order.indexOf('app'), order.indexOf('README.md') + 1)
    ok((await picked()).join('|') === range.join('|'), `Shift+click selects the range from the last click, Ctrl's on app (${await picked()})`)
    await win.screenshot({ path: join(SHOTS, 'zip-card-picked.png') })
    await cardRow('AGENTS.md').click()
    ok((await picked()).join('|') === 'AGENTS.md', `a plain click is the selection alone again (${await picked()})`)
    await explorerStays('after the picks')

    // A DOUBLE-CLICK ON A FOLDER goes in INSIDE the card; Up and Backspace come back.
    await cardRow('app').dblclick()
    ok(await until(async () => (await caption()) === `Inside, in ${top}\\app`, 8000), `a double-click goes into the folder in the card (${await caption()})`)
    ok(await until(async () => (await rowsShown()).some((r) => /^file-\d+\.(ts|md)$/.test(r)), 8000), 'and lists what it holds')
    ok((await rowsShown()).includes('sub1'), 'its own folders too')
    await explorerStays('inside a folder of the card')
    const scrolls = await win.evaluate((c) => {
      const box = document.querySelector(`${c} .archive-card-rows`)
      return !!box && box.scrollHeight > box.clientHeight
    }, card)
    ok(scrolls, 'a long folder scrolls inside the card')
    await win.screenshot({ path: join(SHOTS, 'zip-card-inside.png') })
    await press(`${card} [data-archive-up]`)
    ok(await until(async () => (await caption()) === `Inside, in ${top}`, 8000), `Up comes back out (${await caption()})`)
    ok((await rowsShown()).includes('README.md'), 'to the rows it showed')
    await cardRow('scripts').dblclick()
    ok(await until(async () => (await caption()) === `Inside, in ${top}\\scripts`, 8000), 'into another folder')
    await win.keyboard.press('Backspace')
    ok(await until(async () => (await caption()) === `Inside, in ${top}`, 8000), `Backspace comes back out (${await caption()})`)
    await explorerStays('after Backspace')
    // Up from the one top folder shows the zip's root, that folder in it.
    await press(`${card} [data-archive-up]`)
    ok(await until(async () => (await caption()) === 'Inside', 8000), `Up from the top folder is the zip's root (${await caption()})`)
    ok((await rowsShown()).join('|') === top, `holding the one folder (${await rowsShown()})`)
    ok((await win.locator(`${card} [data-archive-up]`).count()) === 0, 'and there is no way further up')
    await cardRow(top).dblclick()
    ok(await until(async () => (await caption()) === `Inside, in ${top}`, 8000), 'and back in')
    // Arrows walk the rows; Enter goes into a folder.
    await cardRow('app').click()
    await win.keyboard.press('ArrowDown')
    ok((await picked()).join('|') === 'docs', `Down selects the next row (${await picked()})`)
    await win.keyboard.press('Enter')
    ok(await until(async () => (await caption()) === `Inside, in ${top}\\docs`, 8000), `Enter goes into it (${await caption()})`)
    await win.keyboard.press('Backspace')
    ok(await until(async () => (await caption()) === `Inside, in ${top}`, 8000), 'and Backspace out')
    await explorerStays('after the keys')

    // A DOUBLE-CLICK ON A FILE opens the viewer; the Explorer stays where it was.
    await cardRow('README.md').dblclick()
    ok(await until(async () => /README\.md/.test(await viewing(win)), 15000), `a double-click on a file opens it in the viewer (${await viewing(win)})`)
    await toList(win)
    ok(await until(async () => (await where()) === dir, 8000), `back at the list, the Explorer is still at the zip's folder (${await where()})`)
    ok(await shown(), 'and the card is back in the preview')
    ok((await markedNames(win)).join('|') === zipName, `the zip still selected (${await markedNames(win)})`)

    // DRAG OUT: two selected files onto the list are extracted there, marked.
    await cardRow('AGENTS.md').click()
    await cardRow('CLAUDE.md').click({ modifiers: ['Control'] })
    const w1 = await carryOver(win, cardRow('AGENTS.md'), await listSpace(win))
    ok(w1 === 'Copy', `two members over the list read Copy (${w1})`)
    ok(
      await until(async () => existsSync(join(dir, 'AGENTS.md')) && existsSync(join(dir, 'CLAUDE.md')), 20000, 150),
      'dropped on the list, both are extracted into the folder'
    )
    ok(
      await until(async () => {
        const m = await markedNames(win)
        return m.includes('AGENTS.md') && m.includes('CLAUDE.md')
      }, 8000, 150),
      `and marked where they landed (${await markedNames(win)})`
    )
    // A folder and a file onto a folder row: extracted into that folder.
    await pickZip('after the drop')
    await cardRow('scripts').click()
    await cardRow('.gitignore').click({ modifiers: ['Control'] })
    const w2 = await carryOver(win, cardRow('scripts'), listRow(win, 'target'))
    ok(w2 === 'Copy', `a folder and a file over a folder row read Copy (${w2})`)
    ok(
      await until(async () => existsSync(join(dir, 'target', '.gitignore')) && existsSync(join(dir, 'target', 'scripts')), 20000, 150),
      'dropped on the folder row, both are extracted into it'
    )
    ok(readdirSync(join(dir, 'target', 'scripts'), { recursive: true }).some((f) => /file-\d+\./.test(String(f))), 'the folder with what it holds')
    // Onto the zip's own row, or onto the card itself: nothing.
    await pickZip('after the folder drop')
    const before = readdirSync(dir).sort().join('|')
    const entriesBefore = new AdmZip(zipPath).getEntries().length
    const w3 = await carryOver(win, cardRow('README.md'), zipRow(win, zipName))
    ok(w3 === '', `a member over its own zip's row says nothing (${JSON.stringify(w3)})`)
    const w4 = await carryOver(win, cardRow('README.md'), cardRow('.node-version'))
    ok(w4 === '', `a member over the card says nothing (${JSON.stringify(w4)})`)
    await sleep(1000)
    ok(readdirSync(dir).sort().join('|') === before, 'and nothing landed in the folder')
    ok(new AdmZip(zipPath).getEntries().length === entriesBefore, 'nor changed in the zip')
    await explorerStays('after the refused drops')

    // RIGHT-CLICK: the zip's member verbs, on the selection.
    const fileMenu = await menuRowsOf('.node-version')
    ok(fileMenu.join('|') === ['Open', 'Extract this file', 'Extract this file to…', 'Copy file'].join('|'), `a file row's menu (${fileMenu.join(', ')})`)
    ok((await picked()).join('|') === '.node-version', 'a right-click selects the row it is on')
    await win.locator('[role="menu"] [role="menuitem"]', { hasText: 'Extract this file' }).first().click()
    ok(await until(async () => existsSync(join(dir, '.node-version')), 20000, 150), 'Extract this file lands beside the zip')
    await until(async () => (await win.locator('[role="dialog"]').count()) === 0, 30000)
    await pickZip('after the menu')
    const folderMenu = await menuRowsOf('docs')
    ok(folderMenu.join('|') === ['Open', 'Extract this folder', 'Extract this folder to…', 'Copy folder'].join('|'), `a folder row's menu (${folderMenu.join(', ')})`)
    await closeMenu()
    await cardRow('docs').click()
    await cardRow('app').click({ modifiers: ['Control'] })
    const manyMenu = await menuRowsOf('app')
    ok(manyMenu.join('|') === ['Copy 2 items', 'Extract 2 items here', 'Extract 2 items to…'].join('|'), `several rows' menu (${manyMenu.join(', ')})`)
    ok((await picked()).join('|') === 'app|docs', 'a right-click inside the selection keeps it')
    await closeMenu()
    // Open from the menu goes into a folder in the card.
    await cardRow('docs').click()
    await menuRowsOf('docs')
    await win.locator('[role="menu"] [role="menuitem"]', { hasText: 'Open' }).first().click()
    ok(await until(async () => (await caption()) === `Inside, in ${top}\\docs`, 8000), `Open on a folder goes into it in the card (${await caption()})`)
    await explorerStays('after Open on a folder')
    await win.keyboard.press('Backspace')
    ok(await until(async () => (await caption()) === `Inside, in ${top}`, 8000), 'Backspace out of docs')

    // THE CARD'S CHORDS ARE ITS OWN: Ctrl+A picks every row, Ctrl+C copies
    // the picked MEMBERS (never the zip behind them), Ctrl+X cuts nothing.
    await cardRow('AGENTS.md').click()
    await win.keyboard.press('Control+a')
    ok((await picked()).join('|') === (await rowsShown()).join('|'), `Ctrl+A in the card selects every row (${(await picked()).length})`)
    await explorerStays('after Ctrl+A in the card')
    await cardRow('.gitattributes').click()
    await win.keyboard.press('Control+x')
    await sleep(300)
    await win.keyboard.press('Control+c')
    ok(await until(() => win.evaluate(() => window.prism.clipboardHasFiles()), 8000), 'Ctrl+C in the card puts files on the clipboard')
    const beforePaste = readdirSync(dir).sort().join('|')
    await listRow(win, 'notes.txt').locator('.browse-name-text').click()
    await win.keyboard.press('Control+v')
    ok(await until(async () => existsSync(join(dir, '.gitattributes')), 20000, 150), 'pasted in the list, the picked member lands')
    ok(
      readdirSync(dir).filter((f) => !beforePaste.split('|').includes(f)).join('|') === '.gitattributes',
      `and only it: the zip was never copied or cut (${readdirSync(dir).filter((f) => !beforePaste.split('|').includes(f))})`
    )
    ok(existsSync(zipPath), 'the zip is still there')
    await pickZip('after the paste')
    // THE OWNER'S SECOND TRY (2026-11-06): "i tried dragging something out of
    // zip that worked i then dragged it back in then it opened the zip in full
    // view i think then a that didnt work message. i also tried clicking a file
    // in the preview then ctrl c and then i clicked in the main view at empty
    // space then hit paste but nothing happened, the highlighted file in the
    // preview didnt even go grey which it should when you click empty space it
    // should dim, still highlighted but dimmed".
    const space = async () => {
      const at = await listSpace(win)
      await win.mouse.click(at.x, at.y)
      await sleep(250)
    }
    const rowLook = (name) =>
      win.evaluate((sel) => {
        const el = document.querySelector(sel)
        return el ? getComputedStyle(el).backgroundColor : ''
      }, row(name))
    /** A token's colour as the browser resolves it, inside the Explorer. */
    const tokenColour = (token) =>
      win.evaluate((t) => {
        const probe = document.createElement('div')
        probe.style.backgroundColor = `var(${t})`
        document.querySelector('[data-testid="folder-browser"]').append(probe)
        const c = getComputedStyle(probe).backgroundColor
        probe.remove()
        return c
      }, token)
    const dim = await tokenColour('--p-sel-tint-dim')
    const full = await tokenColour('--p-sel-tint')
    ok(dim && full && dim !== full, `the list's selection tints differ (full ${full}, dim ${dim})`)
    // A zip main is still rewriting has no end header yet: read it as empty
    // ("not yet") so until() keeps waiting instead of the scenario crashing.
    const zipNames = () => {
      try {
        return new AdmZip(zipPath).getEntries().map((e) => e.entryName)
      } catch {
        return []
      }
    }
    const dialogText = async () => (await win.locator('[role="dialog"]').allTextContents().catch(() => [])).join(' | ')

    // A FILE FROM THE LIST ONTO THE CARD is added to the zip, where the card is.
    await pickZip('before a drop onto the card')
    const w6 = await carryOver(win, listRow(win, 'notes.txt').locator('.browse-name-text'), cardRow('README.md'))
    ok(w6 === 'Copy', `a list file over the card reads Copy (${JSON.stringify(w6)})`)
    ok(
      await until(async () => zipNames().includes(`${top}/notes.txt`), 20000, 150),
      `dropped on the card, it is added to the zip in the card's folder (${zipNames().filter((n) => /notes/.test(n))})`
    )
    ok(existsSync(join(dir, 'notes.txt')), 'a copy: the file stays in the folder')
    ok(await until(async () => (await rowsShown()).includes('notes.txt'), 10000), `the card shows it (${(await rowsShown()).slice(0, 12)})`)
    ok(await until(async () => (await picked()).join('|') === 'notes.txt', 8000), `and marks it where it landed (${await picked()})`)
    ok(!(await viewing(win)), `nothing opens in the viewer (${await viewing(win)})`)
    ok((await dialogText()) === '', `and no note says it failed (${await dialogText()})`)
    await explorerStays('after a drop onto the card')
    // Onto a folder row of the card: into that folder.
    const w7 = await carryOver(win, listRow(win, 'W-13-rapport.pdf').locator('.browse-name-text'), cardRow('docs'))
    ok(w7 === 'Copy', `a list file over a folder row of the card reads Copy (${JSON.stringify(w7)})`)
    ok(
      await until(async () => zipNames().includes(`${top}/docs/W-13-rapport.pdf`), 20000, 150),
      'dropped on the folder row, it is added into that folder of the zip'
    )
    await sleep(500)
    ok(!(await viewing(win)), `nothing opens (${await viewing(win)})`)
    ok((await dialogText()) === '', `no note (${await dialogText()})`)
    ok(await shown(), 'the card stays where it was')

    // FOCUS LEAVES THE CARD: its pick stays, dimmed; the list has the keys.
    await cardRow('README.md').click()
    ok((await picked()).join('|') === 'README.md', 'a card row picked')
    ok((await rowLook('README.md')) === full, `with the card in use, the full tint (${await rowLook('README.md')})`)
    await win.keyboard.press('Control+c')
    ok(await until(() => win.evaluate(() => window.prism.clipboardHasFiles()), 8000), 'Ctrl+C in the card puts the member on the clipboard')
    await space()
    ok(await shown(), "a click on the list's empty space leaves the card up")
    ok((await picked()).join('|') === 'README.md', `and its pick stays (${await picked()})`)
    ok((await rowLook('README.md')) === dim, `dimmed, the list's inactive selection (${await rowLook('README.md')} vs ${dim})`)
    await cardRow('README.md').click()
    ok((await rowLook('README.md')) === full, `a click in the card brings the full tint back (${await rowLook('README.md')})`)
    // A press on the card's bare head: in use, and the keyboard is in its rows
    // (the look and the keys agree).
    await space()
    await win.locator(`${card} .archive-card-head h2`).click()
    ok((await rowLook('README.md')) === full, `a press on the card's head is in use too (${await rowLook('README.md')})`)
    ok(
      await win.evaluate(() => !!document.activeElement?.closest('[data-archive-card-rows]')),
      "and the keyboard is in the card's rows"
    )
    await space()
    ok((await rowLook('README.md')) === dim, `dimmed again after the list (${await rowLook('README.md')})`)
    await win.keyboard.press('Control+v')
    ok(await until(async () => existsSync(join(dir, 'README.md')), 20000, 150), 'Ctrl+V after a click on the empty space pastes the member into the folder')
    // The list's right-click Paste after it (the empty space has no menu
    // outside a zip; a file row's Paste is its folder's).
    await pickZip('after the paste from the card')
    await cardRow('.gitignore').click()
    await win.keyboard.press('Control+c')
    await sleep(800)
    await space()
    await listRow(win, 'notes.txt').click({ button: 'right' })
    await win.waitForSelector('[role="menu"] [role="menuitem"]', { timeout: 5000 })
    await win.locator('[role="menu"] [role="menuitem"]', { hasText: /^Paste/ }).first().click()
    ok(await until(async () => existsSync(join(dir, '.gitignore')), 20000, 150), 'right-click > Paste in the list pastes it too')
    // Ctrl+A belongs to the list once it was clicked.
    await pickZip('before Ctrl+A in the list')
    await cardRow('AGENTS.md').click()
    await space()
    await win.keyboard.press('Control+a')
    const listCount = await win.locator('[data-testid="browse-list"] .browse-row[data-browse-path]').count()
    ok(await until(async () => (await markedNames(win)).length === listCount, 3000), `Ctrl+A in the list marks its rows (${(await markedNames(win)).length} of ${listCount})`)
    ok((await picked()).join('|') === 'AGENTS.md' || !(await win.locator(card).count()), `and not the card's (${await picked()})`)
    await pickZip('after Ctrl+A in the list')

    // THE VERBS do their work.
    await press(verb('extract-here'))
    ok(await until(async () => existsSync(join(dir, top, 'README.md')), 30000), 'Extract here unpacks the zip beside itself')
    await until(async () => (await win.locator('[role="dialog"]').count()) === 0, 30000)
    // Extract to... asks main's folder dialog (answered here) and unpacks there.
    const elsewhere = join(dir, 'elsewhere')
    mkdirSync(elsewhere, { recursive: true })
    await answerFolderDialog(app, elsewhere)
    await pickZip('after Extract here')
    await press(verb('extract-to'))
    ok(await until(async () => existsSync(join(elsewhere, top, 'README.md')), 30000), 'Extract to... unpacks it into the folder picked')
    await until(async () => (await win.locator('[role="dialog"]').count()) === 0, 30000)
    await pickZip('after Extract to...')
    // Open goes into the zip.
    await press(verb('open'))
    ok(await until(async () => (await win.locator('[data-archive-strip]').count()) === 1, 10000), 'Open goes into the zip')

    // SEVERAL TOP ENTRIES (no "in <top>"): the rows sit at the zip's root.
    const flatDir = join(dir, 'flat')
    mkdirSync(flatDir, { recursive: true })
    const flat = new AdmZip()
    flat.addFile('alpha/one.txt', Buffer.from('one\n'))
    flat.addFile('beta/two.txt', Buffer.from('two\n'))
    flat.addFile('root.txt', Buffer.from('at the root\n'))
    flat.writeZip(join(flatDir, 'flat.zip'))
    writeFileSync(join(flatDir, 'notes.txt'), 'beside the zip\n')
    await explorerAt(win, flatDir)
    await zipRow(win, 'flat.zip').click()
    ok(await until(async () => (await caption()) === 'Inside', 10000), 'a zip of several top entries previews "Inside" its root')
    await cardRow('beta').dblclick()
    ok(await until(async () => (await caption()) === 'Inside, in beta', 8000), `a root folder is gone into in the card (${await caption()})`)
    ok(await until(async () => (await rowsShown()).includes('two.txt'), 8000), 'listing what it holds')
    ok((await where()) === flatDir, `the Explorer stays (${await where()})`)
    await press(`${card} [data-archive-up]`)
    ok(await until(async () => (await caption()) === 'Inside', 8000), 'Up is the root again')
    await cardRow('root.txt').dblclick()
    ok(await until(async () => /root\.txt/.test(await viewing(win)), 15000), `a root file opens in the viewer (${await viewing(win)})`)
    await toList(win)
    ok(await until(async () => (await where()) === flatDir, 8000), `and the Explorer is where it was (${await where()})`)

    // A ZIP INSIDE THE ZIP is gone into in the card, as a double-click goes into it in the list.
    const { dir: worldDir } = await zipWorld(dir, 'world')
    await explorerAt(win, worldDir)
    await zipRow(win, 'Wind-0.2.2.zip').click()
    ok(await until(async () => (await caption()) === 'Inside, in Wind', 10000), 'the Wind zip previews as its card')
    await cardRow('nested.zip').dblclick()
    ok(
      await until(async () => (await caption()) === 'Inside, in Wind\\nested.zip', 10000),
      `a nested zip is gone into in the card (${await caption()})`
    )
    ok(await until(async () => (await rowsShown()).includes('docs'), 10000), `and lists what it holds (${await rowsShown()})`)
    ok((await where()) === worldDir, `the Explorer stays (${await where()})`)
    // Its members drag out too, from the temp copy main reads the nested zip from.
    await cardRow('docs').dblclick()
    ok(await until(async () => (await rowsShown()).includes('inside-inner.txt'), 10000), 'a folder of the nested zip')
    const w5 = await carryOver(win, cardRow('inside-inner.txt'), await listSpace(win))
    ok(w5 === 'Copy', `a nested member over the list reads Copy (${w5})`)
    ok(await until(async () => existsSync(join(worldDir, 'inside-inner.txt')), 20000, 150), 'and is extracted there')
  } finally {
    await app.close()
  }
}

/**
 * OUT OF A ZIP, ITS PREVIEW COMES BACK (#334; owner, 2026-10-09: "when you go
 * back again you should see the zip in the preview since the main view is now
 * just a different folder"). Going into a zip empties the pane (#300 review);
 * coming out to the folder that holds it marks the zip (the way out), and the
 * pane shows its card with its entries again. Every way in (the card's Open,
 * a double-click, Enter) and every way out (Backspace, the Back button,
 * Alt+Left, Alt+Up). Going out of a FOLDER inside the zip still leaves the
 * pane empty: a folder has no preview.
 */
export async function zipPreviewBackScenario(fixtures) {
  console.log('out of a zip, its preview comes back (#334)')
  const { dir } = await zipWorld(fixtures, 'zippreviewback')
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'notes.txt'))
  const pane = () =>
    win.evaluate(() => {
      const box = document.querySelector('[data-browse-preview]')
      const rect = box?.getClientRects().length ? box.getBoundingClientRect() : null
      const copy = box ? box.cloneNode(true) : null
      copy?.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove())
      return {
        shown: !!rect,
        empty: !!box?.querySelector('[data-preview-empty]'),
        card: !!box?.querySelector('[data-archive-card]'),
        text: copy?.textContent ?? ''
      }
    })
  const where = async () => (await win.locator('.browse-path').getAttribute('data-path')) ?? ''
  const inside = () => until(async () => (await win.locator('[data-archive-strip]').count()) === 1, 10000)
  const cleared = () => until(async () => (await pane()).empty, 5000)
  const zipBack = async (how) => {
    ok(await until(async () => (await where()) === dir, 10000), `${how} comes out to the zip's folder`)
    ok(
      await until(async () => {
        const now = await pane()
        return now.card && !now.empty && /package\.json/.test(now.text)
      }, 10000),
      `${how}: the pane shows the zip's entries again (${JSON.stringify(await pane())})`
    )
    ok(
      (await zipRow(win, 'Wind-0.2.2.zip').getAttribute('aria-selected')) === 'true',
      `${how}: the zip is the marked row`
    )
  }
  const list = win.locator('[data-testid="browse-list"]')
  try {
    await explorerAt(win, dir)
    await zipRow(win, 'Wind-0.2.2.zip').click()
    ok(await until(async () => (await pane()).card, 10000), 'the selected zip previews as its card')
    // In by the card's Open, out by Backspace.
    await win.locator('[data-browse-preview] [data-archive-verb="open"]').click()
    ok(await inside(), 'Open goes into the zip')
    ok(await cleared(), 'and the pane empties beside its contents')
    await list.focus()
    await win.keyboard.press('Backspace')
    await zipBack('Backspace')
    await win.screenshot({ path: join(SHOTS, 'zip-preview-back.png') })
    // In by a double-click, out by the Back button.
    await zipRow(win, 'Wind-0.2.2.zip').dblclick()
    ok(await inside(), 'a double-click goes into the zip')
    ok(await cleared(), 'the pane empties again')
    await win.locator('.folder-browser [data-testid="browse-toolbar"] button[aria-label="Back"]').click()
    await zipBack('the Back button')
    // In by Enter, out by Alt+Left.
    await list.focus()
    await win.keyboard.press('Enter')
    ok(await inside(), 'Enter goes into the zip')
    ok(await cleared(), 'the pane empties again')
    await list.focus()
    await win.keyboard.press('Alt+ArrowLeft')
    await zipBack('Alt+Left')
    // Forward into it and Up out of it.
    await list.focus()
    await win.keyboard.press('Alt+ArrowRight')
    ok(await inside(), 'Forward goes into the zip')
    ok(await cleared(), 'the pane empties again')
    await list.focus()
    await win.keyboard.press('Alt+ArrowUp')
    await zipBack('Alt+Up')
    // In by a double-click, out by the crumb of the folder holding it.
    await zipRow(win, 'Wind-0.2.2.zip').dblclick()
    ok(await inside(), 'a double-click goes into the zip again')
    ok(await cleared(), 'the pane empties again')
    await win
      .locator(`.folder-browser nav.browse-path .browse-crumb button[data-crumb-path="${dir.replace(/\\/g, '\\\\')}"]`)
      .click()
    await zipBack('the crumb')
    // A SHUT pane stays shut on the way out: nothing opens on its own.
    await win.locator('.folder-browser button[aria-label="Preview pane"]').click()
    ok(await until(async () => !(await pane()).shown, 5000), 'the pane shuts')
    await zipRow(win, 'Wind-0.2.2.zip').dblclick()
    ok(await inside(), 'into the zip with the pane shut')
    await list.focus()
    await win.keyboard.press('Backspace')
    ok(await until(async () => (await where()) === dir, 10000), 'Backspace comes out with the pane shut')
    await sleep(500)
    ok(!(await pane()).shown, 'and the shut pane stays shut')
    await win.locator('.folder-browser button[aria-label="Preview pane"]').click()
    ok(await until(async () => (await pane()).card, 10000), 'opening the pane shows the marked zip')
    // A NESTED zip: out of it, the zip inside the zip is previewed.
    await zipRow(win, 'Wind-0.2.2.zip').dblclick()
    ok(await inside(), 'into the outer zip')
    await zipRow(win, 'Wind-0.2.2.zip\\Wind').dblclick()
    ok(await until(async () => (await zipRows(win)).some((p) => p.endsWith('nested.zip')), 10000), 'the nested zip is listed')
    await zipRow(win, 'Wind\\nested.zip').click()
    ok(await until(async () => (await pane()).card, 10000), 'the nested zip previews as its card')
    // Coming out must show the SAME card it showed as a pick (a zip inside a
    // zip has no listing of its own on the card).
    const nestedCard = (await pane()).text
    await zipRow(win, 'Wind\\nested.zip').dblclick()
    ok(await until(async () => (await where()).endsWith('nested.zip'), 10000), 'a double-click goes into the nested zip')
    ok(await cleared(), 'the pane empties beside its contents')
    await list.focus()
    await win.keyboard.press('Backspace')
    ok(await until(async () => (await where()).endsWith('Wind-0.2.2.zip\\Wind'), 10000), 'Backspace comes out of the nested zip')
    ok(
      await until(async () => {
        const now = await pane()
        return now.card && !now.empty && /^nested\.zip/.test(now.text) && now.text === nestedCard
      }, 10000),
      `the pane shows the nested zip's card again (${JSON.stringify(await pane())})`
    )
    ok((await zipRow(win, 'Wind\\nested.zip').getAttribute('aria-selected')) === 'true', 'the nested zip is the marked row')
    await win.locator(`.folder-browser nav.browse-path .browse-crumb button[data-crumb-path="${dir.replace(/\\/g, '\\\\')}"]`).click()
    ok(await until(async () => (await where()) === dir, 10000), 'a crumb goes back to the folder holding the zip')
    // Out of a FOLDER inside the zip: the folder is marked, nothing previews.
    await zipRow(win, 'Wind-0.2.2.zip').dblclick()
    ok(await inside(), 'into the zip once more')
    await zipRow(win, 'Wind-0.2.2.zip\\Wind').dblclick()
    await until(async () => (await zipRows(win)).some((p) => p.endsWith('package.json')), 10000)
    await list.focus()
    await win.keyboard.press('Backspace')
    ok(await until(async () => (await where()).endsWith('Wind-0.2.2.zip')), 'Backspace walks out of the folder inside')
    await sleep(500)
    ok((await pane()).empty, 'and the pane stays empty: a folder has no preview')
  } finally {
    await app.close()
  }
}

/** The labels of the open context menu, top to bottom. */
const menuLabels = (win) =>
  win.evaluate(() =>
    [...document.querySelectorAll('[role="menu"] > [role="menuitem"]')].map((b) => b.querySelector('.truncate')?.textContent ?? '')
  )
/** Open a row's menu and read it; Escape puts it away. */
async function rowMenu(win, suffix) {
  await zipRow(win, suffix).click({ button: 'right' })
  await win.waitForSelector('[role="menu"] [role="menuitem"]', { timeout: 5000 })
  const labels = await menuLabels(win)
  await win.keyboard.press('Escape')
  await sleep(150)
  return labels
}

/**
 * THE MENUS (#300, mockups 02, 07, 08): a zip outside, a folder inside, a
 * file inside, and a read-only 7z inside, each exactly the rows the spec
 * lists (`menus/archiveMenus.ts`), with the left-out ones absent.
 */
export async function zipMenusScenario(fixtures) {
  console.log('zip menus (#300)')
  const { dir, zipPath } = await zipWorld(fixtures, 'zipmenus')
  const seven = join(ROOT, 'vendor', '7zip', '7z.exe')
  const src = join(dir, 'src7')
  mkdirSync(join(src, 'inside'), { recursive: true })
  writeFileSync(join(src, 'inside', 'note.txt'), 'in a 7z\n')
  execFileSync(seven, ['a', '-t7z', join(dir, 'locked.7z'), join(src, '*')], { windowsHide: true, stdio: 'ignore' })
  rmSync(src, { recursive: true, force: true })
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'notes.txt'))
  try {
    await explorerAt(win, dir)
    const outside = await rowMenu(win, 'Wind-0.2.2.zip')
    const wantOutside = ['Open', 'Open in new tab', 'Extract here', 'Extract to…', 'Add files…', 'Copy', 'Copy path', 'Rename', 'Show in File Explorer', 'Properties', 'Delete']
    ok(outside.join('|') === wantOutside.join('|'), `a zip outside has the archive's rows (${outside.join(', ')})`)
    await zipGo(win, `${zipPath}\\Wind`, async () => (await zipRows(win)).some((p) => p.endsWith('package.json')))
    const folder = await rowMenu(win, 'Wind\\src')
    const wantFolder = ['Open', 'Open in new tab', 'Extract this folder', 'Extract this folder to…', 'Add files here…', 'Copy folder', 'Show Wind-0.2.2.zip in File Explorer', 'Properties', 'Delete from archive']
    ok(folder.join('|') === wantFolder.join('|'), `a folder inside has its rows (${folder.join(', ')})`)
    ok(!folder.includes('Rename'), 'and no Rename: a folder inside a zip is not renamed')
    const file = await rowMenu(win, 'package.json')
    const wantFile = ['Open', 'Extract this file', 'Extract this file to…', 'Copy file', 'Rename', 'Show Wind-0.2.2.zip in File Explorer', 'Properties', 'Delete from archive']
    ok(file.join('|') === wantFile.join('|'), `a file inside has its rows (${file.join(', ')})`)
    ok(!file.some((l) => /^Open (with|in)/.test(l)), 'and no Open with: a temp copy would lose its saves')
    // The empty space's own menu.
    const box = await win.locator('[data-testid="browse-list"]').boundingBox()
    await win.mouse.click(box.x + box.width / 2, box.y + box.height - 20, { button: 'right' })
    await win.waitForSelector('[role="menu"] [role="menuitem"]', { timeout: 5000 })
    const empty = await menuLabels(win)
    await win.keyboard.press('Escape')
    ok(empty.join('|') === ['Extract here', 'Extract to…', 'Add files here…', 'Copy address', 'Show Wind-0.2.2.zip in File Explorer'].join('|'), `the empty space inside has its rows (${empty.join(', ')})`)
    await win.screenshot({ path: join(SHOTS, 'zip-menu.png') })
    // A 7z is read-only: no Add, Rename or Delete anywhere.
    await zipGo(win, join(dir, 'locked.7z'), async () => /locked\.7z/.test((await win.locator('[data-archive-strip]').textContent().catch(() => '')) ?? ''))
    ok(/read-only/.test((await win.locator('[data-archive-strip]').textContent()) ?? ''), 'a 7z says it is read-only')
    await zipGo(win, join(dir, 'locked.7z', 'inside'), async () => (await zipRows(win)).some((p) => p.endsWith('note.txt')))
    const sevenFile = await rowMenu(win, 'note.txt')
    ok(!sevenFile.some((l) => /Rename|Delete|Add/.test(l)), `a 7z member has no write rows (${sevenFile.join(', ')})`)
    // F2 and Delete do nothing there.
    await zipRow(win, 'note.txt').click()
    await win.keyboard.press('F2')
    await win.keyboard.press('Delete')
    await sleep(300)
    ok((await win.locator('[role="dialog"]').count()) === 0, 'F2 and Delete are inert in a read-only archive')
  } finally {
    await app.close()
  }
}

/**
 * WRITES INSIDE A ZIP (#300): rename a file member, delete one, delete a
 * folder with its subtree, add files here, and a Prism row dragged in (its
 * original binned, Ctrl+Z takes both halves back). Each is read back with
 * adm-zip, from the container itself.
 *
 * MAIN KEEPS ANSWERING WHILE A ZIP IS WRITTEN (owner, 2026-10-12, "zip
 * editing off the main process"): adm-zip rewrites the whole container
 * synchronously, so it runs in the zip worker. A large file added to the zip
 * takes a while to deflate and write, and an IPC round trip from the page,
 * timed in the page, answers in under 200 ms the whole time.
 */
export async function zipWritesScenario(fixtures) {
  console.log('writes inside a zip (#300)')
  const { dir, zipPath } = await zipWorld(fixtures, 'zipwrites')
  const AdmZip = (await import('adm-zip')).default
  const names = () => new AdmZip(zipPath).getEntries().map((e) => e.entryName)
  const addMe = join(dir, 'add-me.txt')
  writeFileSync(addMe, 'added from outside\n')
  writeFileSync(join(dir, 'carry-me.txt'), 'dragged in\n')
  const { app, win } = await launchWith({ ...NO_INDEX, PRISM_E2E_PICK_FILES: addMe }, join(dir, 'notes.txt'))
  try {
    await explorerAt(win, dir)
    await zipGo(win, `${zipPath}\\Wind`, async () => (await zipRows(win)).some((p) => p.endsWith('package.json')))
    // F2 renames a file member.
    await zipRow(win, 'package.json').click()
    await win.keyboard.press('F2')
    await win.waitForSelector('input[aria-label="New name"]', { timeout: 5000 })
    await win.locator('input[aria-label="New name"]').fill('pkg.json')
    await win.keyboard.press('Enter')
    ok(await until(() => names().includes('Wind/pkg.json')), 'F2 renamed the member inside the zip')
    ok(await until(async () => (await zipRows(win)).some((p) => p.endsWith('pkg.json'))), 'and the list shows it')
    // Delete asks the no-Recycle-Bin question, then the entry is gone.
    await zipRow(win, 'pkg.json').click()
    await win.keyboard.press('Delete')
    await win.getByRole('dialog', { name: 'Delete pkg.json permanently?', exact: true }).waitFor({ timeout: 5000 })
    ok((await win.locator('[role="dialog"] button').allTextContents()).join('|') === 'Cancel|Delete permanently', 'a zip member has no middle button: it is always permanent')
    await win.locator('[role="dialog"] button:text-is("Delete permanently")').click()
    ok(await until(() => !names().includes('Wind/pkg.json')), 'Delete took it out of the zip')
    // A folder takes its subtree.
    await zipRow(win, 'Wind\\docs').click()
    await win.keyboard.press('Delete')
    await win.getByRole('dialog', { name: 'Delete docs permanently?', exact: true }).waitFor({ timeout: 5000 })
    await win.locator('[role="dialog"] button:text-is("Delete permanently")').click()
    ok(await until(() => !names().some((n) => n.startsWith('Wind/docs/'))), 'deleting a folder takes its subtree')
    // Add files here lands in that folder.
    await zipRow(win, 'Wind\\src').click({ button: 'right' })
    await win.locator('[role="menuitem"]', { hasText: 'Add files here…' }).click()
    ok(await until(() => names().includes('Wind/src/add-me.txt')), 'Add files here put the file in that folder')
    ok(existsSync(addMe), 'and left the original where it was')
    // A Prism row dragged into the zip: added, its original binned, undoable.
    await win.screenshot({ path: join(SHOTS, 'zip-writes.png') })
    // (A Prism row dropped on a zip's own row in the list adds to it since
    // #70 D6: dragZipRow holds that gesture. The large write below is the
    // same add.)
    // A large write: 160 MB that does not compress, so the deflate and the
    // rewrite take a while. The page times a cheap IPC round trip throughout.
    const big = join(dir, 'big.bin')
    writeFileSync(big, randomBytes(160 * 1024 * 1024))
    const write = await win.evaluate(async ({ zip, src }) => {
      const t0 = performance.now()
      let done = false
      let result = null
      const job = window.prism.archiveAdd(zip, [src], '', false).then((r) => {
        result = r
        done = true
      })
      const trips = []
      while (!done) {
        const t = performance.now()
        await window.prism.weekStart()
        trips.push(performance.now() - t)
        await new Promise((r) => setTimeout(r, 25))
      }
      await job
      return { ms: performance.now() - t0, trips, added: typeof result === 'object' ? (result?.added?.length ?? 0) : result }
    }, { zip: zipPath, src: big })
    const worst = Math.max(0, ...write.trips)
    ok(write.added === 1 && names().includes('big.bin'), `the large file went into the zip (${write.added}, ${Math.round(write.ms)} ms)`)
    ok(write.ms > 400 && write.trips.length >= 5, `and the write took long enough to measure (${Math.round(write.ms)} ms, ${write.trips.length} round trips)`)
    ok(worst < 200, `main answered the page in under 200 ms throughout the write (worst ${Math.round(worst)} ms)`)
  } finally {
    await app.close()
  }
}

/**
 * A TAB INSIDE A ZIP COMES BACK THERE (#300): relaunch, and it is two folders
 * in, painted in the first frame from the listing cache, Back still working;
 * with the zip gone, it falls back to its folder.
 */
export async function zipRestoreScenario(fixtures) {
  console.log('a tab inside a zip comes back (#300)')
  const { dir, zipPath } = await zipWorld(fixtures, 'ziprestore')
  const inside = `${zipPath}\\Wind\\src`
  const seed = (path, history) =>
    writeTabs({ active: 0, tabs: [explorerTab('fixture-explorer', dir, path, true, { preview: true, open: [dir], history })] })
  let app
  try {
    seed(inside, [dir, zipPath, inside])
    app = await startApp({ env: NO_INDEX })
    let win = await app.firstWindow()
    await offscreen(app)
    ok(await until(async () => (await zipRows(win)).some((p) => p.endsWith('\\main')), 15000), 'the tab came back inside the zip')
    ok((await zipWhere(win)) === inside, 'two folders in')
    await win.locator('[data-testid="browse-list"]').focus()
    await win.keyboard.press('Alt+ArrowLeft')
    ok(await until(async () => (await zipWhere(win)) === zipPath), 'Back still works')
    await win.keyboard.press('Alt+ArrowRight')
    await until(async () => (await zipWhere(win)) === inside)
    await app.close()
    await sleep(900)
    // Second launch: the first frame paints from the cache.
    app = await startApp({ env: NO_INDEX })
    win = await app.firstWindow()
    await offscreen(app)
    ok(await until(async () => (await zipRows(win)).some((p) => p.endsWith('\\main')), 15000), 'and again on the next launch')
    await app.close()
    await sleep(900)
    // The zip deleted: the tab falls back to its folder.
    rmSync(zipPath, { force: true })
    app = await startApp({ env: NO_INDEX })
    win = await app.firstWindow()
    await offscreen(app)
    ok(await until(async () => (await zipRows(win)).some((p) => p.endsWith('notes.txt')), 15000), `with the zip gone, the tab falls back to its folder (${await zipWhere(win)})`)
  } finally {
    await app?.close().catch(() => {})
  }
}

/**
 * LOCKED, DAMAGED AND TEMP (#300): a ZipCrypto member asks once and again on a
 * wrong password; a damaged zip says so and keeps the list where it was;
 * every member opened lands under the run's `prism-members` folder, nothing in
 * `%TEMP%\prism-zip-*`, and the run's folder is gone after quit.
 */
export async function zipLockedScenario(fixtures) {
  console.log('locked, damaged and temp (#300)')
  const dir = join(fixtures, 'ziplocked')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  copyFileSync(join(ROOT, 'src', 'main', 'fixtures', 'crypto.zip'), join(dir, 'crypto.zip'))
  writeFileSync(join(dir, 'broken.zip'), Buffer.concat([Buffer.from('PK\u0003\u0004'), Buffer.alloc(64, 7)]))
  writeFileSync(join(dir, 'notes.txt'), 'beside\n')
  const before = new Set(readdirSync(tmpdir()).filter((n) => n.startsWith('prism-zip-')))
  // The PC's own Prism keeps its run folder here too while it runs: only a
  // folder this run made is judged (2026-11-14, it failed on the owner's).
  const members = join(tmpdir(), 'prism-members')
  const runsBefore = new Set(existsSync(members) ? readdirSync(members) : [])
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'notes.txt'))
  let runDir
  try {
    await explorerAt(win, dir)
    // Damaged: the error line, and the list stays where it was.
    await zipRow(win, 'broken.zip').dblclick()
    ok(await until(async () => /can't be read/i.test((await win.locator('.browse-list-area').textContent()) ?? ''), 10000), 'a damaged zip says it cannot be read')
    await win.locator('[data-testid="browse-list"]').focus()
    // Locked: entering lists; opening a member asks.
    await zipGo(win, join(dir, 'crypto.zip'), async () => (await win.locator('[data-archive-strip]').count()) === 1)
    const first = (await zipRows(win)).find((p) => /\.\w+$/.test(p))
    ok(!!first, `the locked zip lists its members (${first})`)
    await zipRow(win, first.replace(/^.*\\/, '')).click()
    ok(await until(async () => (await win.locator('input[aria-label="Archive password"]').count()) === 1, 10000), 'a locked member asks for the password')
    await win.locator('input[aria-label="Archive password"]').fill('wrong-one')
    await win.keyboard.press('Enter')
    ok(await until(async () => /didn't open/.test((await win.textContent('body')) ?? ''), 10000), 'a wrong one asks again, saying so')
    await win.locator('input[aria-label="Archive password"]').fill('letmein')
    await win.keyboard.press('Enter')
    ok(await until(async () => (await win.locator('input[aria-label="Archive password"]').count()) === 0 && (await win.locator('[data-member-gate]').count()) === 0, 10000), 'the right one opens it')
    const runs = (existsSync(members) ? readdirSync(members) : []).filter((r) => !runsBefore.has(r))
    ok(runs.length >= 1, `members land under the run's prism-members folder (${runs.join(', ')})`)
    const after = readdirSync(tmpdir()).filter((n) => n.startsWith('prism-zip-') && !before.has(n))
    ok(after.length === 0, `nothing new in %TEMP%\\prism-zip-* (${after.join(', ')})`)
    runDir = runs.map((r) => join(members, r))
  } finally {
    await app.close()
  }
  await sleep(1500)
  const left = (runDir ?? []).filter((d) => existsSync(d))
  ok(left.length === 0, `the run's member folder is gone after quit (${left.join(', ')})`)
}

/**
 * ONE PASSWORD QUESTION PER ARCHIVE (owner, 2026-11-09). A locked member's
 * preview and an extract of it, set off in the same tick so both come back
 * wanting the password: one question, whichever answered first. Cancel drops
 * both; a wrong password asks once more, for both; the right one serves both.
 */
export async function archivePassOnceScenario(fixtures) {
  console.log('one password question per archive')
  const dir = join(fixtures, 'archive-pass-once')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  copyFileSync(join(ROOT, 'src', 'main', 'fixtures', 'crypto.zip'), join(dir, 'crypto.zip'))
  writeFileSync(join(dir, 'notes.txt'), 'beside\n')
  const PASS = 'input[aria-label="Archive password"]'
  const out = join(dir, 'secret.txt')
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'notes.txt'))
  const asked = () => win.locator(PASS).count()
  /** The preview and the extract, in one tick, with the most questions ever
   *  up counted at every commit. */
  const both = async () => {
    await zipRow(win, 'secret.txt').click({ button: 'right' })
    await win.waitForSelector('[role="menu"]', { timeout: 5000 })
    await win.evaluate((sel) => {
      const seen = (window.__pass = { most: 0, took: [] })
      const look = () => {
        seen.most = Math.max(seen.most, document.querySelectorAll(sel).length)
      }
      seen.obs = new MutationObserver(look)
      seen.obs.observe(document.body, { childList: true, subtree: true })
      look()
      const item = [...document.querySelectorAll('[role="menu"] button, [role="menu"] [role="menuitem"]')].find(
        (el) => el.textContent?.includes('Extract this file')
      )
      const row = document.querySelector('[data-testid="browse-list"] [data-browse-path$="secret.txt"]')
      seen.took.push(!!item, !!row)
      item?.click()
      row?.click()
    }, PASS)
    ok((await win.evaluate(() => window.__pass.took.every(Boolean))) === true, 'the menu row and the file row were both there to press')
    ok(await until(async () => (await asked()) >= 1, 15000), 'the password is asked for')
    // Long enough for the slower of the two to have come back and asked.
    await sleep(1500)
  }
  const most = () => win.evaluate(() => window.__pass.most)
  try {
    await explorerAt(win, dir)
    await zipGo(win, join(dir, 'crypto.zip'), async () => (await win.locator('[data-archive-strip]').count()) === 1)
    await until(async () => (await zipRow(win, 'secret.txt').count()) === 1, 10000)

    await both()
    let top = await most()
    ok(top === 1, `the preview and the extract wanted it at once: one question (most up: ${top})`)
    await win.locator('[role="dialog"] button:has-text("Cancel")').last().click()
    ok(await until(async () => (await asked()) === 0, 5000), 'Cancel takes the question down')
    await sleep(1200)
    ok((await asked()) === 0, 'and neither of them asks again')
    ok(!existsSync(out), 'and the extract was dropped')
    top = await most()
    ok(top === 1, `and no second question came up behind it (most up: ${top})`)

    // Back out so the preview starts over, then the same again with answers.
    await zipGo(win, dir)
    await until(async () => (await win.locator('[data-member-gate]').count()) === 0, 5000)
    await zipGo(win, join(dir, 'crypto.zip'), async () => (await win.locator('[data-archive-strip]').count()) === 1)
    await until(async () => (await zipRow(win, 'secret.txt').count()) === 1, 10000)

    await both()
    await win.locator(PASS).first().fill('wrong-one')
    await win.keyboard.press('Enter')
    ok(await until(async () => /didn't open/.test((await win.textContent('body')) ?? ''), 10000), 'a wrong password asks again, saying so')
    await sleep(1500)
    top = await most()
    ok(top === 1 && (await asked()) === 1, `a wrong answer still leaves one question for both (most up: ${top})`)
    ok(!existsSync(out), 'nothing was written with the wrong one')
    await win.locator(PASS).first().fill('letmein')
    await win.keyboard.press('Enter')
    const landed = await until(() => existsSync(out) && readFileSync(out, 'utf8') === 'top secret', 15000)
    ok(landed === true, 'the one answer extracted the file')
    ok(await until(async () => (await win.locator('[data-member-gate]').count()) === 0, 10000), 'and opened the preview, with the same answer')
    await sleep(1200)
    top = await most()
    ok(top === 1 && (await asked()) === 0, `and it asked nothing more (most up: ${top}, up now: ${await asked()})`)

    // The Explorer going in asks through the same question: a 7z whose NAMES
    // are locked cannot even be listed without it.
    const src = join(dir, 'to-pack')
    mkdirSync(src, { recursive: true })
    writeFileSync(join(src, 'hidden.txt'), 'in a locked 7z')
    const names = join(dir, 'names.7z')
    execFileSync(join(ROOT, 'vendor', '7zip', '7z.exe'), ['a', '-t7z', '-pletmein', '-mhe=on', names, join(src, '*')], { windowsHide: true, stdio: 'ignore' })
    await zipGo(win, dir)
    await zipGo(win, names, async () => (await asked()) === 1)
    ok((await asked()) === 1, 'going into a 7z with locked names asks')
    await win.locator(PASS).fill('nope')
    await win.keyboard.press('Enter')
    ok(await until(async () => /didn't open/.test((await win.textContent('body')) ?? ''), 15000), 'a wrong one asks again, saying so')
    await win.locator(PASS).fill('letmein')
    await win.keyboard.press('Enter')
    ok(await until(async () => (await asked()) === 0 && (await zipRow(win, 'hidden.txt').count()) === 1, 15000), 'the right one goes in')
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * AN .asar IS A FILE IN THE EXPLORER (owner, 2026-11-11). Electron's fs reads
 * an .asar file as a folder; the user's own .asar files are files. Held: the
 * list shows app.asar with its real size, Properties' stat calls it a file of
 * that size, a folder's size counts its bytes, a copy of a folder holding one
 * lands an identical FILE, a move carries it, and both sources can then be
 * deleted (nothing holds the archive open).
 */
export async function asarFilesScenario(fixtures) {
  console.log('the user\'s .asar files are files: listed, sized, copied, moved and deleted')
  const base = join(fixtures, 'asar-files')
  rmSync(base, { recursive: true, force: true })
  const home = join(base, 'home')
  mkdirSync(home, { recursive: true })
  writeFileSync(join(home, 'a-file.txt'), 'x\n')
  const files = { 'package.json': '{"name":"x"}', 'main.js': 'm'.repeat(500) }
  const loose = join(home, 'app.asar')
  const size = writeAsar(loose, files)
  const proj = join(home, 'proj')
  writeAsar(join(proj, 'resources', 'app.asar'), files)
  writeFileSync(join(proj, 'readme.txt'), 'abc')
  const proj2 = join(home, 'proj2')
  writeAsar(join(proj2, 'resources', 'app.asar'), files)
  const copyTo = join(home, 'copyTo')
  const moveTo = join(home, 'moveTo')
  mkdirSync(copyTo)
  mkdirSync(moveTo)
  const want = readFileSync(loose)
  const sameFile = (p) => existsSync(p) && statSync(p).isFile() && readFileSync(p).equals(want)
  const bin = fakeBin(join(base, 'fake'))
  let app
  let win
  try {
    ;({ app, win } = await binApp(bin, home))
    ok(size < 1024, `the archive is under 1 KB, so its size reads in bytes (${size})`)
    await typePath(win, home)
    ok(await until(async () => (await shownDir(win))?.toLowerCase() === home.toLowerCase(), 8000, 50), `the Explorer shows the folder (${await shownDir(win)})`)
    const row = win.locator(`${BIN_LIST} .browse-row`).filter({ has: win.locator('.browse-name-text', { hasText: /^app\.asar$/ }) }).first()
    await row.waitFor({ timeout: 8000 })
    ok(
      await until(async () => (await row.innerText()).includes(`${size} B`), 8000, 100),
      `the list shows app.asar as a file of ${size} B (${(await row.innerText()).replace(/\s+/g, ' ')})`
    )
    const st = await win.evaluate((p) => window.prism.statFile(p), loose)
    ok(st && st.isFolder === false && st.size === size, `its stat is a file of ${size} bytes (${JSON.stringify(st)})`)
    const folder = await win.evaluate((p) => window.prism.folderSize(p, 'asar-e2e'), proj)
    ok(folder && folder.bytes === size + 3 && folder.files === 2, `proj counts the .asar's bytes as one file (${JSON.stringify(folder)})`)

    const copied = await win.evaluate(([to, p]) => window.prism.copyInto(to, [p]), [copyTo, proj])
    ok(copied && copied.pasted === 1 && copied.failed === 0, `the copy lands (${JSON.stringify(copied)})`)
    ok(sameFile(join(copyTo, 'proj', 'resources', 'app.asar')), 'the copied .asar is an identical file')

    const moved = await win.evaluate(([p, to]) => window.prism.moveEntries([p], to, 'keep-both'), [proj2, moveTo])
    ok(moved && !existsSync(proj2), `the move lands (${JSON.stringify(moved)})`)
    ok(sameFile(join(moveTo, 'proj2', 'resources', 'app.asar')), 'the moved .asar is an identical file')

    // INTO A ZIP (review, 2026-11-11): adm-zip reads the sources with its own
    // fs, the patched one in the zip worker. An added .asar file became an
    // EMPTY folder entry 'app.asar/' that still counted as added, so a move
    // into the zip binned the original; a folder holding one failed to add.
    const AdmZip = (await import('adm-zip')).default
    const zipPath = join(home, 'pack.zip')
    const seed = new AdmZip()
    seed.addFile('seed.txt', Buffer.from('seed'))
    seed.writeZip(zipPath)
    const added = await win.evaluate(([z, a, b]) => window.prism.archiveAdd(z, [a, b], '', false), [zipPath, loose, proj])
    const addedN = typeof added === 'object' ? added.added.length : added
    ok(addedN === 2 && added.failed.length === 0, `the .asar and the folder holding one go into the zip (${JSON.stringify(added)})`)
    const packed = new AdmZip(zipPath)
    const member = (name) => packed.getEntry(name)
    ok(member('app.asar') && !member('app.asar/') && member('app.asar').getData().equals(want), 'the zip holds app.asar as an identical file, not an empty folder')
    ok(member('proj/resources/app.asar')?.getData().equals(want), 'and the folder\'s app.asar as an identical file')

    const purged = await win.evaluate((p) => window.prism.purgeFile(p), proj)
    ok(purged === true && !existsSync(proj), `the source folder can then be deleted for good (${purged})`)
    const purgedLoose = await win.evaluate((p) => window.prism.purgeFile(p), loose)
    ok(purgedLoose === true && !existsSync(loose), `and the loose .asar too, never held open (${purgedLoose})`)
  } finally {
    await app?.close().catch(() => {})
    rmSync(base, { recursive: true, force: true })
  }
}
