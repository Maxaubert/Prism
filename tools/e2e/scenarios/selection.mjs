/** The e2e's scenarios for marking rows: click, sweep box, keeping the selection in view. Run through run.mjs, which holds the order. */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import {
  cssColour,
  DRIVE_STYLE_NAMES,
  fakeBin,
  FOLDER_LIST,
  handoff,
  inZip,
  launch,
  launchWith,
  listRow,
  NO_INDEX,
  ok,
  pickStyleSegment,
  ROOT,
  sameDir,
  setPref,
  settingsPage,
  SHOTS,
  shownDir,
  sleep,
  styleKeeper,
  switchStyle,
  toList,
  typePath,
  until,
  viewing
} from '../harness.mjs'


// The edges a marked row draws: a joined side is a transparent shadow now (selection.css, #524).
const drawnEdges = (shadow) => (shadow.match(/rgba?\([^)]*\)[^,]*inset/g) ?? []).filter((s) => !/^rgba\(0, 0, 0, 0\)/.test(s)).length

/**
 * THE SWEEP RECTANGLE AND ONE ROW SIZE (#257; owner, 2026-10-03: "let me
 * highlight files by holding down left click ... that transparent quadrant",
 * and "the rows are too big in explorer ... matching the ide sizing").
 * Real pointer presses, in the tree and in the Explorer's list: a sweep from
 * blank space marks what it covers live and leaves no rectangle behind; Ctrl
 * adds; Escape puts back what was marked; a press on a name is still the
 * file's drag. And the Explorer's row is MEASURED against the tree's.
 */
export async function marqueeScenario(fixtures) {
  console.log('sweep rectangle and row size')
  const dir = join(fixtures, 'marquee')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const names = ['a1.txt', 'a2.txt', 'a3.txt', 'a4.txt', 'a5.txt', 'a6.txt', 'a7.txt', 'a8.txt']
  for (const n of names) writeFileSync(join(dir, n), `sweep ${n}\n`)
  const { app, win } = await launch(join(dir, 'a1.txt'))
  /** Press, travel in steps, optionally do something mid-way, release. */
  const sweep = async (from, to, { ctrl = false, mid } = {}) => {
    if (ctrl) await win.keyboard.down('Control')
    await win.mouse.move(from.x, from.y)
    await win.mouse.down()
    await win.mouse.move(to.x, to.y, { steps: 12 })
    await sleep(120)
    const during = mid ? await mid() : undefined
    await win.mouse.up()
    if (ctrl) await win.keyboard.up('Control')
    await sleep(200)
    return during
  }
  const band = (scope) => win.evaluate((s) => document.querySelectorAll(`${s} [data-sweep-band]`).length, scope)
  try {
    /* ---------- the Explorer (the tree it was once measured against went with the projects, 2026-10-26) ---------- */
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 10000 })
    await win.locator('[data-testid="browse-list"] [data-browse-path$="marquee"]').dblclick()
    ok(
      await until(async () => (await win.locator('[data-testid="browse-list"] [data-browse-path$=".txt"]').count()) === 8, 10000),
      'the Explorer walked into the folder of eight'
    )
    await sleep(400)
    const list = win.locator('[data-testid="browse-list"]')
    const rowAt = (i) => list.locator(`[data-browse-index="${i}"]`)
    await win.screenshot({ path: join(SHOTS, 'explorer-rows.png') })

    const exMarked = () =>
      win.evaluate(() =>
        [...document.querySelectorAll('[data-testid="browse-list"] [data-browse-path][aria-selected="true"]')].map(
          (r) => /[^\\]*$/.exec(r.getAttribute('data-browse-path') ?? '')?.[0]
        )
      )
    const listBox = await list.boundingBox()
    const e0 = await rowAt(0).boundingBox()
    const e2 = await rowAt(2).boundingBox()
    const e7 = await rowAt(7).boundingBox()
    ok(e7.y + e7.height + 60 < listBox.y + listBox.height, 'there is blank space under the rows')
    const exMid = await sweep(
      { x: listBox.x + listBox.width * 0.6, y: e7.y + e7.height + 40 },
      { x: e0.x + 40, y: e2.y + 6 },
      {
        mid: async () => {
          await win.screenshot({ path: join(SHOTS, 'marquee-explorer.png') })
          return { band: await band('[data-testid="browse-list"]'), marked: await exMarked() }
        }
      }
    )
    ok(exMid.band === 1, `the Explorer draws the rectangle while sweeping (${exMid.band})`)
    ok(exMid.marked.length === 6, `and marks rows live (${exMid.marked})`)
    ok((await band('[data-testid="browse-list"]')) === 0, 'the rectangle is gone after the release')
    let ex = await exMarked()
    ok(ex.sort().join() === 'a3.txt,a4.txt,a5.txt,a6.txt,a7.txt,a8.txt', `a sweep from the space under the rows marks what it covered (${ex})`)
    ok(/6 selected/.test((await win.locator('.browse-status').textContent()) ?? ''), 'and the status line counts them')
    ok(
      !(await win.evaluate(() => !!document.querySelector('[data-browse-preview]')?.getClientRects().length)),
      'and opened no preview pane (#263)'
    )
    // THE ROWS END WHERE THE COLUMNS DO (#320): blank space beside them, a
    // gutter at the least, and the header's cells still over the row's.
    const geo = await win.evaluate(() => {
      const list = document.querySelector('[data-testid="browse-list"]')?.getBoundingClientRect()
      const row = document.querySelector('[data-testid="browse-list"] [data-browse-index="0"]')
      const r = row?.getBoundingClientRect()
      const cell = row?.querySelector('.browse-column-modified')?.getBoundingClientRect()
      const head = document.querySelector('.browse-columns .browse-column-modified')?.getBoundingClientRect()
      const name = row?.querySelector('.browse-column-name')?.getBoundingClientRect()
      const headName = document.querySelector('.browse-columns .browse-column-name')?.getBoundingClientRect()
      return list && r && cell && head && name && headName
        ? { listRight: list.right, rowRight: r.right, cellL: cell.left, headL: head.left, nameL: name.left, headNameL: headName.left }
        : null
    })
    ok(!!geo && geo.listRight - geo.rowRight >= 30, `a row stops short of the list's edge, leaving blank space beside it (${geo && Math.round(geo.listRight - geo.rowRight)}px)`)
    // A header cell reaches out by half the gap (its whole box is the cell), so
    // its LABEL starts where the row's cell does: the label's left, by padding.
    const headLabel = await win.evaluate(() => {
      const b = document.querySelector('.browse-columns .browse-column-modified')
      const pad = b ? parseFloat(getComputedStyle(b).paddingLeft) : 0
      return b ? b.getBoundingClientRect().left + pad : null
    })
    ok(!!geo && Math.abs(headLabel - geo.cellL) <= 1, `the Date modified header still sits over its column (${headLabel} and ${geo?.cellL})`)
    // From the blank space BESIDE the rows: a sweep, which marks what it covers.
    {
      const g1 = await rowAt(1).boundingBox()
      const g3 = await rowAt(3).boundingBox()
      const beside = g1.x + g1.width + 14
      const mid = await sweep({ x: beside, y: g1.y + g1.height / 2 }, { x: beside - 60, y: g3.y + g3.height / 2 }, {
        mid: async () => {
          await win.screenshot({ path: join(SHOTS, 'marquee-beside.png') })
          return { band: await band('[data-testid="browse-list"]') }
        }
      })
      ok(mid.band === 1, `a press beside the rows draws the rectangle (${mid.band})`)
      ex = await exMarked()
      ok(ex.sort().join() === 'a2.txt,a3.txt,a4.txt', `and marks the rows it covered (${ex})`)
    }
    // THE WHOLE ROW DRAGS (#320): a press on the Size or the Date cell picks
    // the file up, the label follows, no rectangle, and the arrow stays.
    for (const cellName of ['size', 'modified']) {
      const cell = await rowAt(5).locator(`.browse-column-${cellName}`).boundingBox()
      const at = { x: cell.x + cell.width / 2, y: cell.y + cell.height / 2 }
      await win.mouse.move(at.x, at.y)
      await win.mouse.down()
      await win.mouse.move(at.x - 30, at.y + 70, { steps: 10 })
      await sleep(200)
      const mid = await win.evaluate(
        ({ x, y }) => ({
          badge: document.querySelector('[data-file-drag-badge]')?.textContent ?? null,
          under: getComputedStyle(document.elementFromPoint(x, y) ?? document.body).cursor,
          html: getComputedStyle(document.documentElement).cursor,
          body: getComputedStyle(document.body).cursor
        }),
        { x: at.x - 30, y: at.y + 70 }
      )
      const midBand = await band('[data-testid="browse-list"]')
      if (cellName === 'size') await win.screenshot({ path: join(SHOTS, 'row-drag-size.png') })
      await win.keyboard.press('Escape')
      await win.mouse.up()
      await sleep(300)
      ok(midBand === 0, `a press on a row's ${cellName} cell never draws the rectangle`)
      ok(/a6\.txt/.test(mid.badge ?? ''), `it picks the file up, its label following (${mid.badge})`)
      ok(
        mid.under === 'default' && mid.html === 'default' && mid.body === 'default',
        `and the cursor stays the arrow (${mid.under}, ${mid.html}, ${mid.body})`
      )
    }
    ok(!(await win.evaluate(() => document.querySelector('[data-file-drag-badge]'))), 'Escape put the file down')
    let f0 = await rowAt(0).boundingBox()
    let exBlank = f0.x + f0.width + 14
    // A plain click on a row's Date cell, without moving, is still a click.
    const dateCell = await rowAt(0).locator('.browse-column-modified').boundingBox()
    await win.mouse.click(dateCell.x + dateCell.width / 2, dateCell.y + dateCell.height / 2)
    await sleep(250)
    ex = await exMarked()
    ok(ex.join() === 'a1.txt', `a plain click on a row's Date cell selects that row alone (${ex})`)
    // That click previewed the file, and the pane beside the list made it
    // narrower: every point after this is measured again.
    await sleep(400)
    const box2 = await list.boundingBox()
    f0 = await rowAt(0).boundingBox()
    const f3 = await rowAt(3).boundingBox()
    const f4 = await rowAt(4).boundingBox()
    const f7 = await rowAt(7).boundingBox()
    exBlank = f0.x + f0.width + 14
    // Ctrl adds: a4..a5 swept from the space beside the rows, into them (a
    // box that stays beside them marks nothing, #326).
    await sweep({ x: exBlank, y: f3.y + f3.height / 2 }, { x: exBlank - 30, y: f4.y + f4.height / 2 }, { ctrl: true })
    ex = await exMarked()
    ok(ex.sort().join() === 'a1.txt,a4.txt,a5.txt', `Ctrl+sweep adds to what was marked (${ex})`)
    // Escape restores.
    const exEsc = await sweep({ x: box2.x + box2.width * 0.6, y: f7.y + f7.height + 40 }, { x: exBlank, y: f0.y + 4 }, {
      mid: async () => {
        const during = (await exMarked()).length
        await win.keyboard.press('Escape')
        await sleep(150)
        return { during, band: await band('[data-testid="browse-list"]') }
      }
    })
    ok(exEsc.during === 8, `the sweep had marked every row (${exEsc.during})`)
    ok(exEsc.band === 0, 'Escape takes the rectangle away at once')
    ex = await exMarked()
    ok(ex.sort().join() === 'a1.txt,a4.txt,a5.txt', `and puts back what was marked (${ex})`)
    // A right press on one of several marked rows: the menu acts on all of
    // them and offers nothing that is one row's (review of #257).
    await rowAt(3).click({ button: 'right', position: { x: 30, y: f3.height / 2 } })
    const multiMenu = await win
      .locator('[role="menu"]')
      .last()
      .textContent({ timeout: 3000 })
      .catch(() => '')
    ok(/Delete 3 items/.test(multiMenu) && /Copy 3 items/.test(multiMenu), `the menu names all three marked rows (${multiMenu})`)
    ok(!/Rename|Open|Properties/.test(multiMenu), 'and offers nothing that acts on one row')
    await win.keyboard.press('Escape')
    await sleep(200)
    ex = await exMarked()
    ok(ex.sort().join() === 'a1.txt,a4.txt,a5.txt', `the marks are still the three (${ex})`)
    // A press in the gap between a file's icon and its name drags the file.
    const exGap = await win.evaluate(() => {
      const row = document.querySelector('[data-testid="browse-list"] [data-browse-index="2"]')
      const icon = row?.querySelector('.browse-name > svg')?.getBoundingClientRect()
      const name = row?.querySelector('.browse-name-text')?.getBoundingClientRect()
      return icon && name ? { x: (icon.right + name.left) / 2, y: name.top + name.height / 2 } : null
    })
    await win.evaluate(() => {
      globalThis.__sweepDrag = 0
      window.addEventListener('dragstart', () => (globalThis.__sweepDrag += 1), { once: true, capture: true })
    })
    await win.mouse.move(exGap.x, exGap.y)
    await win.mouse.down()
    await win.mouse.move(exGap.x, exGap.y + 80, { steps: 10 })
    await sleep(150)
    const exGapBand = await band('[data-testid="browse-list"]')
    await win.mouse.up()
    await sleep(300)
    await win.keyboard.press('Escape')
    ok(exGapBand === 0, 'a press between the icon and the name never draws the rectangle')
    ok((await win.evaluate(() => globalThis.__sweepDrag)) === 1, 'it drags the file as the name does')
    // A press on a file's name drags the file.
    await win.evaluate(() => {
      globalThis.__sweepDrag = 0
      window.addEventListener('dragstart', () => (globalThis.__sweepDrag += 1), { once: true, capture: true })
    })
    const exName = await rowAt(1).locator('.browse-name-text').boundingBox()
    await win.mouse.move(exName.x + 6, exName.y + exName.height / 2)
    await win.mouse.down()
    await win.mouse.move(exName.x + 6, exName.y + 80, { steps: 10 })
    await sleep(150)
    const exNameBand = await band('[data-testid="browse-list"]')
    await win.mouse.up()
    await sleep(300)
    await win.keyboard.press('Escape')
    ok(exNameBand === 0, 'a press on a name never draws the rectangle')
    ok((await win.evaluate(() => globalThis.__sweepDrag)) === 1, 'it starts the file drag instead')
    // No button held, no rectangle: the failure that took the old sweep away.
    await win.mouse.move(box2.x + 50, f7.y + f7.height + 40)
    await win.mouse.move(box2.x + 80, f0.y + 4, { steps: 8 })
    ok((await band('[data-testid="browse-list"]')) === 0, 'moving with no button held draws nothing')
  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * MARKING IS NOT PICKING (#263; owner, 2026-10-03, with a sweep over three
 * films while the preview played one: "when you multiselect like this it picks
 * a file so here this drag starts one of the videos, and if the preview is not
 * open it will open. it shouldnt, im just selecting, same is the case if i
 * ctrl select it shouldnt start or preview anything"). A sweep and a Ctrl or
 * Shift click mark rows and leave the preview alone: a shut pane stays shut,
 * an open one keeps its film, and nothing starts. A plain click still previews
 * and plays, as before.
 */
export async function marqueeQuietScenario(fixtures) {
  console.log('marking rows previews and plays nothing')
  const dir = join(fixtures, 'marqueequiet')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const names = ['v1.mp4', 'v2.mp4', 'v3.mp4', 'v4.mp4']
  for (const n of names) copyFileSync(join(fixtures, 'ep1.mp4'), join(dir, n))
  const { app, win } = await launch(join(fixtures, 'README.md'))
  const sweep = async (from, to) => {
    await win.mouse.move(from.x, from.y)
    await win.mouse.down()
    await win.mouse.move(to.x, to.y, { steps: 12 })
    await sleep(120)
    await win.mouse.up()
    await sleep(400)
  }
  const paneShown = () => win.evaluate(() => !!document.querySelector('[data-browse-preview]')?.getClientRects().length)
  /** The film in the pane, and every film in the window that is playing. */
  const films = () =>
    win.evaluate(() => {
      const name = (v) => /[^\\/]*$/.exec(decodeURIComponent(v.currentSrc || v.src || ''))?.[0] ?? ''
      const pane = document.querySelector('[data-browse-preview] video')
      return {
        pane: pane ? name(pane) : null,
        playing: [...document.querySelectorAll('video,audio')].filter((v) => !v.paused).map(name)
      }
    })
  const exMarked = () =>
    win.evaluate(() =>
      [...document.querySelectorAll('[data-testid="browse-list"] [data-browse-path][aria-selected="true"]')].map(
        (r) => /[^\\]*$/.exec(r.getAttribute('data-browse-path') ?? '')?.[0]
      )
    )
  const status = async () => (await win.locator('.browse-status').textContent()) ?? ''
  try {
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 10000 })
    await win.locator('[data-testid="browse-list"] [data-browse-path$="marqueequiet"]').dblclick()
    const list = win.locator('[data-testid="browse-list"]')
    const rowAt = (i) => list.locator(`[data-browse-index="${i}"]`)
    ok(
      await until(async () => (await list.locator('[data-browse-path$=".mp4"]').count()) === 4, 10000),
      'the Explorer walked into the folder of four films'
    )
    await sleep(400)
    ok(!(await paneShown()), 'nothing is previewed yet, so the pane is shut')

    /* ---------- the pane shut ---------- */
    let box = await list.boundingBox()
    let r0 = await rowAt(0).boundingBox()
    let r3 = await rowAt(3).boundingBox()
    let blank = r0.x + r0.width + 14
    await sweep({ x: box.x + box.width * 0.6, y: r3.y + r3.height + 40 }, { x: blank, y: r0.y + r0.height / 2 + 4 })
    let ex = await exMarked()
    ok(ex.sort().join() === 'v1.mp4,v2.mp4,v3.mp4,v4.mp4', `a sweep marks the four films (${ex})`)
    ok(/4 selected/.test(await status()), `and the status line counts them (${await status()})`)
    await sleep(600)
    ok(!(await paneShown()), 'a sweep leaves the shut pane shut')
    ok((await films()).playing.length === 0, `and plays nothing (${(await films()).playing})`)
    // A sweep that catches one row is still marking.
    const r1 = await rowAt(1).boundingBox()
    // Into the row: a box that stays beside it marks nothing (#326).
    await sweep({ x: blank, y: r1.y + r1.height / 2 }, { x: blank - 30, y: r1.y + r1.height / 2 + 3 })
    ok((await exMarked()).join() === 'v2.mp4', `the sweep marked the one row (${await exMarked()})`)
    await sleep(600)
    ok(!(await paneShown()), 'a sweep over one row leaves the pane shut too')
    await rowAt(1).click({ modifiers: ['Control'], position: { x: 30, y: r1.height / 2 } })
    await rowAt(3).click({ modifiers: ['Control'], position: { x: 30, y: r1.height / 2 } })
    await sleep(600)
    ok(!(await paneShown()), 'a Ctrl click leaves the pane shut')
    await rowAt(0).click({ modifiers: ['Shift'], position: { x: 30, y: r1.height / 2 } })
    await sleep(600)
    ex = await exMarked()
    ok(ex.length >= 2, `a Shift click marks a run (${ex})`)
    ok(!(await paneShown()), 'a Shift click leaves the pane shut')
    ok((await films()).playing.length === 0, `and nothing plays (${(await films()).playing})`)

    /* ---------- the pane open on a film ---------- */
    await rowAt(0).click({ position: { x: 30, y: r1.height / 2 } })
    ok(
      await until(async () => {
        const f = await films()
        return (await paneShown()) && f.pane === 'v1.mp4' && f.playing.includes('v1.mp4')
      }, 10000),
      'a plain click still previews the film and plays it'
    )
    // The fixture is 1.5 s long: loop it, so a film still playing after the
    // marks below was not paused by them (a pause stops a looping film too).
    await win.evaluate(() => document.querySelectorAll('[data-browse-preview] video').forEach((v) => { v.loop = true; void v.play() }))
    await sleep(500)
    // The pane took room from the list: measure again.
    box = await list.boundingBox()
    r0 = await rowAt(0).boundingBox()
    r3 = await rowAt(3).boundingBox()
    blank = r0.x + r0.width + 14
    await sweep({ x: box.x + box.width * 0.6, y: r3.y + r3.height + 40 }, { x: blank, y: (await rowAt(1).boundingBox()).y + 4 })
    await sleep(600)
    let f = await films()
    ex = await exMarked()
    // The film just clicked joins the swept ones (owner, 2026-10-12: "they
    // should all be connected"; `sweepBase`).
    ok(ex.sort().join() === 'v1.mp4,v2.mp4,v3.mp4,v4.mp4', `a sweep marks three films, and the clicked one joins (${ex})`)
    ok(/4 selected/.test(await status()), 'and the status line counts them')
    ok(f.pane === 'v1.mp4', `the pane still shows what it showed (${f.pane})`)
    ok(f.playing.join() === 'v1.mp4', `its film plays on and nothing else starts (${f.playing})`)
    await rowAt(1).click({ modifiers: ['Control'], position: { x: 30, y: r1.height / 2 } })
    await sleep(600)
    f = await films()
    ok(f.pane === 'v1.mp4' && f.playing.join() === 'v1.mp4', `a Ctrl click changes neither (${f.pane}, ${f.playing})`)
    await rowAt(2).click({ modifiers: ['Shift'], position: { x: 30, y: r1.height / 2 } })
    await sleep(600)
    f = await films()
    ok(f.pane === 'v1.mp4' && f.playing.join() === 'v1.mp4', `a Shift click changes neither (${f.pane}, ${f.playing})`)
    ok((await exMarked()).length >= 2, 'and the marks are lit')
    // The arrows are a plain pick: they preview, as before.
    await win.keyboard.press('ArrowDown')
    ok(
      await until(async () => (await films()).pane === 'v4.mp4', 10000),
      `the arrow keys still preview (${(await films()).pane})`
    )
    await rowAt(1).click({ position: { x: 30, y: r1.height / 2 } })
    ok(
      await until(async () => {
        const g = await films()
        return g.pane === 'v2.mp4' && g.playing.includes('v2.mp4')
      }, 10000),
      'and a plain click previews and plays the film clicked'
    )
    // A click on the list's EMPTY space clears the pick and leaves the film
    // alone (owner, 2026-10-03: "i can pause a video by clicking empty space in
    // the file list, i should have to click the video or the pause icon").
    const space = await list.boundingBox()
    await win.mouse.click(space.x + space.width / 2, space.y + space.height - 12)
    await sleep(600)
    f = await films()
    ok(f.pane === 'v2.mp4' && f.playing.includes('v2.mp4'), `a click on empty space keeps the film playing (${f.pane}, ${f.playing})`)
    ok((await exMarked()).length === 0, 'and clears the pick')
    await win.evaluate(() => document.querySelectorAll('video,audio').forEach((v) => v.pause()))
  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * THE BOX MARKS ONLY WHAT IT TOUCHES (#326; owner, 2026-10-07, with a
 * screenshot of a rectangle drawn in the empty space right of Date modified
 * and seven rows marked at its height: "only the ones that are inside it,
 * even if that's a px should get marked but this is not inside at all").
 * A row is hit only when the rectangle overlaps what is DRAWN as the row (the
 * list's left to the end of its last column), across and down. A box wholly
 * beside the rows marks nothing, from beside a row or from under the last
 * one; a box that reaches a pixel or two into them marks every row it spans.
 */
export async function marqueeEdgeScenario(fixtures) {
  console.log('the sweep box marks only the rows it touches')
  const dir = join(fixtures, 'marqueeedge')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const names = ['b1.txt', 'b2.txt', 'b3.txt', 'b4.txt', 'b5.txt', 'b6.txt', 'b7.txt', 'b8.txt']
  for (const n of names) writeFileSync(join(dir, n), `edge ${n}\n`)
  const { app, win } = await launch(join(fixtures, 'README.md'))
  const sweep = async (from, to, mid) => {
    await win.mouse.move(from.x, from.y)
    await win.mouse.down()
    await win.mouse.move(to.x, to.y, { steps: 12 })
    await sleep(150)
    const during = mid ? await mid() : undefined
    await win.mouse.up()
    await sleep(250)
    return during
  }
  const listSel = '[data-testid="browse-list"]'
  const band = () => win.evaluate((s) => document.querySelectorAll(`${s} [data-sweep-band]`).length, listSel)
  const exMarked = () =>
    win.evaluate(
      (s) =>
        [...document.querySelectorAll(`${s} [data-browse-path][aria-selected="true"]`)].map(
          (r) => /[^\\]*$/.exec(r.getAttribute('data-browse-path') ?? '')?.[0]
        ),
      listSel
    )
  try {
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector(`${listSel} .browse-row`, { timeout: 10000 })
    await win.locator(`${listSel} [data-browse-path$="marqueeedge"]`).dblclick()
    const list = win.locator(listSel)
    const rowAt = (i) => list.locator(`[data-browse-index="${i}"]`)
    ok(
      await until(async () => (await list.locator('[data-browse-path$=".txt"]').count()) === 8, 10000),
      'the Explorer walked into the folder of eight'
    )
    await sleep(400)
    const box = await list.boundingBox()
    const r1 = await rowAt(1).boundingBox()
    const r2 = await rowAt(2).boundingBox()
    const r4 = await rowAt(4).boundingBox()
    const r7 = await rowAt(7).boundingBox()
    const right = r1.x + r1.width
    ok(box.x + box.width - right >= 40, `there is blank space beside the rows (${Math.round(box.x + box.width - right)}px)`)
    const mid = async () => ({ band: await band(), marked: await exMarked() })

    // Beside the rows, never reaching them: nothing is marked, live or after.
    let seen = await sweep({ x: right + 10, y: r1.y + r1.height / 2 }, { x: right + 30, y: r4.y + r4.height / 2 }, mid)
    await win.screenshot({ path: join(SHOTS, 'marquee-edge-beside.png') })
    ok(seen.band === 1, `a press beside the rows draws the rectangle (${seen.band})`)
    ok(seen.marked.length === 0, `a box wholly beside the rows marks nothing while it is drawn (${seen.marked})`)
    ok((await exMarked()).length === 0, `nor after the release (${await exMarked()})`)

    // The owner's shape: from under the last row, up the empty right side.
    seen = await sweep({ x: right + 34, y: r7.y + r7.height + 40 }, { x: right + 12, y: r2.y + r2.height / 2 }, mid)
    ok(seen.band === 1, `a press under the rows draws the rectangle (${seen.band})`)
    ok(seen.marked.length === 0, `a box up the empty right side marks nothing (${seen.marked})`)
    ok((await exMarked()).length === 0, `nor after the release (${await exMarked()})`)

    // One pixel short of the rows is still not touching them.
    seen = await sweep({ x: right + 20, y: r2.y + r2.height / 2 }, { x: right + 1, y: r4.y + r4.height / 2 }, mid)
    ok(seen.marked.length === 0, `a box ending a pixel past the rows marks nothing (${seen.marked})`)

    // Reaching a pixel or two into the rows marks every row it spans.
    seen = await sweep({ x: right + 20, y: r2.y + r2.height / 2 }, { x: right - 2, y: r4.y + r4.height / 2 }, mid)
    await win.screenshot({ path: join(SHOTS, 'marquee-edge-touch.png') })
    ok(seen.marked.sort().join() === 'b3.txt,b4.txt,b5.txt', `a box two pixels into the rows marks them live (${seen.marked})`)
    const ex = await exMarked()
    ok(ex.sort().join() === 'b3.txt,b4.txt,b5.txt', `and they stay marked after the release (${ex})`)
  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * THE SWEEP BOX KEEPS UP WITH THE POINTER (#332; owner, 2026-10-08: "fast
 * movements make it fall behind the cursor, while it should stay at the cursor
 * position perfectly the whole time, file explorer's highlight does it
 * perfectly"). A fast sweep driven by CDP mouse moves (one per frame, then
 * four per frame) in a folder of 300 rows, in the Explorer's list and in the
 * project tree, then a hold at the bottom edge while the list auto-scrolls.
 * A probe in the page reads the box in the frame that is about to be PAINTED
 * (a ResizeObserver, which runs after every animation frame callback and the
 * layout, just before paint) and compares its moving corner with the pointer's
 * latest position. It also times the pointermove handlers (window capture to
 * window bubble) and counts the row layer's commits. Last, a burst of moves
 * released in the same breath must leave the marks a slow sweep to the same
 * place leaves.
 */
export async function sweepLagScenario(fixtures) {
  console.log('the sweep box keeps up with the pointer (#332)')
  const dir = join(fixtures, 'sweeplag')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  for (let i = 0; i < 300; i++) writeFileSync(join(dir, `f${String(i).padStart(3, '0')}.txt`), `lag ${i}\n`)
  const { app, win } = await launch(join(dir, 'f000.txt'))
  const cdp = await win.context().newCDPSession(win)
  const mouse = (type, x, y) =>
    cdp.send('Input.dispatchMouseEvent', {
      type,
      x: Math.round(x),
      y: Math.round(y),
      button: 'left',
      buttons: type === 'mouseReleased' ? 0 : 1,
      ...(type === 'mouseMoved' ? {} : { clickCount: 1 })
    })
  const frame = () => win.evaluate(() => new Promise((r) => requestAnimationFrame(() => r())))
  // The probe: installed before the press, read and removed after the release.
  const probe = (scope) =>
    win.evaluate((scope) => {
      const s = { pts: [], frames: [], handler: [], commits: 0, start: null, phase: 'move', t0: null }
      globalThis.__lag = s
      const down = (e) => (s.start = { x: e.clientX, y: e.clientY })
      const mv = (e) => {
        s.t0 = performance.now()
        s.pts.push({ x: e.clientX, y: e.clientY })
      }
      const mvEnd = () => {
        if (s.t0 !== null) s.handler.push(performance.now() - s.t0)
        s.t0 = null
      }
      window.addEventListener('pointerdown', down, true)
      window.addEventListener('pointermove', mv, true)
      window.addEventListener('pointermove', mvEnd, false)
      const root = document.querySelector(scope)
      const isBand = (n) => !!(n && n.nodeType === 1 ? n.closest('[data-sweep-band]') : n?.parentElement?.closest('[data-sweep-band]'))
      const mo = new MutationObserver((recs) => {
        if (recs.some((r) => !isBand(r.target) && ![...r.addedNodes, ...r.removedNodes].some(isBand))) s.commits += 1
      })
      mo.observe(root, { subtree: true, attributes: true, childList: true, characterData: true })
      const dot = document.createElement('div')
      dot.style.cssText = 'position:fixed;left:-20px;top:0;width:1px;height:1px;pointer-events:none'
      document.body.appendChild(dot)
      let flip = false
      let on = true
      const loop = () => {
        if (!on) return
        flip = !flip
        dot.style.width = flip ? '2px' : '1px'
        requestAnimationFrame(loop)
      }
      const scroller = (() => {
        for (let n = root; n; n = n.parentElement)
          if (/(auto|scroll)/.test(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight) return n
        return root
      })()
      const sample = () => {
        const band = document.querySelector(`${scope} [data-sweep-band]`)
        const p = s.pts[s.pts.length - 1]
        if (!p || !s.start) return
        // Past the threshold (4 px) the sweep has begun, so a painted frame
        // with no box showing is a late frame, not one to skip (review of #332).
        const begun = s.pts.some((q) => Math.abs(q.x - s.start.x) >= 4 || Math.abs(q.y - s.start.y) >= 4)
        if (!band || getComputedStyle(band).display === 'none') {
          if (begun) s.frames.push({ phase: s.phase, off: 9999, behind: 0, top: scroller.scrollTop, at: `no box at ${p.x},${p.y}` })
          return
        }
        const r = band.getBoundingClientRect()
        // The moving corner. Level with the press, the box is only its two
        // 1px edges thick, and either edge is the pointer's.
        const edge = (pv, sv, lo, hi) =>
          Math.abs(pv - sv) < 2 ? (Math.abs(lo - pv) < Math.abs(hi - pv) ? lo : hi) : pv >= sv ? hi : lo
        const cx = edge(p.x, s.start.x, r.left, r.right)
        const cy = edge(p.y, s.start.y, r.top, r.bottom)
        let behind = 0
        let bestD = Infinity
        for (let k = 0; k < Math.min(40, s.pts.length); k++) {
          const q = s.pts[s.pts.length - 1 - k]
          const d = Math.hypot(cx - q.x, cy - q.y)
          if (d < bestD - 0.01) {
            bestD = d
            behind = k
          }
        }
        s.frames.push({
          phase: s.phase,
          off: Math.hypot(cx - p.x, cy - p.y),
          behind,
          top: scroller.scrollTop,
          at: `${Math.round((cx - p.x) * 10) / 10},${Math.round((cy - p.y) * 10) / 10} at ${p.x},${p.y} from ${s.start.x},${s.start.y} band ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)} top ${scroller.scrollTop}`
        })
      }
      const ro = new ResizeObserver(sample)
      ro.observe(dot)
      requestAnimationFrame(loop)
      s.stop = () => {
        on = false
        ro.disconnect()
        mo.disconnect()
        dot.remove()
        window.removeEventListener('pointerdown', down, true)
        window.removeEventListener('pointermove', mv, true)
        window.removeEventListener('pointermove', mvEnd, false)
      }
    }, scope)
  const phase = (p) => win.evaluate((p) => (globalThis.__lag.phase = p), p)
  const readProbe = () =>
    win.evaluate(() => {
      const s = globalThis.__lag
      s.stop()
      const sum = (fs) => ({
        frames: fs.length,
        late: fs.filter((f) => f.off > 1).length,
        maxOff: Math.round(Math.max(0, ...fs.map((f) => f.off)) * 10) / 10,
        meanOff: Math.round((fs.reduce((a, f) => a + f.off, 0) / Math.max(1, fs.length)) * 10) / 10,
        maxBehind: Math.max(0, ...fs.map((f) => f.behind)),
        worst: fs.filter((f) => f.off > 1).slice(0, 3).map((f) => f.at),
        scrolled: fs.length ? Math.round(fs[fs.length - 1].top - fs[0].top) : 0
      })
      const h = s.handler
      return {
        move: sum(s.frames.filter((f) => f.phase === 'move')),
        burst: sum(s.frames.filter((f) => f.phase === 'burst')),
        scroll: sum(s.frames.filter((f) => f.phase === 'scroll')),
        handlerMean: Math.round((h.reduce((a, b) => a + b, 0) / Math.max(1, h.length)) * 100) / 100,
        handlerMax: Math.round(Math.max(0, ...h) * 100) / 100,
        moves: h.length,
        commits: s.commits
      }
    })
  /** A walk of 25-40 px steps bouncing inside a box. */
  const walk = (from, area, n) => {
    const pts = []
    let { x, y } = from
    let sx = -1
    let sy = 1
    for (let i = 0; i < n; i++) {
      const dx = 25 + ((i * 7) % 16)
      const dy = 25 + ((i * 11) % 16)
      if (x + sx * dx < area.x0 || x + sx * dx > area.x1) sx = -sx
      if (y + sy * dy < area.y0 || y + sy * dy > area.y1) sy = -sy
      x += sx * dx
      y += sy * dy
      pts.push({ x, y })
    }
    return pts
  }
  /** The fast sweep: 60 moves one per frame, 60 more four per frame, then a
   *  hold at the bottom edge while the list scrolls under it. */
  const fastSweep = async (scope, start, area, bottom) => {
    await probe(scope)
    await mouse('mousePressed', start.x, start.y)
    let at = start
    for (const p of walk(at, area, 60)) {
      await mouse('mouseMoved', p.x, p.y)
      await frame()
      at = p
    }
    await phase('burst')
    const burst = walk(at, area, 60)
    for (let i = 0; i < burst.length; i += 4) {
      await Promise.all(burst.slice(i, i + 4).map((p) => mouse('mouseMoved', p.x, p.y)))
      await frame()
    }
    at = burst[burst.length - 1]
    await phase('scroll')
    for (let i = 0; i < 40; i++) {
      // A small move every other frame; between them the list scrolls alone.
      if (i % 2 === 0) await mouse('mouseMoved', at.x + (i % 4 ? 3 : -3), bottom - 10)
      await frame()
    }
    await frame()
    const result = await readProbe()
    await mouse('mouseReleased', at.x, bottom - 10)
    await sleep(300)
    return result
  }
  const report = (where, r) => {
    for (const k of ['move', 'burst', 'scroll'])
      console.log(
        `  ${where} ${k}: ${r[k].frames} frames, ${r[k].late} more than 1 px off, max ${r[k].maxOff} px, mean ${r[k].meanOff} px, up to ${r[k].maxBehind} pointer events behind${k === 'scroll' ? `, scrolled ${r[k].scrolled} px` : ''}`
      )
    console.log(`  ${where}: ${r.moves} pointermoves, handler mean ${r.handlerMean} ms, max ${r.handlerMax} ms, ${r.commits} row-layer commits`)
    for (const k of ['move', 'burst', 'scroll'])
      ok(
        r[k].frames >= 10 && r[k].late === 0,
        `${where} ${k}: the box's corner is within 1 px of the pointer in every painted frame (${r[k].late} of ${r[k].frames} off, max ${r[k].maxOff} px${r[k].late ? `; ${r[k].worst.join(' | ')}` : ''})`
      )
    ok(r.scroll.scrolled > 100, `${where}: the list auto-scrolled under the held pointer (${r.scroll.scrolled} px)`)
  }
  /** The marks a burst released in one breath leaves, against a slow sweep
   *  to the same place. */
  const releaseCheck = async (where, start, path, marks, scrollerTop) => {
    await scrollerTop()
    await mouse('mousePressed', start.x, start.y)
    const end = path[path.length - 1]
    await mouse('mouseMoved', end.x, end.y)
    await sleep(300)
    await mouse('mouseReleased', end.x, end.y)
    await sleep(400)
    const slow = (await marks()).sort().join()
    await scrollerTop()
    await mouse('mousePressed', start.x, start.y)
    await Promise.all([...path.map((p) => mouse('mouseMoved', p.x, p.y)), mouse('mouseReleased', end.x, end.y)])
    await sleep(400)
    const fast = (await marks()).sort().join()
    ok(slow.split(',').length >= 3 && fast === slow, `${where}: a burst released at once leaves the slow sweep's marks (${fast} and ${slow})`)
  }
  try {
    /* ---------- the Explorer's list ---------- */
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    const listSel = '[data-testid="browse-list"]'
    await win.waitForSelector(`${listSel} .browse-row`, { timeout: 10000 })
    await win.locator(`${listSel} [data-browse-path$="sweeplag"]`).dblclick()
    const list = win.locator(listSel)
    ok(
      await until(async () => /300 items/.test((await win.locator('.browse-status').textContent()) ?? ''), 10000),
      `the Explorer walked into the folder of 300 (${await win.locator('.browse-status').textContent()})`
    )
    await sleep(500)
    const lb = await list.boundingBox()
    const row0 = await list.locator('[data-browse-index="0"]').boundingBox()
    const right = row0.x + row0.width
    ok(lb.x + lb.width - right >= 40, `there is blank space beside the rows (${Math.round(lb.x + lb.width - right)}px)`)
    const exStart = { x: right + 20, y: lb.y + 80 }
    const exArea = { x0: row0.x + 40, x1: right + 20, y0: lb.y + 60, y1: lb.y + lb.height - 60 }
    const ex = await fastSweep(listSel, exStart, exArea, lb.y + lb.height)
    report('Explorer', ex)
    const exMarks = async () => {
      const shown = await win.evaluate(
        (s) =>
          [...document.querySelectorAll(`${s} [data-browse-path][aria-selected="true"]`)].map(
            (r) => /[^\\]*$/.exec(r.getAttribute('data-browse-path') ?? '')?.[0]
          ),
        listSel
      )
      const status = /(\d+) selected/.exec((await win.locator('.browse-status').textContent()) ?? '')?.[1] ?? '0'
      return [...shown, `#${status}`]
    }
    const exTop = () => win.evaluate((s) => (document.querySelector(s).scrollTop = 0), listSel).then(() => sleep(200))
    await releaseCheck(
      'Explorer',
      exStart,
      [
        { x: row0.x + 60, y: lb.y + lb.height - 70 },
        { x: row0.x + 50, y: lb.y + 200 },
        { x: row0.x + 80, y: lb.y + 140 }
      ],
      exMarks,
      exTop
    )

  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * THE NATIVE SWEEP BOX'S CONTRACT (#338). Under --e2e main never loads the
 * addon: it RECORDS every message the page sends on
 * `globalThis.__e2eSweepOverlay`, and says `native: false`, so the DOM box is
 * what the run sees. This holds the page's half, in the tree and the
 * Explorer's list: one `begin` per mouse sweep, anchored at the press, with the
 * scroller's clip, the page's dpr and the band's own colours; nothing per
 * pointer move; an `update` per auto-scroll step ('auto', the anchor moved by
 * the scroll) and per wheel turn ('scroll'); one `end` for a release, Escape
 * and a lost focus; nothing at all for a pen; a fresh `state` on a reload; and
 * the DOM box drawn throughout. Then, with main's e2e hook saying `native`
 * (still no addon): the DOM box hides only for a sweep begun while native, and
 * shows again at once when native goes off mid-sweep. The drawing itself is on
 * the hands-on list.
 */
export async function sweepOverlayScenario(fixtures) {
  console.log('the native sweep box contract (#338)')
  const dir = join(fixtures, 'sweepoverlay')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  for (let i = 0; i < 300; i++) writeFileSync(join(dir, `g${String(i).padStart(3, '0')}.txt`), `overlay ${i}\n`)
  const { app, win } = await launch(join(dir, 'g000.txt'))
  const cdp = await win.context().newCDPSession(win)
  const mouse = (type, x, y, extra = {}) =>
    cdp.send('Input.dispatchMouseEvent', {
      type,
      x: Math.round(x),
      y: Math.round(y),
      button: 'left',
      buttons: type === 'mouseReleased' ? 0 : 1,
      ...(type === 'mouseMoved' ? {} : { clickCount: 1 }),
      ...extra
    })
  const frame = () => win.evaluate(() => new Promise((r) => requestAnimationFrame(() => r())))
  const frames = async (n) => {
    for (let i = 0; i < n; i++) await frame()
  }
  const rec = () => app.evaluate(() => (globalThis.__e2eSweepOverlay ?? []).slice())
  const clear = () => app.evaluate(() => (globalThis.__e2eSweepOverlay.length = 0))
  const kinds = (ms) => ms.filter((m) => m.kind !== 'state')
  /** Chromium's computed colours as straight-alpha bytes (the page's cssColour). */
  const bytes = (s) => {
    let m = /^rgba?\(([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\)$/.exec(s.trim())
    const a = (v) => (v === undefined ? 255 : Math.round(Math.min(1, Math.max(0, v.endsWith('%') ? parseFloat(v) / 100 : parseFloat(v))) * 255))
    if (m) return [+m[1], +m[2], +m[3], a(m[4])].map(Math.round)
    m = /^color\(srgb\s+([-\d.e]+)\s+([-\d.e]+)\s+([-\d.e]+)(?:\s*\/\s*([-\d.e]+%?))?\)$/.exec(s.trim())
    const c = (v) => Math.round(Math.min(1, Math.max(0, parseFloat(v))) * 255)
    return m ? [c(m[1]), c(m[2]), c(m[3]), a(m[4])] : null
  }
  /** The scroller's visible client rect, the band's colours and display, the dpr. */
  const pageState = (scope) =>
    win.evaluate((scope) => {
      const root = document.querySelector(scope)
      let sc = root
      for (let n = root; n; n = n.parentElement)
        if (/(auto|scroll)/.test(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight) {
          sc = n
          break
        }
      const r = sc.getBoundingClientRect()
      const band = document.querySelector(`${scope} [data-sweep-band]`)
      const cs = band ? getComputedStyle(band) : null
      return {
        clip: {
          left: r.left + sc.clientLeft,
          top: r.top + sc.clientTop,
          right: r.left + sc.clientLeft + sc.clientWidth,
          bottom: r.top + sc.clientTop + sc.clientHeight
        },
        scrollTop: sc.scrollTop,
        dpr: devicePixelRatio,
        band: cs ? { display: cs.display, fill: cs.backgroundColor, edge: cs.borderTopColor } : null
      }
    }, scope)
  const near = (a, b, d) => Math.abs(a - b) <= d

  /** One full pass over a list: begin, moves, auto-scroll, release; a wheel
   *  turn and Escape; a lost focus; a pen. */
  const contract = async (where, scope, start, middle, bottom) => {
    // ---- begin, plain moves, auto-scroll, release ----
    await clear()
    await mouse('mousePressed', start.x, start.y)
    await mouse('mouseMoved', start.x - 6, start.y + 6)
    await frame()
    let ms = kinds(await rec())
    const b = ms.find((m) => m.kind === 'begin')
    const st = await pageState(scope)
    ok(ms.length === 1 && !!b, `${where}: one begin as the sweep starts (${ms.map((m) => m.kind).join(',')})`)
    ok(!!b && near(b.anchor.x, start.x, 1) && near(b.anchor.y, start.y, 1), `${where}: the anchor is the press point (${b && JSON.stringify(b.anchor)} at ${start.x},${start.y})`)
    ok(
      !!b && ['left', 'top', 'right', 'bottom'].every((k) => near(b.clip[k], st.clip[k], 2)),
      `${where}: the clip is the scroller's visible rect (${b && JSON.stringify(b.clip)} against ${JSON.stringify(st.clip)})`
    )
    ok(!!b && b.dpr === st.dpr, `${where}: the dpr is the page's (${b?.dpr}, ${st.dpr})`)
    ok(
      !!b && !!st.band && JSON.stringify(b.fill) === JSON.stringify(bytes(st.band.fill)) && JSON.stringify(b.edge) === JSON.stringify(bytes(st.band.edge)),
      `${where}: the colours are the band's own (${b && JSON.stringify([b.fill, b.edge])}; ${st.band && JSON.stringify([st.band.fill, st.band.edge])})`
    )
    ok(st.band?.display === 'block', `${where}: the DOM box is drawn (native is off under e2e) (${st.band?.display})`)
    for (let i = 0; i < 12; i++) {
      await mouse('mouseMoved', middle.x + (i % 3) * 9, middle.y + (i % 4) * 7)
      await frame()
    }
    ms = kinds(await rec())
    ok(ms.length === 1, `${where}: nothing is sent per pointer move (${ms.length - 1} messages for 12 moves)`)
    const top0 = (await pageState(scope)).scrollTop
    for (let i = 0; i < 30; i++) {
      if (i % 3 === 0) await mouse('mouseMoved', middle.x + (i % 2 ? 2 : -2), bottom - 10)
      await frame()
    }
    // Back off the edge, so the list stands still while it is read.
    await mouse('mouseMoved', middle.x, middle.y)
    await frames(4)
    const mid = await pageState(scope)
    ms = kinds(await rec())
    const ups = ms.filter((m) => m.kind === 'update')
    const auto = ups.filter((m) => m.cause === 'auto')
    const scrolled = mid.scrollTop - top0
    const lastUp = ups[ups.length - 1]
    ok(scrolled > 60 && auto.length >= 5, `${where}: the auto-scroll sends an 'auto' update per step (${auto.length} for ${Math.round(scrolled)} px)`)
    // Every place our own scroll reaches is said as 'auto' first. MEASURED in
    // the Explorer: its list is a controlled scroll (`props.scrollTop`), and
    // the render a scroll event asks for writes the previous step back a beat
    // later, whose own scroll event then says that place again as 'scroll'.
    // That one repeats a place already sent; a NEW place as 'scroll' is wrong.
    const autoAt = new Set(auto.map((m) => m.anchor.y))
    const strays = ups.filter((m) => m.cause === 'scroll' && !autoAt.has(m.anchor.y))
    ok(
      ups.every((m) => m.cause !== 'scroll' || autoAt.has(m.anchor.y)),
      `${where}: our own scroll reaches each place as 'auto' (${strays.length} new places said as 'scroll'${strays.length ? `: ${JSON.stringify(ups.map((m) => [m.cause, Math.round(m.anchor.y * 10) / 10]))}` : ''})`
    )
    ok(
      !!lastUp && !!b && near(lastUp.anchor.y, b.anchor.y - mid.scrollTop + st.scrollTop, 1) && ups.every((m) => m.id === b.id),
      `${where}: the anchor moved by the scroll (${b?.anchor.y} to ${lastUp?.anchor.y}, scrolled ${Math.round(mid.scrollTop - st.scrollTop)})`
    )
    ok(mid.band?.display === 'block', `${where}: the DOM box is drawn while it scrolls`)
    await mouse('mouseReleased', middle.x, bottom - 10)
    await sleep(150)
    ms = kinds(await rec())
    const ends = ms.filter((m) => m.kind === 'end')
    ok(ends.length === 1 && ends[0].id === b?.id, `${where}: one end on the release (${ends.length})`)

    // ---- a wheel turn under the held button, then Escape ----
    await win.evaluate((s) => {
      const root = document.querySelector(s)
      for (let n = root; n; n = n.parentElement)
        if (/(auto|scroll)/.test(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight) n.scrollTop = 0
    }, scope)
    await sleep(200)
    await clear()
    await mouse('mousePressed', start.x, start.y)
    await mouse('mouseMoved', middle.x, middle.y)
    await frame()
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: Math.round(middle.x), y: Math.round(middle.y), deltaX: 0, deltaY: 120, buttons: 1 })
    await sleep(400)
    ms = kinds(await rec())
    const wheel = ms.filter((m) => m.kind === 'update')
    ok(wheel.length >= 1 && wheel.every((m) => m.cause === 'scroll'), `${where}: a wheel turn under the button sends 'scroll' (${wheel.map((m) => m.cause).join(',')})`)
    await win.keyboard.press('Escape')
    await sleep(100)
    ms = kinds(await rec())
    ok(ms.filter((m) => m.kind === 'end').length === 1, `${where}: one end on Escape (${ms.map((m) => m.kind).join(',')})`)
    await mouse('mouseReleased', middle.x, middle.y)
    await sleep(100)
    ok(kinds(await rec()).filter((m) => m.kind === 'end').length === 1, `${where}: and none more on the release after it`)

    // ---- a lost focus ----
    await clear()
    await mouse('mousePressed', start.x, start.y)
    await mouse('mouseMoved', middle.x, middle.y)
    await frame()
    await win.evaluate(() => window.dispatchEvent(new Event('blur')))
    await sleep(100)
    ms = kinds(await rec())
    ok(ms.map((m) => m.kind).join(',') === 'begin,end', `${where}: one end on a lost focus (${ms.map((m) => m.kind).join(',')})`)
    await mouse('mouseReleased', middle.x, middle.y)
    await sleep(100)

    // ---- a pen: the DOM box, nothing sent ----
    await clear()
    await mouse('mousePressed', start.x, start.y, { pointerType: 'pen' })
    await mouse('mouseMoved', start.x - 6, start.y + 6, { pointerType: 'pen' })
    await mouse('mouseMoved', middle.x, middle.y, { pointerType: 'pen' })
    await frame()
    const pen = await pageState(scope)
    await mouse('mouseReleased', middle.x, middle.y, { pointerType: 'pen' })
    await sleep(100)
    ok(pen.band?.display === 'block', `${where}: a pen sweeps with the DOM box (${pen.band?.display})`)
    ok(kinds(await rec()).length === 0, `${where}: a pen sweep sends nothing (${kinds(await rec()).length})`)
  }

  try {
    ok(
      await until(() => app.evaluate(() => Array.isArray(globalThis.__e2eSweepOverlay)), 10000),
      'main records the native box messages under e2e'
    )
    ok(
      await until(async () => (await rec()).some((m) => m.kind === 'state' && m.native === false), 5000),
      'main tells the page the box is not native under e2e'
    )

    /* ---------- the Explorer's list ---------- */
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    const listSel = '[data-testid="browse-list"]'
    await win.waitForSelector(`${listSel} .browse-row`, { timeout: 10000 })
    await win.locator(`${listSel} [data-browse-path$="sweepoverlay"]`).dblclick()
    ok(
      await until(async () => /300 items/.test((await win.locator('.browse-status').textContent()) ?? ''), 10000),
      `the Explorer walked into the folder of 300 (${await win.locator('.browse-status').textContent()})`
    )
    await sleep(500)
    const lb = await win.locator(listSel).boundingBox()
    const row0 = await win.locator(`${listSel} [data-browse-index="0"]`).boundingBox()
    const right = row0.x + row0.width
    await contract('Explorer', listSel, { x: right + 20, y: lb.y + 80 }, { x: row0.x + 60, y: lb.y + lb.height / 2 }, lb.y + lb.height)

    /* ---------- the page's half when main says native ---------- */
    // No addon under e2e: main tells the page `native` through its e2e hook,
    // as it would with a ready target, and draws nothing. Held: the DOM box
    // hides only for a sweep begun while native; when main turns native off
    // mid-sweep it is back AT ONCE with the pointer held still (it used to
    // wait for the next move: no box at all until then); and a `true` that
    // arrives mid-sweep, for a begin main ignored, leaves the DOM box drawn
    // (it used to hide it, and nothing drew the box).
    {
      const setNative = async (on) => {
        await app.evaluate((_e, on) => globalThis.__e2eSweepNative(on), on)
        await sleep(150)
      }
      const s0 = { x: right + 20, y: lb.y + 80 }
      const m0 = { x: row0.x + 60, y: lb.y + lb.height / 2 }
      await win.evaluate((s) => (document.querySelector(s).scrollTop = 0), listSel)
      await sleep(200)
      await setNative(true)
      await clear()
      await mouse('mousePressed', s0.x, s0.y)
      await mouse('mouseMoved', s0.x - 6, s0.y + 6)
      await frame()
      await mouse('mouseMoved', m0.x, m0.y)
      await frames(2)
      const hidden = await pageState(listSel)
      ok(hidden.band?.display === 'none', `native: the DOM box hides for a sweep main took (${hidden.band?.display})`)
      ok(kinds(await rec()).filter((m) => m.kind === 'begin').length === 1, 'native: the begin went to main')
      await setNative(false)
      const back = await pageState(listSel)
      ok(back.band?.display === 'block', `native off mid-sweep: the DOM box is back with the pointer still (${back.band?.display})`)
      await mouse('mouseReleased', m0.x, m0.y)
      await sleep(150)
      ok(kinds(await rec()).filter((m) => m.kind === 'end').length === 1, 'native off mid-sweep: one end on the release')

      await clear()
      await mouse('mousePressed', s0.x, s0.y)
      await mouse('mouseMoved', s0.x - 6, s0.y + 6)
      await frame()
      await mouse('mouseMoved', m0.x, m0.y)
      await frames(2)
      await setNative(true)
      await mouse('mouseMoved', m0.x + 8, m0.y + 8)
      await frames(2)
      const late = await pageState(listSel)
      ok(late.band?.display === 'block', `native on mid-sweep: a begin main ignored keeps the DOM box (${late.band?.display})`)
      await mouse('mouseReleased', m0.x + 8, m0.y + 8)
      await sleep(150)
      await setNative(false)
    }

    /* ---------- a reload starts from the truth ---------- */
    await clear()
    await win.reload()
    ok(
      await until(async () => (await rec()).some((m) => m.kind === 'state' && m.native === false), 15000),
      'a reload is told the state afresh'
    )
  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * TWO HIGHLIGHTS FROM ONE ACCENT (owner, 2026-10-03, with a screenshot of an
 * opaque grey slab in the Explorer: "i want more saturated" for the settings
 * page that is chosen, and "more transparent like selecting files in file
 * explorer" for files). A marked file row is a light accent TINT with a faint
 * edge and keeps its own text colours, in the Explorer and the tree, on a dark
 * style and a light one; the Settings rail's chosen page is the accent SOLID
 * even with the accent's alpha turned down. Measured off computed styles.
 */
export async function markTintScenario(fixtures) {
  console.log('marked rows are a tint, the chosen page is solid')
  const dir = join(fixtures, 'marktint')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  for (const n of ['m1.txt', 'm2.txt', 'm3.txt', 'm4.txt', 'm5.txt', 'm6.txt']) writeFileSync(join(dir, n), `tint ${n}\n`)
  const { app, win } = await launch(join(dir, 'm1.txt'))
  const kept = styleKeeper()
  let draftBefore = null
  const alphaOf = (c) => {
    const n = (c.match(/[\d.]+/g) ?? []).map(Number)
    return n.length > 3 ? n[3] : 1
  }
  const token = (name) =>
    win.evaluate((n) => {
      const probe = document.createElement('span')
      probe.style.backgroundColor = `var(${n})`
      document.body.appendChild(probe)
      const c = getComputedStyle(probe).backgroundColor
      probe.remove()
      return c
    }, name)
  /** The marked Explorer row against a plain one: fill, edge and inks. */
  const explorerLook = () =>
    win.evaluate(() => {
      const rows = [...document.querySelectorAll('[data-testid="browse-list"] .browse-row[data-browse-path]')]
      const sel = rows.find((r) => r.hasAttribute('data-selected') && !r.hasAttribute('data-menu'))
      const plain = rows.find((r) => !r.hasAttribute('data-selected') && !r.hasAttribute('data-menu'))
      if (!sel || !plain) return null
      const ink = (r, s) => getComputedStyle(r.querySelector(s)).color
      return {
        bg: getComputedStyle(sel).backgroundColor,
        shadow: getComputedStyle(sel).boxShadow,
        name: [ink(sel, '.browse-name'), ink(plain, '.browse-name')],
        size: [ink(sel, '.browse-column-size'), ink(plain, '.browse-column-size')],
        type: [ink(sel, '.browse-column-type'), ink(plain, '.browse-column-type')]
      }
    })
  const checkExplorer = async (label) => {
    const look = await explorerLook()
    ok(look !== null, `${label}: a marked row and a plain one are on screen`)
    if (!look) return
    const a = alphaOf(look.bg)
    ok(a >= 0.18 && a <= 0.25, `${label}: the marked row is a light tint (${look.bg})`)
    ok(look.shadow !== 'none' && /inset/.test(look.shadow), `${label}: with a faint edge (${look.shadow.slice(0, 60)})`)
    ok(look.name[0] === look.name[1], `${label}: its name keeps the plain row's colour (${look.name.join(' / ')})`)
    ok(look.size[0] === look.size[1] && look.type[0] === look.type[1], `${label}: and so do its quiet columns (${look.size.join(' / ')})`)
  }
  try {
    draftBefore = await win.evaluate(() => localStorage.getItem('prism.style.draft'))
    await kept.set(win, 'aurora')
    await sleep(400)

    /* ---------- the Explorer, dark ---------- */
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 10000 })
    await win.locator('[data-testid="browse-list"] [data-browse-path$="marktint"]').dblclick()
    ok(
      await until(async () => (await win.locator('[data-testid="browse-list"] [data-browse-path$=".txt"]').count()) === 6, 10000),
      'the Explorer walked into the folder of six'
    )
    await sleep(300)
    const list = win.locator('[data-testid="browse-list"]')
    await list.locator('[data-browse-index="1"] .browse-name-text').click()
    await list.locator('[data-browse-index="2"] .browse-name-text').click({ modifiers: ['Control'] })
    await win.mouse.move(5, 5)
    await sleep(300)
    await checkExplorer('dark')
    // NO STRIPES (owner, 2026-10-03: "try no alternating row bg for
    // explorer"): every unmarked row is the plain ground, odd and even alike.
    const grounds = await win.evaluate(() =>
      [...document.querySelectorAll('[data-testid="browse-list"] .browse-row')]
        .filter((r) => !r.hasAttribute('data-selected') && !r.hasAttribute('data-menu'))
        .map((r) => getComputedStyle(r).backgroundColor)
    )
    ok(grounds.length >= 4, `there are plain rows to compare (${grounds.length})`)
    ok(
      grounds.every((g) => alphaOf(g) === 0 || g === 'transparent'),
      `no Explorer row carries a stripe (${[...new Set(grounds)].join(' / ')})`
    )
    // THE EDGE IS SOFTER (same day: "the border i think contrast is slightly
    // too much"): it was the accent at 0.5, it is a hint now.
    const lineA = alphaOf(await token('--p-sel-line'))
    ok(lineA > 0.2 && lineA < 0.32, `the marked block's edge is a hint, alpha ${lineA} where it was 0.5`)
    // Two marked neighbours are one block: no edge between them.
    const join2 = await win.evaluate(() => {
      const r = (i) => document.querySelector(`[data-testid="browse-list"] [data-browse-index="${i}"]`)
      return { first: r(1)?.hasAttribute('data-join-down'), second: r(2)?.hasAttribute('data-join-up'), shadow: r(2) ? getComputedStyle(r(2)).boxShadow : '' }
    })
    ok(join2.first && join2.second, 'two marked neighbours join into one block')
    ok(drawnEdges(join2.shadow) === 3, `and the second draws its sides and foot, no edge along the first (${join2.shadow})`)
    await win.screenshot({ path: join(SHOTS, 'marktint-explorer-dark.png') })

    /* ---------- the Explorer, light ---------- */
    await switchStyle(win, 'paper')
    ok(await until(() => win.evaluate(() => document.documentElement.dataset.mode === 'light')), 'in a light style (Paper)')
    await sleep(400)
    await checkExplorer('light')
    await win.screenshot({ path: join(SHOTS, 'marktint-explorer-light.png') })
    await switchStyle(win, 'aurora')
    await sleep(400)

    /* ---------- the Settings rail, accent alpha below 1 ---------- */
    await setPref(win, 'prism.style.draft', JSON.stringify({ ...JSON.parse(draftBefore ?? '{}'), accentAlpha: 0.4 }))
    await sleep(300)
    ok(alphaOf(await token('--p-sel-bg')) < 1, `the accent's alpha is down: its fills are see-through (${await token('--p-sel-bg')})`)
    // THE CHOSEN SETTINGS PAGE IS A GREY FILL (#292; owner, 2026-10-05: no
    // accent bar on the chosen rail item): `--p-hover-hi`, whatever the
    // accent or its alpha, never the accent.
    const rail = win.locator('[data-settings-tab="appearance"]')
    await settingsPage(win, 'appearance')
    await win.mouse.move(5, 5)
    await sleep(300)
    const railBg = await rail.evaluate((el) => getComputedStyle(el).backgroundColor)
    const grey = await token('--p-hover-hi')
    const solid = await token('--p-accent-solid')
    ok((await rail.getAttribute('aria-current')) === 'page', 'the chosen Settings page says so')
    ok(railBg === grey, `and wears the grey fill (${railBg} and ${grey})`)
    ok(railBg !== solid && railBg !== (await token('--p-accent')), `not the accent (${railBg}, accent ${solid})`)
    await win.screenshot({ path: join(SHOTS, 'marktint-settings-rail.png') })
    // Explorer marks still a tint at this alpha, the same one.
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await sleep(400)
    await checkExplorer('accent alpha 40%')
    // THE SELECTION IS ITS OWN COLOUR (owner, 2026-10-03: "the settings accent
    // colour for the tab should be separated from the explorer accent colour").
    // A green Selection at 22% tints the marks; the rail keeps the accent.
    await setPref(win, 'prism.style.draft', JSON.stringify({ ...JSON.parse(draftBefore ?? '{}'), accentAlpha: 0.4, selection: '#2ecc7138' }))
    await sleep(300)
    const green = await explorerLook()
    ok(green !== null && /^rgba\(46, 204, 113, 0\.2\d*\)$/.test(green.bg), `a picked Selection is the marked row's tint (${green?.bg})`)
    ok(green !== null && green.name[0] === green.name[1], 'and the row keeps its own text colour')
    ok((await token('--p-accent-solid')) === solid, `the accent is untouched (${await token('--p-accent-solid')})`)
    await win.screenshot({ path: join(SHOTS, 'marktint-selection-picked.png') })
    // Quick access's "you are here" wears the selection's tint (owner,
    // 2026-10-03: "i want that colour for the sidebar on the explorer page too").
    // Walking into a place is only a listing: nothing there is touched.
    await win.locator('.folder-browser .browse-place').first().click()
    await win.mouse.move(5, 5)
    const placeOn = await until(async () => (await win.locator('.folder-browser .browse-place[aria-current]').count()) > 0, 8000)
    ok(placeOn, 'a Quick access place is the current one')
    if (placeOn) {
      await sleep(300)
      const place = await win.locator('.folder-browser .browse-place[aria-current]').first().evaluate((el) => {
        const cs = getComputedStyle(el)
        return { bg: cs.backgroundColor, ink: cs.color, plain: getComputedStyle(document.querySelector('.folder-browser .browse-place:not([aria-current])')).color }
      })
      const a = Number((/rgba\([^)]*,\s*([0-9.]+)\)/.exec(place.bg) ?? [])[1] ?? 1)
      ok(a > 0.1 && a < 0.4, `the Explorer's current place is the selection tint, not a solid block (${place.bg})`)
      ok(/^rgba\(46, 204, 113,/.test(place.bg), `in the picked Selection colour (${place.bg})`)
      ok(place.ink !== place.plain || place.ink.length > 0, `and its text keeps a text colour (${place.ink})`)
    }
    // The Settings rail keeps its grey, as before the pick.
    await settingsPage(win, 'appearance')
    await win.mouse.move(5, 5)
    await sleep(300)
    const railAfter = await rail.evaluate((el) => getComputedStyle(el).backgroundColor)
    ok(railAfter === railBg, `the Settings rail keeps its grey (${railAfter}, was ${railBg})`)
  } finally {
    await setPref(win, 'prism.style.draft', draftBefore).catch(() => {})
    await kept.restore(win)
    await app.close().catch(() => {})
  }

  /* ---------- a zip's list is a file selection too ---------- */
  const AdmZip = (await import('adm-zip')).default
  const zip = new AdmZip()
  for (const n of ['z1.txt', 'z2.txt', 'z3.txt', 'z4.txt']) zip.addFile(n, Buffer.from(`zip ${n}`))
  zip.writeZip(join(dir, 'tint.zip'))
  const z = await launch(join(dir, 'tint.zip'))
  try {
    await switchStyle(z.win, 'aurora')
    // Inside a zip the rows are the Explorer's own (#300).
    await inZip(z.win, join(dir, 'tint.zip'))
    const zr = (n) => z.win.locator(`[data-testid="browse-list"] [data-browse-path$="${n}"]`)
    await zr('z1.txt').click()
    await zr('z2.txt').click({ modifiers: ['Control'] })
    await z.win.mouse.move(5, 5)
    await sleep(300)
    const arc = await z.win.evaluate(() => {
      const r = (n) => document.querySelector(`[data-testid="browse-list"] [data-browse-path$="${n}"]`)
      const name = (el) => getComputedStyle(el.querySelector('.browse-name-text')).color
      return {
        bg: getComputedStyle(r('z1.txt')).backgroundColor,
        names: [name(r('z1.txt')), name(r('z3.txt'))],
        joined: getComputedStyle(r('z2.txt')).boxShadow
      }
    })
    const a = alphaOf(arc.bg)
    ok(a >= 0.18 && a <= 0.25, `a marked row in a zip is the same light tint (${arc.bg})`)
    ok(arc.names[0] === arc.names[1], `and keeps the plain row's name colour (${arc.names.join(' / ')})`)
    ok(drawnEdges(arc.joined) === 3, `two marked neighbours in a zip are one block (${arc.joined})`)
    await z.win.screenshot({ path: join(SHOTS, 'marktint-archive-dark.png') })
  } finally {
    await kept.restore(z.win)
    await z.app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * A FRAME RECORDER for a look that must never flash (#296; owner, 2026-10-06:
 * "when you right click multiple times the highlight goes from the one you
 * right clicked -> the actually selected folder -> the new one you right
 * clicked"). Each element is tagged by name, and every animation frame until
 * `stopFrames` the page writes down what each one paints. A frame is what the
 * eye can see, so a state that lasts no frame is no flash.
 */
const watchAs = (loc, name) => loc.evaluate((e, n) => e.setAttribute('data-e2e-watch', n), name)
const startFrames = (win) =>
  win.evaluate(() => {
    const w = window
    w.__frames = []
    w.__framesOn = true
    const tick = () => {
      if (!w.__framesOn) return
      const f = {}
      for (const e of document.querySelectorAll('[data-e2e-watch]'))
        f[e.getAttribute('data-e2e-watch')] = getComputedStyle(e).backgroundColor
      w.__frames.push(f)
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
const stopFrames = (win) =>
  win.evaluate(() => {
    window.__framesOn = false
    for (const e of document.querySelectorAll('[data-e2e-watch]')) e.removeAttribute('data-e2e-watch')
    return window.__frames
  })
/** A right-click as a hand makes one: the button held a moment, so the
 *  frames between the press and the release (where Windows sends the
 *  contextmenu) are there to be seen. It lands near the row's left end: the
 *  open menu starts where the last right-click was, mid-row, and may cover
 *  the middle of the rows below. */
const slowRightClick = async (win, loc) => {
  const b = await loc.boundingBox()
  await win.mouse.move(b.x + Math.min(24, b.width / 4), b.y + b.height / 2)
  await win.mouse.down({ button: 'right' })
  await sleep(150)
  await win.mouse.up({ button: 'right' })
}
/** Frames where A and B are not exactly one lit (in `tint`), or A is lit
 *  again after B was: the highlight must go straight from A to B. */
const flashFrames = (frames, tint) => {
  let seenB = false
  const bad = []
  frames.forEach((f, i) => {
    const a = f.a === tint
    const b = f.b === tint
    if (a === b || (seenB && a)) bad.push(i)
    if (b) seenB = true
  })
  return { bad, seenB }
}

/**
 * A RIGHT-CLICK SELECTS, AS FILE EXPLORER DOES (#296; owner, 2026-10-06: "when
 * you right click something in the main view it gets highlighted, but not in
 * the sidebar ... and it gets highlighted grey ... i see file explorer uses the
 * same highlight if you select a file with left or rightclick. we should
 * probably do the same"). Measured off computed backgrounds: a right-click on
 * an unmarked file makes it THE selection, in exactly a left click's tint, and
 * the old selection goes; one inside a multi-selection keeps all of it. A
 * place (a pin, a drive in each of its three styles) and a project tree row
 * wear the same tint while their menu is open and lose it when it shuts.
 * Screenshots of each on a dark and a light style.
 */
export async function rightClickSelectScenario(fixtures) {
  console.log('right-click selects')
  const dir = join(fixtures, 'rclick')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, 'sub', 'deeper'), { recursive: true })
  writeFileSync(join(dir, 'sub', 'deeper', 'x.txt'), 'x\n')
  for (const name of ['a.txt', 'b.txt', 'c.txt', 'd.txt']) writeFileSync(join(dir, name), `${name}\n`)
  const { app, win } = await launch(join(dir, 'a.txt'))
  const list = win.locator('[data-testid="browse-list"]')
  const row = (name) => list.locator(`[data-browse-path$="\\\\${name}" i]`).first()
  const places = win.locator('.folder-browser .browse-places')
  const bg = (loc) => loc.evaluate((el) => getComputedStyle(el).backgroundColor)
  const marked = () =>
    list.locator('.browse-row[data-selected]').evaluateAll((els) =>
      els.map((e) => e.getAttribute('data-browse-path').split('\\').pop()).sort()
    )
  const menuOpen = async () => (await win.locator('[role="menu"]').count()) > 0
  // The pointer off every row, so a hover's fill is never read as a mark.
  const away = async () => {
    const size = await win.evaluate(() => [innerWidth, innerHeight])
    await win.mouse.move(size[0] / 2, size[1] - 2)
    await sleep(250)
  }
  const shut = async () => {
    await win.keyboard.press('Escape')
    await until(async () => !(await menuOpen()), 3000)
    await away()
  }
  const kept = styleKeeper()
  try {
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 10000 })
    if ((await row('b.txt').count()) === 0) await row('rclick').dblclick()
    ok(await until(async () => (await row('b.txt').count()) === 1, 10000), 'the Explorer shows the fixture folder')
    // A pinned folder with a folder in it, for the one-mark checks (3).
    await row('sub').click({ button: 'right' })
    await win.getByRole('menuitem', { name: 'Pin to Quick access', exact: true }).click()
    const subPin = places.locator('section[aria-label="Pinned"] .quick-access-pin[data-quick-access-path$="\\\\sub" i]')
    ok(await until(async () => (await subPin.count()) === 1, 5000), 'sub is pinned')
    await shut().catch(() => {})
    const goByAddress = async (path, landed) => {
      const pathBox = win.locator('.folder-browser [data-testid="browse-toolbar"] nav.browse-path')
      const box = await pathBox.boundingBox()
      await pathBox.click({ position: { x: Math.round(box.width) - 12, y: Math.round(box.height / 2) } })
      const editing = win.locator('.folder-browser input[aria-label="Folder path"]')
      await until(async () => (await editing.count()) === 1, 5000)
      await editing.fill(path)
      await editing.press('Enter')
      ok(await until(async () => (await row(landed).count()) === 1, 10000), `the address field goes to ${path}`)
      await away()
    }
    const currentRows = () =>
      places.locator('.browse-place[aria-current]').evaluateAll((els) =>
        els.map((e) => e.getAttribute('data-quick-access-path') ?? e.getAttribute('title'))
      )
    const subPath = join(dir, 'sub')

    for (const style of ['aurora', 'paper']) {
      await kept.set(win, style)
      await sleep(500)
      const tint = await cssColour(win, 'var(--p-sel-tint)')

      // 1. THE LIST. A left click's look, measured on a.txt.
      await row('a.txt').click()
      ok(await until(async () => JSON.stringify(await marked()) === '["a.txt"]', 3000), `${style}: a click selects a.txt`)
      await sleep(300)
      const leftLook = await bg(row('a.txt'))
      const plain = await bg(row('c.txt'))
      ok(leftLook !== plain, `${style}: a selected row is not a plain one (${leftLook}, ${plain})`)
      // A right-click on unmarked b.txt: b.txt IS the selection now, a.txt not.
      await row('b.txt').click({ button: 'right' })
      ok(await until(menuOpen, 3000), `${style}: b.txt's menu opens`)
      await sleep(300)
      ok(JSON.stringify(await marked()) === '["b.txt"]', `${style}: the right-click made b.txt the selection (${await marked()})`)
      const rightLook = await bg(row('b.txt'))
      ok(rightLook === leftLook, `${style}: in a left click's look, not grey (${rightLook}, left ${leftLook})`)
      ok((await bg(row('a.txt'))) === plain, `${style}: and a.txt went back to plain`)
      ok((await row('b.txt').getAttribute('data-menu')) === null, `${style}: there is no second, grey mark`)
      await win.screenshot({ path: join(SHOTS, `rightclick-list-${style}.png`) })
      await shut()
      ok(JSON.stringify(await marked()) === '["b.txt"]', `${style}: it stays selected after the menu shuts`)
      // Inside a multi-selection: all of it stays.
      await row('d.txt').click({ modifiers: ['Control'] })
      ok(await until(async () => JSON.stringify(await marked()) === '["b.txt","d.txt"]', 3000), `${style}: Ctrl adds d.txt`)
      await row('d.txt').click({ button: 'right' })
      const multi = await win.locator('[role="menu"]').last().textContent({ timeout: 3000 }).catch(() => '')
      ok(/2 items/.test(multi), `${style}: a right-click inside the two acts on both (${multi})`)
      ok(JSON.stringify(await marked()) === '["b.txt","d.txt"]', `${style}: and keeps both marked (${await marked()})`)
      await shut()

      // 2. THE PLACES. A Quick access pin.
      const pin = places.locator('section[aria-label="Quick access"] .quick-access-pin').first()
      await away()
      const pinBefore = await bg(pin)
      await pin.click({ button: 'right' })
      ok(await until(menuOpen, 3000), `${style}: a pin's menu opens`)
      await sleep(300)
      ok((await bg(pin)) === tint, `${style}: the right-clicked pin wears the selection tint (${await bg(pin)}, tint ${tint})`)
      await win.screenshot({ path: join(SHOTS, `rightclick-place-${style}.png`) })
      await shut()
      ok((await bg(pin)) === pinBefore, `${style}: and loses it when the menu shuts (${await bg(pin)}, was ${pinBefore})`)

      // A drive, in each of its three styles.
      const c = places.locator('section[aria-label="This PC"] .browse-drive').first()
      for (const id of ['tiles', 'ring', 'gauge']) {
        await pickStyleSegment(win, 'drive-style', DRIVE_STYLE_NAMES[id])
        await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
        await places.waitFor({ timeout: 10000 })
        await until(async () => (await places.locator('section[aria-label="This PC"]').getAttribute('data-drive-style')) === id, 5000)
        await sleep(350)
        await away()
        const driveBefore = await bg(c)
        await c.click({ button: 'right' })
        ok(await until(menuOpen, 3000), `${style} ${id}: a drive's menu opens`)
        await sleep(300)
        const on = await bg(c)
        ok(on === tint, `${style} ${id}: the right-clicked drive wears the selection tint (${on}, tint ${tint}, was ${driveBefore})`)
        const box = await places.boundingBox()
        await win.screenshot({ path: join(SHOTS, `rightclick-drive-${id}-${style}.png`), clip: { x: box.x, y: box.y, width: box.width, height: Math.min(box.height, 640) } })
        await shut()
        ok((await bg(c)) === driveBefore, `${style} ${id}: and loses it when the menu shuts (${await bg(c)}, was ${driveBefore})`)
      }
      await pickStyleSegment(win, 'drive-style', 'Tiles')
      await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
      await places.waitFor({ timeout: 10000 })

      // 3. ONE MARK, AND IT DIMS WHERE THE USER IS NOT (#296; owner,
      // 2026-10-06: "right now both are equally highlighted which makes it
      // seem like the right click action is targeting both", and of File
      // Explorer: "the sidebar item gets fully highlighted when you click it
      // but as soon as you click something in the main view after that it
      // gets dimmed, still highlighted but dimmed").
      const tintDim = await cssColour(win, 'var(--p-sel-tint-dim)')
      ok(tintDim !== tint && !/rgba\(0, 0, 0, 0\)/.test(tintDim), `${style}: there is a dimmed mark apart from the tint (${tintDim}, ${tint})`)
      const lit = () =>
        places.locator('.browse-place').evaluateAll(
          (els, marks) =>
            els
              .filter((e) => marks.includes(getComputedStyle(e).backgroundColor))
              .map((e) => e.getAttribute('data-quick-access-path') ?? e.getAttribute('title')),
          [tint, tintDim]
        )
      // A Tiles drive: full when clicked, dimmed after a click in the list,
      // and the dimmed mark is not the tile's own fill.
      const cTile = places.locator('section[aria-label="This PC"] .browse-drive[title="C:\\\\"]')
      await away()
      const tilePlain = await bg(cTile)
      await cTile.click()
      ok(await until(async () => (await cTile.getAttribute('aria-current')) === 'location', 8000), `${style}: a click on C: opens it`)
      await away()
      ok((await bg(cTile)) === tint, `${style}: the clicked drive tile is full (${await bg(cTile)}, tint ${tint})`)
      // Under another place's menu the tile is dimmed, not its plain fill.
      const firstPin = places.locator('section[aria-label="Quick access"] .quick-access-pin').first()
      await firstPin.click({ button: 'right' })
      ok(await until(menuOpen, 3000), `${style}: a pin's menu opens over a marked drive`)
      await sleep(250)
      ok((await bg(cTile)) === tintDim && (await bg(firstPin)) === tint, `${style}: the marked tile is dimmed under it (${await bg(cTile)}, dim ${tintDim}), the pin full`)
      const tbox = await places.boundingBox()
      await win.screenshot({ path: join(SHOTS, `place-mark-tile-menu-${style}.png`), clip: { x: tbox.x, y: tbox.y, width: tbox.width, height: Math.min(tbox.height, 640) } })
      await shut()
      ok((await bg(cTile)) === tint, `${style}: and full again when it shuts (${await bg(cTile)})`)
      await list.locator('.browse-row').first().click()
      await away()
      const tileDim = await bg(cTile)
      ok(tileDim === tintDim && tileDim !== tilePlain, `${style}: after a click in the list the tile is dimmed, not plain (${tileDim}, dim ${tintDim}, plain ${tilePlain})`)
      const pbox = await places.boundingBox()
      await win.screenshot({ path: join(SHOTS, `place-mark-tile-dim-${style}.png`), clip: { x: pbox.x, y: pbox.y, width: pbox.width, height: Math.min(pbox.height, 640) } })

      // A pinned folder: full on the click, dimmed after one in the list.
      await subPin.click()
      ok(await until(async () => (await row('deeper').count()) === 1, 8000), `${style}: a click on the pinned sub opens it`)
      await away()
      const subPinPath = await subPin.getAttribute('data-quick-access-path')
      ok(JSON.stringify(await currentRows()) === JSON.stringify([subPinPath]), `${style}: one place is current, the pin (${await currentRows()})`)
      ok((await bg(subPin)) === tint, `${style}: the clicked pin is full (${await bg(subPin)})`)
      ok((await bg(cTile)) === tilePlain, `${style}: and C: is a plain tile again (${await bg(cTile)}, ${tilePlain})`)
      await row('deeper').click()
      await away()
      const dimLook = await bg(subPin)
      ok(dimLook === tintDim, `${style}: a click in the list dims the pin (${dimLook}, dim ${tintDim}, full ${tint})`)
      await win.screenshot({ path: join(SHOTS, `place-mark-dim-${style}.png`) })
      // The list's own mark dims while the sidebar is where the user acts.
      ok((await bg(row('deeper'))) === tint, `${style}: the list's selection is full while the list is active`)
      await places.locator('section[aria-label="Pinned"] h2').click()
      await away()
      ok((await bg(subPin)) === tint, `${style}: a press in the sidebar makes the pin full again (${await bg(subPin)})`)
      ok((await bg(row('deeper'))) === tintDim, `${style}: and the list's selection dimmed (${await bg(row('deeper'))})`)
      await win.screenshot({ path: join(SHOTS, `place-mark-list-dim-${style}.png`) })
      await row('deeper').click()
      await away()
      ok((await bg(row('deeper'))) === tint && (await bg(subPin)) === tintDim, `${style}: a click in the list swaps them back`)

      // (a) A right-click on another place: it wears the full tint, and the
      // marked place stays marked, DIMMED, while the menu is open (owner,
      // 2026-10-06: "think it would look better if the selected folder is
      // dimmed rather than not highlighted when you right click a different
      // folder"); its full mark is back when the menu shuts.
      const home = places.locator('section[aria-label="Quick access"] .quick-access-pin[data-known="home"]')
      const homePath = await home.getAttribute('data-quick-access-path')
      await home.click({ button: 'right' })
      ok(await until(menuOpen, 3000), `${style}: Home's menu opens`)
      await sleep(300)
      ok((await bg(home)) === tint, `${style}: the right-clicked place wears the full tint (${await bg(home)}, tint ${tint})`)
      ok((await bg(subPin)) === tintDim, `${style}: the marked place is dimmed under another place's menu (${await bg(subPin)}, dim ${tintDim})`)
      ok(JSON.stringify((await lit()).sort()) === JSON.stringify([subPinPath, homePath].sort()), `${style}: those two and no other are lit (${JSON.stringify(await lit())})`)
      ok(JSON.stringify(await currentRows()) === JSON.stringify([subPinPath]), `${style}: the pin is still the current place for a screen reader`)
      await win.screenshot({ path: join(SHOTS, `place-mark-menu-${style}.png`) })
      // (a2) Right-click a second place while Home's menu is open: the tint
      // goes straight from Home to it, and the marked place never returns to
      // full in between (owner, same message: "when you right click multiple
      // times the highlight goes from the one you right clicked -> the
      // actually selected folder -> the new one you right clicked").
      const other = places.locator('section[aria-label="Quick access"] .quick-access-pin:not([data-known="home"])').first()
      await watchAs(home, 'a')
      await watchAs(other, 'b')
      await watchAs(subPin, 'mark')
      await startFrames(win)
      await slowRightClick(win, other)
      ok(await until(menuOpen, 3000), `${style}: the second place's menu opens`)
      await sleep(200)
      const frames = await stopFrames(win)
      const flash = flashFrames(frames, tint)
      ok(frames.length >= 5 && flash.seenB && flash.bad.length === 0, `${style}: the tint goes straight from Home to the next place (${frames.length} frames, bad ${JSON.stringify(flash.bad.slice(0, 5).map((i) => frames[i]))})`)
      const markOff = frames.filter((f) => f.mark !== tintDim)
      ok(markOff.length === 0, `${style}: the marked place stays dimmed in every frame (${markOff.length} frames otherwise, ${JSON.stringify(markOff.slice(0, 3))})`)
      ok((await bg(other)) === tint && (await bg(home)) !== tint && (await bg(subPin)) === tintDim, `${style}: after it, only the second place is full and the mark dimmed`)
      await win.screenshot({ path: join(SHOTS, `place-mark-menu-switch-${style}.png`) })
      await shut()
      ok(JSON.stringify(await lit()) === JSON.stringify([subPinPath]), `${style}: the pin's mark is back when the menu shuts (${JSON.stringify(await lit())})`)
      ok((await bg(subPin)) === tint, `${style}: full, the sidebar being where the user acted (${await bg(subPin)})`)

      // (b) Into a subfolder keeps the clicked place; the address field to
      // somewhere else lets it go; to the place itself marks it again.
      await subPin.click()
      ok(await until(async () => (await row('deeper').count()) === 1, 8000), `${style}: back in sub`)
      await row('deeper').dblclick()
      ok(await until(async () => (await row('x.txt').count()) === 1, 8000), `${style}: into sub\\deeper`)
      ok(JSON.stringify(await currentRows()) === JSON.stringify([subPinPath]), `${style}: in a subfolder the pin stays marked (${await currentRows()})`)
      await goByAddress(dir, 'a.txt')
      ok((await currentRows()).length === 0, `${style}: the address field outside it clears the mark (${await currentRows()})`)
      await goByAddress(join(subPath, 'deeper'), 'x.txt')
      ok((await currentRows()).length === 0, `${style}: and coming back without a click marks nothing (${await currentRows()})`)
      await goByAddress(subPath, 'deeper')
      ok(JSON.stringify(await currentRows()) === JSON.stringify([subPinPath]), `${style}: a place's own path marks it (${await currentRows()})`)
      await goByAddress(dir, 'a.txt')
    }
  } finally {
    await kept.restore(win)
    await win.evaluate(() => localStorage.removeItem('prism.sidebar.driveStyle')).catch(() => {})
    await app.close().catch(() => {})
  }
}

export async function selectionScenario(fixtures) {
  console.log('explorer selection')
  // 2026-08-22: a single click is a quick look; shift and ctrl build a
  // multi-selection WITHOUT opening anything.
  const { app, win } = await launch(join(fixtures, 'README.md'))
  const marked = () => win.locator('[data-testid="browse-list"] [data-browse-path][aria-selected="true"]').count()
  const inFolder = () => win.locator('.browse-toolbar nav.browse-path').getAttribute('data-path')
  try {
    await toList(win, 15000)
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 10000 })
    await sleep(700)
    const here = await inFolder()
    await listRow(win, 'notes.txt').click()
    await sleep(500)
    ok((await marked()) === 1, 'a plain click selects the row')
    ok((await win.locator('.browse-viewer-toolbar').count()) === 0, 'and opens no viewer')
    await listRow(win, 'sample.pdf').click({ modifiers: ['Shift'] })
    await sleep(300)
    ok((await marked()) >= 2, 'shift-click selects the range')
    ok((await win.locator('.browse-viewer-toolbar').count()) === 0, 'without opening anything')
    await listRow(win, 'sample.pdf').click({ modifiers: ['Control'] })
    await sleep(300)
    const after = await marked()
    ok(after >= 1, `ctrl-click toggles one row back out (${after} left selected)`)
    ok((await win.locator('.browse-viewer-toolbar').count()) === 0, 'and still opens nothing')

    // A FOLDER selects on the first click and opens on a double click
    // (2026-08-31).
    await listRow(win, 'code').click()
    await sleep(400)
    ok((await inFolder()) === here, 'the first click on a folder does not go into it')
    ok((await listRow(win, 'code').getAttribute('aria-selected')) === 'true', 'it selects it instead')
    await listRow(win, 'code').dblclick()
    ok(await until(async () => (await inFolder()) !== here, 8000), 'and the double click goes in')
    await win.locator('.browse-toolbar [aria-label="Back"]').click()
    ok(await until(async () => (await inFolder()) === here, 8000), 'Back comes out again')

    // Ctrl+A takes every row the list is SHOWING (2026-08-25).
    await listRow(win, 'notes.txt').click()
    const visible = await win.locator('[data-testid="browse-list"] .browse-row[data-browse-path]').count()
    await win.keyboard.press('Control+a')
    await sleep(200)
    ok((await marked()) === visible, `Ctrl+A marks every visible row (${visible})`)
  } finally {
    await app.close()
  }
}

/**
 * THE LIST FOLLOWS THE SELECTION (owner, 2026-11-12: "i always want the
 * selcted file unless i scroll away form it manually to always be in view, if
 * i use the arrow keys to navigate when somethign not in view, the next one
 * shoudl bring me back"). A folder of 300 files and a FAKE bin
 * (PRISM_E2E_BIN_DIRS; the real bin is never touched):
 *   1. back from the viewer on a file far down, and a file opened by its path:
 *      selected AND fully in view (rows, not only the grid);
 *   2. a click on a row the bottom edge cuts, then Delete five times in a row:
 *      the next row is selected and fully in view every time;
 *   3. a sort change, both ways: the selection stays in view;
 *   4. Ctrl+wheel zoom with the pointer at the top, the selection at the bottom,
 *      and a window made shorter under a selection near the bottom;
 *   5. wheel away by hand: nothing snaps back, not even when a new file lands
 *      in the folder, nor after another tab and back (the tab's scroll put
 *      back is the hand's); then Down picks the next file and brings it into view;
 *   6. the grid: a sort change, a wheel away and Right, and back from the viewer.
 */
export async function selectionInViewScenario(fixtures) {
  console.log('the list follows the selection (owner, 2026-11-12)')
  const base = join(fixtures, 'selinview')
  rmSync(base, { recursive: true, force: true })
  const dir = join(base, 'files')
  mkdirSync(dir, { recursive: true })
  const name = (i) => `f${String(i).padStart(3, '0')}.txt`
  for (let i = 1; i <= 300; i++) writeFileSync(join(dir, name(i)), `${i}\n`)
  // Pictures after the text files: a text file keeps the arrows in the viewer, a picture walks.
  const PNG_BYTES = readFileSync(join(ROOT, 'build', 'icon.png'))
  const pic = (i) => `p${String(i).padStart(2, '0')}.png`
  for (let i = 1; i <= 12; i++) writeFileSync(join(dir, pic(i)), PNG_BYTES)
  const bin = fakeBin(join(base, 'fake'), ['C'])
  const LIST = '[data-testid="browse-list"]'
  const leaf = (p) => /[^\\/]*$/.exec(p ?? '')?.[0] ?? ''
  const { app, win } = await launchWith({ ...bin.env, ...NO_INDEX }, join(dir, name(1)))
  const cdp = await win.context().newCDPSession(win)
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  /** The selected row or tile, whether it is drawn, and whether it is wholly inside the list's box. */
  const look = () =>
    win.evaluate((l) => {
      const list = document.querySelector(l)
      if (!list) return null
      const lb = list.getBoundingClientRect()
      const row = list.querySelector('[data-browse-path][aria-selected="true"]')
      const r = row?.getBoundingClientRect()
      return {
        selected: row?.getAttribute('data-browse-path') ?? '',
        inView: !!r && r.height > 0 && r.top >= lb.top - 1 && r.bottom <= lb.bottom + 1,
        top: Math.round(list.scrollTop),
        focus: document.activeElement?.getAttribute?.('data-browse-path') ?? document.activeElement?.tagName ?? ''
      }
    }, LIST)
  const said = async () => JSON.stringify(await look())
  /** `n` is the selection and is wholly in view. */
  const shows = (n, ms = 4000) =>
    until(async () => {
      const s = await look()
      return !!s && leaf(s.selected) === n && s.inView
    }, ms, 60)
  /** `n` is drawn in view (selected or not). */
  const drawnInView = (n) =>
    win.evaluate(
      ([l, file]) => {
        const list = document.querySelector(l)
        const lb = list.getBoundingClientRect()
        const row = [...list.querySelectorAll('[data-browse-path]')].find((e) => /[^\\/]*$/.exec(e.getAttribute('data-browse-path'))?.[0] === file)
        const r = row?.getBoundingClientRect()
        return !!r && r.bottom > lb.top && r.top < lb.bottom
      },
      [LIST, n]
    )
  const listMiddle = () =>
    win.evaluate((l) => {
      const b = document.querySelector(l).getBoundingClientRect()
      return { x: b.left + Math.min(200, b.width / 2), y: b.top + b.height / 2, top: b.top }
    }, LIST)
  const handWheel = async (dy, n) => {
    const m = await listMiddle()
    await win.mouse.move(m.x, m.y)
    for (let i = 0; i < n; i++) {
      await win.mouse.wheel(0, dy)
      await sleep(120)
    }
    await sleep(500)
  }
  const sortByName = async () => {
    await win.locator('.browse-columns button.browse-column-name:visible').first().click()
    await sleep(500)
  }
  const deleteSelected = async (n) => {
    await win.keyboard.press('Delete')
    ok(await until(async () => (await win.locator('[role="dialog"]').count()) === 1, 4000), `Delete asks for ${n}`)
    await win.keyboard.press('Enter')
    return until(() => !existsSync(join(dir, n)), 6000)
  }
  try {
    await toList(win, 45000)
    await win.waitForSelector(`${LIST} .browse-row[data-browse-path]`, { timeout: 45000 })
    await sleep(600)

    // 1. Opened far down: in view on arrival, in rows as in the grid. First as
    // a double-click in Windows or a link hands it over (a second launch).
    await handoff(join(dir, name(250)))
    await until(async () => (await viewing(win)).includes(name(250)), 8000)
    await toList(win)
    ok(await shows(name(250)), `a file handed over far down, ${name(250)}: back from the viewer it is selected and in view (${await said()})`)
    await typePath(win, join(dir, name(40)))
    await until(async () => (await win.locator(FOLDER_LIST).count()) === 0, 8000)
    await toList(win)
    ok(await shows(name(40)), `a file opened by its path, ${name(40)}: selected and in view in its folder (${await said()})`)
    await typePath(win, join(dir, name(280)))
    await until(async () => (await win.locator(FOLDER_LIST).count()) === 0, 8000)
    await toList(win)
    ok(await shows(name(280)), `and ${name(280)}, far down: selected and in view (${await said()})`)
    // Back from the viewer in rows picks the LAST VIEWED file (owner, 2026-11-12).
    await typePath(win, join(dir, pic(3)))
    await until(async () => (await viewing(win)).includes(pic(3)), 8000)
    await sleep(500)
    for (let i = 0; i < 3; i++) {
      await win.keyboard.press('ArrowDown')
      await sleep(250)
    }
    ok(await until(async () => (await viewing(win)).includes(pic(6)), 8000), `Down three times in the viewer walks to ${pic(6)} (${await viewing(win)})`)
    await toList(win)
    ok(await shows(pic(6)), `rows: back from the viewer, the last viewed ${pic(6)} is selected and in view, not ${pic(3)} (${await said()})`)

    // 2. A row the bottom edge cuts, then five deletes in a row.
    const cut = await win.evaluate((l) => {
      const list = document.querySelector(l)
      const h = list.querySelector('.browse-row[data-browse-path]').getBoundingClientRect().height
      const ch = list.clientHeight
      list.scrollTop = Math.round(h * 50 + ((((h / 2 - (ch % h)) % h) + h) % h))
      return h
    }, LIST)
    await sleep(400)
    const edge = await win.evaluate((l) => {
      const list = document.querySelector(l)
      const lb = list.getBoundingClientRect()
      const row = [...list.querySelectorAll('.browse-row[data-browse-path]')].find((e) => {
        const r = e.getBoundingClientRect()
        return r.top < lb.bottom - 3 && r.bottom > lb.bottom + 2
      })
      const r = row?.getBoundingClientRect()
      return row ? { path: row.getAttribute('data-browse-path'), x: r.left + 60, y: (r.top + lb.bottom) / 2 } : null
    }, LIST)
    ok(!!edge, `a row is cut by the list's bottom edge (rows ${cut}px; ${JSON.stringify(edge)})`)
    let at = edge ? Number(/f(\d+)\.txt$/.exec(edge.path)?.[1] ?? 0) : 100
    if (edge) await win.mouse.click(edge.x, edge.y)
    ok(await shows(name(at)), `a click on the cut row brings all of it into view (${await said()})`)
    for (let k = 1; k <= 5; k++) {
      ok(await deleteSelected(name(at)), `delete ${k}: ${name(at)} went to the fake bin`)
      at += 1
      ok(await shows(name(at)), `delete ${k}: the next file, ${name(at)}, is selected and in view (${await said()})`)
    }
    ok(readdirSync(bin.dirs[0]).some((n) => n.startsWith('$R')), 'the deletes landed in the FAKE bin')

    // 3. A sort change keeps the selection in view, both ways.
    const kept = name(at)
    await sortByName()
    ok(await shows(kept), `sorted by name descending, ${kept} is still in view (${await said()})`)
    await sortByName()
    ok(await shows(kept), `and ascending again (${await said()})`)

    // 4. Zoom: the selection at the bottom, Ctrl+wheel up with the pointer at the top.
    /** Click the last but one row wholly in view; its name. */
    const pickNearBottom = async () => {
      const bottom = await win.evaluate((l) => {
        const list = document.querySelector(l)
        const lb = list.getBoundingClientRect()
        const rows = [...list.querySelectorAll('.browse-row[data-browse-path]')].filter((e) => {
          const r = e.getBoundingClientRect()
          return r.top >= lb.top && r.bottom <= lb.bottom
        })
        const row = rows[rows.length - 2]
        const r = row.getBoundingClientRect()
        return { path: row.getAttribute('data-browse-path'), x: r.left + 60, y: (r.top + r.bottom) / 2 }
      }, LIST)
      await win.mouse.click(bottom.x, bottom.y)
      return leaf(bottom.path)
    }
    let low = await pickNearBottom()
    ok(await shows(low), `${low}, near the bottom, is selected (${await said()})`)
    const m = await listMiddle()
    await win.mouse.move(m.x, m.top + 15)
    for (let i = 0; i < 2; i++) {
      await win.keyboard.down('Control')
      await win.mouse.wheel(0, -100)
      await win.keyboard.up('Control')
      await sleep(200)
    }
    await sleep(400)
    const step = await win.evaluate(() => localStorage.getItem('prism.explorer.zoom'))
    ok(step === '3', `two notches up is step 3 (${step})`)
    ok(await shows(low), `after the zoom ${low} is still in view (${await said()})`)
    for (let i = 0; i < 2; i++) {
      await win.keyboard.down('Control')
      await win.mouse.wheel(0, 100)
      await win.keyboard.up('Control')
      await sleep(200)
    }
    await sleep(400)
    ok(await shows(low), `and after zooming back out (${await said()})`)
    // A shorter window: the row near the bottom would be cut off, the list follows it.
    low = await pickNearBottom()
    ok(await shows(low), `${low}, near the bottom again, is selected (${await said()})`)
    const size = await app.evaluate(({ BrowserWindow }) => (globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0]).getSize())
    const setSize = (w, h) =>
      app.evaluate(({ BrowserWindow }, [sw, sh]) => (globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0]).setSize(sw, sh), [w, h])
    await setSize(size[0], size[1] - 160)
    await sleep(700)
    ok(await shows(low), `a window 160px shorter keeps ${low} in view (${size} -> ${await said()})`)
    await setSize(size[0], size[1])
    await sleep(700)
    ok(await shows(low), `and the window back to its size (${await said()})`)

    // 5. Scrolled away by hand: it stays away, through a listing refresh; Down brings it back.
    await handWheel(1500, 4)
    let s = await look()
    ok(!(await drawnInView(low)), `the wheel took ${low} out of view (${JSON.stringify(s)})`)
    const away = s.top
    writeFileSync(join(dir, 'a-new.txt'), 'new\n')
    await sleep(2500)
    s = await look()
    ok(!(await drawnInView(low)) && Math.abs(s.top - away) < 200, `a new file in the folder does not snap the list back (${away} -> ${JSON.stringify(s)})`)
    await sleep(1200)
    ok(!(await drawnInView(low)), `nor does waiting (${await said()})`)
    // Another tab and back: the tab's scroll is put back where the hand left
    // it, and that is not followed either (one list serves every tab).
    const leftAt = (await look()).top
    const TAB = '[role="tablist"] [role="tab"]'
    const tabCount = () => win.locator(TAB).count()
    const frontTab = () => win.evaluate((t) => [...document.querySelectorAll(t)].findIndex((e) => e.getAttribute('aria-selected') === 'true'), TAB)
    const tabsBefore = await tabCount()
    const ours = await frontTab()
    const newTab = await win.evaluate((d) => {
      const was = { mode: localStorage.getItem('prism.newtab.mode'), folder: localStorage.getItem('prism.newtab.folder') }
      localStorage.setItem('prism.newtab.mode', 'folder')
      localStorage.setItem('prism.newtab.folder', d)
      return was
    }, base)
    await win.keyboard.press('Control+t')
    ok(await until(async () => (await tabCount()) === tabsBefore + 1 && (await frontTab()) !== ours, 6000), `Ctrl+T opens another tab (${tabsBefore} -> ${await tabCount()})`)
    await sleep(1000)
    await win.locator(TAB).nth(ours).click()
    ok(await until(async () => (await frontTab()) === ours, 6000), `and a press on the folder's tab comes back (${await frontTab()})`)
    await sleep(1200)
    s = await look()
    ok(!(await drawnInView(low)) && Math.abs(s.top - leftAt) < 3, `back on the tab, the list is where the hand left it, not on ${low} (${leftAt} -> ${JSON.stringify(s)})`)
    await win.locator(TAB).nth(tabsBefore).click()
    await until(async () => (await frontTab()) === tabsBefore, 6000)
    await sleep(500)
    await win.keyboard.press('Control+w')
    await until(async () => (await tabCount()) === tabsBefore, 6000)
    if ((await frontTab()) !== ours) await win.locator(TAB).nth(ours).click()
    ok(await until(async () => (await tabCount()) === tabsBefore && (await frontTab()) === ours, 6000), `the other tab closes (${await tabCount()})`)
    await sleep(1200)
    s = await look()
    ok(!(await drawnInView(low)) && Math.abs(s.top - leftAt) < 3, `and after it closed, still where the hand left it (${JSON.stringify(s)})`)
    await win.evaluate((was) => {
      for (const [k, v] of [['prism.newtab.mode', was.mode], ['prism.newtab.folder', was.folder]])
        if (v === null) localStorage.removeItem(k)
        else localStorage.setItem(k, v)
    }, newTab)
    // The keys go to the list again.
    await win.locator(LIST).focus()
    // The next file still there (the deletes took a run of them).
    const left = readdirSync(dir).filter((n) => n.startsWith('f')).sort()
    const next = left[left.indexOf(low) + 1]
    await win.keyboard.press('ArrowDown')
    ok(await shows(next), `Down picks the file after ${low}, ${next}, and brings it into view (${await said()})`)
    await win.keyboard.press('Home')
    ok(await shows('a-new.txt'), `the refresh had arrived: Home is the new file (${await said()})`)

    // 6. The grid.
    for (let i = 0; i < 4; i++) {
      await win.keyboard.press('Control+Equal')
      await sleep(300)
    }
    ok(await until(async () => (await win.locator(`${LIST} .browse-tile`).count()) > 0, 5000), `step 5 is the grid (${await win.evaluate(() => localStorage.getItem('prism.explorer.zoom'))})`)
    await typePath(win, join(dir, name(200)))
    await until(async () => (await win.locator(FOLDER_LIST).count()) === 0, 8000)
    await toList(win)
    ok(await shows(name(200)), `grid: back from the viewer on ${name(200)}, in view (${await said()})`)
    await sortByName()
    ok(await shows(name(200)), `grid: sorted descending, still in view (${await said()})`)
    await sortByName()
    ok(await shows(name(200)), `grid: and ascending (${await said()})`)
    // The header's button kept the keyboard after the sort's click: the list takes it back.
    await win.locator(LIST).focus()
    await handWheel(-1500, 3)
    ok(!(await drawnInView(name(200))), `grid: the wheel took it out of view (${await said()})`)
    await sleep(1500)
    ok(!(await drawnInView(name(200))), `grid: and it stays away (${await said()})`)
    await win.keyboard.press('ArrowRight')
    ok(await shows(name(201)), `grid: Right picks ${name(201)} and brings it into view (${await said()})`)
    await win.screenshot({ path: join(SHOTS, 'selection-in-view-grid.png') })
  } finally {
    await win.evaluate(() => { localStorage.removeItem('prism.explorer.zoom'); localStorage.removeItem('prism.explorer.size') }).catch(() => {})
    await app.close().catch(() => {})
    rmSync(base, { recursive: true, force: true })
  }
}

/**
 * BACK TO A SHORT FOLDER DRAWS ITS ROWS AT THE TOP (owner, 2026-11-14, a
 * screenshot: Backspace out of a long folder handed over by a command left a
 * zip's 20 rows eight rows down under a blank band). A position the list is
 * handed that the folder cannot scroll to must not push the rows down.
 */
export async function backShortListScenario(fixtures) {
  console.log('back to a short folder: its rows start at the top')
  const base = join(fixtures, 'backshort')
  rmSync(base, { recursive: true, force: true })
  const small = join(base, 'small')
  const big = join(base, 'big')
  mkdirSync(small, { recursive: true })
  mkdirSync(big, { recursive: true })
  for (let i = 1; i <= 16; i++) writeFileSync(join(small, `s${String(i).padStart(2, '0')}.txt`), `${i}\n`)
  for (let i = 1; i <= 300; i++) writeFileSync(join(big, `b${String(i).padStart(3, '0')}.txt`), `${i}\n`)
  const LIST = '[data-testid="browse-list"]'
  const { app, win } = await launchWith(NO_INDEX, join(small, 's01.txt'))
  /** The first row's distance below the list's top, the row height, and the list's own scroll. */
  const gap = () =>
    win.evaluate((l) => {
      const list = document.querySelector(l)
      const rows = [...list.querySelectorAll('.browse-row[data-browse-path]')]
      if (!rows.length) return null
      const first = rows.reduce((a, r) => (r.getBoundingClientRect().top < a.getBoundingClientRect().top ? r : a))
      const lb = list.getBoundingClientRect()
      const rb = first.getBoundingClientRect()
      return { name: /[^\\/]*$/.exec(first.getAttribute('data-browse-path'))[0], gap: Math.round(rb.top - lb.top), row: Math.round(rb.height), scroll: Math.round(list.scrollTop) }
    }, LIST)
  /** Before a move: every frame for 2 s, the largest gap above the short folder's first row once it shows. */
  const watchFrames = () =>
    win.evaluate((l) => {
      const w = { worst: 0, frames: 0 }
      globalThis.__backShort = w
      const t0 = performance.now()
      const tick = () => {
        const list = document.querySelector(l)
        const row = list?.querySelector('.browse-row[data-browse-path$="s01.txt" i]')
        if (list && row) {
          w.frames++
          w.worst = Math.max(w.worst, Math.round(row.getBoundingClientRect().top - list.getBoundingClientRect().top))
        }
        if (performance.now() - t0 < 2000) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    }, LIST)
  const framesSaid = async (what) => {
    await sleep(2200)
    const w = await win.evaluate(() => globalThis.__backShort)
    ok(w.frames > 0 && w.worst < 26, `${what}: no frame draws the first row below the top (${JSON.stringify(w)})`)
  }
  const atTop = async (what) => {
    await framesSaid(what)
    // The FIRST frame after landing counts: on the owner's PC nothing came
    // along later to put the rows back.
    let g = null
    await until(async () => {
      g = await gap()
      return !!g && g.name === 's01.txt'
    }, 4000, 30)
    ok(!!g && g.name === 's01.txt' && g.gap < g.row, `${what}: the short folder's first row is at the top of the list at once (${JSON.stringify(g)})`)
    await sleep(1500)
    g = await gap()
    ok(!!g && g.gap < g.row, `${what}: and stays there (${JSON.stringify(g)})`)
  }
  const deepInBig = async () => {
    await win.waitForSelector(`${LIST} .browse-row[data-browse-path$="b001.txt" i]`, { timeout: 10000 })
    await win.locator(LIST).focus()
    await win.keyboard.press('End')
    ok(await until(async () => (await win.evaluate((l) => document.querySelector(l).scrollTop, LIST)) > 2000, 4000), 'the long folder is scrolled far down')
    await sleep(800)
  }
  try {
    await toList(win, 45000)
    await win.waitForSelector(`${LIST} .browse-row[data-browse-path]`, { timeout: 45000 })
    await sleep(500)
    // 1. Typed in the address field, scrolled to its end, then Backspace.
    await typePath(win, big)
    await deepInBig()
    await watchFrames()
    await win.keyboard.press('Backspace')
    await atTop('Backspace after a typed path')
    // 2. The short folder scrolled to its end in a short window, the long
    // folder, the window tall again, then Backspace: Back hands the list a
    // position the short folder can no longer scroll to.
    const size = await app.evaluate(({ BrowserWindow }) => (globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0]).getSize())
    const setSize = (w, h) =>
      app.evaluate(({ BrowserWindow }, [sw, sh]) => (globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0]).setSize(sw, sh), [w, h])
    await setSize(size[0], 420)
    await sleep(700)
    await win.locator(LIST).focus()
    await win.keyboard.press('End')
    const deep = await win.evaluate((l) => document.querySelector(l).scrollTop, LIST)
    ok(deep > 52, `in a short window the short folder scrolls (${deep}px)`)
    await sleep(800)
    await typePath(win, big)
    ok(await until(async () => sameDir(await shownDir(win), big), 8000), `the long folder, typed in the short window (${await shownDir(win)})`)
    await sleep(800)
    await setSize(size[0], size[1])
    await sleep(700)
    await win.locator(LIST).focus()
    await watchFrames()
    await win.keyboard.press('Backspace')
    const fits = await until(
      async () => sameDir(await shownDir(win), small) && (await win.evaluate((l) => { const n = document.querySelector(l); return n.scrollHeight <= n.clientHeight + 1 }, LIST)),
      4000
    )
    ok(fits, `back in the short folder, which now fits the window (${await shownDir(win)})`)
    await atTop('Backspace to a folder whose saved scroll no longer fits')
    // 3. The owner's way (2026-11-14): the short folder's LAST file open in the
    // viewer, a long folder handed over by a command, then Back to the list.
    await listRow(win, 's16.txt').dblclick()
    ok(await until(async () => (await viewing(win)).includes('s16'), 8000), `s16.txt open in the viewer (${await viewing(win)})`)
    const tabsBefore = await win.locator('[role="tablist"] [role="tab"]').count()
    await handoff(big)
    ok(await until(async () => sameDir(await shownDir(win), big), 8000), `the long folder handed over (${await shownDir(win)}, tabs ${tabsBefore} -> ${await win.locator('[role="tablist"] [role="tab"]').count()})`)
    await deepInBig()
    // Back to the first tab when the hand-over made its own.
    const tabs = await win.locator('[role="tablist"] [role="tab"]').count()
    if (tabs > tabsBefore) {
      await watchFrames()
      await win.locator('[role="tablist"] [role="tab"]').nth(tabsBefore - 1).click()
      await sleep(800)
      await toList(win)
    } else {
      await win.locator(LIST).focus()
      await watchFrames()
      await win.keyboard.press('Backspace')
    }
    await atTop('back to the short folder after its last file was viewed')
    await win.screenshot({ path: join(SHOTS, 'back-short-list.png') })
  } finally {
    await app.close().catch(() => {})
    rmSync(base, { recursive: true, force: true })
  }
}
