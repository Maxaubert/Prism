/** The e2e's scenarios for drag and drop. Run through run.mjs, which holds the order. */
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  carryOver,
  dragFake,
  dragWord,
  explorerTab,
  inZip,
  launch,
  listRow,
  listSpace,
  markedNames,
  NO_INDEX,
  offscreen,
  ok,
  pointOf,
  ROOT,
  setExtraArgs,
  SHOTS,
  sleep,
  startApp,
  switchStyle,
  throughTheWindow,
  toList,
  until,
  viewing,
  writeTabs,
  zipGo,
  zipRow,
  zipRows
} from '../harness.mjs'

export async function dragLabelScenario(fixtures) {
  console.log('the drag label hangs off the cursor')
  // #310 (owner, 2026-10-07): "when you pick up an item with left click drag
  // the label is to its bottom left but also not attached to the cursor ...
  // it should be attached and it should be from the bottom right". The label
  // is an in-page element (internalFileDrag), so its box is read mid-drag
  // against the pointer, in CSS pixels, at three display scales. A REAL press
  // and travel, so the hook's own dragstart takes the drag.
  const dir = join(fixtures, 'draglabel')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, 'folder'), { recursive: true })
  for (const n of ['alpha.txt', 'beta.txt']) writeFileSync(join(dir, n), `drag label ${n}\n`)
  // THE ROW IS PICKED UP (#327; owner, 2026-10-07: "when i pick up an item i
  // wanna pick up the row, essentially not just a label, so i want the icon
  // and so on"). Each read also takes the carried row apart: its icon, name,
  // count, height and look, against the row it came from.
  const badge = (win) =>
    win.evaluate(() => {
      const el = document.querySelector('[data-file-drag-badge]')
      const r = el?.getBoundingClientRect()
      if (!r) return null
      const row = el.querySelector('[data-drag-row]')
      const icon = row?.querySelector('[data-drag-icon]')
      const sig = (n) =>
        !n ? null : n.tagName.toLowerCase() === 'img' ? `img:${n.getAttribute('src')}` : [...n.querySelectorAll('path')].map((p) => p.getAttribute('d')).join('|')
      const seen = getComputedStyle(row ?? el)
      const probe = (css) => {
        const p = document.createElement('div')
        p.style.color = css
        document.body.append(p)
        const v = getComputedStyle(p).color
        p.remove()
        return v
      }
      return {
        left: r.left,
        top: r.top,
        width: r.width,
        height: r.height,
        text: el.textContent ?? '',
        dpr: devicePixelRatio,
        rowText: row?.textContent ?? '',
        name: row?.querySelector('[data-drag-name]')?.textContent ?? null,
        count: row?.querySelector('[data-drag-count]')?.textContent ?? null,
        icon: sig(icon),
        iconSize: icon ? icon.getBoundingClientRect().width : 0,
        rowH: row?.getBoundingClientRect().height ?? 0,
        rowLeft: row?.getBoundingClientRect().left ?? -1,
        rowTop: row?.getBoundingClientRect().top ?? -1,
        font: seen.fontSize,
        bg: seen.backgroundColor,
        shadow: seen.boxShadow,
        wantLine: probe('var(--p-sel-line)')
      }
    })
  /** What the source row draws: each icon's signature, its height and font, its other cells. */
  const sourceOf = (el) =>
    el.evaluate((n) => {
      const row = n.closest('[draggable="true"]') ?? n
      const sig = (s) =>
        s.tagName.toLowerCase() === 'img' ? `img:${s.getAttribute('src')}` : [...s.querySelectorAll('path')].map((p) => p.getAttribute('d')).join('|')
      const nameIcon = [...row.querySelectorAll('svg, img')].find((s) => (s.nextElementSibling?.textContent ?? '').trim())
      return {
        icons: [...row.querySelectorAll('svg, img')].map(sig),
        nameIcon: nameIcon ? sig(nameIcon) : null,
        iconSize: nameIcon ? nameIcon.getBoundingClientRect().width : 0,
        h: row.getBoundingClientRect().height,
        font: getComputedStyle(row).fontSize,
        cells: [...row.querySelectorAll('.browse-column-type, .browse-column-size, .browse-column-modified')]
          .map((c) => (c.textContent ?? '').trim())
          .filter(Boolean)
      }
    })
  /** The commonest colour in a box as drawn (a screenshot decoded in the
   *  page), inset past its edge lines: a row's fill, whatever is written on it. */
  const fillOf = async (win, r) => {
    if (!r) return null
    const png = await win.screenshot({ clip: { x: r.x + 3, y: r.y + 3, width: r.width - 6, height: r.height - 6 } })
    return win.evaluate(async (b64) => {
      const img = new Image()
      img.src = `data:image/png;base64,${b64}`
      await img.decode()
      const c = document.createElement('canvas')
      c.width = img.naturalWidth
      c.height = img.naturalHeight
      const g = c.getContext('2d')
      g.drawImage(img, 0, 0)
      const d = g.getImageData(0, 0, c.width, c.height).data
      const seen = new Map()
      for (let i = 0; i < d.length; i += 4) {
        const k = `${d[i]},${d[i + 1]},${d[i + 2]}`
        seen.set(k, (seen.get(k) ?? 0) + 1)
      }
      return [...seen.entries()].sort((a, b) => b[1] - a[1])[0][0].split(',').map(Number)
    }, png.toString('base64'))
  }
  const rowBox = (el) =>
    el.evaluate((n) => {
      const r = (n.closest('[draggable="true"]') ?? n).getBoundingClientRect()
      return { x: r.left, y: r.top, width: r.width, height: r.height }
    })
  /** Press on `el`, travel to two places, read the label at each, let go with Escape. */
  const carry = async (win, el, what, shot, opts = {}) => {
    const box = await el.boundingBox()
    if (!box) {
      ok(false, `${what}: the row is on screen`)
      return null
    }
    const src = await sourceOf(el)
    let look = null
    if (opts.look) {
      // The pointer off the row first, so no hover is in the sample.
      await win.mouse.move(1, 1)
      await sleep(250)
      look = { source: await fillOf(win, await rowBox(el)), carried: null }
    }
    const from = { x: Math.round(box.x + Math.min(24, box.width / 2)), y: Math.round(box.y + box.height / 2) }
    await win.mouse.move(from.x, from.y)
    await win.mouse.down()
    const seen = []
    for (const [dx, dy] of [[70, 50], [140, 90]]) {
      const at = { x: from.x + dx, y: from.y + dy }
      await win.mouse.move(at.x, at.y, { steps: 8 })
      await sleep(120)
      const b = await badge(win)
      seen.push(b && { ...b, x: at.x, y: at.y, offX: b.left - at.x, offY: b.top - at.y })
    }
    if (look) {
      const r = await win.evaluate(() => {
        const b = document.querySelector('[data-drag-row]')?.getBoundingClientRect()
        return b ? { x: b.left, y: b.top, width: b.width, height: b.height } : null
      })
      look.carried = await fillOf(win, r)
    }
    if (shot) {
      const last = seen[seen.length - 1]
      // Close up, so the carried row can be LOOKED at, not just found.
      if (opts.zoom && last)
        await win.screenshot({
          path: join(SHOTS, shot),
          clip: { x: Math.max(0, last.x - 160), y: Math.max(0, last.y - 110), width: 520, height: 230 }
        })
      else await win.screenshot({ path: join(SHOTS, shot) })
    }
    await win.keyboard.press('Escape')
    await win.mouse.up()
    await sleep(200)
    const [a, b] = seen
    ok(!!a && !!b, `${what}: a label is carried (${a?.text ?? 'none'})`)
    if (!a || !b) return null
    /* ---------- the row, not a label (#327) ---------- */
    ok(!!a.icon && src.icons.includes(a.icon), `${what}: it carries the row's own icon (${a.icon ? 'found' : 'none'})`)
    ok(!src.nameIcon || a.icon === src.nameIcon, `${what}: the icon beside the name, never a chevron`)
    ok(Math.abs(a.iconSize - src.iconSize) <= 0.5, `${what}: at the row's icon size (${a.iconSize} and ${src.iconSize})`)
    ok(Math.abs(a.rowH - src.h) <= 1, `${what}: the row's height (${a.rowH} and ${src.h})`)
    ok(a.font === src.font, `${what}: the row's font size (${a.font} and ${src.font})`)
    ok(/^rgb\(/.test(a.bg) && a.shadow.includes(a.wantLine), `${what}: opaque, with the selection's edge (${a.bg}, ${a.shadow})`)
    if (look) {
      // AS PAINTED, not as a token says (review of #327): the carried row's
      // fill against the marked source row's own pixels, which sit on the
      // list's or the sidebar's ground, not the window's.
      const d = look.carried && look.source ? Math.max(...look.carried.map((v, i) => Math.abs(v - look.source[i]))) : 99
      ok(d <= 3, `${what}: the tint the marked row shows on screen (${look.carried} and ${look.source})`)
    }
    ok(src.cells.every((c) => !a.rowText.includes(c)), `${what}: no type, size or date (${src.cells.join(' / ')} not in "${a.rowText}")`)
    ok(a.rowLeft === a.left && a.rowTop === a.top, `${what}: the row is the corner that hangs off the pointer`)
    ok(
      seen.every((s) => Math.abs(s.height - s.rowH) < 0.5),
      `${what}: what is placed is the row alone, so Move or Copy never moves it (${seen.map((s) => s.height)} and ${a.rowH})`
    )
    if (opts.name) ok(a.name === opts.name, `${what}: it names the row pressed on (${a.name})`)
    ok(a.count === (opts.count ? String(opts.count) : null), `${what}: a count of ${opts.count ?? 'none'} (${a.count})`)
    const near = (o) => o >= 4 && o <= 8
    ok(
      near(a.offX) && near(a.offY),
      `${what}: its top-left corner sits 4 to 8 px right of and below the pointer (${a.offX}, ${a.offY} at dpr ${a.dpr})`
    )
    ok(Math.abs(a.offX - b.offX) < 0.5 && Math.abs(a.offY - b.offY) < 0.5, `${what}: and stays attached as the pointer travels (${b.offX}, ${b.offY})`)
    ok(!(await badge(win)), `${what}: and goes when the drag ends`)
    return a
  }
  for (const scale of [1, 1.5, 2.25]) {
    // Forced at 100% too: this machine runs at 225%, and an unforced window
    // would measure that twice.
    setExtraArgs([`--force-device-scale-factor=${scale}`])
    const { app, win } = await launch(join(dir, 'alpha.txt'))
    try {
      await win.waitForSelector('.browse-viewer-toolbar', { timeout: 10000 })
      await sleep(500)

      /* ---------- the Explorer list ---------- */
      await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
      await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 10000 })
      await win.locator('[data-testid="browse-list"] [data-browse-path$="draglabel"]').dblclick()
      ok(
        await until(async () => (await win.locator('[data-testid="browse-list"] [data-browse-path$=".txt"]').count()) === 2, 10000),
        'the Explorer walked into the folder'
      )
      await sleep(400)
      const row = (n) => win.locator(`[data-testid="browse-list"] [data-browse-path$="${n}"] .browse-name`).first()
      const one = await carry(win, row('alpha.txt'), `${scale * 100}%, a file from the Explorer list`, `drag-label-${scale * 100}.png`, { name: 'alpha.txt' })
      ok(!!one && Math.abs(one.dpr - scale) < 0.01, `the window really is at ${scale * 100}% (${one?.dpr})`)
      ok(!!one && one.text.includes('alpha.txt'), `and the label names the file (${one?.text})`)
      if (scale !== 1) continue
      await carry(win, row('folder'), 'a folder from the Explorer list', null, { name: 'folder' })

      /* ---------- the places panel ---------- */
      const pin = win.locator('.quick-access-pin').first()
      if (await pin.count()) await carry(win, pin, 'a place from the places panel')
      else ok(false, 'the places panel shows a place to drag')

      /* ---------- one row and several, in a dark and a light style ---------- */
      const before = await win.evaluate(() => localStorage.getItem('prism.style'))
      try {
        // Aurora is the default and dark; Paper is light.
        for (const [look, style] of [['dark', 'aurora'], ['light', 'paper']]) {
          await switchStyle(win, style)
          await sleep(500)
          await row('alpha.txt').click()
          await sleep(200)
          await carry(win, row('alpha.txt'), `${look} style (${style}), one row`, `drag-row-${look}-one.png`, {
            name: 'alpha.txt',
            zoom: true,
            look: true
          })
          await row('alpha.txt').click()
          await win.keyboard.down('Control')
          await row('beta.txt').click()
          await row('folder').click()
          await win.keyboard.up('Control')
          await sleep(200)
          const marked = await win.locator('[data-testid="browse-list"] .browse-row[data-selected]').count()
          ok(marked === 3, `${look}: three rows are marked (${marked})`)
          const many = await carry(win, row('beta.txt'), `${look}: three marked items, picked up by beta.txt`, `drag-row-${look}-many.png`, {
            name: 'beta.txt',
            count: marked,
            zoom: true,
            look: true
          })
          ok(!!many && !/items/.test(many.text), `${look}: one row and a count, not "3 items" (${many?.text})`)
          // An UNMARKED row pressed while others are marked carries itself
          // alone (review of #327): its own name and no count.
          await row('alpha.txt').click()
          await win.keyboard.down('Control')
          await row('folder').click()
          await win.keyboard.up('Control')
          await sleep(200)
          await carry(win, row('beta.txt'), `${look}: alpha and folder marked, beta.txt pressed`, null, { name: 'beta.txt' })
        }
      } finally {
        await switchStyle(win, before)
      }
    } finally {
      await app.close()
      setExtraArgs([])
    }
    await sleep(900)
  }
}

/** Press on `el`, carry it inside the window, then out past the left edge.
 *  Answers whether the row was carried, whether it was still carried at
 *  x = 3 (just inside the 2 px margin, `atMargin`), and after leaving. */
async function carryOut(win, el, { beforeLeave, margin = false } = {}) {
  const box = await el.boundingBox()
  if (!box) return { carried: false, after: false, atMargin: false }
  const from = { x: Math.round(box.x + Math.min(24, box.width / 2)), y: Math.round(box.y + box.height / 2) }
  const badge = () => win.evaluate(() => !!document.querySelector('[data-file-drag-badge]'))
  await win.mouse.move(from.x, from.y)
  await win.mouse.down()
  await win.mouse.move(from.x + 60, from.y + 30, { steps: 8 })
  await sleep(150)
  const carried = await badge()
  if (beforeLeave) await beforeLeave()
  let atMargin = false
  if (margin) {
    await win.mouse.move(3, from.y + 30, { steps: 10 })
    await sleep(300)
    atMargin = await badge()
  }
  await win.mouse.move(-20, from.y + 30, { steps: 10 })
  await sleep(300)
  const after = await badge()
  await win.mouse.up()
  await sleep(200)
  return { carried, after, atMargin }
}

export async function dragOutRowScenario(fixtures) {
  console.log('drag out of Prism: Explorer rows (#103)')
  const dir = join(fixtures, 'dragout-rows')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, 'folder'), { recursive: true })
  for (const n of ['a.txt', 'b.txt', 'c.txt', 'anchor.txt']) writeFileSync(join(dir, n), `drag out ${n}\n`)
  const { app, win } = await launch(join(dir, 'anchor.txt'))
  try {
    await toList(win)
    await listRow(win, 'a.txt').waitFor({ timeout: 10000 })
    await sleep(400)
    ok((await dragFake.calls(app)) !== null, 'main has the drag-out fake under --e2e')
    await dragFake.clear(app)
    const name = (n) => listRow(win, n).locator('.browse-name-text')

    /* ---------- one row ---------- */
    let edgeCalls = null
    const one = await carryOut(win, name('a.txt'), {
      margin: true,
      beforeLeave: async () => {
        edgeCalls = (await dragFake.calls(app)).length
      }
    })
    ok(one.carried, 'a row is carried inside the window first')
    ok(one.atMargin && edgeCalls === 0, 'just inside the 2 px margin the carry is still the in-app one')
    ok(!one.after, 'at the window edge the carried row goes (the carry ended quietly)')
    ok((await dragFake.inFlight(app)) === null, 'the release ends the drag: nothing is left in flight')
    let calls = await dragFake.calls(app)
    ok(calls.length === 1, `main was asked for one OS drag (${calls.length})`)
    ok(calls[0]?.paths?.length === 1 && calls[0].paths[0].toLowerCase() === join(dir, 'a.txt').toLowerCase(), `with the row's path (${calls[0]?.paths})`)
    ok(calls[0]?.iconEmpty === false, 'and an icon that is not empty')
    ok(calls[0]?.cargo?.kind === 'files', 'the cargo is files')
    await dragFake.end(app)
    for (const n of ['a.txt', 'b.txt', 'c.txt']) ok(existsSync(join(dir, n)), `no file moved (${n})`)

    /* ---------- a three-row selection ---------- */
    await dragFake.clear(app)
    await name('a.txt').click()
    await name('b.txt').click({ modifiers: ['Control'] })
    await name('c.txt').click({ modifiers: ['Control'] })
    await sleep(200)
    const three = await carryOut(win, name('b.txt'))
    ok(three.carried && !three.after, 'a selection is carried, then handed off at the edge')
    calls = await dragFake.calls(app)
    const got = (calls[0]?.paths ?? []).map((p) => basename(p).toLowerCase()).sort()
    ok(calls.length === 1 && got.join(',') === 'a.txt,b.txt,c.txt', `the OS drag carries all three (${got})`)
    await dragFake.end(app)
    for (const n of ['a.txt', 'b.txt', 'c.txt']) ok(existsSync(join(dir, n)), `still no file moved (${n})`)

    /* ---------- a pin carries an order, never files: no hand-off ---------- */
    await dragFake.clear(app)
    const pin = win.locator('section[aria-label="Quick access"] .quick-access-pin').first()
    if (await pin.count()) {
      const p = await carryOut(win, pin)
      ok(p.carried, 'a Quick access pin is carried inside the window')
      ok((await dragFake.calls(app)).length === 0, 'and never handed to Windows at the edge')
    } else ok(false, 'a Quick access pin to carry')
    await win.mouse.up().catch(() => {})

    /* ---------- inside the window nothing changed ---------- */
    // The in-app carry still drops onto a folder (a move), the old way.
    await dragFake.clear(app)
    await win.locator('[data-testid="browse-list"] .browse-row').first().click()
    await name('c.txt').dragTo(listRow(win, 'folder'))
    await until(async () => existsSync(join(dir, 'folder', 'c.txt')), 8000, 100)
    ok(existsSync(join(dir, 'folder', 'c.txt')) && !existsSync(join(dir, 'c.txt')), 'a drop on a folder inside the window still moves')
    ok((await dragFake.calls(app)).length === 0, 'and starts no OS drag')
  } finally {
    await dragFake.end(app).catch(() => {})
    await app.close()
  }
}

export async function dragOutMemberScenario(fixtures) {
  console.log('drag out of Prism: archive members (#103)')
  const dir = join(fixtures, 'dragout-zip')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'anchor.txt'), 'stay')
  const AdmZip = (await import('adm-zip')).default
  const zip = new AdmZip()
  const bytes = Buffer.from('carried out of the zip by an OS drag')
  zip.addFile('small.txt', bytes)
  zip.addFile('docs/inner/deep.txt', Buffer.from('a folder carried whole'))
  // Over the 64 MB budget by its listed size; zeros, so the fixture is tiny.
  zip.addFile('big.bin', Buffer.alloc(65 * 1024 * 1024))
  const zipPath = join(dir, 'members.zip')
  zip.writeZip(zipPath)
  const { app, win } = await launch(join(dir, 'anchor.txt'))
  try {
    await inZip(win, zipPath)
    const member = (n) => win.locator('[data-testid="browse-list"] .browse-row', { hasText: n }).first().locator('.browse-name-text')
    await member('small.txt').waitFor({ timeout: 10000 })
    await dragFake.clear(app)

    /* ---------- a small member: extracted on the press, handed off ---------- */
    const r = await carryOut(win, member('small.txt'), {
      beforeLeave: () => until(async () => (await dragFake.prepared(app)).some((p) => /small\.txt$/i.test(p)), 8000, 100)
    })
    ok(r.carried && !r.after, 'a member is carried, then handed off at the edge')
    const calls = await dragFake.calls(app)
    const p = calls[0]?.paths?.[0] ?? ''
    ok(calls.length === 1 && /small\.txt$/i.test(p), `the OS drag carries the member's temp copy (${p})`)
    ok(/[\\/]prism-members[\\/]/i.test(p), "under the run's member folder")
    ok(existsSync(p) && readFileSync(p).equals(bytes), "with the member's own bytes")
    ok(calls[0]?.cargo?.kind === 'members' && calls[0].cargo.entries?.[0] === 'small.txt', 'and the cargo is the member')
    await dragFake.end(app)

    /* ---------- a folder member: into the run's member folder, reused ---------- */
    // The temp folder main writes to: <temp>\prism-members\<run>\<slot>\small.txt.
    const tmpRoot = dirname(dirname(dirname(dirname(p))))
    const arcdirs = () => readdirSync(tmpRoot).filter((n) => n.startsWith('prism-arcdir-')).length
    const arcBefore = arcdirs()
    await dragFake.clear(app)
    const folderRow = win.locator('[data-testid="browse-list"] .browse-row', { hasText: 'docs' }).first().locator('.browse-name-text')
    const f = await carryOut(win, folderRow, {
      beforeLeave: () => until(async () => (await dragFake.prepared(app)).some((p) => /[\\/]docs$/i.test(p)), 8000, 100)
    })
    ok(f.carried && !f.after, 'a folder member is carried, then handed off')
    const fp = (await dragFake.calls(app))[0]?.paths?.[0] ?? ''
    ok(/[\\/]prism-members[\\/]/i.test(fp) && /[\\/]docs$/i.test(fp), `the folder's copy is in the run's member folder, cleaned at quit (${fp})`)
    ok(existsSync(join(fp, 'inner', 'deep.txt')), 'with its shape intact')
    await dragFake.end(app)
    await dragFake.clear(app)
    // A plain click on the folder row is a press too: it must leave nothing behind.
    await folderRow.click()
    await sleep(600)
    const again = await carryOut(win, folderRow, { beforeLeave: () => sleep(600) })
    ok(again.carried && !again.after, 'pressed again, the folder hands off again')
    ok(((await dragFake.calls(app))[0]?.paths?.[0] ?? '') === fp, 'with the same copy, reused while the zip is unchanged')
    ok(arcdirs() === arcBefore, `no prism-arcdir- folder is left in temp by the presses (${arcBefore} then ${arcdirs()})`)
    await dragFake.end(app)

    /* ---------- over the budget: no hand-off, the in-app drag still works ---------- */
    await dragFake.clear(app)
    const big = await carryOut(win, member('big.bin'), { beforeLeave: () => sleep(1200) })
    ok(big.carried, 'an over-budget member is still carried inside the window')
    ok(big.after, 'and at the edge the in-app carry stays: there is nothing to hand off')
    ok((await dragFake.calls(app)).length === 0, 'and no OS drag is asked for (nothing was extracted)')
    ok(!(await dragFake.prepared(app)).some((x) => /big\.bin$/i.test(x)), 'the press extracted nothing over 64 MB')
    rmSync(join(dir, 'big.bin'), { force: true })
    await throughTheWindow(win, 'an over-budget member dropped on a folder', 'members.zip', () =>
      member('big.bin').dragTo(win.locator(`.browse-crumb button[data-crumb-path="${dir.replace(/\\/g, '\\\\')}"]`))
    )
    ok(existsSync(join(dir, 'big.bin')), 'dropped on a folder it extracts there, as before')
  } finally {
    await dragFake.end(app).catch(() => {})
    await app.close()
  }
}

export async function dragOutViewerScenario(fixtures) {
  console.log('drag out of Prism: the open file (#103)')
  const dir = join(fixtures, 'dragout-viewer')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const pic = join(dir, 'pic.png')
  copyFileSync(join(ROOT, 'build', 'icon.png'), pic)
  const { app, win } = await launch(pic)
  try {
    await win.waitForSelector('[data-image-layer] img', { timeout: 15000 })
    await sleep(600)
    await dragFake.clear(app)
    const layer = win.locator('[data-image-layer]')

    /* ---------- the picture at fit ---------- */
    const r = await carryOut(win, layer)
    ok(r.carried && !r.after, 'the picture at fit is carried, then handed off at the edge')
    let calls = await dragFake.calls(app)
    ok(calls.length === 1 && calls[0].paths[0]?.toLowerCase() === pic.toLowerCase(), `the OS drag carries the open file (${calls[0]?.paths})`)
    await dragFake.end(app)

    /* ---------- the file name in the viewer's toolbar ---------- */
    await dragFake.clear(app)
    const crumb = win.locator('.browse-viewer-toolbar .browse-file-crumb').first()
    const c = await carryOut(win, crumb)
    ok(c.carried && !c.after, "the file's name in the toolbar is a drag handle too")
    calls = await dragFake.calls(app)
    ok(calls.length === 1 && calls[0].paths[0]?.toLowerCase() === pic.toLowerCase(), `and hands off the open file (${calls[0]?.paths})`)
    await dragFake.end(app)

    /* ---------- zoomed in, a press pans and drags nothing ---------- */
    await dragFake.clear(app)
    await win.locator('[data-image-layer]').hover()
    for (let i = 0; i < 3; i++) await win.keyboard.press('+')
    await sleep(400)
    const zoomed = await carryOut(win, layer)
    ok(!zoomed.carried, 'zoomed in, the same press pans: nothing is carried')
    ok((await dragFake.calls(app)).length === 0, 'and no OS drag is asked for')
    ok(existsSync(pic), 'the picture is where it was')
  } finally {
    await dragFake.end(app).catch(() => {})
    await app.close()
  }
}

export async function dropBackScenario(fixtures) {
  console.log('drops into Prism: copy from Windows, move for its own (#103)')
  // No OS drag here either: the drop side is simulated. Real File objects
  // (a hidden input filled by Playwright, so webUtils.getPathForFile knows
  // their paths) in a DataTransfer, dispatched on a folder row. The OS
  // drag's record is main's own start message, sent through the fake.
  const dir = join(fixtures, 'dropback')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, 'into'), { recursive: true })
  const outside = join(dir, 'outside')
  mkdirSync(outside, { recursive: true })
  writeFileSync(join(dir, 'anchor.txt'), 'stay')
  for (const n of ['mine.txt', 'theirs.txt', 'other.txt', 'decoy.txt', 'tabcopy.txt', 'tabmove.txt', 'zcopy.txt', 'zmove.txt', 'shown.txt', 'member.txt', 'ctrlcopy.txt'])
    writeFileSync(join(outside, n), `drop back ${n}\n`)
  const AdmZip = (await import('adm-zip')).default
  const zipPath = join(dir, 'box.zip')
  {
    const z = new AdmZip()
    z.addFile('sub/keep.txt', Buffer.from('keep'))
    z.addFile('member.txt', Buffer.from('the member, out of the zip'))
    z.writeZip(zipPath)
  }
  // A zip main is still rewriting has no end header yet: read it as empty
  // ("not yet") so until() keeps waiting instead of the scenario crashing.
  const zipNames = () => {
    try {
      return new AdmZip(zipPath).getEntries().map((e) => e.entryName)
    } catch {
      return []
    }
  }
  const { app, win } = await launch(join(dir, 'anchor.txt'))
  const INTO = '[data-testid="browse-list"] [data-browse-path$="\\\\into" i]'
  /** Drop `paths` (real files) on the element `target` names (the `into` row
   *  by default), as Windows delivers a drop. */
  const drop = async (paths, target = INTO, overOnly = false, ctrl = false) => {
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
    return win.evaluate(([sel, only, withCtrl]) => {
      const input = document.getElementById('e2e-drop-input')
      const dt = new DataTransfer()
      for (const f of input.files) dt.items.add(f)
      // What Electron's OS drag offers (copy and link); Explorer adds move.
      dt.effectAllowed = 'copyLink'
      const row = sel === 'window' ? document.body : document.querySelector(sel)
      if (!row) return null
      const r = row.getBoundingClientRect()
      const opts = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + 20, clientY: r.top + r.height / 2, ctrlKey: withCtrl }
      row.dispatchEvent(new DragEvent('dragenter', opts))
      // What the target says the drop would do, caught as it is set: a
      // page-made DataTransfer does not keep it past its event.
      let effect = null
      Object.defineProperty(dt, 'dropEffect', {
        configurable: true,
        get: () => effect ?? 'none',
        set: (v) => {
          effect = v
        }
      })
      const over = new DragEvent('dragover', opts)
      row.dispatchEvent(over)
      if (!over.defaultPrevented) effect = `${effect} (not taken)`
      if (!only) row.dispatchEvent(new DragEvent('drop', opts))
      input.remove()
      return { effect, files: dt.files.length }
    }, [target, overOnly, ctrl])
  }
  /** Main's record of an OS drag, as if Prism's own drag had left a window. */
  const own = async (paths, cargo) => {
    ok(!!(await dragFake.start(app, paths, cargo)), 'the fake broadcast an OS drag record')
    await sleep(300)
  }
  /** The record ended, and the renderer's grace for the end message past. */
  const ended = async () => {
    await dragFake.end(app)
    await sleep(1800)
  }
  try {
    await toList(win)
    await listRow(win, 'into').waitFor({ timeout: 10000 })
    await sleep(400)

    /* ---------- no record: from Windows, a COPY (D3) ---------- */
    const d1 = await drop([join(outside, 'theirs.txt')])
    ok(d1?.files === 1, `a real file is dropped (${JSON.stringify(d1)})`)
    ok(d1?.effect === 'copy', `a drag Windows carries shows Copy (${d1?.effect})`)
    await until(async () => existsSync(join(dir, 'into', 'theirs.txt')), 8000, 100)
    ok(existsSync(join(dir, 'into', 'theirs.txt')), 'a file dropped from Windows lands in the folder')
    ok(existsSync(join(outside, 'theirs.txt')), 'AS A COPY: the source stays where it was')

    /* ---------- a matching record: Prism's own cargo, a MOVE (D4) ---------- */
    const rec = await dragFake.start(app, [join(outside, 'mine.txt')])
    ok(!!rec, 'the fake broadcast an OS drag record')
    await sleep(300)
    await drop([join(outside, 'mine.txt')])
    await until(async () => existsSync(join(dir, 'into', 'mine.txt')), 8000, 100)
    ok(existsSync(join(dir, 'into', 'mine.txt')) && !existsSync(join(outside, 'mine.txt')), "Prism's own drag dropped back MOVES the file")
    await dragFake.end(app)
    await sleep(1800) // past the renderer's grace for the end message

    /* ---------- its own cargo with Ctrl held at the drop: a COPY (#70 D11) ---------- */
    await own([join(outside, 'ctrlcopy.txt')])
    await drop([join(outside, 'ctrlcopy.txt')], INTO, false, true)
    await until(async () => existsSync(join(dir, 'into', 'ctrlcopy.txt')), 8000, 100)
    ok(existsSync(join(dir, 'into', 'ctrlcopy.txt')), 'Ctrl on a drop from another Prism window lands the file')
    await sleep(400)
    ok(existsSync(join(outside, 'ctrlcopy.txt')), 'AS A COPY: the source stays where it was')
    await ended()

    /* ---------- a record for OTHER paths: a COPY, never the recorded file ---------- */
    await dragFake.start(app, [join(outside, 'decoy.txt')])
    await sleep(300)
    await drop([join(outside, 'other.txt')])
    await until(async () => existsSync(join(dir, 'into', 'other.txt')), 8000, 100)
    ok(existsSync(join(dir, 'into', 'other.txt')) && existsSync(join(outside, 'other.txt')), 'a drop that is not the recorded drag is a copy')
    await sleep(500)
    ok(existsSync(join(outside, 'decoy.txt')) && !existsSync(join(dir, 'into', 'decoy.txt')), 'and the recorded files never move (the old wrong-file move)')
    await ended()

    /* ---------- Prism's own drag over its own folder shows nothing to drop ---------- */
    // The folder itself carried back over its own row: a dragover cannot read the
    // dropped paths, so the record says it is Prism's own (only the dragover is sent).
    await own([join(dir, 'into')])
    const self = await drop([join(outside, 'decoy.txt')], INTO, true)
    ok(/^none/.test(String(self?.effect)), `its own folder carried back over itself shows nothing to drop (${self?.effect})`)
    await ended()

    /* ---------- members come back as members: extracted from the archive ---------- */
    await own([join(outside, 'member.txt')], { kind: 'members', archive: zipPath, entries: ['member.txt'] })
    await drop([join(outside, 'member.txt')])
    await until(async () => existsSync(join(dir, 'into', 'member.txt')), 10000, 100)
    ok(
      existsSync(join(dir, 'into', 'member.txt')) && readFileSync(join(dir, 'into', 'member.txt'), 'utf8') === 'the member, out of the zip',
      'a member dragged back is extracted from its archive, not copied from the temp file'
    )
    ok(existsSync(join(outside, 'member.txt')), 'and the temp copy is left alone')
    await ended()

    /* ---------- onto a tab: from Windows a COPY (D3), its own a MOVE (D4) ---------- */
    const TAB = `[data-tab][data-folder-drop="${dir.replace(/\\/g, '\\\\')}" i]`
    ok((await win.locator(TAB).count()) > 0, 'the tab of the folder is a drop target')
    await drop([join(outside, 'tabcopy.txt')], TAB)
    await until(async () => existsSync(join(dir, 'tabcopy.txt')), 8000, 100)
    ok(existsSync(join(dir, 'tabcopy.txt')) && existsSync(join(outside, 'tabcopy.txt')), 'a file from Windows dropped on a tab is copied in')
    await own([join(outside, 'tabmove.txt')])
    await drop([join(outside, 'tabmove.txt')], TAB)
    await until(async () => existsSync(join(dir, 'tabmove.txt')), 8000, 100)
    ok(existsSync(join(dir, 'tabmove.txt')) && !existsSync(join(outside, 'tabmove.txt')), "Prism's own drag dropped on a tab moves")
    await ended()

    /* ---------- on the window: its own file opens, as a row dropped there does ---------- */
    await own([join(outside, 'shown.txt')])
    await drop([join(outside, 'shown.txt')], 'window')
    await until(async () => (await viewing(win)).includes('shown.txt'), 8000, 100)
    ok((await viewing(win)).includes('shown.txt'), `Prism's own file dropped on the window opens (${await viewing(win)})`)
    ok(existsSync(join(outside, 'shown.txt')), 'and nothing moved')
    await ended()

    /* ---------- into a zip in the Explorer: a copy from Windows, a move for its own ---------- */
    await inZip(win, zipPath)
    const SUB = '[data-testid="browse-list"] [data-browse-path$="\\\\sub" i]'
    await win.locator(SUB).first().waitFor({ timeout: 10000 })
    await drop([join(outside, 'zcopy.txt')], SUB)
    await until(async () => zipNames().includes('sub/zcopy.txt'), 10000, 150)
    ok(zipNames().includes('sub/zcopy.txt') && existsSync(join(outside, 'zcopy.txt')), `from Windows into a zip folder: added, the source stays (${zipNames()})`)
    await own([join(outside, 'zmove.txt')])
    await drop([join(outside, 'zmove.txt')], SUB)
    await until(async () => zipNames().includes('sub/zmove.txt'), 10000, 150)
    ok(zipNames().includes('sub/zmove.txt'), `its own file into a zip folder is added (${zipNames()})`)
    await until(async () => !existsSync(join(outside, 'zmove.txt')), 5000, 100)
    ok(!existsSync(join(outside, 'zmove.txt')), 'and moved: the source is gone')
    await ended()
    ok((await dragFake.inFlight(app)) === null, 'nothing is left in flight')
  } finally {
    await dragFake.end(app).catch(() => {})
    await app.close()
  }
}

export async function dragScenario(fixtures) {
  console.log('drag and drop')
  // #70: a row dragged onto a folder MOVES; a member dragged out of an archive
  // onto a sidebar folder EXTRACTS there. Both assert on the real filesystem.
  const box = join(fixtures, 'dragbox')
  rmSync(join(box, 'into', 'movable.txt'), { force: true })
  if (!existsSync(join(box, 'movable.txt'))) writeFileSync(join(box, 'movable.txt'), 'drag me')
  {
    const { app, win } = await launch(join(box, 'anchor.txt'))
    // The Explorer's rows, by the NAME: since the sweep (#257) a press on a
    // row's blank space draws the rectangle, and a locator's centre is that
    // blank space on a wide row.
    const row = (n) => win.locator(`[data-testid="browse-list"] [data-browse-path$="\\\\${n}" i] .browse-name-text`).first()
    try {
      await toList(win, 15000)
      await listRow(win, 'movable.txt').waitFor({ timeout: 10000 })
      await sleep(500)
      // THE HOVERED FOLDER IS MARKED IN GREY (#140): a fill and no accent
      // ring, since the accent means selected. Read mid-drag, with the pointer
      // held over the folder's row, and then let go: a real drop.
      const from = await row('movable.txt').boundingBox()
      const onto = await listRow(win, 'into').boundingBox()
      await win.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
      await win.mouse.down()
      await win.mouse.move(onto.x + onto.width / 2, onto.y + onto.height / 2, { steps: 12 })
      await sleep(250)
      const overInto = await win.evaluate(() => {
        const row = document.querySelector('[data-testid="browse-list"] [data-browse-path$="\\\\into" i]')
        if (!row) return null
        const marked = row.hasAttribute('data-drag-over') ? row : row.querySelector('[data-drag-over]')
        const cs = getComputedStyle(marked ?? row)
        return { drop: !!marked, shadow: cs.boxShadow, bg: cs.backgroundColor }
      })
      await win.mouse.up()
      ok(overInto?.drop === true, 'a drag over a folder row marks that row')
      ok(overInto?.shadow === 'none', `and the mark is a fill, with no ring (${overInto?.shadow})`)
      ok(
        !!overInto && overInto.bg !== 'rgba(0, 0, 0, 0)' && overInto.bg !== 'transparent',
        `the marked folder is filled (${overInto?.bg})`
      )
      await win.waitForFunction(
        () => !document.querySelector('[data-testid="browse-list"] [data-browse-path$="\\\\movable.txt" i]'),
        null,
        { timeout: 8000 }
      )
      ok(existsSync(join(box, 'into', 'movable.txt')), 'the file really moved into the folder')
      ok(!existsSync(join(box, 'movable.txt')), 'and left where it was')
      // THE DROP RING CLEARS (2026-09-03): a row's drop handler stops
      // propagation, and the window-level clear used to live in the bubble
      // phase, so the accent ring around the viewer stayed up until restart.
      await sleep(300)
      const ringLeft = await win.evaluate(
        () => !!document.querySelector('main .ring-2.ring-inset, [class*="ring-[var(--p-accent)]"]')
      )
      ok(!ringLeft, 'and the drop ring around the viewer is gone')

      // Undo (2026-08-22) puts it back, and redo sends it again.
      await win.locator('[data-testid="browse-list"] .browse-row').first().click()
      await win.keyboard.press('Control+z')
      await win.waitForFunction(() => /Undid/.test(document.body.textContent ?? ''), null, { timeout: 6000 })
      await sleep(900)
      ok(existsSync(join(box, 'movable.txt')), 'Ctrl+Z moved it back')
      ok(!existsSync(join(box, 'into', 'movable.txt')), 'and it left the folder again')
      await win.keyboard.press('Control+y')
      await sleep(1200)
      ok(existsSync(join(box, 'into', 'movable.txt')), 'Ctrl+Y sent it back in')

      // DROPPING ON A CRUMB moves into that folder (the tree's "drop on a
      // file means beside it" went with the tree, 2026-10-26). The file is
      // inside `into` at this point, so open it and drag back OUT onto the
      // crumb of the folder above.
      await listRow(win, 'into').dblclick()
      await listRow(win, 'movable.txt').waitFor({ timeout: 8000 })
      await sleep(400)
      await row('movable.txt').dragTo(win.locator(`.browse-crumb button[data-crumb-path="${box.replace(/\\/g, '\\\\')}"]`))
      await sleep(1400)
      ok(existsSync(join(box, 'movable.txt')), 'dropping on a crumb moves into that folder')
      ok(
        (await win.locator('.browse-toolbar nav.browse-path').getAttribute('data-path')) === join(box, 'into'),
        'and the list stayed on the folder it was in'
      )
    } finally {
      await app.close()
    }
  }
  await sleep(900)
  // MOVING THE FILE YOU ARE WATCHING (#127). A film being played is a file
  // Prism holds open, and Windows refuses to move a file anything holds
  // (MEASURED: EBUSY). Prism lets go first, moves, and follows the film to
  // where it landed at the second it was at, still playing.
  {
    const film = join(box, 'watching.mp4')
    const { app, win } = await launch(film)
    try {
      await win.waitForSelector('video', { timeout: 10000 })
      await win.evaluate(() => {
        const v = document.querySelector('video')
        v.muted = true
        void v.play().catch(() => {})
      })
      await win.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > 0.6, null, { timeout: 10000 })
      // The film is in the viewer; its folder is behind it. Back to the list
      // and drag the row (the tree it was dragged from went with the projects,
      // 2026-10-26); the viewer tab still holds the film.
      await toList(win)
      await listRow(win, 'watching.mp4').locator('.browse-name-text').dragTo(listRow(win, 'into'))
      // Prism lets go of the film, waits for Windows, then moves it.
      await until(async () => existsSync(join(box, 'into', 'watching.mp4')), 12000, 100)
      ok(existsSync(join(box, 'into', 'watching.mp4')) && !existsSync(film), 'the film you are watching really moved into the folder')
      ok(!/could not be moved/.test((await win.locator('body').textContent()) ?? ''), 'and nothing complained')
    } finally {
      await app.close()
    }
  }
  await sleep(900)
  // THE OWNER'S REAL CASE: a Dolby film, whose sound is an ffmpeg of Prism's
  // own decoding the file beside the picture. That ffmpeg holds the file
  // with the CRT's share mode, and letting the element go is not enough.
  {
    const film = join(box, 'dolby-watching.mkv')
    const { app, win } = await launch(film)
    try {
      await win.waitForSelector('video', { timeout: 10000 })
      await win.evaluate(() => {
        const v = document.querySelector('video')
        v.muted = true
        void v.play().catch(() => {})
      })
      await win.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > 0.6, null, { timeout: 10000 })
      await win.waitForFunction(() => !!document.querySelector('audio[src^="fsaudio:"]'), null, { timeout: 10000 }).catch(() => {})
      const sidecar = await win.evaluate(() => !!document.querySelector('audio[src^="fsaudio:"]'))
      ok(sidecar, 'the Dolby sound is on through the sidecar decoder')
      await toList(win)
      await listRow(win, 'dolby-watching.mkv').locator('.browse-name-text').dragTo(listRow(win, 'into'))
      await until(async () => existsSync(join(box, 'into', 'dolby-watching.mkv')), 12000, 100)
      const body = (await win.locator('body').textContent()) ?? ''
      ok(existsSync(join(box, 'into', 'dolby-watching.mkv')) && !existsSync(film), `the Dolby film you are watching really moved${/could not be moved/.test(body) ? ' (but Prism said: ' + body.match(/could not be moved[^.]*\./)?.[0] + ')' : ''}`)
    } finally {
      await app.close()
    }
  }
  await sleep(900)
  // Out of the archive, onto a folder in the sidebar.
  const out = join(fixtures, 'zips', 'out')
  rmSync(join(out, 'carry.txt'), { force: true })
  {
    const { app, win } = await launch(join(fixtures, 'zips', 'dragzip.zip'))
    try {
      // Inside the zip in the Explorer (#300), a member row dragged onto a
      // folder's crumb outside the zip extracts there. The drag used to show
      // NOTHING while it extracted (#166): it is the same window now as every
      // other way of extracting.
      await inZip(win, join(fixtures, 'zips', 'dragzip.zip'))
      const dropAt = Date.now()
      await throughTheWindow(win, 'a member dragged out onto a folder', 'dragzip.zip', () =>
        win
          .locator('[data-testid="browse-list"] .browse-row', { hasText: 'carry.txt' })
          .first()
          .locator('.browse-name-text')
          .dragTo(win.locator(`.browse-crumb button[data-crumb-path="${join(fixtures, 'zips').replace(/\\/g, '\\\\')}"]`))
      )
      ok(existsSync(join(fixtures, 'zips', 'carry.txt')), `a member dragged out of the zip landed in the folder (${Date.now() - dropAt} ms)`)
      // A FOLDER dragged onto the tab strip opens as a tab of its own. The
      // zip is behind us: the list is in the zips folder again. Its address is
      // the zip's parent, so this is the way out too: the zip is marked and
      // its preview opens (#334). The extraction's landing mark must win that
      // (`selectionMoved`): judged in the same commit, the way-out open took
      // the selection back to the zip (1 run in 38).
      await zipGo(win, join(fixtures, 'zips'), async () => (await listRow(win, 'out').count()) === 1)
      await listRow(win, 'out').waitFor({ timeout: 10000 })
      // WHAT THE EXTRACTION WROTE IS MARKED (#70, #101): the drag's own
      // extraction names what landed, so the list showing it marks the row.
      ok(
        await until(
          async () => (await markedNames(win)).includes('carry.txt'),
          8000,
          150
        ),
        `and the extracted file is marked in the list (${await markedNames(win)})`
      )
      rmSync(join(fixtures, 'zips', 'carry.txt'), { force: true })
      const tabsBefore = await win.locator('[role="tablist"] [data-tab-role]:not([data-pinned]) [role="tab"]').count()
      // Aimed at the EMPTY space after the +, which is where a drop is
      // naturally made and where the window-drag region used to swallow it.
      const strip = await win.locator('[role="tablist"]').boundingBox()
      await listRow(win, 'out')
        .locator('.browse-name-text')
        .dragTo(win.locator('[role="tablist"]'), {
          targetPosition: { x: strip.width - 40, y: strip.height / 2 }
        })
      await sleep(1400)
      ok(
        (await win.locator('[role="tablist"] [data-tab-role]:not([data-pinned]) [role="tab"]').count()) === tabsBefore + 1,
        'a folder dropped on the tab strip opens a tab'
      )
    } finally {
      await app.close()
    }
  }
  // This scenario runs two apps back to back; give the single-instance lock
  // the same breathing room the runner leaves between scenarios, or the next
  // launch forwards its file to a window that is already going away.
  await sleep(900)
}

/** A 7z of `files` ({ name: text }) at `path`, by the bundled 7-Zip. */
function make7z(path, files) {
  const src = `${path}.src`
  rmSync(src, { recursive: true, force: true })
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(src, name)), { recursive: true })
    writeFileSync(join(src, name), text)
  }
  execFileSync(join(ROOT, 'vendor', '7zip', '7z.exe'), ['a', '-t7z', path, join(src, '*')], { windowsHide: true, stdio: 'ignore' })
  rmSync(src, { recursive: true, force: true })
}

/* ---------- DRAG IN THE EXPLORER: move, copy, add, extract (#70) ----------
 * Owner approved the spec "as recommended", 2026-11-01
 * (docs/superpowers/specs/2026-11-01-drag-move-spec.md). One rule
 * everywhere, Windows' rule: a plain drag moves on the same drive and copies
 * to another, Ctrl copies, Shift moves; onto a zip it adds; zip members
 * extract, move inside their zip, or copy into another. Every drag below is a
 * REAL press and travel (the in-app carry), and the word under the carried
 * row is read mid-drag, then checked against what the drop really did. */
export async function dragCopyScenario(fixtures) {
  console.log('drag: Ctrl copies, Shift moves, the word says which (#70)')
  const dir = join(fixtures, 'dragcopy')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, 'into'), { recursive: true })
  for (const n of ['anchor.txt', 'a.txt', 'b.txt', 'c.txt']) writeFileSync(join(dir, n), `drag copy ${n}\n`)
  const { app, win } = await launch(join(dir, 'anchor.txt'))
  const name = (n) => listRow(win, n).locator('.browse-name-text')
  try {
    await toList(win)
    await listRow(win, 'a.txt').waitFor({ timeout: 10000 })
    await sleep(400)
    // Plain over the folder it is in: nothing to do, nothing said.
    ok((await carryOver(win, name('a.txt'), await listSpace(win), { release: 'escape' })) === '', 'a plain drag over its own folder says nothing (no-drop)')
    // Ctrl onto a folder: Copy, and the original stays.
    const w1 = await carryOver(win, name('a.txt'), listRow(win, 'into'), { keys: ['Control'] })
    ok(w1 === 'Copy', `Ctrl over a folder reads Copy (${w1})`)
    ok(await until(async () => existsSync(join(dir, 'into', 'a.txt')), 8000, 100), 'Ctrl+drag copied the file into the folder')
    ok(existsSync(join(dir, 'a.txt')), 'and the original stayed')
    // Ctrl onto ITSELF, or onto another carried row: no-drop, nothing made
    // (#70 review, 2026-11-01). Ctrl is the select toggle too, so a
    // Ctrl+click that wandered a few pixels must not duplicate.
    const self = await carryOver(win, name('a.txt'), name('a.txt'), { keys: ['Control'] })
    ok(self === '', `Ctrl over its own row says nothing (${JSON.stringify(self)})`)
    await name('a.txt').click()
    await name('c.txt').click({ modifiers: ['Control'] })
    const both = await carryOver(win, name('a.txt'), name('c.txt'), { keys: ['Control'] })
    ok(both === '', `Ctrl over another carried row says nothing (${JSON.stringify(both)})`)
    await sleep(800)
    ok(!existsSync(join(dir, 'a (2).txt')) && !existsSync(join(dir, 'c (2).txt')), 'and neither drop made a copy')
    await name('anchor.txt').click()
    // Ctrl onto its OWN folder: a duplicate, "a (2).txt", marked (G10).
    const w2 = await carryOver(win, name('a.txt'), await listSpace(win), { keys: ['Control'] })
    ok(w2 === 'Copy', `Ctrl over its own folder reads Copy (${w2})`)
    ok(await until(async () => existsSync(join(dir, 'a (2).txt')), 8000, 100), 'Ctrl onto its own folder made "a (2).txt"')
    ok(await until(async () => (await markedNames(win)).includes('a (2).txt'), 8000, 150), `and the copy is marked (${await markedNames(win)})`)
    // Ctrl let go mid-drag: Move, and it moves.
    const w3 = await carryOver(win, name('b.txt'), listRow(win, 'into'), { keys: ['Control'], release: 'hold' })
    ok(w3 === 'Copy', `with Ctrl held the word is Copy (${w3})`)
    await win.keyboard.up('Control')
    const at = await pointOf(listRow(win, 'into'))
    await win.mouse.move(at.x + 2, at.y, { steps: 2 })
    await sleep(300)
    const w4 = await dragWord(win)
    ok(w4 === 'Move', `Ctrl let go mid-drag turns it to Move (${w4})`)
    await win.mouse.up()
    ok(await until(async () => existsSync(join(dir, 'into', 'b.txt')) && !existsSync(join(dir, 'b.txt')), 8000, 100), 'and the drop moved it')
    // Shift reads Move.
    const w5 = await carryOver(win, name('c.txt'), listRow(win, 'into'), { keys: ['Shift'], release: 'escape' })
    ok(w5 === 'Move', `Shift reads Move (${w5})`)
    await sleep(300)
    ok(existsSync(join(dir, 'c.txt')) && !existsSync(join(dir, 'into', 'c.txt')), 'and Escape dropped nothing')
  } finally {
    await app.close()
  }
}

export async function dragDriveScenario(fixtures) {
  console.log('drag: another drive copies, Shift moves (#70 D2)')
  if (process.env.CI) {
    console.log('  skip  CI has one volume; the rule itself is held by dropVerb.test.ts')
    return
  }
  const dir = join(fixtures, 'dragdrive')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'anchor.txt'), 'anchor\n')
  writeFileSync(join(dir, 'far.txt'), 'goes nowhere\n')
  const { app, win } = await launch(join(dir, 'anchor.txt'))
  try {
    await toList(win)
    await listRow(win, 'far.txt').waitFor({ timeout: 10000 })
    await sleep(400)
    // A drive in the places panel other than the fixtures' own.
    const home = fixtures.slice(0, 2).toUpperCase()
    const drive = await win.evaluate((h) => {
      const all = [...document.querySelectorAll('.browse-place[data-folder-drop]')].map((e) => e.getAttribute('data-folder-drop') ?? '')
      return all.find((p) => /^[A-Z]:\\?$/i.test(p) && p.slice(0, 2).toUpperCase() !== h) ?? null
    }, home)
    if (!drive) {
      console.log('  skip  this machine shows no second volume in the places panel')
      return
    }
    const place = win.locator(`.browse-place[data-folder-drop="${drive.replace(/\\/g, '\\\\')}"]`).first()
    const from = listRow(win, 'far.txt').locator('.browse-name-text')
    const plain = await carryOver(win, from, place, { release: 'escape' })
    ok(plain === 'Copy', `a plain drag onto ${drive} reads Copy (${plain})`)
    const shift = await carryOver(win, from, place, { keys: ['Shift'], release: 'escape' })
    ok(shift === 'Move', `Shift onto ${drive} reads Move (${shift})`)
    const ctrl = await carryOver(win, from, place, { keys: ['Control'], release: 'escape' })
    ok(ctrl === 'Copy', `Ctrl onto ${drive} reads Copy (${ctrl})`)
    ok(existsSync(join(dir, 'far.txt')), 'and nothing was dropped')
  } finally {
    await app.close()
  }
}

export async function dragZipRowScenario(fixtures) {
  console.log('drag: onto a zip row adds, a 7z row refuses (#70 D6)')
  const AdmZip = (await import('adm-zip')).default
  const dir = join(fixtures, 'dragziprow')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  for (const n of ['anchor.txt', 'a.txt', 'b.txt', 'c.txt']) writeFileSync(join(dir, n), `zip row ${n}\n`)
  const zipPath = join(dir, 'box.zip')
  {
    const z = new AdmZip()
    z.addFile('keep.txt', Buffer.from('keep'))
    z.writeZip(zipPath)
  }
  make7z(join(dir, 'locked.7z'), { 'note.txt': 'in a 7z\n' })
  const names = () => new AdmZip(zipPath).getEntries().map((e) => e.entryName)
  const { app, win } = await launch(join(dir, 'anchor.txt'))
  const name = (n) => listRow(win, n).locator('.browse-name-text')
  try {
    await toList(win)
    await listRow(win, 'box.zip').waitFor({ timeout: 10000 })
    await sleep(400)
    const w1 = await carryOver(win, name('a.txt'), listRow(win, 'box.zip'))
    ok(w1 === 'Move', `a row over a zip row reads Move (${w1})`)
    ok(await until(async () => names().includes('a.txt'), 10000, 150), `dropped on the zip row, it was added (${names()})`)
    ok(await until(async () => !existsSync(join(dir, 'a.txt')), 6000, 100), 'and the original went to the Recycle Bin')
    await sleep(500)
    await win.locator('[data-testid="browse-list"] .browse-row').first().click()
    await win.keyboard.press('Control+z')
    const undid = await until(async () => /Undid/.test((await win.locator('body').textContent()) ?? ''), 6000, 100)
    ok(undid, `Ctrl+Z undid the add (${undid ? 'said so' : 'nothing said'})`)
    // The original first: a member leaves the zip only once its file is back.
    // As long as main gives the restore (its PowerShell has 20 s): on a busy
    // PC it took past the old 15 s once and the file came back after.
    ok(await until(async () => existsSync(join(dir, 'a.txt')), 22000, 150), 'the original came back from the Recycle Bin')
    ok(await until(async () => !names().includes('a.txt'), 10000, 150), `and it left the zip (${names()})`)
    // The undo is over only when its row is back in the LIST and marked (the
    // inverse's last step). The file is on disk before the list has re-read:
    // a drag aimed then measured the rows without a.txt, and the row a.txt
    // pushed in moved everything down a row under the press: Ctrl carried
    // anchor.txt (or a.txt) onto b.txt or a row before it, never b.txt onto
    // the zip, so the word was '' or a duplicate's Copy and the zip got nothing.
    ok(await until(async () => (await markedNames(win)).includes('a.txt'), 10000, 150), `and it is back in the list, marked (${await markedNames(win)})`)
    const w2 = await carryOver(win, name('b.txt'), listRow(win, 'box.zip'), { keys: ['Control'] })
    ok(w2 === 'Copy', `Ctrl over a zip row reads Copy (${w2})`)
    ok(await until(async () => names().includes('b.txt'), 10000, 150), 'Ctrl added it to the zip')
    await sleep(500)
    ok(existsSync(join(dir, 'b.txt')), 'and the original stayed')
    const w3 = await carryOver(win, name('c.txt'), listRow(win, 'locked.7z'), { release: 'escape' })
    ok(w3 === '', `a 7z row shows no-drop (${JSON.stringify(w3)})`)
    ok((await win.locator('[data-testid="browse-list"] [data-browse-path$="locked.7z" i][data-drag-over]').count()) === 0, 'and is not marked as a target')
  } finally {
    await app.close()
  }
}

export async function dragZipInsideScenario(fixtures) {
  console.log('drag: inside a zip, a move with Keep both, undo and marks (#70 D7, D8)')
  const AdmZip = (await import('adm-zip')).default
  const dir = join(fixtures, 'dragzipinside')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'anchor.txt'), 'anchor\n')
  const zipPath = join(dir, 'inside.zip')
  {
    const z = new AdmZip()
    z.addFile('top.txt', Buffer.from('the top one'))
    z.addFile('other.txt', Buffer.from('the other one'))
    z.addFile('docs/top.txt', Buffer.from('already in docs'))
    z.addFile('sub/keep.txt', Buffer.from('keep'))
    z.writeZip(zipPath)
  }
  // A read while Prism is still writing the zip (EBUSY, or no END header yet)
  // is "not yet", not a crash: `until` asks again.
  const names = () => {
    try {
      return new AdmZip(zipPath).getEntries().map((e) => e.entryName)
    } catch {
      return []
    }
  }
  const { app, win } = await launch(join(dir, 'anchor.txt'))
  const name = (suffix) => zipRow(win, suffix).first().locator('.browse-name-text')
  try {
    await inZip(win, zipPath)
    await zipRow(win, 'other.txt').first().waitFor({ timeout: 10000 })
    await sleep(400)
    // A taken name asks Keep both (D7).
    const w1 = await carryOver(win, name('top.txt'), zipRow(win, '\\docs').first())
    ok(w1 === 'Move', `a member over a folder of its own zip reads Move (${w1})`)
    await win.waitForSelector('[role="dialog"]:has-text("already in the archive")', { timeout: 8000 })
    ok(true, 'a taken name asks')
    await win.locator('[role="dialog"] button', { hasText: 'Keep both' }).click()
    ok(await until(async () => names().includes('docs/top (2).txt') && !names().includes('top.txt'), 10000, 150), `Keep both moved it in as "top (2).txt" (${names()})`)
    // A plain move, then undo and redo (D8).
    await sleep(500)
    const w2 = await carryOver(win, name('other.txt'), zipRow(win, '\\sub').first())
    ok(w2 === 'Move', `reads Move (${w2})`)
    ok(await until(async () => names().includes('sub/other.txt') && !names().includes('other.txt'), 10000, 150), 'the member moved inside the zip')
    await zipRow(win, '\\sub').first().dblclick()
    ok(await until(async () => (await markedNames(win)).includes('other.txt'), 8000, 150), `and it is marked where it landed (${await markedNames(win)})`)
    await win.keyboard.press('Control+z')
    ok(await until(async () => names().includes('other.txt') && !names().includes('sub/other.txt'), 10000, 150), `Ctrl+Z moved it back (${names()})`)
    await win.keyboard.press('Control+y')
    ok(await until(async () => names().includes('sub/other.txt') && !names().includes('other.txt'), 10000, 150), 'Ctrl+Y moved it again')
  } finally {
    await app.close()
  }
}

export async function dragZipToZipScenario(fixtures) {
  console.log('drag: members of one zip into another are copied (#70 D9)')
  const AdmZip = (await import('adm-zip')).default
  const dir = join(fixtures, 'dragziptozip')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'notes.txt'), 'beside the zips\n')
  const a = join(dir, 'a.zip')
  const b = join(dir, 'b.zip')
  {
    const z = new AdmZip()
    z.addFile('one.txt', Buffer.from('from zip a'))
    z.addFile('folder/two.txt', Buffer.from('a folder from zip a'))
    z.writeZip(a)
    const y = new AdmZip()
    y.addFile('keep.txt', Buffer.from('keep'))
    y.writeZip(b)
  }
  const names = (p) => new AdmZip(p).getEntries().map((e) => e.entryName)
  writeTabs({ active: 0, tabs: [explorerTab('fixture-explorer', dir, a, true), explorerTab('zip-b', dir, b, false)] })
  const app = await startApp({ env: NO_INDEX })
  try {
    const win = await app.firstWindow()
    await offscreen(app)
    ok(await until(async () => (await zipRows(win)).some((p) => p.endsWith('one.txt')), 15000), 'the first tab is inside zip A')
    await sleep(400)
    const tabB = win.locator(`[data-tab][data-folder-drop="${b.replace(/\\/g, '\\\\')}" i]`).first()
    const w1 = await carryOver(win, zipRow(win, 'one.txt').first().locator('.browse-name-text'), tabB, { settle: 250 })
    ok(w1 === 'Copy', `a member over another zip's tab reads Copy (${w1})`)
    ok(await until(async () => names(b).includes('one.txt'), 15000, 150), `copied into zip B (${names(b)})`)
    ok(names(a).includes('one.txt'), 'and zip A is unchanged')
    // A FOLDER member too, and nothing is left behind (#70 review,
    // 2026-11-01): the copy stages in the run's member folder and drops the
    // staging folder once added; it used to leave a prism-arcdir-* in temp.
    const arcdirs = () => readdirSync(tmpdir()).filter((n) => n.startsWith('prism-arcdir-')).sort().join('|')
    const stages = () => {
      const root = join(tmpdir(), 'prism-members')
      return existsSync(root)
        ? readdirSync(root, { recursive: true }).filter((f) => /(^|[\\/])zipcopy-[^\\/]*$/.test(String(f))).length
        : 0
    }
    const arcBefore = arcdirs()
    await sleep(600)
    const w2 = await carryOver(win, zipRow(win, '\\folder').first().locator('.browse-name-text'), tabB, { settle: 250 })
    ok(w2 === 'Copy', `a folder member over another zip's tab reads Copy (${w2})`)
    ok(await until(async () => names(b).includes('folder/two.txt'), 15000, 150), `the folder was copied into zip B whole (${names(b)})`)
    ok(names(a).includes('folder/two.txt'), 'and zip A still has it')
    ok(await until(async () => stages() === 0, 5000, 150), `the staging folder is gone (${stages()} left)`)
    ok(arcdirs() === arcBefore, `and no prism-arcdir-* was left in temp (${arcdirs()})`)
  } finally {
    await app.close()
  }
}

export async function dragHoverTabScenario(fixtures) {
  console.log('drag: a background tab held 0.6 s comes to the front (#70 D12)')
  const dir = join(fixtures, 'draghovertab')
  const other = join(fixtures, 'draghovertab-other')
  for (const d of [dir, other]) rmSync(d, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  mkdirSync(join(other, 'deep'), { recursive: true })
  writeFileSync(join(dir, 'notes.txt'), 'here\n')
  writeFileSync(join(dir, 'carried.txt'), 'carry me to the other tab\n')
  writeFileSync(join(other, 'there.txt'), 'there\n')
  writeTabs({ active: 0, tabs: [explorerTab('fixture-explorer', dir, dir, true), explorerTab('other', other, other, false)] })
  const app = await startApp({ env: NO_INDEX })
  try {
    const win = await app.firstWindow()
    await offscreen(app)
    await listRow(win, 'carried.txt').waitFor({ timeout: 15000 })
    await sleep(400)
    const tab = win.locator(`[data-tab][data-folder-drop="${other.replace(/\\/g, '\\\\')}" i]`).first()
    const selected = () => tab.locator('[role="tab"]').getAttribute('aria-selected')
    ok((await selected()) === 'false', 'the other tab starts in the background')
    // Held over the tab, short of 0.6 s: still in the background.
    await carryOver(win, listRow(win, 'carried.txt').locator('.browse-name-text'), tab, { release: 'hold', settle: 250 })
    ok((await selected()) === 'false', 'a quarter second over it does not switch')
    // Wandering ACROSS the tab (its icon, label and close) keeps the wait
    // going (#70 review, 2026-11-01): the carry's leave between its own
    // parts used to restart it. 0.6 s after the tab was reached, but well
    // under 0.6 s after the last crossing, it is in front.
    await sleep(150)
    const tb = await tab.boundingBox()
    const cy = tb.y + tb.height / 2
    await win.mouse.move(tb.x + 6, cy, { steps: 6 })
    await win.mouse.move(tb.x + tb.width - 6, cy, { steps: 10 })
    await win.mouse.move(tb.x + tb.width / 2, cy, { steps: 6 })
    await sleep(350)
    ok((await selected()) === 'true', 'held 0.6 s, crossing its icon and label, it comes to the front')
    await listRow(win, 'deep').waitFor({ timeout: 8000 })
    const deep = await pointOf(listRow(win, 'deep'))
    await win.mouse.move(deep.x, deep.y, { steps: 10 })
    await sleep(300)
    const word = await dragWord(win)
    ok(word === 'Move', `over a folder in its list it reads Move (${word})`)
    await win.mouse.up()
    ok(await until(async () => existsSync(join(other, 'deep', 'carried.txt')) && !existsSync(join(dir, 'carried.txt')), 8000, 100), 'dropped in that tab’s list, it moved there')
  } finally {
    await app.close()
  }
}

export async function dragReadOnlyScenario(fixtures) {
  console.log('drag: a read-only archive shows no-drop and says nothing (#70 G6)')
  const dir = join(fixtures, 'dragreadonly')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'anchor.txt'), 'anchor\n')
  const seven = join(dir, 'locked.7z')
  make7z(seven, { 'top.txt': 'at the top\n', 'inside/note.txt': 'in a 7z\n' })
  const { app, win } = await launch(join(dir, 'anchor.txt'))
  try {
    await inZip(win, seven)
    await zipRow(win, 'top.txt').first().waitFor({ timeout: 10000 })
    await sleep(400)
    const w = await carryOver(win, zipRow(win, 'top.txt').first().locator('.browse-name-text'), zipRow(win, '\\inside').first())
    ok(w === '', `a member over a folder of a 7z shows no-drop (${JSON.stringify(w)})`)
    await sleep(600)
    ok((await win.locator('[role="dialog"]').count()) === 0, 'and the drop says nothing')
    ok((await zipRows(win)).some((p) => p.endsWith('top.txt')), 'and the member stayed where it was')
  } finally {
    await app.close()
  }
}
