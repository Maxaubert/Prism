/** The e2e's scenarios for the sidebar, folder icons and the panels. Run through run.mjs, which holds the order. */
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statfsSync,
  writeFileSync
} from 'node:fs'
import { basename, join } from 'node:path'
import { homedir } from 'node:os'
import { FFMPEG } from '../fixtures.mjs'
import {
  carryOver,
  coatsUnder,
  cssColour,
  DRIVE_STYLE_NAMES,
  explorerAt,
  gotoPref,
  groundAlphaOf,
  handoff,
  HAS_FFMPEG,
  launch,
  launchWith,
  listRow,
  NO_INDEX,
  ok,
  pickStyleSegment,
  settingsPage,
  SHOTS,
  sleep,
  styleKeeper,
  switchStyle,
  toList,
  until,
  ZIP_PNG,
  zipRow
} from '../harness.mjs'

/**
 * The file icons: monochrome everywhere except the zip and the comic.
 *
 * The Settings switch that chose a scheme is HIDDEN (owner, 2026-09-01) and the
 * scheme is pinned to monochrome, so this asserts the pin as well as the two
 * exceptions - a control that is merely removed while a saved style still names
 * a scheme would leave somebody on a set they cannot change.
 *
 * THE ZIP is a flat coloured page. It fell back to monochrome on a selected
 * row while a selection was an accent SLAB, an indigo page on an indigo fill
 * being the collision that fallback existed for. A marked row is a light tint
 * now (owner, 2026-10-03), so it keeps its colour there too. THE COMIC is
 * artwork - a keylined sunburst under a halftone under a splat - and never
 * fell back at all.
 *
 * The coloured icon is also MASKED rather than painted in layers: painting the
 * band over the page leaves a hairline of page colour around the outside, and
 * painting the two as abutting regions leaves a seam. Both come from two
 * antialiased edges meeting on the icon's own outline, and a mask states that
 * outline exactly once.
 */
export async function iconSchemeScenario(fixtures) {
  console.log('file icons')
  const { app, win } = await launch(join(fixtures, 'zips', 'bundle.zip'))
  const icon = (suffix) =>
    win.evaluate((sfx) => {
      const want = sfx.toLowerCase()
      const row = [...document.querySelectorAll('[data-testid="browse-list"] .browse-row[data-browse-path]')].find((e) =>
        (e.getAttribute('data-browse-path') ?? '').toLowerCase().endsWith(want)
      )
      // An archive is a folder node now (#300): its chevron comes first, so
      // the icon is the LAST such svg in the row.
      const svg = [...(row?.querySelectorAll('svg[viewBox="0 0 24 24"]') ?? [])].pop()
      if (!svg) return null
      const g = svg.querySelector('g[mask]')
      const t = svg.querySelector('text')
      return {
        masked: !!g,
        selected: row.getAttribute('aria-selected') === 'true',
        page: g?.querySelector('rect')?.getAttribute('fill') ?? null,
        // The band is composited LAST, so it is the group's final path.
        band: g ? [...g.querySelectorAll('path')].pop()?.getAttribute('fill') ?? null : null,
        paths: g ? g.querySelectorAll('path').length : 0,
        words: [...svg.querySelectorAll('text')].map((e) => e.textContent),
        flat: [...svg.querySelectorAll(':scope > path')].map((el) => el.getAttribute('fill')),
        label: t?.textContent ?? ''
      }
    }, suffix)

  try {
    await toList(win, 45000)
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 45000 })
    await sleep(700)

    // THE ZIP KEEPS ITS COLOUR with no scheme switched on at all, and since
    // 2026-09-20 that colour is the STYLE'S: --p-tree-zip, which IS the folder
    // token (owner: "just like folders, they should follow the same setting").
    // Read as the token rather than a hex, because the point is that it moves
    // with the style; the unit tests measure what the token resolves to.
    // bundle.zip is
    // the open row, so it is selected; on the tint it keeps its colour like
    // the rest (a marked row is no longer an accent slab, 2026-10-03).
    await listRow(win, 'bundle.zip').click()
    await sleep(300)
    const open = await icon('bundle.zip')
    ok(open !== null, 'the list draws an icon for bundle.zip')
    ok(open.selected, 'and it is the selected row')
    ok(open.masked, 'a SELECTED zip keeps its colour on the tint')

    const zip = await icon('wrapped.zip')
    ok(zip !== null && zip.masked, 'an unselected zip is coloured with no scheme on')
    ok(zip.page === 'var(--p-tree-zip)', `and takes the style's own container colour (${zip.page})`)
    const sameAsFolders = await win.evaluate(() => {
      const cs = getComputedStyle(document.documentElement)
      return {
        zip: cs.getPropertyValue('--p-tree-zip').trim(),
        folder: cs.getPropertyValue('--p-tree-folder').trim(),
        ink: cs.getPropertyValue('--p-tree-zip-ink').trim()
      }
    })
    ok(sameAsFolders.zip === sameAsFolders.folder && !!sameAsFolders.zip, `which is the FOLDER colour, the same setting (${sameAsFolders.zip})`)
    ok(/^#[0-9a-f]{6}$/i.test(sameAsFolders.ink), `with a measured ink for the seam on it (${sameAsFolders.ink})`)
    ok(zip.band === '#000000', `on a black band (${zip.band})`)
    ok(zip.label === 'ZIP', `carrying its own extension (${zip.label})`)

    // AND NOTHING ELSE IS. A 7z is the archive KIND but not the zip identity...
    // it is, in fact, the same identity, so the honest neighbour check is a
    // file that is not an archive at all.
    const other = await icon('read-only.7z')
    ok(other !== null && other.masked, 'a .7z is an archive too, so it is coloured')

    // THE DISC (owner, 2026-09-03, round 33): a .iso is an archive by kind and
    // keeps the container in Explorer, but the tree draws a DISC - a circle,
    // which no other shape in the set is - in the archive's colour, with ISO
    // on its band.
    const disc = await icon('disc.iso')
    ok(disc !== null && disc.masked, 'a .iso is coloured like the other archives')
    ok(disc.page === 'var(--p-tree-zip)' && disc.label === 'ISO', `in the same container colour with ISO on the band (${disc?.page}, ${disc?.label})`)
    const round = await win.evaluate(() => {
      const row = [...document.querySelectorAll('[data-testid="browse-list"] .browse-row[data-browse-path]')].find((e) =>
        (e.getAttribute('data-browse-path') ?? '').toLowerCase().endsWith('disc.iso')
      )
      const d = [...(row?.querySelectorAll('svg[viewBox="0 0 24 24"]') ?? [])].pop()?.querySelector('path')?.getAttribute('d') ?? ''
      return /A[\d. ]+/.test(d)
    })
    ok(round, 'and its silhouette is a circle, not a page or a container')
    // The coloured disc must be BLUE with a HOLE (owner, 2026-09-03: the first
    // cut came out black): the bleed the band colour paints last is only the
    // band's strip, never the whole box, and the body carries the hole as a
    // second subpath so the mask has a hole in it.
    const discLayers = await win.evaluate(() => {
      const row = [...document.querySelectorAll('[data-testid="browse-list"] .browse-row[data-browse-path]')].find((e) =>
        (e.getAttribute('data-browse-path') ?? '').toLowerCase().endsWith('disc.iso')
      )
      const svg = [...(row?.querySelectorAll('svg[viewBox="0 0 24 24"]') ?? [])].pop()
      const body = svg?.querySelector('mask path')?.getAttribute('d') ?? ''
      const g = svg?.querySelector('g[mask]')
      const last = g ? [...g.querySelectorAll('path')].pop() : null
      const bleed = last?.getAttribute('d') ?? ''
      const top = parseFloat(/M[-\d.]+ ([-\d.]+)/.exec(bleed)?.[1] ?? '0')
      return { subpaths: (body.match(/M/g) ?? []).length, bleedTop: top }
    })
    ok(discLayers.subpaths === 2, `the disc body has a hole as its second subpath (${discLayers.subpaths})`)
    ok(discLayers.bleedTop > 12, `and the band colour paints only the foot strip (from y=${discLayers.bleedTop})`)

    // THE SETTINGS SWITCH IS GONE.
    await win.click('[aria-label="Settings"]')
    await win.waitForSelector('[data-tab-role]:not([data-pinned]) [role="tab"]:has-text("Settings")', { timeout: 10000 })
    await settingsPage(win, 'appearance')
    await sleep(400)
    ok(
      (await win.locator('label:text-is("File icons")').count()) === 0,
      'the File icons switch is hidden'
    )
    ok(
      (await win.locator('label:text-is("Folder icon colour")').count()) === 1,
      'while the Folder icon colour picker is untouched beside it'
    )
  } finally {
    await app.close()
  }
}

/** The comic wears the artwork Explorer shows, in colour, with no scheme on. */
export async function comicIconScenario(fixtures) {
  console.log('comic icon artwork')
  const { app, win } = await launch(join(fixtures, 'comics', 'story.cbz'))
  try {
    await toList(win, 45000)
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 45000 })
    await sleep(700)
    const art = await win.evaluate(() => {
      const row = [...document.querySelectorAll('[data-testid="browse-list"] .browse-row[data-browse-path]')].find((e) =>
        (e.getAttribute('data-browse-path') ?? '').toLowerCase().endsWith('sequel.cbz')
      )
      const svg = [...(row?.querySelectorAll('svg[viewBox="0 0 24 24"]') ?? [])].pop()
      if (!svg) return null
      const g = svg.querySelector('g[mask]')
      return {
        masked: !!g,
        layers: g ? g.querySelectorAll('path').length : 0,
        fills: g ? [...new Set([...g.querySelectorAll('path')].map((e) => e.getAttribute('fill')))] : [],
        words: [...svg.querySelectorAll('text')].map((e) => e.textContent)
      }
    })
    ok(art !== null && art.masked, 'a .cbz draws through the mask')
    // The artwork is many colours by construction. A bare splat was what the app
    // drew before and is what this number rules out.
    ok(art.layers > 12, `and carries the whole artwork, not a splat (${art.layers} paths)`)
    ok(art.fills.length >= 4, `in more than one colour (${art.fills.length} fills)`)
    ok(art.words.includes('BAM'), `with BAM lettered into it (${art.words.join(',')})`)
    ok(art.words.includes('CBZ'), 'and the extension still on the band')
  } finally {
    await app.close()
  }
}

/**
 * The pin on the + menu (#99): a pinned folder climbs above the recents, the
 * pin fills, the menu stays up while you do it, and the pin outlives history.
 */
export async function pinRecentScenario(fixtures) {
  console.log('pin recent')
  const { app, win } = await launch(join(fixtures, 'README.md'))
  const rows = () => win.locator('[role="menuitem"]')
  const rowLabels = () => rows().evaluateAll((els) => els.map((e) => e.textContent?.trim() ?? ''))
  // The WHOLE label: the recents are whatever the scenarios before this one
  // left, and "docs" is also the start of "docs2".
  const pinOf = (label) =>
    win.locator('[role="menuitem"]').filter({ hasText: new RegExp(`^\\s*${label}\\s*$`) }).locator('[data-pin]')
  const openMenu = async () => {
    await win.locator('[aria-label="New tab"]').click({ button: 'right' })
    await win.waitForSelector('[role="menuitem"]', { timeout: 5000 })
  }
  try {
    await win.evaluate(
      ([a, b]) => {
        localStorage.setItem('prism.pinnedRoots', '[]')
        const recent = JSON.parse(localStorage.getItem('prism.recentRoots') ?? '[]')
        // In FRONT: the suite before this one has filled the list, and only
        // the newest five are shown.
        localStorage.setItem('prism.recentRoots', JSON.stringify([a, b, ...recent.filter((x) => x !== a && x !== b)]))
      },
      [join(fixtures, 'code'), join(fixtures, 'docs')]
    )
    await openMenu()
    const before = await rowLabels()
    ok(before.length >= 3 && before[0] !== 'docs' && before.includes('docs'), `the menu lists the recents, history order (${before.join(' | ')})`)
    ok(
      (await win.locator('[role="menuitem"] [data-pin="off"]').count()) === before.length,
      'every row carries an outlined pin'
    )
    await pinOf('docs').click()
    await sleep(200)
    // The menu stays up; the count may GROW by one, since a pin sits above
    // the five recents rather than among them.
    const count = await rows().count()
    ok(count === before.length || count === before.length + 1, `pinning keeps the menu open (${before.length} rows -> ${count})`)
    const after = await rowLabels()
    ok(after[0] === 'docs', `the pinned folder climbs to the top (${after[0]})`)
    ok((await pinOf('docs').getAttribute('data-pin')) === 'on', 'and its pin is filled')
    await win.keyboard.press('Escape')
    await sleep(200)
    // History moves on; the pin does not.
    await win.evaluate((p) => {
      const recent = JSON.parse(localStorage.getItem('prism.recentRoots') ?? '[]')
      localStorage.setItem('prism.recentRoots', JSON.stringify(recent.filter((x) => x !== p)))
    }, join(fixtures, 'docs'))
    await openMenu()
    const again = await rowLabels()
    ok(again[0] === 'docs' && (await pinOf('docs').getAttribute('data-pin')) === 'on', 'a pin outlives the recents list')
    ok(again.filter((l) => l === 'docs').length === 1, 'a pinned folder is never also a recent row')
    await pinOf('docs').click()
    await sleep(200)
    ok((await win.evaluate(() => localStorage.getItem('prism.pinnedRoots'))) === '[]', 'the pin clicked again unpins')
    ok((await rowLabels())[0] !== 'docs', 'and the row drops back into history order')
    await win.keyboard.press('Escape')
    await sleep(200)

    // Over the SETTINGS page (owner, 2026-09-04): the page is a fixed layer
    // and the menu used to open underneath it. The topmost element at a
    // row's centre must be the row.
    await win.click('[aria-label="Settings"]')
    await sleep(500)
    await openMenu()
    const hit = await win.evaluate(() => {
      // The LAST row: the page starts 68px down, and the first row can sit
      // above its top edge and prove nothing.
      const rows = document.querySelectorAll('[role="menuitem"]')
      const row = rows[rows.length - 1]
      if (!row) return 'no row'
      const r = row.getBoundingClientRect()
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      return top && row.contains(top) ? 'row' : (top?.tagName ?? 'nothing') + '.' + (top?.className?.toString().slice(0, 40) ?? '')
    })
    ok(hit === 'row', `the + menu opens ABOVE the Settings page (topmost at the row: ${hit})`)
    await win.keyboard.press('Escape')
  } finally {
    await win.evaluate(() => localStorage.removeItem('prism.pinnedRoots')).catch(() => {})
    await app.close()
  }
}

/** What a This PC row shows (#296), whatever its Drive style: its style, its
 *  warning, the glyph and badge, the name, the free words, and the used share
 *  as each style draws it (the bar's width, the ring's arc, the lit steps). */
const driveLookAt = (win, path) =>
  win.evaluate((p) => {
    const el = [...document.querySelectorAll('.folder-browser .browse-places .browse-drive')].find((b) => b.getAttribute('title') === p)
    if (!el) return null
    const q = (s) => el.querySelector(s)
    const box = (s) => q(s)?.getBoundingClientRect()
    const style = ['tiles', 'ring', 'gauge'].find((s) => el.classList.contains(`browse-drive-${s}`)) ?? null
    const out = {
      style,
      warn: el.hasAttribute('data-warn'),
      glyph: q('[data-drive-glyph]')?.getAttribute('data-drive-glyph') ?? null,
      icon: q('[data-place-icon]')?.getAttribute('data-place-icon') ?? null,
      badge: !!q('[data-windows-badge]'),
      chip: !!q('.browse-drive-chip'),
      name: q('.browse-drive-name')?.textContent ?? '',
      free: q('.browse-drive-free')?.textContent ?? '',
      pct: q('.browse-drive-pct')?.textContent ?? null,
      height: el.getBoundingClientRect().height,
      font: parseFloat(getComputedStyle(el).fontSize),
      chipW: box('.browse-drive-chip')?.width ?? null,
      bar: !!q('.browse-drive-bar'),
      ring: !!q('.browse-drive-donut'),
      seg: q('.browse-drive-seg') ? q('.browse-drive-seg').children.length : 0,
      fraction: null,
      fill: null,
      ink: null
    }
    if (style === 'tiles' && q('.browse-drive-bar > i')) {
      out.fraction = box('.browse-drive-bar > i').width / box('.browse-drive-bar').width
      out.barH = box('.browse-drive-bar').height
      out.fill = getComputedStyle(q('.browse-drive-bar > i')).backgroundColor
      out.ink = getComputedStyle(q('.browse-drive-pct')).color
    } else if (style === 'ring' && q('.browse-drive-ring-used')) {
      const dash = parseFloat(q('.browse-drive-ring-used').getAttribute('stroke-dasharray'))
      out.fraction = dash / (2 * Math.PI * 10)
      out.fill = getComputedStyle(q('.browse-drive-ring-used')).stroke
      out.ink = getComputedStyle(q('.browse-drive-pct')).color
    } else if (style === 'gauge' && q('.browse-drive-seg')) {
      out.lit = el.querySelectorAll('.browse-drive-seg > i[data-on]').length
      out.fraction = out.lit / 20
      out.nums = [q('.browse-drive-nums > :first-child')?.textContent, q('.browse-drive-total')?.textContent]
      const on = q('.browse-drive-seg > i[data-on]')
      out.fill = on ? getComputedStyle(on).backgroundColor : null
      out.ink = getComputedStyle(q('.browse-drive-nums em')).color
    }
    return out
  }, path)

/** How full a drive really is, by Node's own statfs; null when it will not say. */
function usedShare(root) {
  try {
    const fs = statfsSync(root)
    return fs.blocks > 0 ? (fs.blocks - fs.bavail) / fs.blocks : null
  } catch {
    return null
  }
}

/** Whether a drive style's drawing of a share matches the real one. The
 *  Gauge lights whole twentieths, at least one for anything in use. */
function drawsShare(look, want) {
  if (look?.fraction == null || want == null) return false
  if (look.style === 'gauge') return look.lit === (want > 0 ? Math.max(1, Math.round(want * 20)) : 0) || Math.abs(look.lit - want * 20) <= 0.51
  return Math.abs(look.fraction - want) < 0.01
}

/**
 * THE PLACES PANEL IS THE MOCKUP'S (#296; owner, 2026-10-06, of the themes
 * mockup: "i really like the sidebar from here, so use that, with the icons
 * and the disks with a bar showing how much is in use"). Quick access is the
 * Known Folders, each with its own glyph; Pinned is what the user pinned;
 * This PC is each drive with a bar whose used part is used / total (checked
 * against Node's own statfs of C:) and a free line. What the rows did before
 * still works: a click goes there, the menu pins and unpins, Shift+F10 opens
 * it. A pin moves by dragging only (owner, 2026-10-31; the menu has no Move
 * rows): a drag reorders Quick access and Pinned, a drop on the last row's
 * bottom half reaches the end, and a pin cannot cross into the other section.
 * Screenshots of the panel at Small, Medium and Large on a dark, a
 * light and a see-through style, for the side by side with the mockup.
 *
 * THIS PC IN THREE LOOKS (owner, 2026-10-06, of the drive row mockups: "I want
 * option A, D and E as options in settings, with A being default"). Tiles is
 * the default; Settings > Explorer > Drive style switches to Ring and Gauge
 * live, and each draws the real used share its own way (bar, arc, lit steps).
 * The system drive wears the Windows badge, and a drive from 90% used wears
 * the warning colour: a second launch puts C: at 95% (`PRISM_E2E_DRIVE_USED`)
 * and checks all three. Screenshots of each style on a dark and a light style.
 */
export async function sidebarPlacesScenario(fixtures) {
  console.log('sidebar places')
  const dir = join(fixtures, 'sideplaces')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, 'pinme'), { recursive: true })
  mkdirSync(join(dir, 'pintoo'), { recursive: true })
  writeFileSync(join(dir, 'one.txt'), 'one\n')
  const { app, win } = await launch(join(dir, 'one.txt'))
  const places = win.locator('.folder-browser .browse-places')
  const list = win.locator('[data-testid="browse-list"]')
  const row = (name) => list.locator(`[data-browse-path$="\\\\${name}" i]`).first()
  const sections = () =>
    win.evaluate(() =>
      [...document.querySelectorAll('.folder-browser .browse-places nav > section')].map((s) => ({
        label: s.getAttribute('aria-label'),
        heading: s.querySelector('h2')?.textContent ?? '',
        rows: [...s.querySelectorAll('.browse-place')].map((b) => ({
          path: b.getAttribute('data-quick-access-path') ?? b.getAttribute('title'),
          known: b.getAttribute('data-known'),
          icon: b.querySelector('svg[data-place-icon]')?.getAttribute('data-place-icon') ?? null,
          text: b.textContent
        }))
      }))
    )
  const section = async (label) => (await sections()).find((s) => s.label === label)
  const pinRow = (section, name) =>
    places.locator(`section[aria-label="${section}"] .quick-access-pin[data-quick-access-path$="\\\\${name}" i]`)
  const kept = styleKeeper()
  try {
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 10000 })
    if ((await row('pinme').count()) === 0) await row('sideplaces').dblclick()
    ok(await until(async () => (await row('pinme').count()) === 1, 10000), 'the Explorer shows the fixture folder')

    // 1. THE SECTIONS, in the mockup's order.
    ok(await until(async () => (await sections()).some((s) => s.label === 'This PC'), 10000), 'the places panel lists This PC')
    const order = (await sections()).map((s) => s.label)
    // Nothing pinned yet, so no Pinned section at all (owner, 2026-10-06).
    ok(JSON.stringify(order) === JSON.stringify(['Quick access', 'This PC']), `with nothing pinned the sections are Quick access, This PC (${order})`)

    // 2. QUICK ACCESS: the Known Folders, each with its own glyph, Home by
    // the user's own folder name.
    // The Recycle Bin row ends Quick access (stage 3, binRow); it is no Known Folder.
    const quick = await section('Quick access')
    quick.rows = quick.rows.filter((r) => r.icon !== 'bin')
    const known = ['home', 'desktop', 'downloads', 'documents', 'pictures', 'music', 'videos']
    ok(
      quick.rows.length >= 5 && quick.rows.every((r) => known.includes(r.known) && r.icon === r.known),
      `every Quick access row is a Known Folder wearing its own icon (${JSON.stringify(quick.rows.map((r) => [r.known, r.icon]))})`
    )
    ok(new Set(quick.rows.map((r) => r.icon)).size === quick.rows.length, 'and no two share an icon')
    const home = quick.rows.find((r) => r.known === 'home')
    const homeName = homedir().split(/[\\/]/).pop()
    ok(home?.text === homeName, `Home reads as the user's folder, "${homeName}" (${home?.text})`)
    ok((await places.locator('section[aria-label="Pinned"]').count()) === 0, 'an empty Pinned is not shown')

    // 3. PIN two folders: they land under Pinned with the folder icon, never
    // under Quick access.
    for (const name of ['pinme', 'pintoo']) {
      await row(name).click({ button: 'right' })
      await win.getByRole('menuitem', { name: 'Pin to Quick access', exact: true }).click()
      ok(await until(async () => (await pinRow('Pinned', name).count()) === 1, 5000), `${name} is pinned under Pinned`)
    }
    ok((await places.locator('section[aria-label="Quick access"] .quick-access-pin[data-quick-access-path$="\\\\pinme" i]').count()) === 0, 'and not under Quick access')
    ok((await pinRow('Pinned', 'pinme').locator('svg[data-place-icon]').count()) === 0 && (await pinRow('Pinned', 'pinme').locator('svg').count()) === 1, 'a pinned folder wears the folder icon')
    const order2 = (await sections()).map((s) => s.label)
    ok(JSON.stringify(order2) === JSON.stringify(['Quick access', 'Pinned', 'This PC']), `with pins the sections are Quick access, Pinned, This PC (${order2})`)

    // 4. THIS PC, as Tiles until somebody chooses: name, percent, pill bar,
    // free line, and the bar's width is used / total.
    const thisPc = places.locator('section[aria-label="This PC"]')
    const c = places.locator('section[aria-label="This PC"] .browse-drive[title="C:\\\\"]')
    ok(await until(async () => (await c.locator('.browse-drive-bar > i').count()) === 1, 15000), 'C: has its usage bar')
    ok((await thisPc.getAttribute('data-drive-style')) === 'tiles' && (await win.evaluate(() => localStorage.getItem('prism.sidebar.driveStyle'))) === null, 'with nothing chosen the drives are Tiles')
    const want = usedShare('C:\\')
    const system = `${(process.env.SystemDrive || 'C:').toUpperCase()}\\`
    let drive = await driveLookAt(win, 'C:\\')
    ok(/\(C:\)$/.test(drive.name), `the drive is named as File Explorer names it (${drive.name})`)
    ok(/^[\d.]+ [KMGT]?B free of [\d.]+ [KMGT]?B$/.test(drive.free), `and says what is free of what (${drive.free})`)
    ok(drive.pct === `${Math.round(want * 100)}%`, `the name line ends in the percent used (${drive.pct}, statfs ${(want * 100).toFixed(1)})`)
    ok(drawsShare(drive, want), `the bar's used part is used / total (${drive.fraction?.toFixed(4)} against statfs ${want.toFixed(4)})`)
    ok(drive.chip && drive.glyph === 'drive' && drive.icon === 'drive', `the glyph sits in its chip (${JSON.stringify([drive.chip, drive.glyph])})`)
    ok(drive.badge === (system === 'C:\\'), `the system drive wears the Windows badge (${drive.badge}, system ${system})`)
    ok(Math.abs(drive.barH - 5) < 0.6, `the pill is 5px at Medium (${drive.barH})`)
    const accent = await cssColour(win, 'var(--p-accent-solid)')
    const warnFill = await cssColour(win, 'var(--p-warn)')
    ok(drive.fill === (drive.warn ? warnFill : accent), `the used part is the accent as picked, or the warning past 90% (${drive.fill}, ${accent})`)
    // Every drive with sizes: warned exactly when it is 90% used or more.
    const drivePaths = await thisPc.locator('.browse-drive').evaluateAll((els) => els.map((e) => e.getAttribute('title')))
    for (const path of drivePaths) {
      const share = usedShare(path)
      if (share === null) continue
      const look = await driveLookAt(win, path)
      if (look.fraction === null) continue
      ok(look.warn === share >= 0.9, `${path} warns only from 90% used (${look.warn}, ${(share * 100).toFixed(1)}%)`)
      ok(look.badge === (path.toUpperCase() === system), `${path} wears the Windows badge only as the system drive (${look.badge})`)
    }

    // 4b. THE SETTING: Ring and Gauge, live, each drawing the same share.
    for (const id of ['ring', 'gauge', 'tiles']) {
      await pickStyleSegment(win, 'drive-style', DRIVE_STYLE_NAMES[id])
      await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
      await places.waitFor({ timeout: 10000 })
      ok(await until(async () => (await thisPc.getAttribute('data-drive-style')) === id, 5000), `Drive style ${DRIVE_STYLE_NAMES[id]} applies at once`)
      ok((await win.evaluate(() => localStorage.getItem('prism.sidebar.driveStyle'))) === id, `and is stored (${id})`)
      drive = await driveLookAt(win, 'C:\\')
      ok(drive.style === id && drawsShare(drive, want), `${id}: C: draws its used share (${drive.fraction?.toFixed(4)}${drive.lit !== undefined ? `, ${drive.lit} of 20 lit` : ''}, statfs ${want.toFixed(4)})`)
      ok(drive.badge === (system === 'C:\\') && drive.glyph === 'drive', `${id}: the glyph and the Windows badge stay`)
      ok(drive.fill === (drive.warn ? warnFill : accent), `${id}: in the accent (${drive.fill})`)
      // A screen reader hears the share in words in every style: the donut's
      // bare number and the meter's steps are drawings, not text.
      const said = await c.ariaSnapshot()
      ok(said.includes(`${Math.round(want * 100)}% used`) && /free/.test(said), `${id}: the row's name says the share used (${said.trim()})`)
      if (id === 'ring') {
        ok(drive.ring && !drive.bar && !drive.chip && drive.seg === 0, `ring: a donut, no bar and no chip (${JSON.stringify(drive)})`)
        ok(drive.pct === `${Math.round(want * 100)}%`, `ring: the percent inside it, with its sign (${drive.pct})`)
        ok(/^[\d.]+ [KMGT]?B free of [\d.]+ [KMGT]?B$/.test(drive.free), `ring: the free line under the name (${drive.free})`)
      } else if (id === 'gauge') {
        ok(drive.seg === 20 && drive.chip && !drive.bar && !drive.ring, `gauge: twenty steps and the glyph in a chip (${JSON.stringify(drive)})`)
        ok(/^[\d.]+ [KMGT]?B free$/.test(drive.nums?.[0] ?? '') && /^[\d.]+ [KMGT]?B$/.test(drive.nums?.[1] ?? ''), `gauge: free at the left end, the total at the right (${drive.nums})`)
      } else {
        ok(drive.bar && drive.chip && !drive.ring && drive.seg === 0, 'tiles again: the pill and the chip')
      }
      // The row still behaves: a click opens the drive.
      await c.click()
      ok(await until(async () => (await c.getAttribute('aria-current')) === 'location', 8000), `${id}: a click on a drive opens it`)
      await pinRow('Pinned', 'pinme').click()
      ok(await until(async () => (await c.getAttribute('aria-current')) === null, 8000), `${id}: and leaving it lets it go`)
    }

    // 5. WHAT THE ROWS DID BEFORE. A click goes there.
    await pinRow('Pinned', 'pinme').click()
    ok(await until(async () => (await pinRow('Pinned', 'pinme').getAttribute('aria-current')) === 'location', 8000), 'a click on a pin opens that folder and marks it current')
    ok(await until(async () => (await list.locator('[data-browse-path]').count()) === 0, 8000), 'the list is the empty folder')
    await c.click()
    ok(await until(async () => (await c.getAttribute('aria-current')) === 'location', 8000), 'a click on a drive opens it')
    // A pin moves by dragging only (owner, 2026-10-31: "remove the move up
    // down. rely on just dragging instead"): no place menu has Move rows.
    const pinnedOrder = async () => (await section('Pinned')).rows.map((r) => r.path.split('\\').pop())
    const quickOrder = async () => (await section('Quick access')).rows.filter((r) => r.icon !== 'bin').map((r) => r.known)
    for (const opener of [pinRow('Pinned', 'pintoo'), places.locator('section[aria-label="Quick access"] .quick-access-pin').first()]) {
      await opener.click({ button: 'right' })
      ok(await until(async () => (await win.getByRole('menuitem', { name: 'Unpin from Quick access', exact: true }).count()) === 1, 3000), 'a pin opens its menu')
      const moveRows = await win.getByRole('menuitem').filter({ hasText: /^\s*Move (up|down)\s*$/ }).count()
      ok(moveRows === 0, `and it has no Move up or Move down (${moveRows})`)
      await win.keyboard.press('Escape')
    }
    ok(JSON.stringify(await quickOrder()) === JSON.stringify(quick.rows.map((r) => r.known)), 'Quick access is as it was')
    // The keyboard: Shift+F10 on a focused place opens its menu.
    await places.locator('section[aria-label="Quick access"] .quick-access-pin').first().focus()
    await win.keyboard.press('Shift+F10')
    ok(await until(async () => (await win.getByRole('menuitem', { name: 'Unpin from Quick access', exact: true }).count()) === 1, 3000), 'Shift+F10 opens a place menu')
    await win.keyboard.press('Escape')
    // A drag reorders Pinned and cannot carry a pin into Quick access. The
    // pins were added pinme, pintoo: pintoo onto pinme's top half leads,
    // then onto pinme's bottom half (the last row) goes back to the end.
    ok(JSON.stringify(await pinnedOrder()) === '["pinme","pintoo"]', `Pinned starts in the order pinned (${await pinnedOrder()})`)
    await pinRow('Pinned', 'pintoo').dragTo(pinRow('Pinned', 'pinme'), { targetPosition: { x: 20, y: 3 } })
    ok(await until(async () => JSON.stringify(await pinnedOrder()) === '["pintoo","pinme"]', 5000), `a drag reorders Pinned (${await pinnedOrder()})`)
    const pinmeBox = await pinRow('Pinned', 'pinme').boundingBox()
    await pinRow('Pinned', 'pintoo').dragTo(pinRow('Pinned', 'pinme'), { targetPosition: { x: 20, y: Math.max(1, Math.floor(pinmeBox.height) - 3) } })
    ok(await until(async () => JSON.stringify(await pinnedOrder()) === '["pinme","pintoo"]', 5000), `a drag onto the last Pinned row's bottom half moves a pin to the end (${await pinnedOrder()})`)
    const quickNow = await quickOrder()
    await pinRow('Pinned', 'pintoo').dragTo(places.locator('section[aria-label="Quick access"] .quick-access-pin').first(), { targetPosition: { x: 20, y: 3 } })
    await sleep(400)
    ok(JSON.stringify(await quickOrder()) === JSON.stringify(quickNow) && JSON.stringify(await pinnedOrder()) === '["pinme","pintoo"]', 'a pin dragged onto Quick access stays where it was')
    // A drag reorders Quick access too: its first row onto the third row's
    // top half lands before the third, so the second row leads.
    const quickPin = (i) => places.locator('section[aria-label="Quick access"] .quick-access-pin').nth(i)
    const q0 = await quickOrder()
    await quickPin(0).dragTo(quickPin(2), { targetPosition: { x: 20, y: 3 } })
    const q1 = [q0[1], q0[0], ...q0.slice(2)]
    ok(await until(async () => JSON.stringify(await quickOrder()) === JSON.stringify(q1), 5000), `a drag reorders Quick access (${await quickOrder()}, want ${q1})`)
    ok(JSON.stringify(await pinnedOrder()) === '["pinme","pintoo"]', 'and leaves Pinned as it was')
    // A drag onto the LAST row's bottom half takes a pin to the section's end.
    const lastQuick = quickPin(q1.length - 1)
    const lastBox = await lastQuick.boundingBox()
    await quickPin(0).dragTo(lastQuick, { targetPosition: { x: 20, y: Math.max(1, Math.floor(lastBox.height) - 3) } })
    const q2 = [...q1.slice(1), q1[0]]
    ok(await until(async () => JSON.stringify(await quickOrder()) === JSON.stringify(q2), 5000), `a drag onto the last row's bottom half moves a pin to the end (${await quickOrder()}, want ${q2})`)
    // A carried pin says no Move or Copy under it (#70 review, 2026-11-01):
    // a reorder is not a file operation, and the word never showed for it.
    const pinWord = await carryOver(win, quickPin(0), quickPin(1), { release: 'escape' })
    ok(pinWord === '', `a carried pin shows no word under it (${JSON.stringify(pinWord)})`)
    ok(JSON.stringify(await quickOrder()) === JSON.stringify(q2), 'and Escape left the order as it was')
    // A drop on the section's heading is the end too (no row under it).
    await quickPin(0).dragTo(places.locator('section[aria-label="Quick access"] h2'))
    const q3 = [...q2.slice(1), q2[0]]
    ok(await until(async () => JSON.stringify(await quickOrder()) === JSON.stringify(q3), 5000), `a drag onto the heading moves a pin to the end (${await quickOrder()}, want ${q3})`)
    // A drive's menu offers to pin it; pinned, it is a Pinned row.
    await c.click({ button: 'right' })
    ok((await win.getByRole('menuitem', { name: 'Pin to Quick access', exact: true }).count()) === 1, 'a drive offers Pin to Quick access')
    await win.keyboard.press('Escape')

    // 6. THE LOOK, at each size on a dark, a light and a see-through style.
    // A drive follows the Explorer size: its text is the rows' text and the
    // Tiles chip is the mockup's 2.4 times it.
    await pinRow('Pinned', 'pinme').click()
    for (const style of ['aurora', 'paper', 'default']) {
      await kept.set(win, style)
      await sleep(500)
      for (const size of ['Small', 'Medium', 'Large']) {
        await pickStyleSegment(win, 'explorer-size', size)
        await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
        await places.waitFor({ timeout: 10000 })
        await sleep(400)
        const look = await win.evaluate(() => {
          const q = document.querySelector('.folder-browser .browse-places section[aria-label="Quick access"] .browse-place')
          return {
            row: q?.getBoundingClientRect().height,
            icon: q?.querySelector('svg')?.getBoundingClientRect().height
          }
        })
        const tile = await driveLookAt(win, 'C:\\')
        const want = { Small: [22, 12, 11.5], Medium: [26, 14, 12.5], Large: [40, 18, 15] }[size]
        ok(look.row === want[0] && look.icon === want[1], `${style} ${size}: rows ${want[0]}px with ${want[1]}px icons (${JSON.stringify(look)})`)
        ok(tile.font === want[2] && Math.abs(tile.chipW - 2 * want[2]) < 0.6, `${style} ${size}: a drive's text is ${want[2]}px and its chip grows with it (${tile.font}, ${tile.chipW})`)
        const box = await places.boundingBox()
        await win.screenshot({ path: join(SHOTS, `sidebar-${style}-${size.toLowerCase()}.png`), clip: { x: box.x, y: box.y, width: box.width, height: Math.min(box.height, 560) } })
        if (size === 'Medium') await win.screenshot({ path: join(SHOTS, `sidebar-${style}-window.png`) })
      }
    }
    await pickStyleSegment(win, 'explorer-size', 'Medium')
    // Each drive style on a dark and a light style, at Medium, for the side by
    // side with the mockup's A, D and E. The drive rows only: the panel's
    // This PC section, clipped.
    for (const style of ['aurora', 'paper']) {
      await switchStyle(win, style)
      await sleep(400)
      for (const id of ['tiles', 'ring', 'gauge']) {
        await pickStyleSegment(win, 'drive-style', DRIVE_STYLE_NAMES[id])
        await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
        await places.waitFor({ timeout: 10000 })
        await until(async () => (await thisPc.getAttribute('data-drive-style')) === id, 5000)
        await sleep(300)
        const box = await places.boundingBox()
        await win.screenshot({ path: join(SHOTS, `sidebar-drives-${id}-${style}.png`), clip: { x: box.x, y: box.y, width: box.width, height: Math.min(box.height, 640) } })
      }
    }
    await pickStyleSegment(win, 'drive-style', 'Tiles')

    // 7. Unpin puts the hint back.
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    for (const name of ['pinme', 'pintoo']) {
      await pinRow('Pinned', name).click({ button: 'right' })
      await win.getByRole('menuitem', { name: 'Unpin from Quick access', exact: true }).click()
      ok(await until(async () => (await pinRow('Pinned', name).count()) === 0, 5000), `${name} is unpinned`)
    }
    ok(await until(async () => (await places.locator('section[aria-label="Pinned"]').count()) === 0, 3000), 'and the empty Pinned section is gone again')
  } finally {
    // The shared profile: Quick access back in its own order, the style back.
    await win
      .evaluate(() => localStorage.removeItem('prism.quickAccess'))
      .catch(() => {})
    await kept.restore(win)
    await win.evaluate(() => localStorage.removeItem('prism.explorer.size')).catch(() => {})
    await win.evaluate(() => localStorage.removeItem('prism.sidebar.driveStyle')).catch(() => {})
    await app.close().catch(() => {})
  }

  // 8. FROM 90% USED, THE WARNING. C: at 95% used (the e2e-only override in
  // main), each style: the warned row, its fill in --p-warn and its number in
  // --p-warn-ink, the Gauge at 19 of 20.
  const second = await launchWith({ PRISM_E2E_DRIVE_USED: '0.95' }, join(dir, 'one.txt'))
  const w2 = second.win
  let style2
  try {
    style2 = await switchStyle(w2, 'aurora')
    await w2.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await w2.waitForSelector('.folder-browser .browse-places section[aria-label="This PC"]', { timeout: 15000 })
    const sysRoot = `${(process.env.SystemDrive || 'C:').toUpperCase()}\\`
    const fill = await cssColour(w2, 'var(--p-warn)')
    const ink = await cssColour(w2, 'var(--p-warn-ink)')
    const accent = await cssColour(w2, 'var(--p-accent-solid)')
    ok(fill !== accent && ink !== accent, `the warning is not the accent (${fill}, ${ink}, ${accent})`)
    for (const id of ['tiles', 'ring', 'gauge']) {
      await pickStyleSegment(w2, 'drive-style', DRIVE_STYLE_NAMES[id])
      await w2.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
      ok(await until(async () => (await driveLookAt(w2, sysRoot))?.style === id && (await driveLookAt(w2, sysRoot))?.fraction !== null, 15000), `${id}: the system drive is drawn`)
      const look = await driveLookAt(w2, sysRoot)
      ok(look.warn && drawsShare(look, 0.95), `${id}: at 95% used it warns and draws 95% (${look.warn}, ${look.fraction?.toFixed(3)}${look.lit !== undefined ? `, ${look.lit} lit` : ''})`)
      ok(look.fill === fill && look.ink === ink, `${id}: the mark in --p-warn, the number in --p-warn-ink (${look.fill}, ${look.ink})`)
      if (id === 'gauge') ok(look.lit === 19, `gauge: 19 of 20 steps lit (${look.lit})`)
      const box = await w2.locator('.folder-browser .browse-places').boundingBox()
      await w2.screenshot({ path: join(SHOTS, `sidebar-drives-${id}-warn.png`), clip: { x: box.x, y: box.y, width: box.width, height: Math.min(box.height, 640) } })
    }
  } finally {
    if (style2 !== undefined) await switchStyle(w2, style2).catch(() => {})
    await w2.evaluate(() => localStorage.removeItem('prism.sidebar.driveStyle')).catch(() => {})
    await second.app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}
/**
 * THE EXPLORER'S SIDEBAR WEARS THE SIDEBAR COLOUR, AND THE COLOURS ARE HEADED
 * "COLOURS" (#302; owner, 2026-10-06: "from your mockups i think the sidebar
 * in explorer was supposed to be distinctly colored from the main bg right ...
 * i see that in settings the sidebar is distinctly colored correctly", and of
 * "Colours of Volt": "dont have this show the theme name, just call that
 * section colours"). On a dark, a light and a see-through theme the places
 * panel's ground is not the list's and IS the Settings rail's: both are
 * --p-side, the "Sidebar and tab bar colour". Before, the places panel was
 * the folder browser's --p-bg. The see-through count of coats is seeThrough's.
 * Void is the exception (#313; owner, 2026-10-07: "make void fully black for
 * both of these"): its sidebar colour is its ground, so there both are black.
 */
export async function sidebarGroundScenario(fixtures) {
  console.log('sidebar ground')
  const dir = join(fixtures, 'sideground')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, 'inner'), { recursive: true })
  writeFileSync(join(dir, 'one.txt'), 'one\n')
  const { app, win } = await launch(join(dir, 'one.txt'))
  const kept = styleKeeper()
  const explorer = async () => {
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('.folder-browser .browse-places', { timeout: 10000 })
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 10000 })
  }
  const groundOf = (sel) => win.evaluate((q) => {
    const el = document.querySelector(q)
    return el ? getComputedStyle(el).backgroundColor : null
  }, sel)
  try {
    await explorer()
    // 1. THE HEADING: "Colours", whatever the theme.
    for (const style of ['new-void', 'paper']) {
      await kept.set(win, style)
      await settingsPage(win, 'appearance')
      const heading = win.locator('[data-settings-section="style-colours"] h3')
      await heading.waitFor({ timeout: 10000 })
      const text = (await heading.textContent())?.trim()
      ok(text === 'Colours', `${style}: the Appearance colours section is headed "Colours" (${text})`)
      await win.click('[aria-label="Settings"]')
      await sleep(300)
    }

    // 2. THE GROUNDS: places against the list, the Settings rail and --p-side.
    for (const style of ['new-void', 'paper', 'aurora', 'glacier']) {
      await switchStyle(win, style)
      await sleep(400)
      await explorer()
      const side = await cssColour(win, 'var(--p-side)')
      let places = null
      let list = null
      let row = null
      await until(async () => {
        places = await groundOf('.folder-browser > .browse-places')
        list = await groundOf('.folder-browser > .browse-list-area')
        row = await groundOf('.folder-browser > .browse-toolbar')
        return places === side && row === side
      }, 4000, 100)
      if (style === 'new-void')
        // VOID IS ALL BLACK (#313; owner, 2026-10-07: "make void fully black
        // for both of these"): its sidebar colour is its ground, #000000.
        ok(places === 'rgb(0, 0, 0)' && list === 'rgb(0, 0, 0)', `${style}: the places panel and the list are both black (${places} vs ${list})`)
      else ok(places !== null && places !== list, `${style}: the places panel's ground is not the list's (${places} vs ${list})`)
      ok(places === side, `${style}: the places panel wears the sidebar colour (${places}, --p-side ${side})`)
      // 3. THE ADDRESS ROW (#306; owner, 2026-10-07: "yes make this the same
      // color as the sidebar"): the places panel's ground, not the list's,
      // its hairline kept, and its field still a box on it.
      ok(row === places, `${style}: the address row wears the places panel's ground (${row} vs ${places})`)
      // Void's list is black like its row (#313), so only the others differ.
      if (style !== 'new-void') ok(row !== list, `${style}: and not the list's (${row} vs ${list})`)
      const rowLook = await win.evaluate(() => {
        const tb = document.querySelector('.folder-browser > .browse-toolbar')
        const field = tb?.querySelector('nav.browse-path')
        const s = tb ? getComputedStyle(tb) : null
        return {
          line: s ? { w: parseFloat(s.borderBottomWidth), c: s.borderBottomColor } : null,
          field: field ? getComputedStyle(field).backgroundColor : null,
          wide: tb ? Math.abs(tb.getBoundingClientRect().width - document.querySelector('.folder-browser').getBoundingClientRect().width) < 1 : false
        }
      })
      ok(rowLook.wide, `${style}: the row runs across the whole browser`)
      ok(rowLook.line && rowLook.line.w > 0 && rowLook.line.c !== row, `${style}: the row keeps its bottom hairline (${JSON.stringify(rowLook.line)})`)
      ok(rowLook.field && rowLook.field !== row, `${style}: the address field is not the row's colour (${rowLook.field} on ${row})`)
      await win.mouse.move(2, 400)
      await sleep(300)
      await win.screenshot({ path: join(SHOTS, `sidebar-ground-${style}.png`) })
      const vw = await win.evaluate(() => window.innerWidth)
      await win.screenshot({ path: join(SHOTS, `address-row-${style}.png`), clip: { x: 0, y: 0, width: vw, height: 220 } })
      await settingsPage(win, 'appearance')
      await win.waitForSelector('[data-settings-page] > nav', { timeout: 10000 })
      const rail = await groundOf('[data-settings-page] > nav')
      ok(rail === places, `${style}: and that is the Settings rail's ground (${rail})`)
      ok(rail === row, `${style}: and the address row's (${row})`)
      await win.mouse.move(2, 400)
      await sleep(600)
      await win.screenshot({ path: join(SHOTS, `sidebar-ground-settings-${style}.png`) })
      await win.click('[aria-label="Settings"]')
      await sleep(300)
    }
  } finally {
    await kept.restore(win)
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}
/**
 * THE THREE PANELS START AT ONE HEIGHT (#283; owner, 2026-10-04: "the position
 * of the sorting bar with name, type, size etc. that's the height I want the
 * txt files to start at and the sidebar to start at, that way all three
 * panels contents align at the same height"). Measured on the TEXT, not the
 * boxes: the middle of the column header's "Name", of the sidebar's first
 * heading and of the preview's first line (its number and its words) are one
 * line across the window, at every Explorer size. The full view button sits
 * in that band at the pane's right and never lies over a word of text.
 */
export async function panelsAlignScenario(fixtures) {
  console.log('panels align')
  const dir = join(fixtures, 'panelsalign')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const long =
    'The first line of these notes runs long on purpose, so that it wraps in the preview pane and the alignment is measured on its first visual line. '.repeat(2)
  writeFileSync(join(dir, 'notes.txt'), [long, ...Array.from({ length: 60 }, (_, i) => `line ${i + 2} of the notes`)].join('\n'))
  writeFileSync(join(dir, 'main.ts'), ['export const first = 1', ...Array.from({ length: 30 }, (_, i) => `export const v${i} = ${i}`)].join('\n'))
  writeFileSync(join(dir, 'other.txt'), 'other\n')
  // A picture and a film, to show they start at the list's top too.
  copyFileSync(join(fixtures, 'one.png'), join(dir, 'one.png'))
  copyFileSync(join(fixtures, 'ep1.mp4'), join(dir, 'ep1.mp4'))
  const { app, win } = await launch(join(dir, 'other.txt'))
  // The middle of the first text node's glyph box, and its rects, by a Range.
  const measure = () =>
    win.evaluate(() => {
      const textBox = (el) => {
        if (!el) return null
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          if (!n.textContent.trim()) continue
          const range = document.createRange()
          range.selectNodeContents(n)
          const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0)
          if (!rects.length) continue
          const r = rects[0]
          // The BASELINE, which is what the eye lines up (owner, 2026-10-04,
          // measuring two screenshots: centres matched, baselines did not). A
          // text rect is the font's content area, so the baseline is its
          // bottom less the font's own descent, measured on a canvas in the
          // computed font. (A zero-height inline-block on the baseline read
          // wrong inside CodeMirror: 4.5px off what the pixels show.)
          const cs = getComputedStyle(n.parentElement)
          const ctx = (window.__baseCtx ??= document.createElement('canvas').getContext('2d'))
          ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
          const base = r.bottom - ctx.measureText('Hg').fontBoundingBoxDescent
          return {
            top: r.top,
            base,
            mid: (r.top + r.bottom) / 2,
            rects: rects.map((q) => ({ l: q.left, r: q.right, t: q.top, b: q.bottom }))
          }
        }
        return null
      }
      const head = document.querySelector('.browse-list-area .browse-columns')
      const pane = document.querySelector('[data-browse-preview]')
      const numEl = [...(pane?.querySelectorAll('.cm-lineNumbers .cm-gutterElement') ?? [])].find(
        (g) => g.textContent.trim() === '1'
      )
      const lineEl = pane?.querySelector('.cm-line')
      return {
        headTop: head?.getBoundingClientRect().top,
        headBottom: head?.getBoundingClientRect().bottom,
        name: textBox(head?.querySelector('.browse-column-name')),
        heading: textBox(document.querySelector('.folder-browser .browse-places h2')),
        // The first rows under the band, side by side (owner, 2026-10-04,
        // a screenshot of Home beside the list's first row: "still like a px
        // off"): their tops and their text baselines, three of each.
        places: [...document.querySelectorAll('.folder-browser .browse-places .browse-place')].slice(0, 3).map((el) => ({
          top: el.getBoundingClientRect().top,
          base: textBox(el)?.base
        })),
        rows: [...document.querySelectorAll('[data-testid="browse-list"] [data-browse-path]')].slice(0, 3).map((el) => ({
          top: el.getBoundingClientRect().top,
          base: textBox(el.querySelector('.browse-name') ?? el)?.base
        })),
        line: textBox(lineEl),
        number: textBox(numEl),
        paneTop: pane?.getBoundingClientRect().top,
        button: !!document.querySelector('[data-open-full]')
      }
    })
  /** The baseline of an element's words AS DRAWN, in device pixels from
   *  the window's top: a screenshot of its box, decoded in the page, and the
   *  lowest ink row most columns reach (a descender or an icon reaches past
   *  it in only a few). Ink is whatever differs from the box's commonest
   *  shade, so a dark and a light theme read the same way. */
  const inkBaseline = async (sel) => {
    const box = await win.evaluate((q) => {
      const r = document.querySelector(q)?.getBoundingClientRect()
      return r ? { x: r.left, y: r.top, width: r.width, height: r.height, dpr: window.devicePixelRatio } : null
    }, sel)
    if (!box) return null
    const png = await win.screenshot({ clip: { x: box.x, y: box.y, width: box.width, height: box.height } })
    const row = await win.evaluate(async (b64) => {
      const img = new Image()
      img.src = `data:image/png;base64,${b64}`
      await img.decode()
      const c = document.createElement('canvas')
      c.width = img.naturalWidth
      c.height = img.naturalHeight
      const g = c.getContext('2d')
      g.drawImage(img, 0, 0)
      const d = g.getImageData(0, 0, c.width, c.height).data
      const lum = (i) => (d[i] + d[i + 1] + d[i + 2]) / 3
      const shades = new Map()
      for (let i = 0; i < d.length; i += 4) {
        const k = Math.round(lum(i) / 8)
        shades.set(k, (shades.get(k) ?? 0) + 1)
      }
      const ground = [...shades.entries()].sort((a, b) => b[1] - a[1])[0][0] * 8
      const bottoms = new Map()
      for (let x = 0; x < c.width; x += 1) {
        let low = -1
        for (let y = 0; y < c.height; y += 1) if (Math.abs(lum((y * c.width + x) * 4) - ground) > 60) low = y
        if (low >= 0) bottoms.set(low, (bottoms.get(low) ?? 0) + 1)
      }
      if (!bottoms.size) return null
      return [...bottoms.entries()].sort((a, b) => b[1] - a[1])[0][0]
    }, png.toString('base64'))
    return row === null ? null : Math.round(box.y * box.dpr) + row
  }
  const r1 = (n) => (typeof n === 'number' ? Math.round(n * 10) / 10 : n)
  const say = (m) =>
    JSON.stringify({
      head: [r1(m.headTop), r1(m.headBottom)],
      name: r1(m.name?.base),
      heading: r1(m.heading?.base),
      places: m.places?.map((q) => [r1(q.top), r1(q.base)]),
      rows: m.rows?.map((q) => [r1(q.top), r1(q.base)]),
      line: r1(m.line?.base),
      number: r1(m.number?.base),
      paneTop: r1(m.paneTop),
      button: m.button
    })
  const selected = () =>
    win.evaluate(() => document.querySelector('[data-testid="browse-list"] [aria-selected="true"]')?.getAttribute('data-browse-path') ?? '')
  const shown = (name) =>
    until(async () => {
      const m = await measure()
      return !!m.line && !!m.name && !!m.heading && (await selected()).endsWith(name)
    }, 12000)
  const check = async (label, shot, numbered = false) => {
    await sleep(400)
    const m = await measure()
    console.log(`  ${label}: ${say(m)}`)
    const ref = m.name?.base ?? NaN
    ok(Math.abs((m.heading?.base ?? -99) - ref) <= 0.5, `${label}: the sidebar's first heading is on the header's line (${say(m)})`)
    ok(Math.abs((m.line?.base ?? -99) - ref) <= 0.5, `${label}: the preview's first line of text is on the header's line`)
    if (numbered) ok(Math.abs((m.number?.base ?? -99) - ref) <= 0.5, `${label}: and so is its line number`)
    ok(
      m.places?.length === 3 && m.rows?.length === 3 && m.places.every((q, i) => Math.abs(q.top - m.rows[i].top) <= 0.5),
      `${label}: the sidebar's first rows start where the list's do (${JSON.stringify([m.places, m.rows])})`
    )
    // And their words share a baseline IN THE PIXELS. The font-metric measure
    // above read the list's text wrong by 1-4 device px (its face is one the
    // canvas does not resolve), so these rows are judged the way the owner
    // judged them: by where the ink sits.
    const home = await inkBaseline('.folder-browser .browse-places .browse-place')
    const file = await inkBaseline('[data-testid="browse-list"] [data-browse-path] .browse-name')
    ok(
      home !== null && file !== null && Math.abs(home - file) <= 1,
      `${label}: Home's words sit on the first file's baseline in the pixels (device rows ${home}, ${file})`
    )
    // NO FULL VIEW BUTTON over the preview (owner, 2026-10-04: "remove the
    // fullscreen icon in preview ... it gets confusing"): a double click on
    // the item opens it, and the pane starts at the list's own top.
    ok(!m.button, `${label}: there is no full view button over the preview`)
    ok(Math.abs((m.paneTop ?? -99) - (m.headTop ?? 99)) < 1, `${label}: and the pane starts at the list's top (${r1(m.paneTop)}, ${r1(m.headTop)})`)
    await win.screenshot({ path: join(SHOTS, `panels-align-${shot}.png`) })
    return m
  }
  try {
    await handoff(join(dir, 'notes.txt'))
    ok(await shown('notes.txt'), 'the Explorer shows notes.txt in the preview pane')
    await check('Medium, notes.txt', 'medium-txt')
    await win.locator('[data-testid="browse-list"] [data-browse-path$="main.ts"]').click()
    ok(await shown('main.ts'), 'main.ts in the preview pane')
    await check('Medium, main.ts', 'medium-ts', true)
    for (const size of ['Small', 'Large']) {
      await pickStyleSegment(win, 'explorer-size', size)
      await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
      await win.locator('[data-testid="browse-list"] [data-browse-path$="notes.txt"]').click()
      ok(await shown('notes.txt'), `${size}: notes.txt in the preview pane`)
      await check(`${size}, notes.txt`, `${size.toLowerCase()}-txt`)
    }
    await pickStyleSegment(win, 'explorer-size', 'Medium')
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.locator('[data-testid="browse-list"] [data-browse-path$="notes.txt"]').click()
    ok(await shown('notes.txt'), 'Medium again: notes.txt in the preview pane')

    // A NARROW WINDOW: the three still share a line, and the sidebar, which
    // lost its top padding to the band, still scrolls.
    const sizeBefore = await app.evaluate(({ BrowserWindow }) => (globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0]).getSize())
    await app.evaluate(({ BrowserWindow }) => (globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0]).setSize(760, 400))
    await until(() => win.evaluate(() => window.innerWidth <= 800), 4000, 50)
    await check('Narrow, notes.txt', 'narrow-txt')
    const scroll = await win.evaluate(async () => {
      const box = document.querySelector('.folder-browser .browse-places nav')
      if (!box || box.scrollHeight <= box.clientHeight + 4)
        return { overflows: false, inner: window.innerHeight, client: box?.clientHeight, content: box?.scrollHeight }
      box.scrollTop = 60
      await new Promise((r) => requestAnimationFrame(() => r(null)))
      const moved = box.scrollTop
      box.scrollTop = 0
      return { overflows: true, moved }
    })
    ok(scroll.overflows && scroll.moved > 0, `Narrow: the sidebar overflows and still scrolls (${JSON.stringify(scroll)})`)
    await app.evaluate(({ BrowserWindow }, [w, h]) => (globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0]).setSize(w, h), sizeBefore)
    await until(() => win.evaluate((w) => window.innerWidth >= w - 40, sizeBefore[0]), 4000, 50)

    // A LIGHT THEME draws the same line.
    const styleBefore = await switchStyle(win, 'paper')
    await check('Paper, notes.txt', 'paper-txt')
    await switchStyle(win, styleBefore)

    // A PICTURE AND A FILM: no button and no strip either; the pane starts at
    // the list's top like the text's.
    for (const name of ['one.png', 'ep1.mp4']) {
      await win.locator(`[data-testid="browse-list"] [data-browse-path$="${name}"]`).click()
      ok(
        await until(() => win.evaluate(() => !!document.querySelector('[data-browse-preview] :is(img, video, canvas)')), 10000),
        `${name} in the preview pane`
      )
      await sleep(400)
      const m = await win.evaluate(() => {
        const pane = document.querySelector('[data-browse-preview]')
        return {
          button: !!document.querySelector('[data-open-full]'),
          paneTop: pane?.getBoundingClientRect().top,
          headTop: document.querySelector('.browse-list-area .browse-columns')?.getBoundingClientRect().top
        }
      })
      ok(
        !m.button && Math.abs(m.paneTop - m.headTop) < 1,
        `${name}: no full view button, and the pane starts at the list's top (${JSON.stringify(m)})`
      )
      await win.screenshot({ path: join(SHOTS, `panels-align-${name.replace('.', '-')}.png`) })
    }

    // Full view is a double click on the item, the way the owner opens it.
    await win.locator('[data-testid="browse-list"] [data-browse-path$="notes.txt"]').click()
    ok(await shown('notes.txt'), 'notes.txt back in the preview pane')
    await win.locator('[data-testid="browse-list"] [data-browse-path$="notes.txt"]').dblclick()
    ok(
      await until(
        () =>
          win.evaluate(
            () =>
              !!document.querySelector('.cm-editor')?.getClientRects().length &&
              !document.querySelector('[data-testid="folder-browser"]')?.getClientRects().length
          ),
        8000
      ),
      'a double click on the item opens it in full view'
    )
  } finally {
    await app.close()
  }
}

/**
 * FOLDER ICONS (owner, 2026-10-31: "allow the user to pick folder icons both
 * for the sidebar things and folders in general. the user can pick from a set
 * of built in icons. at least 300 different icons and the list needs to be
 * optimized so it wont lag while scrolling the list, should also be fuzzy
 * searchable"). Change icon... on a folder row opens the picker with the
 * search focused; `cmra` finds camera first and `photo` finds it by its tag;
 * Enter picks, and the Explorer row and the folder's pin draw it, in the
 * folder colour and the row's ink; a relaunch keeps it; the keyboard walks the
 * grid; Escape changes nothing; Reset to default brings the folder back; the
 * grid holds a bounded DOM and scrolls without a long frame; a 3,000-folder
 * listing with 300 icons scrolls as it does with none; a rename in Prism (and
 * its undo) takes the icon along. From the review (2026-10-31): the grid's
 * keys never reach the folder or the tabs behind the picker, Enter on a blank
 * field picks nothing, Change icon for 2 folders sets both, and a cut and
 * paste carries the icon. No native dialog is opened (a picture from a file is
 * folderIconFileScenario).
 */
export async function folderIconsScenario(fixtures) {
  console.log('folder icons')
  const dir = join(fixtures, 'foldericons')
  const big = join(fixtures, 'foldericons-big')
  rmSync(dir, { recursive: true, force: true })
  rmSync(big, { recursive: true, force: true })
  for (const name of ['trips', 'work', 'plain', 'into']) mkdirSync(join(dir, name), { recursive: true })
  writeFileSync(join(dir, 'one.txt'), 'one\n')
  // Pictures with siblings, so a key that leaked past the picker would page
  // the open one (review, 2026-10-31).
  for (const name of ['a.png', 'b.png', 'c.png']) writeFileSync(join(dir, name), ZIP_PNG)
  mkdirSync(big, { recursive: true })
  for (let i = 0; i < 3000; i++) mkdirSync(join(big, `f${String(i).padStart(4, '0')}`))
  let { app, win } = await launch(join(dir, 'one.txt'))
  const list = () => win.locator('[data-testid="browse-list"]')
  const row = (name) => list().locator(`[data-browse-path$="\\\\${name}" i]`).first()
  const rowIcon = (name) => row(name).locator('.browse-name > svg').first()
  const pin = (name) =>
    win.locator(`.folder-browser .browse-places section[aria-label="Pinned"] .quick-access-pin[data-quick-access-path$="\\\\${name}" i]`)
  const dialog = () => win.locator('[role="dialog"]:has([data-folder-icon-picker])')
  const cells = () => dialog().locator('[data-icon-grid] [role="option"]')
  /** The pinned Explorer tab, walked to `folder` (up, then into it). */
  const toFolder = async (folder, first) => {
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 10000 })
    const leaf = basename(folder)
    for (let i = 0; i < 4 && (await row(first).count()) === 0; i++) {
      if ((await row(leaf).count()) === 1) {
        await row(leaf).dblclick()
        await until(async () => (await row(first).count()) === 1, 8000)
      } else {
        await list().focus()
        await win.keyboard.press('Alt+ArrowUp')
        await sleep(800)
      }
    }
    return (await row(first).count()) === 1
  }
  /** A row's own icon name, null for the folder glyph. */
  const iconOf = (name) => rowIcon(name).getAttribute('data-folder-icon', { timeout: 1000 }).catch(() => 'missing')
  const changeIcon = async (name) => {
    await row(name).locator('.browse-name-text').click({ button: 'right' })
    await win.getByRole('menuitem', { name: 'Change icon...', exact: true }).click()
    return until(async () => (await dialog().count()) === 1 && (await cells().count()) > 0, 8000)
  }
  const firstCell = () => cells().first().getAttribute('data-icon-name')
  const status = () => dialog().locator('[data-icon-status]').textContent()
  /** Frames and Blink's restyle time across `act` (panelDragScenario's way). */
  const measured = async (act) => {
    const cdp = await win.context().newCDPSession(win)
    await cdp.send('Performance.enable')
    const restyle = async () =>
      ((await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'RecalcStyleDuration')?.value ?? 0) * 1000
    await win.evaluate(() => {
      window.__frames = []
      let last = performance.now()
      window.__ticking = true
      const tick = (t) => {
        window.__frames.push(t - last)
        last = t
        if (window.__ticking) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    const before = await restyle()
    await act()
    await sleep(200)
    const frames = await win.evaluate(() => {
      window.__ticking = false
      return window.__frames.slice(1)
    })
    const restyled = (await restyle()) - before
    await cdp.detach().catch(() => {})
    return { worst: Math.round(Math.max(...frames)), frames: frames.length, restyled }
  }
  /** 60 wheel steps 16 ms apart over `box`, enough to cross `height` px. */
  const wheelThrough = async (box, height) => {
    await win.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    const step = Math.ceil(height / 60) + 10
    const sent = []
    for (let i = 0; i < 60; i++) {
      sent.push(win.mouse.wheel(0, step))
      await sleep(16)
    }
    await Promise.all(sent)
  }
  try {
    await win.evaluate(() => localStorage.removeItem('prism.folderIcons'))
    ok(await toFolder(dir, 'trips'), 'the Explorer shows the fixture folder')

    // 1. Change icon... on a folder row: the picker, its field focused.
    ok(await changeIcon('trips'), 'Change icon... on a folder row opens the picker')
    ok((await dialog().getAttribute('aria-label')) === 'Icon for trips', `it is titled for the folder (${await dialog().getAttribute('aria-label')})`)
    ok(
      await until(() => win.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Search icons'), 3000),
      'the search field has the focus'
    )
    const buttons = await dialog().locator('button:not([role="option"])').allTextContents()
    ok(
      JSON.stringify(buttons) === JSON.stringify(['Cancel', 'Reset to default', 'From a file...']),
      `its buttons are Cancel, Reset to default, From a file... (${buttons})`
    )

    // 2. Fuzzy: cmra is camera first; photo finds camera by its tag.
    await win.keyboard.type('cmra')
    ok(await until(async () => (await firstCell()) === 'camera', 5000), `cmra puts camera first (${await firstCell()})`)
    ok(/match/.test(await status()), `the status counts matches (${await status()})`)
    await dialog().locator('input[aria-label="Search icons"]').fill('photo')
    ok(await until(async () => (await dialog().locator('[data-icon-name="camera"]').count()) === 1, 5000), 'photo finds camera by its tag')
    await dialog().locator('input[aria-label="Search icons"]').fill('cmra')
    ok(await until(async () => (await firstCell()) === 'camera', 5000), 'cmra again')

    // 3. Enter picks and closes; the row draws camera in the folder colour.
    await win.keyboard.press('Enter')
    ok(await until(async () => (await dialog().count()) === 0, 5000), 'Enter picks and closes the picker')
    ok(await until(async () => (await iconOf('trips')) === 'camera', 8000), 'the Explorer row draws camera')
    const folderColour = await cssColour(win, 'var(--p-tree-folder)')
    const drawn = await rowIcon('trips').evaluate((el) => getComputedStyle(el).color)
    ok(drawn === folderColour, `in the folder colour (${drawn}, ${folderColour})`)
    ok((await iconOf('plain')) === null, 'a folder with no icon keeps the folder glyph')
    const stored = JSON.parse((await win.evaluate(() => localStorage.getItem('prism.folderIcons'))) ?? '{}')
    ok(Object.values(stored).some((v) => v.set === 'camera') && Object.keys(stored).length === 1, `stored once, by path (${JSON.stringify(stored)})`)
    // Pinned, its sidebar row draws the same, in the row's ink.
    await row('trips').locator('.browse-name-text').click({ button: 'right' })
    await win.getByRole('menuitem', { name: 'Pin to Quick access', exact: true }).click()
    ok(await until(async () => (await pin('trips').locator('svg[data-folder-icon="camera"]').count()) === 1, 5000), 'the pin draws camera too')
    const ink = await pin('trips').locator('svg').first().evaluate((el) => getComputedStyle(el).color)
    const dim = await cssColour(win, 'var(--p-dim)')
    ok(ink === dim, `in the row's ink, as the Known Folder glyphs (${ink}, ${dim})`)
    // The pin's own menu offers it; a drive's does not.
    await pin('trips').click({ button: 'right' })
    ok((await win.getByRole('menuitem', { name: 'Change icon...', exact: true }).count()) === 1, 'a pin offers Change icon...')
    await win.keyboard.press('Escape')
    await win.locator('.folder-browser .browse-places section[aria-label="This PC"] .browse-drive').first().click({ button: 'right' })
    ok((await win.getByRole('menuitem', { name: 'Change icon...', exact: true }).count()) === 0, 'a drive does not')
    await win.keyboard.press('Escape')

    // 4. A relaunch keeps both.
    await app.close()
    await sleep(900)
    ;({ app, win } = await launch(join(dir, 'one.txt')))
    ok(await toFolder(dir, 'trips'), 'after a relaunch')
    ok(await until(async () => (await iconOf('trips')) === 'camera', 8000), 'the row still draws camera')
    ok((await pin('trips').locator('svg[data-folder-icon="camera"]').count()) === 1, 'and so does the pin')

    // 5. The keyboard: Down into the grid, Right, Right, Enter picks the third.
    ok(await changeIcon('work'), 'the picker again, on another folder')
    ok(/^[\d,]+ icons$/.test(await status()), `unsearched, it counts the icons (${await status()})`)
    const third = await cells().nth(2).getAttribute('data-icon-name')
    await win.keyboard.press('ArrowDown')
    await win.keyboard.press('ArrowRight')
    await win.keyboard.press('ArrowRight')
    await win.keyboard.press('Enter')
    ok(await until(async () => (await iconOf('work')) === third, 5000), `Down, Right, Right, Enter picks the third icon (${third})`)
    // Its current icon is marked; Escape changes nothing.
    ok(await changeIcon('work'), 'and again')
    ok((await dialog().locator('[data-current]').getAttribute('data-icon-name')) === third, 'the icon it has is marked')
    await win.keyboard.press('Escape')
    ok(await until(async () => (await dialog().count()) === 0, 3000), 'Escape closes')
    ok((await iconOf('work')) === third, 'with no change')

    // 6. Reset to default: the folder glyph is back.
    ok(await changeIcon('work'), 'once more')
    await dialog().getByRole('button', { name: 'Reset to default', exact: true }).click()
    ok(await until(async () => (await iconOf('work')) === null, 5000), 'Reset to default brings the folder glyph back')

    // 7. THE GRID STAYS LIGHT: every icon, a bounded DOM, a smooth wheel.
    ok(await changeIcon('plain'), 'the picker, for the scroll')
    const total = Number((await status()).replace(/[^\d]/g, ''))
    ok(total >= 2015, `it offers every icon (${total})`)
    const inDom = await cells().count()
    ok(inDom > 0 && inDom < 150, `the DOM holds ${inDom} cells of ${total}`)
    const grid = dialog().locator('[data-icon-grid]')
    const gridBox = await grid.boundingBox()
    const height = await grid.evaluate((el) => el.scrollHeight)
    await sleep(300)
    const scroll = await measured(() => wheelThrough(gridBox, height))
    console.log(`  (picker: worst frame ${scroll.worst}ms over ${scroll.frames} frames, restyle ${scroll.restyled.toFixed(1)}ms)`)
    ok(scroll.worst < 34, `scrolling the grid, the longest frame is ${scroll.worst}ms`)
    // Measured 54.6ms on the first run (2026-10-31, 266 frames); the budget
    // leaves a busy machine room and still catches a grid that restyles all.
    ok(scroll.restyled < 90, `style recalculation over the whole scroll ${scroll.restyled.toFixed(1)}ms`)
    const end = await grid.evaluate((el) => el.scrollTop + el.clientHeight >= el.scrollHeight - 1)
    ok(end && (await dialog().locator('[data-icon-name="zoom-out"]').count()) === 1, 'the last icon is reachable')
    ok((await cells().count()) < 150, `and the DOM stayed bounded (${await cells().count()})`)
    await win.keyboard.press('Escape')
    ok(await until(async () => (await dialog().count()) === 0, 3000), 'Escape closes the picker')

    // 9. THE PICKER OWNS ITS KEYS (review, 2026-10-31): with a picture
    // selected and siblings beside it, the grid's arrows and pages walk the
    // grid only, and Ctrl+W there closes no tab behind the scrim.
    const shown = () =>
      win.evaluate(() => [...document.querySelectorAll('img[alt]')].find((i) => i.getClientRects().length)?.getAttribute('alt') ?? '')
    const selectedRow = () =>
      list().locator('.browse-row[data-selected]').evaluateAll((els) => els.map((r) => (r.getAttribute('data-browse-path') ?? '').split(/[\\/]/).pop()).join(','))
    await row('b.png').locator('.browse-name-text').click()
    ok(await until(async () => (await selectedRow()) === 'b.png', 5000), `a picture is selected (${await selectedRow()})`)
    await sleep(600)
    const pictureBefore = await shown()
    const tabCount = () => win.locator('[role="tablist"] [role="tab"]').count()
    const tabsBefore = await tabCount()
    await pin('trips').click({ button: 'right' })
    await win.getByRole('menuitem', { name: 'Change icon...', exact: true }).click()
    ok(await until(async () => (await dialog().count()) === 1 && (await cells().count()) > 0, 8000), 'the picker opens from the pin')
    await win.keyboard.press('ArrowDown')
    ok(
      await until(() => win.evaluate(() => !!document.activeElement?.closest('[data-icon-grid]')), 3000),
      'Down puts the focus in the grid'
    )
    for (const key of ['ArrowDown', 'ArrowDown', 'PageDown', 'ArrowUp', 'PageUp', 'ArrowDown']) {
      await win.keyboard.press(key)
      await sleep(120)
    }
    await sleep(400)
    ok(
      (await selectedRow()) === 'b.png' && (await shown()) === pictureBefore,
      `the arrows and pages in the grid leave the folder alone (${await selectedRow()}, ${await shown()} against ${pictureBefore})`
    )
    await win.keyboard.press('Control+w')
    await sleep(500)
    ok((await tabCount()) === tabsBefore && (await dialog().count()) === 1, `Ctrl+W in the grid closes no tab behind it (${await tabCount()} of ${tabsBefore})`)
    await win.keyboard.press('Escape')
    ok(await until(async () => (await dialog().count()) === 0, 3000), 'Escape closes the picker')
    ok((await selectedRow()) === 'b.png', 'and the same picture is still selected')

    // 11. Change icon for N folders: two marked folder rows, one pick.
    await row('work').locator('.browse-name-text').click()
    await row('plain').locator('.browse-name-text').click({ modifiers: ['Control'] })
    await row('plain').locator('.browse-name-text').click({ button: 'right' })
    const many = win.getByRole('menuitem', { name: 'Change icon for 2 folders...', exact: true })
    ok(await until(async () => (await many.count()) === 1, 3000), 'two marked folders offer Change icon for 2 folders...')
    await many.click()
    ok(await until(async () => (await dialog().count()) === 1 && (await cells().count()) > 0, 8000), 'the picker opens for both')
    ok((await dialog().getAttribute('aria-label')) === 'Icon for 2 folders', `titled for the count (${await dialog().getAttribute('aria-label')})`)
    // An Enter on the blank field picks nothing (review, 2026-10-31).
    await win.keyboard.press('Enter')
    await sleep(400)
    ok((await dialog().count()) === 1, 'Enter on the blank search field picks nothing')
    await win.keyboard.type('star')
    ok(await until(async () => (await firstCell()) === 'star', 5000), `star first (${await firstCell()})`)
    await win.keyboard.press('Enter')
    ok(
      await until(async () => (await iconOf('work')) === 'star' && (await iconOf('plain')) === 'star', 8000),
      'both marked folders draw the icon'
    )

    // 12. A cut and paste in Prism is a move: the icon goes along.
    await row('work').locator('.browse-name-text').click()
    await win.keyboard.press('Control+x')
    ok(await until(async () => (await row('work').getAttribute('data-cut')) !== null, 8000), 'Ctrl+X marks the folder cut')
    await row('into').locator('.browse-name-text').click({ button: 'right' })
    const pasteRow = win.locator('[role="menu"] [role="menuitem"]:has-text("Paste")').first()
    await until(async () => (await pasteRow.count()) === 1 && !(await pasteRow.isDisabled()), 6000, 100)
    await pasteRow.click()
    ok(await until(() => existsSync(join(dir, 'into', 'work')) && !existsSync(join(dir, 'work')), 10000), 'the folder moved into another')
    const movedKey = join(dir, 'into', 'work').toLowerCase()
    ok(
      await until(async () => {
        const map = JSON.parse((await win.evaluate(() => localStorage.getItem('prism.folderIcons'))) ?? '{}')
        return Object.entries(map).some(([k, v]) => k.toLowerCase().replace(/\//g, '\\') === movedKey && v.set === 'star')
      }, 5000),
      'and its icon went with it'
    )

    // 10. A rename in Prism takes the icon along, and its undo brings it back.
    await row('trips').locator('.browse-name-text').click()
    await win.keyboard.press('F2')
    const field = win.locator('.browse-list input[aria-label="New name"]')
    ok(await until(async () => (await field.count()) === 1, 5000), 'F2 asks for a new name')
    await field.fill('journeys')
    await field.press('Enter')
    ok(await until(async () => (await iconOf('journeys')) === 'camera', 8000), 'the renamed folder keeps its icon')
    await list().focus()
    await win.keyboard.press('Control+z')
    ok(await until(async () => (await iconOf('trips')) === 'camera', 8000), 'and its undo takes it back')

    // 8. BIG LISTINGS: 3,000 folders scroll end to end as fast with 300 icons
    // as with none.
    ok(await toFolder(big, 'f0000'), 'the folder of 3,000 folders')
    const listBox = await list().boundingBox()
    const listHeight = await list().evaluate((el) => el.scrollHeight)
    const top = () => list().evaluate((el) => { el.scrollTop = 0; el.dispatchEvent(new Event('scroll')) })
    await sleep(500)
    const bare = await measured(() => wheelThrough(listBox, listHeight))
    ok(await until(async () => (await row('f2999').count()) === 1, 5000), 'with no icons the scroll reaches the last folder')
    // 300 icons, set the way another window would (a storage write and its
    // event), then from the top again.
    await win.evaluate((root) => {
      const icons = {}
      for (let i = 0; i < 3000; i += 10) icons[`${root}\\f${String(i).padStart(4, '0')}`.toLowerCase()] = { set: i % 20 ? 'camera' : 'star' }
      const value = JSON.stringify(icons)
      localStorage.setItem('prism.folderIcons', value)
      window.dispatchEvent(new StorageEvent('storage', { key: 'prism.folderIcons', newValue: value }))
    }, big)
    await top()
    ok(await until(async () => (await iconOf('f0000')) === 'star', 8000), 'a folder of the 300 draws its icon')
    await sleep(500)
    const iconed = await measured(() => wheelThrough(listBox, listHeight))
    ok(await until(async () => (await row('f2999').count()) === 1, 5000), 'with icons the scroll reaches the last folder too')
    console.log(`  (3,000 folders: no icons worst ${bare.worst}ms restyle ${bare.restyled.toFixed(1)}ms; 300 icons worst ${iconed.worst}ms restyle ${iconed.restyled.toFixed(1)}ms)`)
    // THE BUDGET IS THE BARE LISTING'S, PLUS LITTLE (review, 2026-10-31): the
    // question here is what icons ADD. A flat 34 ms failed with 35 and 35,
    // the bare listing as slow as the iconed one (the folder-size walks of
    // 3,000 folders were landing at the same time), so it measured the
    // machine, not the icons. A listing that draws icons badly still blows
    // well past one frame more than the same listing without them.
    ok(
      iconed.worst <= Math.max(34, bare.worst + 17),
      `with icons the longest frame stays within a frame of none (${iconed.worst} against ${bare.worst})`
    )
    ok(iconed.restyled <= bare.restyled * 1.1 + 5, `icons cost no more restyling than none, within 10% (${iconed.restyled.toFixed(1)} against ${bare.restyled.toFixed(1)})`)
  } finally {
    await win.evaluate(() => {
      localStorage.removeItem('prism.folderIcons')
      localStorage.removeItem('prism.quickAccess')
    }).catch(() => {})
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
    rmSync(big, { recursive: true, force: true })
  }
}

/**
 * FOLDER ICONS FROM A FILE (owner, 2026-10-31: "or the user can also pick
 * their own icon from a file, and it will remember the folder location of
 * where the user picked an icon the last time"). No native dialog: main
 * answers `PRISM_E2E_PICK_ICON` (set in main's own environment between picks)
 * and records the options it would have opened with in
 * `globalThis.__e2eIconDialog`. From a file... on a folder row keeps a 64 px
 * PNG under userData by its hash and the row and its pin draw it as an
 * <img>; the first pick opens on Pictures and the next on the last pick's
 * folder; an SVG works too; a cancel leaves the picker up; a text file says
 * "That file isn't a picture Prism can use." and changes nothing; so does a
 * PNG that will not decode (review T2); a picture over 8,192 px a side is
 * refused by its header (review M2); JPG, GIF, BMP, WEBP and ICO decode for
 * real, a picture that is not square keeps its aspect, centred (review T1);
 * the dialog offers every still the viewer shows, and a 32 MB TIFF and a
 * JPEG XL (kinds the page cannot decode) are converted by main's ffmpeg and
 * kept the same way (owner, 2026-11-11);
 * a reset removes the copy no folder uses (review T3, the grace period cut
 * to 0 by `PRISM_E2E_ICON_FRESH_MS`); the source file can go; when Prism's
 * own copy goes, the folder glyph is back with no error and the entry is
 * dropped.
 */
export async function folderIconFileScenario(fixtures) {
  console.log('folder icons from a file')
  const dir = join(fixtures, 'foldericonfile')
  const picks = join(fixtures, 'foldericonfile-picks')
  rmSync(dir, { recursive: true, force: true })
  rmSync(picks, { recursive: true, force: true })
  // TIFF and JPEG XL (owner, 2026-11-11): kinds the page cannot decode, which
  // main converts through the bundled ffmpeg first. Made by that ffmpeg.
  const converted = HAS_FFMPEG ? ['tiff', 'jxl'] : []
  if (!HAS_FFMPEG) console.log(`  (no ffmpeg found (tried ${FFMPEG}), so the converted kinds are skipped)`)
  const kinds = ['jpg', 'gif', 'bmp', 'webp', 'ico', ...converted]
  for (const name of ['art', 'other', ...kinds.map((k) => `kind-${k}`)]) mkdirSync(join(dir, name), { recursive: true })
  writeFileSync(join(dir, 'one.txt'), 'one\n')
  mkdirSync(picks, { recursive: true })
  const logo = join(picks, 'logo.png')
  const badge = join(picks, 'badge.svg')
  const notes = join(picks, 'notes.txt')
  writeFileSync(logo, ZIP_PNG)
  // viewBox only: no size of its own, so it fills the square.
  writeFileSync(badge, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="#e33"/></svg>')
  writeFileSync(notes, 'not a picture\n')
  // A PNG header Prism measures (10 x 10) over bytes that never decode.
  const broken = join(picks, 'broken.png')
  writeFileSync(broken, Buffer.concat([ZIP_PNG.subarray(0, 33), Buffer.from('not the rest of a picture at all')]))
  // A PNG whose header says 40,000 x 40,000: refused before any decode.
  const vast = join(picks, 'vast.png')
  const vastBytes = Buffer.from(ZIP_PNG)
  vastBytes.writeUInt32BE(40000, 16)
  vastBytes.writeUInt32BE(40000, 20)
  writeFileSync(vast, vastBytes)
  // A 24-bit BMP of 32 x 16 (bottom-up, rows of 96 bytes), one colour.
  const bmp = (width, height, [r, g, b]) => {
    const row = Math.ceil((width * 3) / 4) * 4
    const out = Buffer.alloc(54 + row * height)
    out.write('BM', 0, 'ascii')
    out.writeUInt32LE(out.length, 2)
    out.writeUInt32LE(54, 10)
    out.writeUInt32LE(40, 14)
    out.writeInt32LE(width, 18)
    out.writeInt32LE(height, 22)
    out.writeUInt16LE(1, 26)
    out.writeUInt16LE(24, 28)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) out.set([b, g, r], 54 + y * row + x * 3)
    return out
  }
  writeFileSync(join(picks, 'wide.bmp'), bmp(32, 16, [0x20, 0x60, 0xe0]))
  // An ICO with one 16 x 16 32-bit BMP entry (height doubled for the mask).
  const ico = (() => {
    const side = 16
    const dib = Buffer.alloc(40 + side * side * 4 + side * 4)
    dib.writeUInt32LE(40, 0)
    dib.writeInt32LE(side, 4)
    dib.writeInt32LE(side * 2, 8)
    dib.writeUInt16LE(1, 12)
    dib.writeUInt16LE(32, 14)
    for (let i = 0; i < side * side; i++) dib.set([0x30, 0xc0, 0x30, 0xff], 40 + i * 4)
    const head = Buffer.alloc(22)
    head.writeUInt16LE(1, 2)
    head.writeUInt16LE(1, 4)
    head[6] = side
    head[7] = side
    head.writeUInt16LE(1, 10)
    head.writeUInt16LE(32, 12)
    head.writeUInt32LE(dib.length, 14)
    head.writeUInt32LE(22, 18)
    return Buffer.concat([head, dib])
  })()
  writeFileSync(join(picks, 'mark.ico'), ico)
  // A 1 x 1 GIF.
  writeFileSync(join(picks, 'dot.gif'), Buffer.from('R0lGODlhAQABAIAAAAUEBAAAACwAAAAAAQABAAACAkQBADs=', 'base64'))
  if (HAS_FFMPEG) {
    const ff = (args) => execFileSync(FFMPEG, ['-y', '-loglevel', 'error', ...args], { windowsHide: true, stdio: 'ignore' })
    // A 4,000 x 2,000 uncompressed TIFF: 32 MB, over the 16 MB a page-decoded
    // kind may be, and far over the 256 px ffmpeg makes it.
    ff(['-f', 'lavfi', '-i', 'color=c=0xd08020:s=4000x2000,format=rgb24', '-frames:v', '1', '-compression_algo', 'raw', join(picks, 'wide.tiff')])
    ff(['-f', 'lavfi', '-i', 'color=c=0x2080d0:s=40x20', '-frames:v', '1', join(picks, 'wide.jxl')])
  }
  let { app, win } = await launchWith({ PRISM_E2E_PICK_ICON: '' }, join(dir, 'one.txt'))
  const list = () => win.locator('[data-testid="browse-list"]')
  const row = (name) => list().locator(`[data-browse-path$="\\\\${name}" i]`).first()
  const pictureOf = (name) => row(name).locator('.browse-name > img[data-folder-icon="file"]')
  const ownIcon = (name) => row(name).locator('.browse-name > [data-folder-icon]')
  const pin = (name) =>
    win.locator(`.folder-browser .browse-places section[aria-label="Pinned"] .quick-access-pin[data-quick-access-path$="\\\\${name}" i]`)
  const dialog = () => win.locator('[role="dialog"]:has([data-folder-icon-picker])')
  const notice = () => win.locator(`[role="dialog"][aria-label="That didn't work"]`)
  const stored = async () => JSON.parse((await win.evaluate(() => localStorage.getItem('prism.folderIcons'))) ?? '{}')
  const userData = () => app.evaluate(({ app: a }) => a.getPath('userData'))
  const pictures = () => app.evaluate(({ app: a }) => a.getPath('pictures'))
  const pickAs = (path) =>
    app.evaluate((_e, p) => {
      process.env.PRISM_E2E_PICK_ICON = p
    }, path)
  const asked = () => app.evaluate(() => globalThis.__e2eIconDialog ?? null)
  const toFolder = async () => {
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 10000 })
    for (let i = 0; i < 4 && (await row('art').count()) === 0; i++) {
      if ((await row('foldericonfile').count()) === 1) {
        await row('foldericonfile').dblclick()
        await until(async () => (await row('art').count()) === 1, 8000)
      } else {
        await list().focus()
        await win.keyboard.press('Alt+ArrowUp')
        await sleep(800)
      }
    }
    return (await row('art').count()) === 1
  }
  const changeIcon = async (name) => {
    await row(name).locator('.browse-name-text').click({ button: 'right' })
    await win.getByRole('menuitem', { name: 'Change icon...', exact: true }).click()
    return until(async () => (await dialog().count()) === 1, 8000)
  }
  const fromFile = () => dialog().getByRole('button', { name: 'From a file...', exact: true }).click()
  /** The PNG's width and height from its header. */
  const pngSize = (file) => {
    const b = readFileSync(file)
    return b.subarray(1, 4).toString() === 'PNG' ? [b.readUInt32BE(16), b.readUInt32BE(20)] : null
  }
  try {
    await win.evaluate(() => {
      localStorage.removeItem('prism.folderIcons')
      localStorage.removeItem('prism.quickAccess')
    })
    // A clean start: no kept copies, no last folder.
    const data = await userData()
    rmSync(join(data, 'folder-icons'), { recursive: true, force: true })
    rmSync(join(data, 'icon-picks.json'), { force: true })
    ok(await toFolder(), 'the Explorer shows the fixture folder')

    // The picker has From a file... after Reset to default.
    ok(await changeIcon('art'), 'Change icon... opens the picker')
    const buttons = await dialog().locator('button:not([role="option"])').allTextContents()
    ok(
      JSON.stringify(buttons) === JSON.stringify(['Cancel', 'Reset to default', 'From a file...']),
      `its buttons are Cancel, Reset to default, From a file... (${buttons})`
    )

    // A cancelled pick leaves the picker up and changes nothing.
    await fromFile()
    ok(await until(async () => (await asked()) !== null, 5000), 'From a file... asks main for a picture')
    await sleep(500)
    ok((await dialog().count()) === 1 && (await ownIcon('art').count()) === 0, 'a cancel leaves the picker up and the folder as it was')
    // The first time, the dialog opens on Pictures.
    const first = await asked()
    ok(first.defaultPath === (await pictures()), `the first pick opens on Pictures (${first.defaultPath})`)
    const exts = first.filters?.[0]?.extensions ?? []
    ok(
      JSON.stringify(exts.slice(0, 9)) === JSON.stringify(['png', 'jpg', 'jpeg', 'jfif', 'gif', 'bmp', 'webp', 'ico', 'svg']),
      `it offers PNG JPG GIF BMP WEBP ICO SVG first (${exts})`
    )
    const more = ['jxl', 'avif', 'heic', 'heif', 'tif', 'tiff', 'psd', 'tga', 'qoi', 'jp2', 'dds', 'cr2']
    ok(
      more.every((e) => exts.includes(e)),
      `and every other still the viewer shows, JXL AVIF HEIC TIFF PSD and the rest (${more.filter((e) => !exts.includes(e))} missing)`
    )

    // A PNG: kept as Prism's own 64 px copy, the row draws it.
    await pickAs(logo)
    await fromFile()
    ok(await until(async () => (await dialog().count()) === 0, 8000), 'a picked picture closes the picker')
    ok(await until(async () => (await pictureOf('art').count()) === 1, 8000), 'the row draws the picture')
    const map = await stored()
    const artEntry = Object.values(map)[0] ?? {}
    ok(Object.keys(map).length === 1 && /^[0-9a-f]{64}$/.test(artEntry.file ?? ''), `stored by its hash (${JSON.stringify(map)})`)
    const artCopy = join(data, 'folder-icons', `${artEntry.file}.png`)
    ok(existsSync(artCopy), 'Prism keeps its own copy under userData')
    const size = existsSync(artCopy) ? pngSize(artCopy) : null
    ok(size && size[0] === 64 && size[1] === 64, `a 64 x 64 PNG (${size})`)
    const src = await pictureOf('art').getAttribute('src')
    ok(src?.startsWith('data:image/png;base64,'), 'drawn from a data URL, never a path')
    const drawn = await pictureOf('art').evaluate((img) => [img.getBoundingClientRect().width, img.naturalWidth])
    ok(drawn[0] > 8 && drawn[0] <= 24 && drawn[1] === 64, `at the row's icon size (${drawn})`)

    // Pinned, its sidebar row draws it too.
    await row('art').locator('.browse-name-text').click({ button: 'right' })
    await win.getByRole('menuitem', { name: 'Pin to Quick access', exact: true }).click()
    ok(await until(async () => (await pin('art').locator('img[data-folder-icon="file"]').count()) === 1, 5000), 'the pin draws the picture')

    // The next pick opens on the last pick's folder; an SVG works too.
    await pickAs(badge)
    ok(await changeIcon('other'), 'the picker on another folder')
    await fromFile()
    ok(await until(async () => (await pictureOf('other').count()) === 1, 8000), 'an SVG picture is drawn too')
    const second = await asked()
    ok(second.defaultPath?.toLowerCase() === picks.toLowerCase(), `the next pick opens where the last one was (${second.defaultPath})`)
    const svgSrc = await pictureOf('other').getAttribute('src')
    ok(svgSrc !== src && svgSrc?.startsWith('data:image/png;'), 'kept as its own PNG')
    const remembered = JSON.parse(readFileSync(join(data, 'icon-picks.json'), 'utf8'))
    ok(remembered.lastDir?.toLowerCase() === picks.toLowerCase(), `main remembers the folder (${JSON.stringify(remembered)})`)

    // A file that is not a picture says so and changes nothing.
    await pickAs(notes)
    ok(await changeIcon('other'), 'the picker again')
    await fromFile()
    ok(await until(async () => (await notice().count()) === 1, 8000), 'a text file brings up a notice')
    const said = await notice().textContent()
    ok(said?.includes("That file isn't a picture Prism can use."), `it says why (${said})`)
    await notice().getByRole('button', { name: 'Close', exact: true }).click()
    ok(await until(async () => (await notice().count()) === 0, 3000), 'Close closes it')
    ok((await pictureOf('other').getAttribute('src')) === svgSrc, 'and the folder keeps its picture')
    ok(Object.keys(await stored()).length === 2, 'nothing else changed')

    /** Pick `file` for folder `name`: the notice's text, or null when the picture took. */
    const pickFor = async (name, file) => {
      await pickAs(file)
      if (!(await changeIcon(name))) return 'no picker'
      await fromFile()
      const done = await until(async () => (await notice().count()) === 1 || (await dialog().count()) === 0, 8000)
      if (!done) return 'nothing happened'
      if ((await notice().count()) === 0) return null
      const text = await notice().textContent()
      await notice().getByRole('button', { name: 'Close', exact: true }).click()
      await until(async () => (await notice().count()) === 0, 3000)
      return text ?? ''
    }

    // A PNG whose header reads but whose picture never decodes: the page's
    // own decode fails, and it says so (review T2).
    const brokenSaid = await pickFor('other', broken)
    ok(brokenSaid?.includes("That file isn't a picture Prism can use."), `a picture that will not decode says so (${brokenSaid})`)
    // A picture too large to decode safely: refused by its header (review M2).
    const vastSaid = await pickFor('other', vast)
    ok(
      vastSaid?.includes('That picture is over 8,192 pixels wide or tall, too big for an icon.'),
      `a 40,000 px picture is refused before it is decoded (${vastSaid})`
    )
    ok((await pictureOf('other').getAttribute('src')) === svgSrc, 'and neither changed the folder')

    // JPG, GIF, BMP, WEBP and ICO through the real decoders (review T1). The
    // JPG and WEBP are the page's own canvas, 40 x 20, encoded by Chromium.
    const encoded = await win.evaluate(async () => {
      const c = document.createElement('canvas')
      c.width = 40
      c.height = 20
      const ctx = c.getContext('2d')
      const out = {}
      for (const [type, colour] of [
        ['image/jpeg', '#d02020'],
        ['image/webp', '#8020c0']
      ]) {
        ctx.fillStyle = colour
        ctx.fillRect(0, 0, 40, 20)
        out[type] = c.toDataURL(type, 0.95).split(',')[1]
      }
      return out
    })
    writeFileSync(join(picks, 'wide.jpg'), Buffer.from(encoded['image/jpeg'], 'base64'))
    writeFileSync(join(picks, 'wide.webp'), Buffer.from(encoded['image/webp'], 'base64'))
    const sources = {
      jpg: 'wide.jpg',
      gif: 'dot.gif',
      bmp: 'wide.bmp',
      webp: 'wide.webp',
      ico: 'mark.ico',
      tiff: 'wide.tiff',
      jxl: 'wide.jxl'
    }
    const kindSrcs = new Set([src, svgSrc])
    for (const kind of kinds) {
      const said = await pickFor(`kind-${kind}`, join(picks, sources[kind]))
      ok(said === null, `a ${kind.toUpperCase()} is decoded and kept (${said ?? 'kept'})`)
      ok(await until(async () => (await pictureOf(`kind-${kind}`).count()) === 1, 8000), `the ${kind.toUpperCase()} row draws it`)
      const s = await pictureOf(`kind-${kind}`).getAttribute('src')
      ok(s?.startsWith('data:image/png;base64,') && !kindSrcs.has(s), `as its own 64 px PNG (${kind})`)
      kindSrcs.add(s)
    }
    /** Alpha at the top edge and the middle of a kept copy, read back by the page. */
    const alphaOf = (name) =>
      pictureOf(name).evaluate(async (img) => {
        const pic = new Image()
        pic.src = img.src
        await pic.decode()
        const c = document.createElement('canvas')
        c.width = pic.naturalWidth
        c.height = pic.naturalHeight
        const ctx = c.getContext('2d')
        ctx.drawImage(pic, 0, 0)
        const at = (x, y) => ctx.getImageData(x, y, 1, 1).data[3]
        return { size: [pic.naturalWidth, pic.naturalHeight], top: at(32, 4), middle: at(32, 32), left: at(2, 32) }
      })
    for (const kind of ['bmp', 'jpg', ...converted]) {
      // A 2:1 picture fills 64 x 32 at y 16: clear above, solid across.
      const a = await alphaOf(`kind-${kind}`)
      ok(
        a.size[0] === 64 && a.size[1] === 64 && a.top === 0 && a.middle === 255 && a.left === 255,
        `a picture that is not square keeps its aspect, centred (${kind}: ${JSON.stringify(a)})`
      )
    }

    // A reset removes the copy no folder uses any more (review T3), with the
    // grace period cut to nothing so it goes at once.
    await app.evaluate(() => {
      process.env.PRISM_E2E_ICON_FRESH_MS = '0'
    })
    const iconsDir = join(data, 'folder-icons')
    const icoEntry = (await stored())[Object.keys(await stored()).find((k) => /kind-ico$/i.test(k))]
    const icoCopy = join(iconsDir, `${icoEntry?.file}.png`)
    ok(icoEntry?.file && existsSync(icoCopy), 'the ICO folder has its copy')
    ok(await changeIcon('kind-ico'), 'the picker on the ICO folder')
    await dialog().getByRole('button', { name: 'Reset to default', exact: true }).click()
    ok(await until(async () => (await ownIcon('kind-ico').count()) === 0, 5000), 'Reset to default brings the folder glyph back')
    ok(await until(async () => !existsSync(icoCopy), 5000), 'and main removes the copy no folder uses')
    ok(existsSync(artCopy), 'while a copy a folder uses stays')
    await app.evaluate(() => {
      delete process.env.PRISM_E2E_ICON_FRESH_MS
    })
    const kept = Object.keys(await stored()).length

    // The source file can go: Prism's copy stays.
    rmSync(logo, { force: true })
    await app.close()
    await sleep(900)
    ;({ app, win } = await launch(join(dir, 'one.txt')))
    ok(await toFolder(), 'after a relaunch')
    ok(await until(async () => (await pictureOf('art').count()) === 1, 8000), 'with its source file gone, the row still draws the picture')
    ok((await pin('art').locator('img[data-folder-icon="file"]').count()) === 1, 'and so does the pin')

    // Prism's own copy gone: the folder glyph, no error, the entry dropped.
    await app.close()
    await sleep(900)
    rmSync(artCopy, { force: true })
    ;({ app, win } = await launch(join(dir, 'one.txt')))
    ok(await toFolder(), 'relaunched without the copy')
    ok(await until(async () => (await pictureOf('other').count()) === 1, 8000), 'another folder still draws its picture')
    ok((await ownIcon('art').count()) === 0, 'the folder whose copy is gone draws the folder glyph')
    ok((await win.locator('[role="dialog"]').count()) === 0, 'with no error')
    ok(
      await until(async () => {
        const m = await stored()
        return Object.keys(m).length === kept - 1 && !Object.values(m).some((v) => v.file === artEntry.file)
      }, 5000),
      'and its entry is dropped, the others kept'
    )
  } finally {
    await win
      .evaluate(() => {
        localStorage.removeItem('prism.folderIcons')
        localStorage.removeItem('prism.quickAccess')
      })
      .catch(() => {})
    const data = await userData().catch(() => null)
    await app.close().catch(() => {})
    if (data) {
      rmSync(join(data, 'folder-icons'), { recursive: true, force: true })
      rmSync(join(data, 'icon-picks.json'), { force: true })
    }
    rmSync(dir, { recursive: true, force: true })
    rmSync(picks, { recursive: true, force: true })
  }
}

/**
 * DRAGGING A PANEL EDGE IS SMOOTH (owner, 2026-10-12: "the UI is very
 * unresponsive like when I'm dragging the left sidebar or the right sidebar
 * with the preview ... very choppy, very laggy"). Every move used to keep the
 * width in React state, re-rendering the whole App (and writing localStorage)
 * 42 to 54 times in a half-second drag, MEASURED here before the fix; a drag
 * now only paints the CSS variable and keeps the width once, on release. Each
 * grip dragged 160px in 80 moves 8 ms apart (a hand's pace) over a folder of
 * 400 rows with a picture in the preview: no width kept mid-drag, one keep on
 * release, no frame over 34 ms, and the width left is the one kept.
 */
export async function panelDragScenario(fixtures) {
  console.log('dragging a panel edge')
  const dir = join(fixtures, 'paneldrag')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  for (let i = 0; i < 400; i++) writeFileSync(join(dir, `row ${String(i).padStart(3, '0')}.txt`), `row ${i}\n`)
  writeFileSync(join(dir, 'a picture.png'), ZIP_PNG)
  const { app, win } = await launch(join(dir, 'row 000.txt'))
  // Blink's own counter of time spent restyling (CDP Performance metrics).
  const cdp = await win.context().newCDPSession(win)
  await cdp.send('Performance.enable')
  const restyleMs = async () =>
    ((await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'RecalcStyleDuration')?.value ?? 0) * 1000
  try {
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="folder-browser"] .browse-row', { timeout: 10000 })
    if ((await win.locator('[data-testid="browse-list"] [data-browse-path$="a picture.png"]').count()) === 0)
      await win.locator('[data-testid="browse-list"] [data-browse-path$="paneldrag"]').dblclick()
    ok(await until(async () => (await win.locator('[data-testid="browse-list"] [data-browse-path$="a picture.png"]').count()) === 1, 10000), 'the Explorer shows the folder of 400')
    await zipRow(win, 'a picture.png').click()
    ok(await until(async () => (await win.locator('[data-browse-preview] img').count()) > 0, 10000), 'the picture shows in the preview')
    await win.mouse.move(400, 300)
    await sleep(600)
    // What a move costs with nothing held: the harness's own share of the number.
    {
      const t0 = Date.now()
      for (let i = 1; i <= 40; i++) await win.mouse.move(300 + i * 4, 400)
      console.log(`  (idle moves cost ${((Date.now() - t0) / 40).toFixed(1)}ms each)`)
    }
    for (const [sel, dx] of [['.explorer-resize-places', 160], ['.explorer-resize-preview', -160]]) {
      const g = await win.locator(sel).boundingBox()
      ok(!!g, `${sel} is on screen`)
      const x = g.x + g.width / 2
      const y = g.y + g.height / 2
      await win.mouse.move(x, y)
      await win.mouse.down()
      // Every keep of a width also writes it to localStorage: counting those
      // writes counts the times the drag went through React state.
      await win.evaluate(() => {
        window.__keeps = 0
        if (!window.__counting) {
          window.__counting = true
          const set = Storage.prototype.setItem
          Storage.prototype.setItem = function (k, v) {
            if (k === 'prism.explorer.widths') window.__keeps++
            return set.call(this, k, v)
          }
        }
        window.__frames = []
        let last = performance.now()
        window.__ticking = true
        const tick = (t) => {
          window.__frames.push(t - last)
          last = t
          if (window.__ticking) requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      })
      // Sent without waiting for each, as a real mouse reports them, not one
      // per round trip: the page has to keep up on its own,
      // over 0.64 s, one every 8 ms: the pace of a hand on a 125 Hz mouse.
      const restyleBefore = await restyleMs()
      const started = Date.now()
      const sent = []
      for (let i = 1; i <= 80; i++) {
        sent.push(win.mouse.move(x + (dx * i) / 80, y))
        await sleep(8)
      }
      await Promise.all(sent)
      const perMove = (Date.now() - started) / 80
      const frames = await win.evaluate(() => {
        window.__ticking = false
        return window.__frames.slice(1)
      })
      const midway = await win.evaluate(() => window.__keeps)
      const restyled = (await restyleMs()) - restyleBefore
      await win.mouse.up()
      await sleep(300)
      const after = await win.evaluate(() => window.__keeps)
      const worst = Math.round(Math.max(...frames))
      const name = sel.includes('places') ? 'the places grip' : "the preview's grip"
      ok(midway === 0, `${name}: the drag paints without keeping, no width kept mid-drag (${midway} of 80 moves)`)
      ok(after === 1, `${name}: the release keeps it, once (${after})`)
      console.log(`  (${name}: ${perMove.toFixed(1)}ms a move, 80 moves 8 ms apart)`)
      // Changing an inherited variable on the workspace restyled everything
      // under it every frame; a pixel width on a box restyles the box.
      ok(restyled < 40, `${name}: style recalculation over the whole drag ${restyled.toFixed(0)}ms`)
      ok(worst < 34, `${name}: the longest frame while dragging is ${worst}ms (${frames.length} frames)`)
    }
    const saved = JSON.parse(await win.evaluate(() => localStorage.getItem('prism.explorer.widths') ?? '{}'))
    const shown = await win.evaluate(() => ({
      places: Math.round(document.querySelector('[data-testid="folder-browser"] .browse-places')?.getBoundingClientRect().width ?? 0),
      preview: Math.round(document.querySelector('[data-browse-preview]')?.getBoundingClientRect().width ?? 0)
    }))
    ok(Math.abs(saved.places - shown.places) <= 1 && Math.abs(saved.preview - shown.preview) <= 1, `and the widths the drags left are the ones kept (${JSON.stringify(saved)} vs ${JSON.stringify(shown)})`)
  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * SIDEBAR POSITION MOVES THE EXPLORER'S SIDEBAR (#304; owner, 2026-10-07: "fix
 * the setting in Explorer for the sidebar where you can put it on the right
 * side or the left side? I think that's just an empty setting for now ... when
 * the sidebar goes on the right, the preview menu and button to open it would
 * have to go on the left"), AND IT IS TWO SETTINGS (owner, the same day, after
 * testing one shared row: "No, it should be two settings, one on the project
 * tab and one on the explorer tab"). Explorer > Layout's row (`explorer-side`)
 * moves the places and leaves a project's tree where it is; Project settings'
 * row (`tree-side`) moves the tree and leaves the Explorer where it is. On the
 * right: the places against the window's right edge, the preview pane against
 * its left, the preview toggle before the history buttons; the toggle, both
 * grips, the hide, the peek and the pin all work turned round, one coat of a
 * see-through ground everywhere, and Left again gives back every box exactly.
 * Both choices outlive a restart.
 */
export async function explorerSideScenario(fixtures) {
  console.log('explorer sidebar side (#304)')
  const dir = join(fixtures, 'explorerside')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, 'sub'), { recursive: true })
  writeFileSync(join(dir, 'notes.txt'), Array.from({ length: 30 }, (_, i) => `line ${i + 1} of the notes`).join('\n'))
  writeFileSync(join(dir, 'other.txt'), 'other\n')
  let { app, win } = await launch(join(dir, 'notes.txt'))
  let widthsBefore = null
  const kept = styleKeeper()
  const browser = '[data-testid="folder-browser"]'
  const boxes = () =>
    win.evaluate((b) => {
      const at = (q) => {
        const el = document.querySelector(q)
        if (!el || !el.getClientRects().length) return null
        const r = el.getBoundingClientRect()
        return { x: Math.round(r.left), r: Math.round(r.right), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }
      }
      return {
        side: document.querySelector(b)?.getAttribute('data-side') ?? 'left',
        work: at('.browse-workspace'),
        places: at(`${b} .browse-places`),
        list: at(`${b} .browse-list-area`),
        pane: at('[data-browse-preview]'),
        toggle: at(`${b} [aria-label="Preview pane"]`),
        back: at(`${b} [aria-label="Back"]`),
        field: at(`${b} .browse-path`),
        search: at('[data-testid="browse-search-button"]'),
        status: at(`${b} .browse-status`),
        placesGrip: at('.explorer-resize-places'),
        previewGrip: at('.explorer-resize-preview')
      }
    }, browser)
  const say = (m) => JSON.stringify(m)
  const settle = () => sleep(500)
  const toExplorer = async () => {
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector(`${browser} .browse-row`, { timeout: 10000 })
  }
  const pick = async (name) => {
    await zipRow(win, name).click()
    ok(
      await until(() => win.evaluate(() => !!document.querySelector('[data-browse-preview]')?.textContent?.includes('line 1 of the notes')), 10000),
      `${name} previews`
    )
    await win.mouse.move(400, 300)
    await settle()
  }
  const toggle = () => win.locator(`${browser} [aria-label="Preview pane"]`)
  const placesShown = async () => (await win.locator(`${browser} .browse-places`).count()) === 1
  const drag = async (sel, dx) => {
    const g = await win.locator(sel).boundingBox()
    const x = g.x + g.width / 2
    const y = g.y + g.height / 2
    await win.mouse.move(x, y)
    await win.mouse.down()
    await win.mouse.move(x + dx / 2, y, { steps: 3 })
    await win.mouse.move(x + dx, y, { steps: 3 })
    await win.mouse.up()
    await settle()
  }
  try {
    widthsBefore = await win.evaluate(() => localStorage.getItem('prism.explorer.widths'))
    // 0. THE ROW: the Explorer's first in its Layout (the project tree's row
    // went with the projects, 2026-10-26).
    await gotoPref(win, 'explorer-side')
    const firstInLayout = await win.evaluate(() => document.querySelector('[data-settings-section="layout"] [data-pref]')?.getAttribute('data-pref'))
    ok(firstInLayout === 'explorer-side', `the Explorer's Sidebar position is the first row of its Layout (${firstInLayout})`)
    const explorerSub = (await win.locator('[data-pref="explorer-side"]').innerText()).replace(/\s+/g, ' ')
    ok(/Sidebar position/.test(explorerSub) && /places panel/.test(explorerSub), `it names the places panel (${explorerSub})`)
    await win.click('[aria-label="Settings"]')
    await sleep(400)
    await pickStyleSegment(win, 'explorer-side', 'Left')

    // 1. LEFT, as it always was.
    await explorerAt(win, dir)
    if (!(await placesShown())) await win.click('[data-panel-toggle]')
    ok(await until(placesShown, 4000), 'the places are shown')
    if ((await toggle().getAttribute('aria-pressed')) !== 'true') await toggle().click()
    await pick('notes.txt')
    // The panels at their own widths, so a later scenario starts where it did.
    await win.locator('.explorer-resize-places').dblclick()
    await win.locator('.explorer-resize-preview').dblclick()
    await win.mouse.move(400, 300)
    await settle()
    const left = await boxes()
    console.log(`  left: ${say(left)}`)
    ok(left.side === 'left' && left.places?.x === left.work.x, 'Left: the places are at the left edge')
    ok(left.pane?.r === left.work.r && left.pane.x >= left.list.r - 1, 'Left: the preview is at the right edge, right of the list')
    ok(left.toggle.x >= left.field.r && left.toggle.r <= left.search.x, 'Left: the preview toggle is after the address, before search')
    await win.screenshot({ path: join(SHOTS, 'explorer-side-left.png') })

    // 2. THE EXPLORER'S RIGHT.
    await pickStyleSegment(win, 'explorer-side', 'Right')
    ok((await win.evaluate(() => localStorage.getItem('prism.explorer.side'))) === 'right', 'the Explorer row stores its own key')
    await toExplorer()
    await pick('notes.txt')
    const right = await boxes()
    console.log(`  right: ${say(right)}`)
    ok(right.side === 'right', 'Right: the browser says so')
    ok(right.places?.r === right.work.r, `Right: the places are at the window's right edge (${say(right.places)} in ${say(right.work)})`)
    ok(right.pane?.x === right.work.x && right.pane.r <= right.list.x + 1, `Right: the preview is at the left edge, left of the list (${say(right.pane)}, list ${say(right.list)})`)
    ok(right.list.r <= right.places.x + 1, 'Right: the list sits between them')
    ok(right.toggle.r <= right.back.x && right.toggle.r <= right.field.x, `Right: the preview toggle leads the address row, before Back (${say(right.toggle)} back ${say(right.back)})`)
    ok(right.search.x >= right.field.r, 'Right: search stays at the far end')
    ok(right.places.w === left.places.w && right.pane.w === left.pane.w && right.list.w === left.list.w, `Right: every panel keeps its width (${left.places.w}/${left.list.w}/${left.pane.w} -> ${right.places.w}/${right.list.w}/${right.pane.w})`)
    ok(right.placesGrip?.r === right.places.x && left.placesGrip?.x === left.places.r, `the places grip is its left twin turned round (${say(left.placesGrip)} / ${say(right.placesGrip)})`)
    ok(right.previewGrip?.r === right.pane.r && left.previewGrip?.x === left.pane.x, `the preview grip too (${say(left.previewGrip)} / ${say(right.previewGrip)})`)
    ok(right.status.x === right.work.x && right.status.r === right.places.x, `the status line runs under the preview and the list (${say(right.status)})`)
    for (const [scheme, style] of [['dark', 'new-void'], ['light', 'paper']]) {
      await kept.set(win, style)
      await win.mouse.move(400, 300)
      await sleep(700)
      await win.screenshot({ path: join(SHOTS, `explorer-side-right-${scheme}.png`) })
    }

    // 3. One coat of a see-through ground on every panel, turned round too.
    await switchStyle(win, 'glacier')
    await win.mouse.move(400, 300)
    await sleep(800)
    const want = await groundAlphaOf(win)
    ok(want < 1, 'Glacier is a see-through style')
    for (const [label, sel] of [
      ['the list', '[data-testid="browse-list"]'],
      ['the places', `${browser} .browse-places`],
      ['the preview pane', '[data-browse-preview]'],
      ['the status line', `${browser} .browse-status`],
      ['the address bar', `${browser} > .browse-toolbar`]
    ]) {
      let m = null
      await until(async () => {
        m = await coatsUnder(win, sel)
        return !!m && Math.abs(m.total - want) <= 0.02
      }, 3000, 100)
      ok(!!m && Math.abs(m.total - want) <= 0.02, `Right, ${label}: one coat of the see-through ground (${m ? `${m.total.toFixed(3)} of ${want.toFixed(3)}: ${m.coats.join(' + ')}` : 'not found'})`)
    }
    await win.screenshot({ path: join(SHOTS, 'explorer-side-right-glass.png') })
    await switchStyle(win, 'new-void')
    await sleep(400)

    // 4. THE TOGGLE: shut, the list reaches the left edge; open, the pane is back.
    await toggle().click()
    ok(await until(async () => !(await boxes()).pane, 3000, 50), 'Right: the toggle shuts the preview')
    await settle()
    let now = await boxes()
    ok(now.list.x === now.work.x && now.places.r === now.work.r, `and the list reaches the left edge (${say(now.list)})`)
    await toggle().click()
    ok(await until(async () => !!(await boxes()).pane, 3000, 50), 'the toggle opens it again')
    await sleep(700)
    now = await boxes()
    ok(now.pane.x === now.work.x && now.pane.w === right.pane.w && now.list.x === right.list.x, `at the left edge, at its width (${say(now.pane)})`)

    // 5. THE GRIPS: toward the middle widens, the far side stays put.
    await drag('.explorer-resize-places', -40)
    now = await boxes()
    ok(now.places.w === right.places.w + 40 && now.places.r === now.work.r, `dragging the places' grip left widens them, against the right edge (${right.places.w} -> ${now.places.w})`)
    await win.locator('.explorer-resize-places').focus()
    await win.keyboard.press('ArrowLeft')
    await settle()
    const keyed = await boxes()
    ok(keyed.places.w === now.places.w + 16, `ArrowLeft on it widens them too (${now.places.w} -> ${keyed.places.w})`)
    await drag('.explorer-resize-preview', 40)
    now = await boxes()
    ok(now.pane.w === right.pane.w + 40 && now.pane.x === now.work.x, `dragging the preview's grip right widens it, against the left edge (${right.pane.w} -> ${now.pane.w})`)
    const saved = JSON.parse(await win.evaluate(() => localStorage.getItem('prism.explorer.widths') ?? '{}'))
    ok(saved.places === keyed.places.w && saved.preview === now.pane.w, `and both widths are remembered (${JSON.stringify(saved)})`)
    await win.screenshot({ path: join(SHOTS, 'explorer-side-right-resized.png') })
    await win.locator('.explorer-resize-places').dblclick()
    await win.locator('.explorer-resize-preview').dblclick()
    await win.mouse.move(400, 300)
    await settle()
    now = await boxes()
    ok(now.places.w === right.places.w && now.pane.w === right.pane.w, 'a double-click gives each its own width back')

    // 6. HIDDEN, the list takes the right edge; the edge peeks them over it.
    await win.click('[data-panel-toggle]')
    ok(await until(async () => !(await placesShown()), 3000), 'the toggle hides the places')
    await settle()
    const hiddenBoxes = await boxes()
    ok(hiddenBoxes.list.r === hiddenBoxes.work.r, `and the list reaches the right edge (${say(hiddenBoxes.list)})`)
    const edgeY = Math.round(hiddenBoxes.work.y + hiddenBoxes.work.h / 2)
    const away = { x: Math.round(hiddenBoxes.work.x + hiddenBoxes.work.w * 0.4), y: edgeY }
    await win.mouse.move(away.x, away.y)
    await sleep(50)
    await win.mouse.move(hiddenBoxes.work.r - 2, edgeY)
    ok(
      await until(async () => (await win.locator(`${browser}[data-places-peek="in"] .browse-places`).count()) === 1, 2000, 25),
      'resting on the RIGHT edge brings the places out'
    )
    await sleep(300)
    const peek = await boxes()
    ok(peek.places.r === peek.work.r && Math.abs(peek.places.w - right.places.w) <= 1, `over the list at the right edge, at their own width (${say(peek.places)})`)
    ok(JSON.stringify(peek.list) === JSON.stringify(hiddenBoxes.list), 'and the list did not move')
    const shadow = await win.evaluate((b) => getComputedStyle(document.querySelector(`${b} .browse-places`)).boxShadow, browser)
    ok(/-10px/.test(shadow), `the shadow falls on the list's side (${shadow})`)
    await win.screenshot({ path: join(SHOTS, 'explorer-side-right-peek.png') })
    await win.mouse.move(away.x, away.y, { steps: 4 })
    // As quick as Flare's (owner, 2026-10-27): a 100 ms grace and the 180 ms
    // slide, so gone inside 450 ms (300 ms of grace took about 480).
    const leftAt = Date.now()
    ok(await until(async () => !(await placesShown()), 2000, 10), 'they go when the pointer leaves')
    const goneMs = Date.now() - leftAt
    ok(goneMs < 450, `and quickly, as Flare's do (${goneMs} ms)`)
    await win.mouse.move(hiddenBoxes.work.r - 2, edgeY)
    ok(await until(async () => (await win.locator(`${browser}[data-places-peek="in"]`).count()) === 1, 2000, 25), 'out again')
    await sleep(300)
    await win.locator(`${browser} [data-peek-pin]`).click()
    ok(
      await until(async () => (await win.locator(`${browser}[data-places-peek]`).count()) === 0 && (await placesShown()), 3000),
      'and their pin keeps them'
    )
    await win.mouse.move(400, 300)
    await settle()
    now = await boxes()
    ok(now.places.r === now.work.r && now.places.w === right.places.w, `pinned at the right edge (${say(now.places)})`)

    // 7. THE EXPLORER'S LEFT AGAIN: every Explorer box exactly as it was.
    await pickStyleSegment(win, 'explorer-side', 'Left')
    await toExplorer()
    await pick('notes.txt')
    const back = await boxes()
    ok(JSON.stringify(back) === JSON.stringify(left), `Left again puts the Explorer back as it was, every box exactly (${say(back)} vs ${say(left)})`)
    await win.screenshot({ path: join(SHOTS, 'explorer-side-left-again.png') })

    // 8. A RESTART keeps it. (Measured against the window it
    // opens at: a restart restores the window's size, not to the pixel.)
    await pickStyleSegment(win, 'explorer-side', 'Right')
    await app.close()
    await sleep(900)
    ;({ app, win } = await launch(join(dir, 'notes.txt')))
    ok((await win.evaluate(() => localStorage.getItem('prism.explorer.side'))) === 'right', 'the choice is stored')
    await explorerAt(win, dir)
    await pick('notes.txt')
    const again = await boxes()
    ok(again.side === 'right' && again.places?.r === again.work.r && again.pane?.x === again.work.x, `after a restart the places are on the right and the preview on the left (${say(again)})`)
    ok(again.toggle.r <= again.back.x, 'and the preview toggle still leads the address row')
  } finally {
    await win
      .evaluate((w) => {
        localStorage.setItem('prism.explorer.side', 'left')
        localStorage.setItem('prism.explorer.places', '1')
        if (w === null) localStorage.removeItem('prism.explorer.widths')
        else localStorage.setItem('prism.explorer.widths', w)
      }, widthsBefore)
      .catch(() => {})
    await kept.restore(win)
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * A FOLDER'S OWN RING (owner, 2026-11-17: "let me click for example users and
 * it then opens a new diagram which shows within that folder what takes up
 * space, then let me redo this over and over, it should also be possible to go
 * back"). Layout A of the mockup: a place row over the ring, Back, the trail,
 * and Open for the folder on show. Sizes come from a table in the index's
 * place (`PRISM_E2E_SIZES`): this PC's Everything is out of reach on the
 * second desktop. The folders are the real ones: C:\, C:\Users, the profile.
 */
export async function diskDrillScenario(fixtures) {
  console.log('disk ring: click into a folder, and back (owner, 2026-11-17)')
  const GB = 1024 ** 3
  const home = homedir()
  const me = basename(home)
  const table = join(fixtures, 'disk-drill-sizes.json')
  writeFileSync(
    table,
    JSON.stringify({
      'C:\\Users': 1500 * GB,
      'C:\\Windows': 60 * GB,
      [home]: 1400 * GB,
      'C:\\Users\\Public': 20 * GB,
      [join(home, 'AppData')]: 390 * GB, // Local + Roaming exactly: no files row
      [join(home, 'AppData', 'Local')]: 300 * GB,
      [join(home, 'AppData', 'Roaming')]: 90 * GB
    })
  )
  const { app, win } = await launchWith({ ...NO_INDEX, PRISM_E2E_SIZES: table }, join(fixtures, 'notes.txt'))
  const body = '[data-props-body="drive"]'
  const rows = () => win.locator(`${body} .donut-row .donut-name`).evaluateAll((els) => els.map((e) => e.textContent?.trim() ?? ''))
  const here = () => win.locator(`${body} .donut-pair`).getAttribute('data-donut-path', { timeout: 500 }).catch(() => null)
  const trail = () => win.locator(`${body} [data-donut-crumb]`).evaluateAll((els) => els.map((e) => e.textContent?.trim() ?? ''))
  const height = () => win.locator('[data-props-window]').evaluate((e) => Math.round(e.getBoundingClientRect().height))
  const at = async (path, name) => {
    const ok_ = await until(async () => (await here()) === path && (await rows()).includes(name), 8000)
    return ok_
  }
  const into = async (name) => {
    await win.locator(`${body} .donut-row`, { hasText: name }).first().click()
  }
  try {
    await explorerAt(win, fixtures)
    const cDrive = win.locator('.folder-browser .browse-places section[aria-label="This PC"] .browse-drive[title="C:\\\\"]')
    ok(await until(async () => (await cDrive.count()) === 1, 15000), 'C: is in This PC')
    await cDrive.click({ button: 'right' })
    await win.locator('[role="menu"] [role="menuitem"]:has-text("Properties")').click()
    ok(await at('C:\\', 'Users'), `the drive's ring has Users from the table (${(await rows()).join(', ')})`)
    ok((await win.locator(`${body} [data-donut-back]`).isDisabled()), 'at the drive, Back is dimmed')
    ok((await win.locator(`${body} [data-donut-open]`).count()) === 0, 'and there is no Open')
    const h0 = await height()
    await win.locator('[data-props-window]').screenshot({ path: join(SHOTS, 'disk-drill-drive.png') })

    // In: Users, the profile, AppData. Each is its own ring.
    await into('Users')
    ok(await at('C:\\Users', me), `a click on Users shows Users' folders (${(await rows()).join(', ')})`)
    ok((await trail()).join(' > ') === 'C: > Users', `the trail says where (${(await trail()).join(' > ')})`)
    ok(/in Users/.test((await win.locator(`${body} .donut-centre`).textContent()) ?? ''), 'the centre names the folder')
    await win.locator('[data-props-window]').screenshot({ path: join(SHOTS, 'disk-drill-users.png') })
    await into(me)
    ok(await at(home, 'AppData'), `and again: the profile's folders (${(await rows()).join(', ')})`)
    await into('AppData')
    ok(await at(join(home, 'AppData'), 'Local'), `and again: AppData (${(await rows()).join(', ')})`)
    ok((await rows()).includes('Files in AppData') === false, 'no files row when the folders fill it')
    ok((await height()) === h0, `the window keeps its height all the way down (${h0} then ${await height()})`)

    // Out: the Back button, then the keyboard, then a crumb.
    await win.locator(`${body} [data-donut-back]`).click()
    ok(await at(home, 'AppData'), 'Back goes up one')
    await win.keyboard.press('Backspace')
    ok(await at('C:\\Users', me), 'Backspace goes up one more')
    ok((await win.locator('[data-props-window]').count()) === 1, 'and the window is still open')
    await into(me)
    await at(home, 'AppData')
    await win.locator(`${body} [data-donut-crumb]`, { hasText: 'C:' }).click()
    ok(await at('C:\\', 'Users'), 'a crumb jumps straight to the drive')

    // Open: the folder on show, in the Explorer, and the window shuts.
    await into('Users')
    await at('C:\\Users', me)
    await win.locator(`${body} [data-donut-open]`).click()
    ok(await until(async () => (await win.locator('[data-props-window]').count()) === 0, 5000), 'Open shuts the window')
    ok(
      await until(async () => (await win.locator('.browse-path').getAttribute('data-path'))?.toLowerCase() === 'c:\\users', 8000),
      `and the Explorer is at C:\\Users (${await win.locator('.browse-path').getAttribute('data-path')})`
    )
  } finally {
    await app.close().catch(() => {})
    rmSync(table, { force: true })
  }
}
