/** The e2e's scenarios for Settings, themes, the update window and the diagnostics log. Run through run.mjs, which holds the order. */
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { traceSlices } from '../../lib/perfettoTrace.mjs'
import {
  coatsUnder,
  DIAG_DIR,
  diagHas,
  explorerTab,
  gotoPref,
  groundAlphaOf,
  handoff,
  launch,
  launchProbed,
  listRow,
  MADE_LAGS,
  NO_INDEX,
  ok,
  powershell,
  PROFILE,
  PROFILE_NAME,
  quitForLog,
  readDiag,
  ROOT,
  seedPreferences,
  setExtraArgs,
  setExtraEnv,
  setPref,
  settingsPage,
  setTitleBar,
  SHOTS,
  sleep,
  styleKeeper,
  switchStyle,
  THEME_ORDER,
  toList,
  until
} from '../harness.mjs'

export async function moreMenuScenario(fixtures) {
  // THE TITLE BAR'S MENU TOGGLES, WEARS THREE DOTS, AND NOTHING HAS A FOCUS BOX
  // (#272; owner, 2026-10-04, of the old Tools button: "clicking this button
  // opens the menu each time, it should open then close open close. also
  // remove the focus effect. go through the ui and remove focus effects like
  // this. also remote should be where it is but the icon should be a 3
  // vertical dot menu").
  console.log('the More menu and focus without a box')
  const { app, win } = await launch(join(fixtures, 'README.md'))
  const button = '[data-title-bar] [data-more-button]'
  const menus = () => win.locator('[role="menu"]').count()
  const expanded = () => win.locator(button).getAttribute('aria-expanded')
  /** Keyboard focus on an element, as Chromium decides it: a key first, so
   *  the focus that follows is :focus-visible, which is where a ring was.
   *  Measured AGAINST the same element unfocused: "it has a fill" proved
   *  nothing on a control that is always filled (#272 review), so what is
   *  reported is which of its paints CHANGED with the focus. */
  const look = (s) =>
    win.evaluate((sel) => {
      const el = document.querySelector(sel)
      if (!el) return null
      const cs = getComputedStyle(el)
      return {
        focused: document.activeElement === el,
        visible: el.matches(':focus-visible'),
        outline: cs.outlineStyle === 'none' || parseFloat(cs.outlineWidth) === 0 ? 'none' : `${cs.outlineStyle} ${cs.outlineWidth}`,
        paint: {
          backgroundImage: cs.backgroundImage,
          backgroundColor: cs.backgroundColor,
          borderColor: cs.borderTopColor,
          boxShadow: cs.boxShadow
        }
      }
    }, s)
  const keyFocus = async (sel) => {
    await win.mouse.move(2, 400)
    await win.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur())
    await sleep(300)
    const before = await look(sel)
    await win.keyboard.press('Shift')
    await win.evaluate((s) => document.querySelector(s)?.focus(), sel)
    await sleep(300)
    const after = await look(sel)
    if (!before || !after) return null
    const changed = Object.keys(after.paint).filter((k) => after.paint[k] !== before.paint[k])
    return { focused: after.focused, visible: after.visible, outline: after.outline, changed, before: before.paint, after: after.paint }
  }
  /** No box, and SOMETHING other than a ring shows the focus. `shadowOk` is
   *  for a swatch, whose edge IS a hairline ring that brightens as on hover. */
  const noBoxButShown = (f, shadowOk = false) =>
    !!f &&
    f.focused &&
    f.visible &&
    f.outline === 'none' &&
    f.changed.length > 0 &&
    (shadowOk || !f.changed.includes('boxShadow'))
  try {
    await win.waitForSelector(button, { timeout: 10000 })

    // THREE VERTICAL DOTS, where Tools was and the size it was.
    const glyph = await win.evaluate((s) => {
      const b = document.querySelector(s)
      const dots = [...(b?.querySelectorAll('[data-more-glyph] circle') ?? [])].map((c) => c.getBoundingClientRect())
      const r = b?.getBoundingClientRect()
      const cog = document.querySelector('[data-title-bar] [aria-label="Settings"]')?.getBoundingClientRect()
      const min = document.querySelector('[data-title-bar] [aria-label="Minimize"]')?.getBoundingClientRect()
      return {
        label: b?.getAttribute('aria-label'),
        title: b?.getAttribute('title'),
        dots: dots.map((d) => ({ x: Math.round(d.x + d.width / 2), y: Math.round(d.y + d.height / 2) })),
        size: r ? [Math.round(r.width), Math.round(r.height)] : null,
        cog: cog ? [Math.round(cog.width), Math.round(cog.height)] : null,
        // More sits INSIDE, between the cog and the window buttons (owner,
        // 2026-10-04), close to the cog and a wider step from minimize.
        afterCog: !!r && !!cog && r.left >= cog.right && r.left - cog.right <= 4,
        beforeMin: !!r && !!min && min.left - r.right >= 8
      }
    }, button)
    const d = glyph.dots
    ok(
      d.length === 3 && d.every((p) => Math.abs(p.x - d[0].x) <= 1) && d[0].y < d[1].y && d[1].y < d[2].y,
      `the button is three dots in a column (${JSON.stringify(d)})`
    )
    ok(glyph.label === 'More' && glyph.title === 'More', `and is called More (${glyph.label}, ${glyph.title})`)
    ok(
      JSON.stringify(glyph.size) === JSON.stringify(glyph.cog) && glyph.afterCog && glyph.beforeMin,
      `the size of its neighbours, right beside the cog and apart from the window buttons (${JSON.stringify(glyph)})`
    )
    ok((await win.locator('[aria-label="Tools"]').count()) === 0, 'and there is no Tools button any more')

    // OPEN, CLOSE, OPEN, CLOSE.
    ok((await menus()) === 0 && (await expanded()) === 'false', 'no menu to begin with')
    await win.click(button)
    ok(await until(async () => (await menus()) === 1, 3000, 50), 'a click opens the menu')
    ok((await expanded()) === 'true', 'and the button says so (aria-expanded)')
    const rows = await win.locator('[role="menu"] [role="menuitem"]').allTextContents()
    ok(rows[0]?.trim() === 'Phone', `Phone is the menu's first row (${JSON.stringify(rows)})`)
    await win.screenshot({ path: join(SHOTS, 'more-menu-open.png') })
    await win.click(button)
    await sleep(400)
    ok((await menus()) === 0, 'a second click on the button closes it, and it stays closed')
    ok((await expanded()) === 'false', 'and the button says so')
    await win.click(button)
    ok(await until(async () => (await menus()) === 1, 3000, 50), 'a third click opens it again')
    await win.click(button)
    await sleep(400)
    ok((await menus()) === 0, 'and a fourth closes it')
    // A press elsewhere still dismisses it, and Escape does too.
    await win.click(button)
    await until(async () => (await menus()) === 1, 3000, 50)
    await win.mouse.click(400, 300)
    ok(await until(async () => (await menus()) === 0, 3000, 50), 'a press elsewhere still closes it')
    // The keys: Enter on the focused button opens it, Escape closes it, Enter
    // again opens it.
    await keyFocus(button)
    await win.keyboard.press('Enter')
    ok(await until(async () => (await menus()) === 1, 3000, 50), 'Enter on the focused button opens it')
    // AND THE ROWS ARE REACHABLE (#272 review: the focus stayed on the
    // button, and the menu, drawn at the end of the page, was a window of
    // Tabs away): a keyboard open puts the focus on the first row, Down and
    // Up walk the rows, Escape gives the focus back to the button.
    const active = () =>
      win.evaluate(() => ({
        role: document.activeElement?.getAttribute('role') ?? null,
        text: document.activeElement?.textContent?.trim() ?? '',
        more: document.activeElement?.hasAttribute('data-more-button') ?? false
      }))
    const first = await active()
    ok(first.role === 'menuitem' && first.text === 'Phone', `the focus is on the first row, Phone (${JSON.stringify(first)})`)
    await win.keyboard.press('ArrowDown')
    const walked = await active()
    ok(walked.role === 'menuitem', `Down keeps the focus on a row (${JSON.stringify(walked)})`)
    await win.keyboard.press('Escape')
    ok(await until(async () => (await menus()) === 0, 3000, 50), 'Escape closes it')
    ok(await until(async () => (await active()).more, 2000, 50), `and hands the focus back to the button (${JSON.stringify(await active())})`)
    // A click open does not take the focus off the button.
    await win.click(button)
    await until(async () => (await menus()) === 1, 3000, 50)
    ok((await active()).role !== 'menuitem', 'a click open leaves the focus where it was')
    await win.click(button)
    await until(async () => (await menus()) === 0, 3000, 50)

    // NO FOCUS BOX on the title bar's buttons: the focus is a fill.
    for (const sel of [button, '[data-title-bar] [aria-label="Settings"]', '[data-title-bar] [aria-label="Minimize"]']) {
      const f = await keyFocus(sel)
      ok(
        noBoxButShown(f) && f.changed.includes('backgroundImage'),
        `a keyboard-focused ${sel.replace('[data-title-bar] ', '')} has no outline and gains the fill (${JSON.stringify(f)})`
      )
    }
    await keyFocus(button)
    const bar = await win.locator('[data-title-bar]').boundingBox()
    await win.screenshot({
      path: join(SHOTS, 'more-focus.png'),
      clip: { x: Math.max(0, bar.x + bar.width - 320), y: bar.y, width: 320, height: bar.height }
    })

    // A SETTINGS CONTROL too: a segment and a dropdown.
    await win.click('[data-title-bar] [aria-label="Settings"]')
    await settingsPage(win, 'appearance')
    await win.locator('label[for="tab-width"]').waitFor({ timeout: 8000 })
    await win.evaluate(() => {
      const seg = document.querySelector('[data-pref="tab-width"] [data-seg="fixed"]')
      seg?.setAttribute('data-e2e-seg', '')
      document.querySelector('[data-settings-page] [aria-haspopup="listbox"]')?.setAttribute('data-e2e-select', '')
    })
    for (const [name, sel] of [['segment', '[data-e2e-seg]'], ['dropdown', '[data-e2e-select]']]) {
      const f = await keyFocus(sel)
      ok(noBoxButShown(f), `a keyboard-focused settings ${name} has no outline and its focus shows (${JSON.stringify(f)})`)
    }
    await win.locator('[data-e2e-seg]').scrollIntoViewIfNeeded()
    await keyFocus('[data-e2e-seg]')
    await win.screenshot({ path: join(SHOTS, 'more-settings-focus.png') })

    // WHAT SHOWED NO FOCUS AT ALL in the review of #272, each measured
    // focused against unfocused.
    // A TEXT FIELD whose edge colour is a class, as Explorer's rename field
    // is: the field's focus edge must beat the class (it lost to it from the
    // base layer). The rename field's own classes, on a probe field.
    await win.evaluate(() => {
      const f = document.createElement('input')
      f.className = 'mt-2 block w-full rounded border border-[var(--p-divider)] bg-[var(--p-bg)] p-2 text-[var(--p-text)]'
      f.setAttribute('data-e2e-field', '')
      document.querySelector('[data-settings-page]')?.prepend(f)
    })
    const field = await keyFocus('[data-e2e-field]')
    ok(
      noBoxButShown(field) && field.changed.includes('borderColor'),
      `a focused text field with a border class shows it on its edge, no ring (${JSON.stringify(field)})`
    )
    await win.evaluate(() => document.querySelector('[data-e2e-field]')?.remove())
    // A SLIDER (Progress bar > Behind the controls): its track takes the fill.
    await gotoPref(win, 'transport-bg')
    await win.locator('input#transport-bg').waitFor({ timeout: 8000 })
    // A colour swatch (Progress bar > Colour), painted by an inline background: its hairline edge
    // brightens, as on hover.
    const marked = await win.evaluate(() => {
      const sw = [...document.querySelectorAll('[data-settings-page] button[aria-pressed="false"]')].find(
        (b) => b instanceof HTMLElement && b.style.background && b.className.includes('ring-1')
      )
      sw?.setAttribute('data-e2e-swatch', '')
      return !!sw
    })
    ok(marked, 'found an unpicked colour swatch')
    await win.locator('[data-e2e-swatch]').scrollIntoViewIfNeeded()
    const sw = await keyFocus('[data-e2e-swatch]')
    ok(noBoxButShown(sw, true), `a keyboard-focused swatch has no outline and its edge shows the focus (${JSON.stringify(sw)})`)
    await win.locator('input#transport-bg').scrollIntoViewIfNeeded()
    const slider = await keyFocus('input#transport-bg')
    ok(
      noBoxButShown(slider) && slider.changed.includes('backgroundImage'),
      `a keyboard-focused slider has no outline and gains the fill (${JSON.stringify(slider)})`
    )
    await win.click('[data-title-bar] [aria-label="Settings"]')
    await sleep(300)

    // WITH THE TITLE BAR HIDDEN the button lives at the end of the tab row,
    // and toggles there too.
    await setTitleBar(win, 'hidden')
    const rowButton = '[data-title-bar="tabs"] [data-more-button]'
    ok(await until(async () => (await win.locator(rowButton).count()) === 1, 5000), 'Hidden: More is in the tab row')
    await win.click(rowButton)
    ok(await until(async () => (await menus()) === 1, 3000, 50), 'a click there opens the menu')
    await win.click(rowButton)
    await sleep(400)
    ok((await menus()) === 0, 'and a second click there closes it')
    await setTitleBar(win, 'shown')
  } finally {
    await app.close()
  }
}

/**
 * The gear, three ways (2026-08-26): settings showing -> close them; settings
 * open behind another tab -> bring them forward; not open -> open them.
 */
export async function gearScenario(fixtures) {
  console.log('the settings gear')
  const { app, win } = await launch(join(fixtures, 'README.md'))
  try {
    const gear = win.locator('[aria-label="Settings"]')
    const pressed = () => gear.getAttribute('aria-pressed')
    const tabCount = () => win.locator('[data-tab]:not([data-pinned])').count()
    // Wait for the state, never for a guessed number of milliseconds: this
    // scenario failed once on a 400ms sleep that was simply too short, which
    // told me about my test rather than about the gear.
    const until = async (want, what) => {
      await win
        .waitForFunction((w) => document.querySelector('[aria-label="Settings"]')?.getAttribute('aria-pressed') === w, want, { timeout: 6000 })
        .catch(() => {})
      ok((await pressed()) === want, what)
    }
    ok((await pressed()) === 'false', 'the gear starts unpressed')

    await gear.click()
    await until('true', 'a click opens settings and shows them')
    const withSettings = await tabCount()

    await gear.click()
    await until('false', 'clicking again with settings ACTIVE closes the tab')
    ok((await tabCount()) === withSettings - 1, 'and the tab is really gone')

    await gear.click()
    await until('true', 'and opens again')
    await win.locator('[data-tab]:not([data-pinned])').first().click()
    await until('false', 'settings open BEHIND another tab read as unpressed')
    ok((await tabCount()) === withSettings, 'and the settings tab is still open')

    await gear.click()
    await until('true', 'and the gear brings it forward instead of closing it')
    ok((await tabCount()) === withSettings, 'never a second settings tab')
  } finally {
    await app.close()
  }
}

/**
 * THE ACCENT CAN BE SEE-THROUGH (#249; owner, 2026-10-02: "the accent colour
 * should be able to have an alpha value", fills only), set in the core's
 * colour picker since the rework (owner, 2026-10-03: alpha "should be built
 * into the colour pickers ... it should not be a separate opacity setting").
 * Driven as a user would: Shift+Left on the picker's Alpha slider, then eight
 * hex digits typed into the code field. Then a selected row is MEASURED: its
 * fill carries the alpha, and its label clears 4.5:1 against the fill as the
 * eye gets it (laid over the sidebar's own ground). A Reset link, being text,
 * stays opaque. The accent Reset puts everything back, and the draft is
 * restored in `finally`, since the profile is shared.
 */
export async function accentOpacityScenario(fixtures) {
  console.log('accent opacity')
  const { app, win } = await launch(join(fixtures, 'README.md'))
  let draftBefore = null
  try {
    await win.waitForSelector('.browse-viewer-toolbar', { timeout: 10000 })
    draftBefore = await win.evaluate(() => localStorage.getItem('prism.style.draft'))
    await settingsPage(win, 'appearance')
    const row = win.locator('[data-colour-row="c-accent"]')
    const field = row.locator('input:not([type])')
    await field.waitFor({ timeout: 8000 })
    await field.scrollIntoViewIfNeeded()
    ok((await win.locator('#c-accent-alpha, [data-pref="c-accent-alpha"]').count()) === 0, 'there is no Accent opacity row')
    const start = await field.inputValue()
    ok(/^#[0-9a-f]{6}$/.test(start), `an untouched accent shows six digits (${start})`)

    // The picker's Alpha slider, a tenth at a time with Shift, then by ones.
    await row.locator('[data-colour-swatch]').click()
    const pop = win.locator('[data-colour-popover][role="dialog"]')
    await pop.waitFor({ timeout: 5000 })
    ok((await pop.getAttribute('aria-label')) === 'Accent colour', 'the popover is named by its row')
    const alpha = pop.locator('[role="slider"][aria-label="Alpha"]')
    ok((await alpha.getAttribute('aria-valuemin')) === '10', 'its Alpha runs down to 10%')
    await alpha.focus()
    for (let i = 0; i < 7; i++) await alpha.press('Shift+ArrowLeft')
    for (let i = 0; i < 5; i++) await alpha.press('ArrowLeft')
    await sleep(150)
    ok((await alpha.getAttribute('aria-valuenow')) === '25', `Shift+Left and Left bring it to 25% (${await alpha.getAttribute('aria-valuenow')})`)
    const at25 = await field.inputValue()
    ok(/^#[0-9a-f]{8}$/.test(at25) && at25.slice(7) === '40', `the field shows eight digits (${at25})`)
    // A press outside keeps the colour and closes the picker.
    await field.click()
    await sleep(150)
    ok((await pop.count()) === 0, 'a press outside closes it')

    // Eight digits typed read back exactly as typed.
    await field.fill(start + '81')
    await field.press('Enter')
    await sleep(250)
    ok((await field.inputValue()) === start + '81', `#rrggbb81 reads back as typed (${await field.inputValue()})`)
    await field.fill(start + '66')
    await field.press('Enter')
    await sleep(250)
    const stored = await win.evaluate(() => JSON.parse(localStorage.getItem('prism.style.draft') ?? '{}'))
    ok(stored.accentAlpha === 0.4 && stored.accent === undefined, `a scheme accent keeps its scheme, the alpha beside it (${JSON.stringify(stored)})`)
    const readSel = () =>
      win.evaluate(() => {
        const probe = document.createElement('span')
        probe.style.backgroundColor = 'var(--p-sel-bg)'
        document.body.appendChild(probe)
        const c = getComputedStyle(probe).backgroundColor
        probe.remove()
        return c
      })
    const selToken = await readSel()
    ok(/rgba\(.*0\.4\)/.test(selToken), `the selection fill carries it (${selToken})`)

    // A BUTTON prints the same ink on --p-accent (review of #249: the raw
    // accent there left Frost's labels at 3.78:1). The lit Save button is
    // measured against the fill as seen on both grounds it can sit on.
    const save = win.locator('button:has-text("Save changes"):not([disabled])').first()
    ok((await save.count()) === 1, 'an alpha of its own lights Save changes')
    const button = await save.evaluate((el) => {
      const parse = (c) => {
        const n = (c.match(/[\d.]+/g) ?? []).map(Number)
        return { rgb: n.slice(0, 3), a: n.length > 3 ? n[3] : 1 }
      }
      const lin = (v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
      const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
      const token = (name) => {
        const probe = document.createElement('span')
        probe.style.backgroundColor = `var(${name})`
        document.body.appendChild(probe)
        const c = parse(getComputedStyle(probe).backgroundColor).rgb
        probe.remove()
        return c
      }
      const fill = parse(getComputedStyle(el).backgroundColor)
      const label = parse(getComputedStyle(el).color).rgb
      const worst = Math.min(
        ...['--p-bg', '--p-side-flat'].map((g) => {
          const ground = token(g)
          const seen = fill.rgb.map((v, i) => ground[i] + (v - ground[i]) * fill.a)
          const [la, lb] = [lum(seen), lum(label)]
          return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
        })
      )
      return { alpha: fill.a, worst }
    })
    ok(button.alpha < 1, `the button's fill is see-through (${button.alpha})`)
    ok(button.worst >= 4.5, `and its label reads on it as seen (${button.worst.toFixed(2)}:1)`)

    // A Reset link is TEXT, so it stays opaque.
    const reset = row.locator('button', { hasText: 'Reset' })
    ok((await reset.count()) === 1, 'the accent row offers Reset')
    const resetColour = await reset.evaluate((el) => getComputedStyle(el).color)
    ok(/^rgb\(/.test(resetColour), `and the Reset link is opaque (${resetColour})`)
    await row.scrollIntoViewIfNeeded()
    await win.screenshot({ path: join(SHOTS, 'accent-opacity-style.png') })

    // Settings is a tab; go back to the file's tab and select a folder there.
    await win.locator('[data-tab-role]:not([data-pinned]) [role="tab"]:not(:has-text("Settings"))').first().click()
    await sleep(400)
    await toList(win)
    const codeRow = listRow(win, 'code')
    await codeRow.click()
    await sleep(400)
    ok((await codeRow.getAttribute('aria-selected')) === 'true', 'a folder row is selected')
    const look = await codeRow.evaluate((row) => {
      const parse = (c) => {
        const n = (c.match(/[\d.]+/g) ?? []).map(Number)
        return { rgb: n.slice(0, 3), a: n.length > 3 ? n[3] : 1 }
      }
      const lin = (v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
      const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
      // The element that paints the fill: the row, or the first inside it.
      const painted = [row, ...row.querySelectorAll('*')].find((el) => {
        const bg = getComputedStyle(el).backgroundColor
        return bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent'
      })
      const probe = document.createElement('span')
      probe.style.backgroundColor = 'var(--p-bg)'
      document.body.appendChild(probe)
      const ground = parse(getComputedStyle(probe).backgroundColor).rgb
      probe.remove()
      const fill = parse(getComputedStyle(painted).backgroundColor)
      const seen = fill.rgb.map((v, i) => ground[i] + (v - ground[i]) * fill.a)
      const label = parse(getComputedStyle(painted).color).rgb
      const [la, lb] = [lum(seen), lum(label)]
      return {
        bg: getComputedStyle(painted).backgroundColor,
        alpha: fill.a,
        seen: seen.map(Math.round),
        label,
        contrast: (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
      }
    })
    ok(look.alpha < 1, `the selected row's fill is see-through (${look.bg})`)
    ok(look.contrast >= 4.5, `its label reads on the fill as seen (${look.contrast.toFixed(2)}:1 on rgb(${look.seen.join(',')}))`)
    await win.screenshot({ path: join(SHOTS, 'accent-opacity-row.png') })

    // Reset gives back the colour AND the alpha.
    await settingsPage(win, 'appearance')
    await reset.waitFor({ timeout: 8000 })
    await reset.click()
    await sleep(250)
    ok((await field.inputValue()) === start, `Reset puts the accent back to six digits (${await field.inputValue()})`)
    ok(!/rgba/.test(await readSel()), `and the selection is solid again (${await readSel()})`)
    await win.keyboard.press('Control+w')
  } finally {
    await setPref(win, 'prism.style.draft', draftBefore).catch(() => {})
    await app.close()
  }
}

/**
 * EVERY STYLE COLOUR IS THE CORE'S PICKER, WITH ALPHA (#249 rework; owner,
 * 2026-10-03: "an input field for a color code and an alpha per colour on
 * every colour setting colour picker both in pt and prism"). The decisions of
 * the same day, each driven on the real Style page:
 *   1. Primary's alpha IS the old Acrylic slider: below 100 the window is
 *      glass, at 100 solid; a saved level shows as the alpha it paints; a hue
 *      edit leaves the glass alone. There is no Acrylic row.
 *   2. Secondary's alpha follows Primary's until it is moved.
 *   5. Under glass, a see-through accent's text-bearing fills are opaque.
 * Plus the #71 guard the old local well lacked: tabbing through a row writes
 * nothing; and Escape in a picker puts a row back exactly as it was.
 * (Mica staying mica is unit-tested: main's material is not readable here.)
 */
export async function styleColoursScenario(fixtures) {
  console.log('style colours')
  const { app, win } = await launch(join(fixtures, 'README.md'))
  let before = null
  const setDraft = (d) =>
    win.evaluate((v) => {
      if (v === null) localStorage.removeItem('prism.style.draft')
      else localStorage.setItem('prism.style.draft', JSON.stringify(v))
      window.dispatchEvent(new StorageEvent('storage', { key: 'prism.style.draft', storageArea: localStorage }))
    }, d)
  const draft = () => win.evaluate(() => JSON.parse(localStorage.getItem('prism.style.draft') ?? '{}'))
  /** A token's computed colour as [r, g, b, a]. */
  const token = (name) =>
    win.evaluate((n) => {
      const probe = document.createElement('span')
      probe.style.backgroundColor = `var(${n})`
      document.body.appendChild(probe)
      const c = getComputedStyle(probe).backgroundColor
      probe.remove()
      const v = (c.match(/[\d.]+/g) ?? []).map(Number)
      return [v[0], v[1], v[2], v.length > 3 ? v[3] : 1]
    }, name)
  const contrast = (a, b) => {
    const lin = (v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
    const lum = ([r, g, bb]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(bb)
    const [x, y] = [lum(a), lum(b)]
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
  }
  try {
    await win.waitForSelector('.browse-viewer-toolbar', { timeout: 10000 })
    before = await win.evaluate(() => localStorage.getItem('prism.style.draft'))
    await setDraft(null)
    await settingsPage(win, 'appearance')
    const rowOf = (id) => win.locator(`[data-colour-row="${id}"]`)
    const fieldOf = (id) => rowOf(id).locator('input:not([type])')
    const pop = win.locator('[data-colour-popover][role="dialog"]')
    const slider = (name) => pop.locator(`[role="slider"][aria-label="${name}"]`)
    await fieldOf('c-bg').waitFor({ timeout: 8000 })
    ok((await win.locator('#c-glass').count()) === 0, 'there is no Acrylic slider')
    for (const id of ['c-bg', 'c-chrome', 'c-text', 'c-folder-icon', 'c-accent', 'c-selection'])
      ok((await rowOf(id).locator('[data-colour-swatch]').count()) === 1, `${id} is the core picker`)
    // By importance, with Selection right after the Accent it came out of
    // (#257; owner, 2026-10-03).
    const order = await win.evaluate(() => [...document.querySelectorAll('[data-colour-row]')].map((r) => r.getAttribute('data-colour-row')))
    const want = ['c-bg', 'c-chrome', 'c-accent', 'c-selection', 'c-text', 'c-folder-icon']
    ok(
      JSON.stringify(order.filter((id) => want.includes(id))) === JSON.stringify(want),
      `the colours run Primary, Secondary, Accent, Selection, Text, Folder icons (${order.join(', ')})`
    )
    ok((await win.locator('[data-pref="c-bg"] input[type="color"], [data-pref] input[type="color"]').count()) === 0, 'no native colour input is left')

    // #71's guard: tabbing through a row writes nothing (Folder icons
    // follows the accent, the Accent row is a scheme).
    for (const id of ['c-folder-icon', 'c-accent', 'c-selection']) {
      await fieldOf(id).focus()
      await win.keyboard.press('Tab')
      await win.keyboard.press('Tab')
    }
    await sleep(200)
    ok(JSON.stringify(await draft()) === '{}', `tabbing through Folder icons, Accent and Selection writes nothing (${JSON.stringify(await draft())})`)

    // SELECTION, unset, shows the accent's tint at its 22%, and a pick stores
    // the colour with its alpha; Escape puts the unset row back, and Reset
    // forgets a kept pick.
    const tintShown = await fieldOf('c-selection').inputValue()
    ok(/^#[0-9a-f]{6}38$/.test(tintShown), `unset, Selection shows the accent's tint at 22% (${tintShown})`)
    await rowOf('c-selection').locator('[data-colour-swatch]').click()
    await pop.waitFor({ timeout: 5000 })
    await slider('Hue').focus()
    for (let i = 0; i < 6; i++) await slider('Hue').press('Shift+ArrowRight')
    await sleep(150)
    ok(/^#[0-9a-f]{6}38$/.test((await draft()).selection ?? ''), `a hue edit stores the colour with its alpha (${(await draft()).selection})`)
    await slider('Hue').press('Escape')
    await sleep(200)
    ok((await pop.count()) === 0 && (await draft()).selection === undefined, 'Escape puts the unset Selection back')
    const accentBefore = await token('--p-accent-solid')
    await rowOf('c-selection').locator('[data-colour-swatch]').click()
    await pop.waitFor({ timeout: 5000 })
    await slider('Hue').focus()
    for (let i = 0; i < 6; i++) await slider('Hue').press('Shift+ArrowRight')
    await sleep(150)
    await fieldOf('c-text').click()
    await sleep(150)
    const kept = (await draft()).selection ?? ''
    ok(/^#[0-9a-f]{8}$/.test(kept), `a press outside keeps the pick (${kept})`)
    const tint = await token('--p-sel-tint')
    // The token must be the PICK, not merely a tint of the same strength: the
    // unset accent tint is also at 0x38, so only its colour tells them apart.
    const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
    const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 1)
    ok(
      near(tint.slice(0, 3), rgbOf(kept)) && !near(tint.slice(0, 3), rgbOf(tintShown)) && Math.abs(tint[3] - 0x38 / 255) < 0.01,
      `and it is the tint (${tint.join(',')} for ${kept}, unset was ${tintShown})`
    )
    // The sweep band wears the Selection too (Windows' drag box is the
    // selection colour), so a box dragged over green marks is not blue.
    const hue = await token('--p-sel-hue')
    ok(near(hue.slice(0, 3), rgbOf(kept)), `the sweep band's hue is the pick (${hue.join(',')} for ${kept})`)
    ok(JSON.stringify(await token('--p-accent-solid')) === JSON.stringify(accentBefore), 'the accent does not move')
    await rowOf('c-selection').scrollIntoViewIfNeeded()
    await win.screenshot({ path: join(SHOTS, 'style-colours-selection.png') })
    const reset = rowOf('c-selection').locator('button', { hasText: 'Reset' })
    ok((await reset.count()) === 1, 'a picked Selection offers Reset')
    await reset.click()
    await sleep(200)
    ok((await draft()).selection === undefined, `Reset forgets it (${JSON.stringify(await draft())})`)
    ok((await fieldOf('c-selection').inputValue()) === tintShown, 'and the row shows the accent tint again')

    // Escape in a picker after a change puts the row back as it was: unset.
    await rowOf('c-folder-icon').locator('[data-colour-swatch]').click()
    await pop.waitFor({ timeout: 5000 })
    await slider('Alpha').focus()
    await slider('Alpha').press('Shift+ArrowLeft')
    await sleep(150)
    ok(typeof (await draft()).folderIcon === 'string', 'the picker writes as it moves')
    await slider('Alpha').press('Escape')
    await sleep(200)
    ok((await pop.count()) === 0 && (await draft()).folderIcon === undefined, 'Escape puts the unset row back')
    ok((await rowOf('c-folder-icon').locator('button', { hasText: 'Reset' }).count()) === 0, 'with no Reset showing')

    // 1. Primary: aurora is solid, so its alpha is 100 and six digits.
    const solidBg = await fieldOf('c-bg').inputValue()
    ok(/^#[0-9a-f]{6}$/.test(solidBg), `a solid style's Primary is six digits (${solidBg})`)
    ok((await token('--p-bg'))[3] === 1, 'and its ground is opaque')
    await rowOf('c-bg').locator('[data-colour-swatch]').click()
    await pop.waitFor({ timeout: 5000 })
    ok(Number(await slider('Alpha').getAttribute('aria-valuemin')) === 53, `its Alpha starts at the slider's glassiest end (${await slider('Alpha').getAttribute('aria-valuemin')})`)
    await slider('Alpha').focus()
    await slider('Alpha').press('Shift+ArrowLeft')
    await slider('Alpha').press('Shift+ArrowLeft')
    await sleep(200)
    const glassy = await draft()
    ok(typeof glassy.acrylic === 'number' && glassy.acrylic > 0 && glassy.bg === undefined, `below 100 it is the Acrylic level, the colour untouched (${JSON.stringify(glassy)})`)
    const glassBg = await token('--p-bg')
    ok(glassBg[3] < 1, `the window's ground is see-through (${glassBg.join(',')})`)
    // A hue edit on glass leaves the level alone.
    await slider('Hue').focus()
    for (let i = 0; i < 6; i++) await slider('Hue').press('Shift+ArrowRight')
    await sleep(200)
    const hued = await draft()
    ok(hued.acrylic === glassy.acrylic && typeof hued.bg === 'string', `a hue edit moves the colour, not the glass (${JSON.stringify(hued)})`)
    // A press outside keeps what the picker did and closes it.
    await fieldOf('c-text').click()
    await sleep(150)
    // 5. A see-through accent under glass: its fills are flattened.
    await setDraft({ ...hued, accentAlpha: 0.4 })
    await sleep(250)
    const accentFill = await token('--p-accent')
    const selFill = await token('--p-sel-bg')
    const onAccent = await token('--p-on-accent')
    ok(accentFill[3] === 1 && selFill[3] === 1, `under glass the accent's fills are opaque (${accentFill.join(',')})`)
    ok(contrast(onAccent, accentFill) >= 4.5, `and their label reads on them (${contrast(onAccent, accentFill).toFixed(2)}:1)`)
    await win.screenshot({ path: join(SHOTS, 'style-colours-glass.png') })
    await setDraft(hued)
    await sleep(250)
    // 100 again is solid, and with the colour put back nothing is edited.
    ok((await pop.count()) === 0, 'the picker is closed')
    await rowOf('c-bg').locator('[data-colour-swatch]').click()
    await pop.waitFor({ timeout: 5000 })
    await slider('Alpha').focus()
    for (let i = 0; i < 6; i++) await slider('Alpha').press('Shift+ArrowRight')
    await sleep(200)
    ok((await draft()).acrylic === undefined && (await token('--p-bg'))[3] === 1, `at 100 the window is solid again (${JSON.stringify(await draft())})`)
    await slider('Alpha').press('Escape')
    await sleep(200)
    const same = (x, y) => JSON.stringify(Object.entries(x).sort()) === JSON.stringify(Object.entries(y).sort())
    ok(same(await draft(), hued), `Escape puts back the glass the picker opened on (${JSON.stringify(await draft())})`)

    // A level saved before this change shows as the alpha it paints: the old
    // slider's 40 is glass 0.63, painted 1 - (1 - 0.63 * 0.75)^3 = 0.853.
    await setDraft({ acrylic: 40 })
    await sleep(250)
    const saved = await fieldOf('c-bg').inputValue()
    ok(saved.slice(7) === 'da', `a saved Acrylic 40 reads as alpha da (${saved})`)
    // The token as published, before the browser rounds it to a byte.
    const savedGround = await win.evaluate(() => document.documentElement.style.getPropertyValue('--p-bg'))
    const savedAlpha = Number(/,\s*([\d.]+)\)$/.exec(savedGround)?.[1])
    ok(Math.abs(savedAlpha - (1 - (1 - 0.63 * 0.75) ** 3)) < 1e-9, `and paints exactly as it did (${savedGround})`)

    // 2. Secondary follows Primary's alpha until moved, then holds its own.
    const sec = await fieldOf('c-chrome').inputValue()
    ok(sec.slice(7) === 'da', `Secondary shows Primary's alpha (${sec})`)
    await rowOf('c-chrome').locator('[data-colour-swatch]').click()
    await pop.waitFor({ timeout: 5000 })
    await slider('Hue').focus()
    for (let i = 0; i < 4; i++) await slider('Hue').press('Shift+ArrowRight')
    await sleep(200)
    ok(/^#[0-9a-f]{6}$/.test((await draft()).side ?? ''), `a hue edit stores six digits and keeps following (${(await draft()).side})`)
    await slider('Alpha').focus()
    await slider('Alpha').press('Shift+ArrowLeft')
    await sleep(200)
    const own = (await draft()).side ?? ''
    ok(/^#[0-9a-f]{8}$/.test(own), `a moved alpha is its own, eight digits (${own})`)
    await fieldOf('c-chrome').click()
    await sleep(150)
    // Its own 100 on glass, in the colour the style already had, is a solid
    // panel kept as `ff` (review of #251: it was read as the style's own
    // colour put back and thrown away, and the panel stayed glass).
    await setDraft({ acrylic: 40 })
    await sleep(250)
    const styleSide = (await fieldOf('c-chrome').inputValue()).slice(0, 7)
    await rowOf('c-chrome').locator('[data-colour-swatch]').click()
    await pop.waitFor({ timeout: 5000 })
    await slider('Alpha').focus()
    await slider('Alpha').press('Shift+ArrowLeft')
    for (let i = 0; i < 6; i++) await slider('Alpha').press('Shift+ArrowRight')
    await sleep(200)
    const solidSide = (await draft()).side ?? ''
    ok(solidSide === styleSide + 'ff', `its own 100 on glass is kept as ff (${solidSide})`)
    ok((await token('--p-side'))[3] === 1 && (await token('--p-bg'))[3] < 1, 'a solid panel on a see-through window')
    await fieldOf('c-chrome').click()
    await sleep(150)

    // Text at half alpha still reads at 4.5:1 on the panel.
    await setDraft({})
    await sleep(250)
    await rowOf('c-text').locator('[data-colour-swatch]').click()
    await pop.waitFor({ timeout: 5000 })
    await slider('Alpha').focus()
    for (let i = 0; i < 5; i++) await slider('Alpha').press('Shift+ArrowLeft')
    await sleep(200)
    ok(/^#[0-9a-f]{8}$/.test((await draft()).text ?? ''), `Text stores its alpha (${(await draft()).text})`)
    const ink = await token('--p-text')
    const panel = await token('--p-side-flat')
    ok(ink[3] === 1 && contrast(ink, panel) >= 4.5, `and is drawn opaque, ${contrast(ink, panel).toFixed(2)}:1 on the panel`)
    await win.screenshot({ path: join(SHOTS, 'style-colours-picker.png') })
    await fieldOf('c-text').click()
    await sleep(150)
    await rowOf('c-bg').scrollIntoViewIfNeeded()
    await win.screenshot({ path: join(SHOTS, 'style-colours-rows.png') })
    await win.keyboard.press('Control+w')
  } finally {
    await win
      .evaluate((d) => {
        if (d === null) localStorage.removeItem('prism.style.draft')
        else localStorage.setItem('prism.style.draft', d)
        window.dispatchEvent(new StorageEvent('storage', { key: 'prism.style.draft', storageArea: localStorage }))
      }, before)
      .catch(() => {})
    await app.close()
  }
}

/* ----- the update window (#168) ----- */

/** What main's update.ts has DONE this session (release checks, installs),
 *  read the way the suite reaches the indexer: main parks the reader on
 *  globalThis under --e2e. */
const updateCalls = (app) => app.evaluate(() => globalThis.__prismUpdateCalls())

/**
 * THE UPDATE WINDOW (#168; owner, 2026-09-19: "when you click the Update badge,
 * it opens like a pop window, which shows the change log or like patch notes
 * for the new update, and then you can choose cancel or install", and "make
 * like a fake update"). Modelled on Prism Terminal's scenario of the same name,
 * because the chip and the window are the same components out of
 * prism-term-core. Driven through `--preview-update`, the owner's own way in,
 * so it proves the preview and the window at once: the chip is in the title
 * bar, a click opens the window and installs NOTHING, the notes are plain text
 * (no anchor, no author tail, no url), every way out closes it, and Install
 * runs the fake progress in the chip, ends on the preview line, and leaves the
 * network, the disk and the process list exactly as they were.
 *
 * THE CHIP'S WIDTH IS MEASURED IN EVERY PHASE, sampled the whole way through
 * the install rather than read once per state: Prism's rule is that it never
 * changes (owner pick, 2026-08-24), and with the old inline chip it did, since
 * the pill was sized by a label that went from "Update 0.56.0" to "7%".
 * Screenshots go to .e2e/shots, in a dark style and in a light one.
 *
 * Runner-safe: no terminal, no CLI, no path outside the fixtures.
 */
export async function updateWindowScenario(fixtures) {
  console.log('update window')
  setExtraArgs(['--preview-update'])
  let launched
  try {
    launched = await launch(join(fixtures, 'README.md'))
  } finally {
    setExtraArgs([])
  }
  const { app, win } = launched
  const kept = styleKeeper()
  try {
    await win.waitForSelector('.p-md h1', { timeout: 15000 })
    const current = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version
    const [major, minor] = current.split('.').map(Number)
    const next = `${major}.${minor + 1}.0`
    const shot = (name) => win.screenshot({ path: join(SHOTS, `${name}.png`) }).catch(() => {})
    const chip = win.locator('[data-title-bar] [data-update-chip]')
    const dialog = win.locator('[data-update-dialog]')
    const shownLabel = () =>
      win.evaluate(() => document.querySelector('[data-update-chip] [data-update-label="shown"]')?.textContent ?? '')
    const closed = () => until(async () => (await dialog.count()) === 0, 4000, 50)
    const opened = () => until(async () => (await dialog.count()) === 1, 4000, 50)

    ok(await until(async () => (await chip.count()) === 1, 8000), 'with --preview-update the chip is in the title bar, under --e2e too')
    ok((await shownLabel()) === `Update ${next}`, `it offers the next minor after ${current} ("${await shownLabel()}")`)
    ok((await dialog.count()) === 0, 'and nothing opens by itself')
    const width0 = await chip.evaluate((el) => el.getBoundingClientRect().width)
    // FILLED IN THE ACCENT (#178; owner, 2026-09-20: "have the update available
    // button be accented colour"), read off the computed colours: the fill is
    // the style's accent family and not the grey pill it was, and the label on
    // it clears the floor for small text.
    const chipInk = () =>
      chip.evaluate((el) => {
        const rgb = (c) => (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number)
        const lum = (c) => {
          const lin = (v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
          const [r, g, b] = rgb(c)
          return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
        }
        const resolve = (token, prop) => {
          const probe = document.createElement('span')
          probe.style[prop] = `var(${token})`
          document.body.appendChild(probe)
          const c = getComputedStyle(probe)[prop]
          probe.remove()
          return c
        }
        const bg = getComputedStyle(el).backgroundColor
        const fg = getComputedStyle(el.querySelector('[data-update-label]')).color
        const [r, g, b] = rgb(bg)
        const [la, lb] = [lum(bg), lum(fg)]
        return {
          bg,
          fg,
          selBg: resolve('--p-sel-bg', 'backgroundColor'),
          onAccent: resolve('--p-on-accent', 'color'),
          chroma: Math.max(r, g, b) - Math.min(r, g, b),
          contrast: (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
        }
      })
    const inkDark = await chipInk()
    ok(inkDark.bg === inkDark.selBg && inkDark.fg === inkDark.onAccent, `the chip is filled in the accent, its label in the accent's ink (${inkDark.bg})`)
    ok(inkDark.chroma >= 40, `which is a colour and not the grey pill it was (channel spread ${inkDark.chroma})`)
    ok(inkDark.contrast >= 4.5, `and the label reads on it (${inkDark.contrast.toFixed(1)}:1)`)
    // The chip LEADS the bar's right-hand group (owner, 2026-09-20, #179: "right
    // now it has the remote button to its left"). Measured off the boxes rather
    // than read off the markup's order, since a flex `order` or a reversed row
    // would move one without the other.
    const order = await win.evaluate(() => {
      const bar = document.querySelector('[data-title-bar]')
      const box = (sel) => bar?.querySelector(sel)?.getBoundingClientRect() ?? null
      const c = box('[data-update-chip]')
      const t = box('[aria-label="More"]')
      const s = box('[aria-label="Settings"]')
      return c && t && s ? { chipRight: c.right, toolsLeft: t.left, settingsLeft: s.left, settingsRight: s.right } : null
    })
    // Since #272 More is on the INSIDE, next to the window buttons (owner,
    // 2026-10-04), so the order is chip, Settings, More.
    ok(
      order !== null && order.chipRight <= order.settingsLeft && order.settingsRight <= order.toolsLeft,
      `the chip is the leftmost of the group: chip, then Settings, then More (${JSON.stringify(order)})`
    )
    await shot('update-chip-dark')
    // AND THE GROUP STAYS PUT WHEN THE CHIP COMES OR GOES, which is the reason
    // the comment in TopBar gives for the chip leading it. Measured rather
    // than argued: the chip's own flex item is taken out of the row and More
    // must not have moved a pixel. (The preview's chip never leaves by itself,
    // so it is hidden by hand and put back in the same breath.)
    const toolsShift = await win.evaluate(() => {
      const bar = document.querySelector('[data-title-bar]')
      const tools = bar?.querySelector('[aria-label="More"]')
      let item = bar?.querySelector('[data-update-chip]') ?? null
      while (item && item.parentElement !== bar) item = item.parentElement
      if (!bar || !tools || !item) return null
      const withChip = tools.getBoundingClientRect().left
      const display = item.style.display
      item.style.display = 'none'
      const without = tools.getBoundingClientRect().left
      item.style.display = display
      return { withChip, without, back: tools.getBoundingClientRect().left }
    })
    ok(
      toolsShift !== null && toolsShift.withChip === toolsShift.without && toolsShift.back === toolsShift.withChip,
      `More does not move when the chip goes or comes back (${JSON.stringify(toolsShift)})`
    )
    // AT THE NARROWEST WINDOW PRISM ALLOWS TOO (minWidth 560): the order holds,
    // nothing in the group overlaps, and the chip has not been pushed over the
    // "Prism" word to its left. The name is what gives way, as it should.
    const sizeBefore = await app.evaluate(({ BrowserWindow }) => (globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0]).getSize())
    await app.evaluate(({ BrowserWindow }) => (globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0]).setSize(560, 400))
    await until(() => win.evaluate(() => window.innerWidth <= 600), 4000, 50)
    const narrow = await win.evaluate(() => {
      const bar = document.querySelector('[data-title-bar]')
      const box = (el) => el?.getBoundingClientRect() ?? null
      const c = box(bar?.querySelector('[data-update-chip]'))
      const t = box(bar?.querySelector('[aria-label="More"]'))
      const s = box(bar?.querySelector('[aria-label="Settings"]'))
      const n = box(bar?.querySelector('[data-testid="titlebar-file-name"]'))
      return c && t && s && n
        ? { inner: window.innerWidth, nameLeft: n.left, chipLeft: c.left, chipRight: c.right, toolsLeft: t.left, settingsLeft: s.left, settingsRight: s.right }
        : null
    })
    ok(
      narrow !== null &&
        narrow.nameLeft <= narrow.chipLeft &&
        narrow.chipRight <= narrow.settingsLeft &&
        narrow.settingsRight <= narrow.toolsLeft,
      `and at the minimum window width: name, chip, Settings, More, none overlapping (${JSON.stringify(narrow)})`
    )
    await app.evaluate(({ BrowserWindow }, [w, h]) => (globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0]).setSize(w, h), sizeBefore)
    await until(() => win.evaluate((w) => window.innerWidth >= w - 40, sizeBefore[0]), 4000, 50)
    // Read AFTER the window is back: on a scaled display a size set and read
    // back lands a pixel or two off, and what the phases below must not move
    // is the chip against THIS layout, not against the one before the resize.
    const left0 = await chip.evaluate((el) => el.getBoundingClientRect().left)

    // What an install would leave behind, read BEFORE anything is clicked.
    const updateDirs = () => readdirSync(tmpdir()).filter((n) => n.startsWith('prism-update-')).sort().join('|')
    // The hand-off a real install spawns names that temp folder on its command
    // line. The query's own PowerShell names it too, so it leaves itself out.
    const installers = () => {
      try {
        return powershell(
          "@(Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -like '*prism-update-*' }).Count"
        ).trim()
      } catch {
        return 'unknown'
      }
    }
    const dirsBefore = updateDirs()
    const installersBefore = installers()

    await chip.click()
    ok(await opened(), 'a click on the chip opens the window')
    ok((await updateCalls(app)).installs === 0, 'and installs nothing: the click used to download and quit')
    ok(((await dialog.locator('h2').textContent()) ?? '') === `Update to ${next}`, 'its title names the version')
    ok(
      ((await dialog.locator('[data-update-current]').textContent()) ?? '').trim() === `You have ${current}`,
      `and a quiet line says what is running, package.json's version and not Electron's (${((await dialog.locator('[data-update-current]').textContent()) ?? '').trim()})`
    )
    const entries = await dialog.locator('[data-update-entry]').allTextContents()
    ok(entries.length >= 5, `the sample notes are listed (${entries.length} entries)`)
    ok(entries[0].startsWith('The update button opens a window'), `as the pull requests' titles ("${entries[0]}")`)
    // SORTED UNDER HEADINGS, worded for a reader (owner, 2026-09-20: "headers
    // bug fixes, new features, so on... not like a git commit").
    const sections = await dialog.locator('[data-update-section]').evaluateAll((els) =>
      els.map((el) => ({ heading: el.querySelector('h3')?.textContent?.trim() ?? '', lines: [...el.querySelectorAll('[data-update-entry]')].map((li) => (li.textContent ?? '').trim()) }))
    )
    ok(sections.map((x) => x.heading).join('|') === 'New features|Bug fixes|Under the hood', `the notes are sorted under headings (${sections.map((x) => `${x.heading}: ${x.lines.length}`).join(', ')})`)
    ok(sections[1]?.lines[0] === 'A picture keeps its zoom when the window gets narrower and wider again', `a fix reads as a sentence, its "fix(viewer):" gone ("${sections[1]?.lines[0]}")`)
    ok(entries.every((e) => !/\(#\d+\)\s*$/.test(e) && !/^[a-z]+(\([^)]*\))?!?:/.test(e) && e[0] === e[0].toUpperCase()), 'no line ends in a pull request number or starts with a commit type, and each starts with a capital')
    const text = (await dialog.textContent()) ?? ''
    ok(!/by @/.test(text), 'no author tail ("by @") reaches the window')
    ok(!/https?:|github\.com/.test(text), 'and no url does')
    ok(!/Full Changelog|New Contributors|first contribution|What's Changed/.test(text), 'nor the boilerplate round the list')
    ok((await dialog.locator('a').count()) === 0, 'there is no <a> element in it')
    ok(
      (await dialog
        .locator('[data-update-notes]')
        .evaluate((el) => [...el.querySelectorAll('*')].every((n) => ['SECTION', 'H3', 'UL', 'LI', 'SPAN', 'P'].includes(n.tagName)))) === true,
      'the notes are text in plain elements, nothing a body could have brought with it'
    )
    ok(
      !/This is a preview/.test((await dialog.textContent()) ?? '') && (await dialog.locator('[data-update-preview]').count()) === 0,
      'a preview is not announced up front: the window is shown as it will be'
    )
    const bare = await dialog.locator('[data-update-notes]').evaluate((el) => {
      const cs = getComputedStyle(el)
      const alpha = Number((cs.backgroundColor.match(/[\d.]+/g) ?? [])[3] ?? 1)
      return { alpha, border: ['Top', 'Right', 'Bottom', 'Left'].map((side) => parseFloat(cs[`border${side}Width`])).reduce((a, b) => a + b, 0) }
    })
    ok(bare.alpha === 0 && bare.border === 0, `the notes sit on the window's own ground: no fill, no border (alpha ${bare.alpha}, border ${bare.border}px)`)
    const look = await dialog.evaluate((el) => {
      const notes = el.querySelector('[data-update-notes]')
      const alpha = (c) => Number((c.match(/[\d.]+/g) ?? [])[3] ?? 1)
      const box = el.getBoundingClientRect()
      return {
        alpha: alpha(getComputedStyle(el).backgroundColor),
        notesAlpha: alpha(getComputedStyle(notes).backgroundColor),
        overflow: getComputedStyle(notes).overflowY,
        maxHeight: getComputedStyle(notes).maxHeight,
        inside: box.top >= 0 && box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth,
        buttons: [...el.querySelectorAll('button')].map((b) => (b.textContent ?? '').trim()),
        focused: (document.activeElement?.textContent ?? '').trim()
      }
    })
    ok(look.alpha === 1, `the window is on the opaque surface (alpha ${look.alpha})`)
    ok(look.overflow === 'auto' && look.maxHeight !== 'none', `the list scrolls inside a capped height (${look.overflow}, ${look.maxHeight})`)
    ok(look.inside, 'the whole window is on screen')
    ok(look.buttons.join('|') === 'Cancel|Install', `the choices are Cancel and Install, in that order (${look.buttons.join('|')})`)
    ok(look.focused === 'Install', 'Install is the primary, and holds the focus')
    await shot('update-dialog-dark')

    await win.keyboard.press('Escape')
    ok(await closed(), 'Escape closes it')
    ok((await chip.count()) === 1 && (await shownLabel()) === `Update ${next}`, 'and the offer is still there')
    ok(!win.isClosed() && (await win.locator('.p-md h1').count()) === 1, 'with the file still on screen: that Escape was the window\'s alone')
    await chip.click()
    await opened()
    await dialog.locator('[data-update-cancel]').click()
    ok(await closed(), 'Cancel closes it')
    await chip.click()
    await opened()
    await win.mouse.click(8, 300)
    ok(await closed(), 'and so does a press outside it')
    ok((await updateCalls(app)).installs === 0, 'none of which installed anything')

    // Install (#178): THE WINDOW STAYS and draws the bar (owner, 2026-09-20:
    // "keep me with the panel open and have the progress bar straight there,
    // kind of like the way extract works for zip files in Prism"). Sampled the
    // whole way, so a box that changed size for one frame is caught as surely
    // as one that stayed changed.
    await chip.click()
    await opened()
    const slot = await dialog
      .locator('[data-update-progress]')
      .evaluate((el) => ({ active: el.dataset.active, opacity: getComputedStyle(el).opacity, h: el.getBoundingClientRect().height }))
    ok(slot.active === 'false' && slot.opacity === '0' && slot.h > 10, `before Install the progress track is already in the layout, unseen (${slot.h.toFixed(1)}px at opacity ${slot.opacity})`)
    const startSampling = () =>
      win.evaluate(() => {
        window.__upd = []
        window.__updTimer = setInterval(() => {
          const c = document.querySelector('[data-update-chip]')
          const d = document.querySelector('[data-update-dialog]')
          const box = d?.getBoundingClientRect()
          const cancel = d?.querySelector('[data-update-cancel]')
          window.__upd.push({
            chipW: c?.getBoundingClientRect().width ?? -1,
            chipLeft: c?.getBoundingClientRect().left ?? -1,
            chipLabel: c?.querySelector('[data-update-label]')?.textContent ?? '',
            up: !!d,
            w: box?.width ?? -1,
            h: box?.height ?? -1,
            top: box?.top ?? -1,
            phase: d?.dataset.phase ?? 'gone',
            title: d?.querySelector('h2')?.textContent ?? '',
            pct: Number(d?.querySelector('[data-update-track]')?.getAttribute('aria-valuenow') ?? -1),
            status: (d?.querySelector('[data-update-status]')?.textContent ?? '').trim(),
            cancelOff: !!cancel?.disabled,
            installOff: !!d?.querySelector('[data-update-install]')?.disabled,
            underChip: !!document.querySelector('[data-update-notice]')
          })
        }, 25)
      })
    const stopSampling = () =>
      win.evaluate(() => {
        clearInterval(window.__updTimer)
        return window.__upd
      })
    const pctAtLeast = (n) =>
      until(() => win.evaluate((min) => Number(document.querySelector('[data-update-track]')?.getAttribute('aria-valuenow') ?? 0) >= min, n), 6000, 25)
    await startSampling()
    await dialog.locator('[data-update-install]').click()
    ok(await until(async () => (await dialog.getAttribute('data-phase')) === 'downloading', 6000, 25), 'Install starts the download')
    ok((await dialog.count()) === 1, 'and THE WINDOW STAYS UP: the progress is straight there')
    ok((await win.locator('[role="dialog"]:not([data-update-dialog])').count()) === 0, 'a preview asks nothing on the way: it closes nothing')
    await win.keyboard.press('Escape')
    await win.mouse.click(8, 300)
    await sleep(150)
    ok((await dialog.count()) === 1 && (await dialog.getAttribute('data-phase')) !== 'idle', 'Escape and a press outside do NOT put a running install away')
    await pctAtLeast(35)
    await shot('update-progress-dark')
    const status = dialog.locator('[data-update-status]')
    ok(
      await until(async () => (await dialog.getAttribute('data-phase')) === 'idle' && ((await status.textContent()) ?? '').trim() === 'Preview only: nothing was installed', 10000, 50),
      'the fake install ends by saying so IN the window'
    )
    await shot('update-ended-dark')
    const samples = await stopSampling()
    ok(samples.length > 40 && samples.every((x) => x.up), `the window was up in every one of ${samples.length} samples`)
    const phases = [...new Set(samples.map((x) => x.phase))]
    ok(['idle', 'downloading', 'installing'].every((ph) => phases.includes(ph)), `it went through every phase (${phases.join(', ')})`)
    const running = samples.filter((x) => x.phase !== 'idle')
    const pcts = running.map((x) => x.pct)
    ok(pcts.length > 5 && pcts.every((v, i) => v >= 0 && (i === 0 || v >= pcts[i - 1])) && pcts.at(-1) === 100, `the bar only rises, to 100 (${pcts[0]}% to ${pcts.at(-1)}%)`)
    ok(running.every((x) => x.title === `Updating to ${next}`), 'the title says what is happening while it runs')
    ok(samples.some((x) => x.phase === 'installing' && /^Installing/.test(x.status)), 'and the status line ends on "Installing"')
    ok(running.every((x) => x.installOff), 'Install cannot be pressed twice')
    ok(samples.filter((x) => x.phase === 'downloading').every((x) => !x.cancelOff), 'Cancel can be pressed for as long as it is DOWNLOADING')
    ok(samples.filter((x) => x.phase === 'installing').every((x) => x.cancelOff), 'and not once the installer has the file')
    const boxes = [...new Set(samples.map((x) => `${x.w.toFixed(2)}x${x.h.toFixed(2)}@${x.top.toFixed(2)}`))]
    ok(boxes.length === 1, `THE WINDOW NEVER CHANGED SIZE OR MOVED, from the notes to the bar to the ending (${boxes.join(', ')})`)
    const widths = [...new Set(samples.map((x) => x.chipW.toFixed(3)))]
    const lefts = [...new Set(samples.map((x) => x.chipLeft.toFixed(3)))]
    ok(widths.length === 1 && Math.abs(Number(widths[0]) - width0) < 0.01, `the chip's width is identical throughout (${widths.join(', ')}px; idle ${width0.toFixed(3)}px)`)
    ok(lefts.length === 1 && Math.abs(Number(lefts[0]) - left0) < 0.01, `and its left edge never moved (${lefts.join(', ')})`)
    ok(samples.every((x) => x.chipLabel.trim() === `Update ${next}`), "its label never changes: the bar is the window's, not the chip's")
    ok(samples.every((x) => !x.underChip), 'and nothing is hung under the chip while the window is there to say it')
    const endedButtons = await dialog.evaluate((el) => [...el.querySelectorAll('button')].map((b) => (b.textContent ?? '').trim()).join('|'))
    ok(endedButtons === 'Close|Install', `afterwards the choices are Close and Install again (${endedButtons})`)
    await win.keyboard.press('Escape')
    ok(await closed(), 'it can be closed again now, with Escape')
    ok((await chip.getAttribute('data-phase')) === 'idle' && (await shownLabel()) === `Update ${next}`, 'the chip offers the same update')

    // CANCEL, mid-download. It is not a failure and is not reported as one.
    await chip.click()
    await opened()
    await startSampling()
    await dialog.locator('[data-update-install]').click()
    await pctAtLeast(20)
    await dialog.locator('[data-update-cancel]').click()
    ok(await closed(), 'Cancel during the download stops it and the window goes')
    await sleep(1200)
    const cancelled = await stopSampling()
    const top = Math.max(...cancelled.map((x) => x.pct))
    ok(!cancelled.some((x) => x.phase === 'installing') && top < 100, `it never reached the installer (stopped at ${top}%)`)
    ok((await win.locator('[data-update-notice]').count()) === 0 && (await dialog.count()) === 0, 'nothing is said about it: the user knows what they pressed')
    ok((await chip.getAttribute('data-phase')) === 'idle', 'and the chip offers the update again')

    // What a preview must not have done.
    const calls = await updateCalls(app)
    ok(calls.checks === 0, `GitHub was never asked (${calls.checks} release checks)`)
    ok(calls.installs === 0, `no download was started (${calls.installs} installs)`)
    ok(updateDirs() === dirsBefore, 'no installer was downloaded: no update folder appeared in temp')
    ok(installers() === installersBefore, `no installer process was spawned (${installersBefore} before, ${installers()} after)`)

    // The same, in a light style.
    await kept.set(win, 'paper')
    ok(await until(() => win.evaluate(() => document.documentElement.dataset.mode === 'light')), 'in a light style (Paper)')
    const widthLight = await chip.evaluate((el) => el.getBoundingClientRect().width)
    ok(Math.abs(widthLight - width0) < 0.01, `the chip is the same width (${widthLight.toFixed(3)}px)`)
    const inkLight = await chipInk()
    ok(inkLight.bg === inkLight.selBg && inkLight.contrast >= 4.5, `the chip's label reads on a light style's accent too (${inkLight.contrast.toFixed(1)}:1 on ${inkLight.bg})`)
    // Over Settings: Prism's own capture-phase Escape closes Settings, and must
    // stand down while the update window is up (data-owns-escape).
    await win.click('[aria-label="Settings"]')
    ok(await until(() => win.evaluate(() => document.querySelector('[aria-label="Settings"]')?.getAttribute('aria-pressed') === 'true'), 5000, 50), 'with Settings open')
    await shot('update-chip-light')
    await chip.click()
    ok(await opened(), 'the window opens over Settings too')
    const lightLook = await dialog.evaluate((el) => {
      const lum = (c) => {
        const [r, g, b] = (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number)
        const lin = (v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
        return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
      }
      const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
      // The notes sit on a control tint that may itself be translucent, so the
      // ground is flattened onto the box before it is measured.
      const parse = (c) => (c.match(/[\d.]+/g) ?? []).map(Number)
      const [br, bg, bb] = parse(getComputedStyle(el).backgroundColor)
      const [nr, ng, nb, na = 1] = parse(getComputedStyle(el.querySelector('[data-update-notes]')).backgroundColor)
      const flat = `rgb(${nr * na + br * (1 - na)}, ${ng * na + bg * (1 - na)}, ${nb * na + bb * (1 - na)})`
      const entry = lum(getComputedStyle(el.querySelector('[data-update-entry]')).color)
      return { box: lum(getComputedStyle(el).backgroundColor), contrast: ratio(lum(flat), entry) }
    })
    ok(lightLook.box > 0.4, `its surface is light (luminance ${lightLook.box.toFixed(2)})`)
    ok(lightLook.contrast >= 4.5, `and the notes read on it (${lightLook.contrast.toFixed(1)}:1)`)
    await shot('update-dialog-light')
    await win.keyboard.press('Escape')
    ok(await closed(), 'Escape closes the window')
    ok(
      (await win.evaluate(() => document.querySelector('[aria-label="Settings"]')?.getAttribute('aria-pressed'))) === 'true',
      'and ONLY the window: Settings, which the same key closes, is still open under it'
    )
    await chip.click()
    await opened()
    await dialog.locator('[data-update-install]').click()
    await pctAtLeast(35)
    await shot('update-progress-light')
    const bar = await dialog.evaluate((el) => {
      const track = el.querySelector('[data-update-track]').getBoundingClientRect()
      const fill = el.querySelector('[data-update-fill]').getBoundingClientRect()
      return fill.width / track.width
    })
    ok(bar > 0.2 && bar <= 1, `in the light style the bar is drawn, and filled to the percentage (${Math.round(bar * 100)}%)`)
    ok(
      await until(async () => (await dialog.getAttribute('data-phase')) === 'idle' && /Preview only/.test((await status.textContent()) ?? ''), 10000, 50),
      'a second preview install runs to its end as well'
    )
    await dialog.locator('[data-update-cancel]').click()
    ok(await closed(), 'and Close closes it')
    // A real install quits the app 400ms after the download. Two whole fake
    // ones later, an app that still answers is an app the preview did not quit.
    ok((await app.windows()).length === 1 && (await win.evaluate(() => 1 + 1)) === 2, 'and the app never quit')
    const after = await updateCalls(app)
    ok(after.checks === 0 && after.installs === 0, `still nothing asked of the network or the installer (${after.checks} checks, ${after.installs} installs)`)
  } finally {
    // The profile is shared: the next scenario must get the style it expects.
    await kept.restore(win)
    await app.close().catch(() => {})
  }
}

/**
 * INSTALL STILL GOES THROUGH PRISM'S GUARD (#168). The chip used to call
 * `installUpdate` in App directly; Install in the core's window calls it now,
 * through `useUpdateFlow`'s guard, and "do not weaken it" is only true if it is
 * driven: UNSAVED TEXT is asked about first (2026-08-28), and only then does
 * anything start (the mid-answer agent question went with the terminal,
 * 2026-10-26). A preview asks nothing (it quits nothing), so this scenario is
 * handed a real-shaped offer whose url the installer refuses before it sends a
 * byte (PRISM_E2E_UPDATE_OFFER): the question, its Cancel, the go-ahead and the
 * line a FAILED install leaves are all driven with no network, no download and
 * no installer.
 *
 * The notes of that offer are HOSTILE and over-long, so the plain-text rule is
 * proved in Prism's real page and not only in the parser's unit tests: what is
 * asserted is the DOM the body produced.
 */
export async function updateGuardScenario(fixtures) {
  console.log('update guard')
  const hostile = [
    "## What's Changed",
    '* <img src=x onerror="window.__pwned = 1"> an image tag by @a in https://github.com/o/r/pull/1',
    '* [a link](https://evil.example/login) and <a href="https://evil.example">an anchor</a> by @a in https://github.com/o/r/pull/2',
    '* <script>window.__pwned = 2</script> a script by @a in https://github.com/o/r/pull/3',
    '* <iframe src="https://evil.example"></iframe> a frame by @a in https://github.com/o/r/pull/4',
    ...Array.from({ length: 26 }, (_, i) => `* Change number ${i + 5} with a title long enough to wrap onto a second line in the window by @a in https://github.com/o/r/pull/${i + 5}`),
    '',
    '**Full Changelog**: https://github.com/o/r/compare/v1...v2'
  ].join('\n')
  setExtraEnv({
    PRISM_E2E_UPDATE_OFFER: 'https://example.invalid/Prism-Setup-x64-99.0.0.exe',
    PRISM_E2E_UPDATE_NOTES: hostile
  })
  const notes = join(fixtures, 'notes.txt')
  const notesBefore = readFileSync(notes, 'utf-8')
  let launched
  try {
    launched = await launch(notes)
  } finally {
    setExtraEnv({})
  }
  const { app, win } = launched
  try {
    await win.waitForSelector('.cm-content', { timeout: 10000 })
    const chip = win.locator('[data-update-chip]')
    const updateDialog = win.locator('[data-update-dialog]')
    const question = win.locator('[role="dialog"]:not([data-update-dialog])')
    const notice = win.locator('[data-update-notice]')
    const installs = async () => (await updateCalls(app)).installs
    const openUpdate = async () => {
      await chip.click()
      return until(async () => (await updateDialog.count()) === 1, 4000, 50)
    }
    ok(await until(async () => (await chip.count()) === 1, 8000), 'a real-shaped offer shows the chip')
    ok(((await chip.textContent()) ?? '').includes('Update 99.0.0'), 'naming the version on offer')

    ok(await openUpdate(), 'the chip opens the window on a hostile body')
    const dom = await updateDialog.evaluate((el) => {
      const list = el.querySelector('[data-update-notes]')
      const install = el.querySelector('[data-update-install]').getBoundingClientRect()
      return {
        forbidden: [...el.querySelectorAll('a, img, script, iframe, [onerror], [href], [src]')].length,
        entries: el.querySelectorAll('[data-update-entry]').length,
        more: el.querySelector('[data-update-more]')?.textContent ?? '',
        text: el.textContent ?? '',
        scrolls: list.scrollHeight > list.clientHeight + 1,
        installOnScreen: install.bottom <= innerHeight && install.top >= 0,
        preview: !!el.querySelector('[data-update-preview]'),
        pwned: window.__pwned ?? null
      }
    })
    ok(dom.forbidden === 0, `nothing the body asked for is an element (${dom.forbidden} anchors, images, scripts or frames)`)
    ok(dom.pwned === null, 'and its handler never ran')
    ok(!/evil\.example|https?:|by @/.test(dom.text), 'no url or author is printed either')
    ok(/An image tag/.test(dom.text) && /A link and an anchor/.test(dom.text), 'what is left of each line is its words')
    ok(dom.entries === 20 && dom.more === '+ 10 more', `the list is capped and counts the rest (${dom.entries} shown, "${dom.more}")`)
    ok(dom.scrolls && dom.installOnScreen, 'the list scrolls inside the window, and Cancel and Install stay on screen under it')
    ok(!dom.preview, 'a real offer is not called a preview')
    await win.screenshot({ path: join(SHOTS, 'update-dialog-long.png') }).catch(() => {})
    await win.keyboard.press('Escape')
    await until(async () => (await updateDialog.count()) === 0, 4000, 50)

    // 1. UNSAVED TEXT is asked about before anything else.
    await win.locator('.cm-line').first().click()
    await win.keyboard.press('Control+End')
    await win.keyboard.type('omega')
    ok(
      await until(async () => (await win.locator('[aria-label="Unsaved changes"]').count()) === 1, 20000, 50),
      'a file holds unsaved text'
    )
    ok(await openUpdate(), 'the window opens')
    await updateDialog.locator('[data-update-install]').click()
    ok(await until(async () => (await question.count()) === 1, 4000, 50), 'Install asks about the unsaved text before it does anything')
    ok((await updateDialog.count()) === 0, 'from in front of the update window, not from behind it')
    const dirtyAsk = (await question.textContent()) ?? ''
    ok(/unsaved changes/i.test(dirtyAsk) && /notes\.txt/.test(dirtyAsk), `naming the file ("${dirtyAsk.slice(0, 60)}")`)
    ok(/Installing the update restarts Prism/.test(dirtyAsk), 'and saying why an install is asking about it')
    ok(/Cancel/.test(dirtyAsk) && /Discard/.test(dirtyAsk) && /Save all changes/.test(dirtyAsk), 'with the three answers closing has')
    await win.screenshot({ path: join(SHOTS, 'update-unsaved-question.png') }).catch(() => {})
    await win.keyboard.press('Escape')
    ok(await until(async () => (await question.count()) === 0, 4000, 50), 'Escape backs out')
    ok((await installs()) === 0 && (await chip.getAttribute('data-phase')) === 'idle', 'and nothing was started')
    ok((await win.locator('[aria-label="Unsaved changes"]').count()) === 1, 'with the unsaved text kept')

    // The same question, answered: Discard lets the install go ahead, and the
    // refused url makes it FAIL, which is the line under the chip.
    await openUpdate()
    await updateDialog.locator('[data-update-install]').click()
    await until(async () => (await question.count()) === 1, 4000, 50)
    await question.locator('button:has-text("Discard")').click()
    ok(await until(async () => (await installs()) === 1, 6000, 50), 'once the question is answered the install starts')
    // The window stepped aside for the question; after the answer it is back
    // as the progress window, and that is where a failure is said (#178).
    const failed = updateDialog.locator('[data-update-status]')
    const closeEnded = async () => {
      await updateDialog.locator('[data-update-cancel]').click()
      return until(async () => (await updateDialog.count()) === 0, 4000, 50)
    }
    ok(
      await until(async () => (await updateDialog.count()) === 1 && /could not be downloaded/.test((await failed.textContent()) ?? ''), 8000, 50),
      'an install that fails says so IN the update window, which came back after the question'
    )
    ok((await notice.count()) === 0, 'and not a second time under the chip')
    await win.screenshot({ path: join(SHOTS, 'update-failed.png') }).catch(() => {})
    ok(((await updateDialog.locator('[data-update-cancel]').textContent()) ?? '').trim() === 'Close' && (await closeEnded()), 'the way out is called Close, and closes it')
    ok(await until(async () => (await chip.getAttribute('data-phase')) === 'idle', 4000, 50), 'and the chip offers the update again')
    ok(readFileSync(notes, 'utf-8') === notesBefore, 'Discard wrote nothing to the file')

    // 2. (The working-agent question went with the terminal, 2026-10-26: unsaved
    // text is the only thing an install asks about.) Unsaved text again, for
    // the close question below.
    await win.locator('.cm-line').first().click()
    await win.keyboard.press('Control+End')
    await win.keyboard.type('omega')
    ok(
      await until(async () => (await win.locator('[aria-label="Unsaved changes"]').count()) === 1, 20000, 50),
      'a file holds unsaved text again'
    )

    // ONE QUESTION AT A TIME: a question raised while the update window is up
    // must not mount under it with the focus where nobody can see it.
    await openUpdate()
    await win.evaluate(() => window.prism.close())
    ok(await until(async () => (await question.count()) === 1, 5000, 50), 'a close question raised over the update window is asked')
    ok(await until(async () => (await updateDialog.count()) === 0, 4000, 50), 'and the update window gives way to it')
    ok(
      await until(() => win.evaluate(() => !!document.activeElement?.closest('[role="dialog"]:not([data-update-dialog])')), 4000, 50),
      'so the focus is on the question that can be seen'
    )
    await win.keyboard.press('Escape')
    await until(async () => (await question.count()) === 0, 4000, 50)

    const calls = await updateCalls(app)
    ok(calls.checks === 0, `GitHub was never asked (${calls.checks} release checks)`)
  } finally {
    await app.close().catch(() => {})
  }
}

/** Without the flag there is NO chip under --e2e, and nothing asks GitHub. The
 *  unpackaged mock used to be in every scenario's title bar, asserted by none;
 *  it is the core's preview now, and the suite only sees it when it asks. */
export async function updateQuietScenario(fixtures) {
  console.log('update quiet')
  const { app, win } = await launch(join(fixtures, 'README.md'))
  try {
    await win.waitForSelector('.p-md h1', { timeout: 15000 })
    // The page asks main to replay an offer the moment it subscribes, so a
    // chip that was coming would be here by the time the document has painted;
    // the wait below is for the bar itself, the absence is read after it.
    ok(await until(async () => (await win.locator('[data-title-bar] [aria-label="Settings"]').count()) === 1, 8000, 50), 'the title bar is up')
    ok(!(await until(async () => (await win.locator('[data-update-chip]').count()) > 0, 1500, 50)), 'without --preview-update there is no chip under --e2e')
    const calls = await updateCalls(app)
    ok(calls.checks === 0 && calls.installs === 0, `and the network was never asked (${calls.checks} checks)`)
  } finally {
    await app.close().catch(() => {})
  }
}

/** What a settings page looks like, measured in the page (#292). Every colour
 *  is read through a probe, since `color-mix()` computes to `color(srgb ...)`
 *  in 0..1; a see-through fill is laid over what is under it before a ratio. */
const settingsLookOf = (win) =>
  win.evaluate(() => {
    const parse = (c) => {
      const span = document.createElement('span')
      span.style.color = c
      document.body.appendChild(span)
      const v = getComputedStyle(span).color
      span.remove()
      const n = (v.replace(/^color\(srgb/, '').match(/[\d.]+/g) ?? []).map(Number)
      const unit = v.startsWith('color(') ? 255 : 1
      return { rgb: n.slice(0, 3).map((x) => x * unit), a: n.length > 3 ? n[3] : 1 }
    }
    const over = (top, under) => top.rgb.map((v, i) => under[i] + (v - under[i]) * top.a)
    const lin = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
    const ratio = (x, y) => {
      const [a, b] = [lum(x), lum(y)]
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
    }
    const root = getComputedStyle(document.documentElement)
    const frame = document.querySelector('[data-settings-page]')
    // The frame paints the style's ground; under glass it is composited over
    // the flat sidebar colour, the nearest thing to what is behind it.
    const flat = parse(root.getPropertyValue('--p-side-flat').trim()).rgb
    const ground = over(parse(getComputedStyle(frame).backgroundColor), flat)
    const panelEl = document.querySelector('[data-settings-panel]')
    const panelGround = panelEl ? over(parse(getComputedStyle(panelEl).backgroundColor), ground) : ground
    const row = document.querySelector('[data-setting-row]')
    const label = row?.querySelector('label')
    const sub = row?.querySelector('label + [data-subtext], label + [title]')
    const tile = row?.firstElementChild
    const warnEl = document.querySelector('[data-setting-row] :is([data-subtext], [title]) svg')?.closest('[data-subtext], [title]')
    const ink = (el) => over(parse(getComputedStyle(el).color), panelGround)
    const chosen = document.querySelector('[data-settings-tab][aria-current="page"]')
    const accent = parse(root.getPropertyValue('--p-accent').trim())
    // A swatch IS its colour (its fill is inline), and the accent-following
    // scheme's swatch is the accent: a mark, not a button that wears it.
    // A switch that is on wears the theme's selection colour since core 0.26.0
    // (owner, 2026-10-07: "it should depend on the theme so only teal on the
    // teal theme"): a state, not a button that wears the accent.
    const accentButtons = [...frame.querySelectorAll('button')].filter((b) => {
      if (b.style.background) return false
      if (b.getAttribute('role') === 'switch') return false
      const mine = parse(getComputedStyle(b).backgroundColor)
      return mine.a > 0.3 && mine.rgb.map(Math.round).join() === accent.rgb.map(Math.round).join()
    })
    const rows = [...frame.querySelectorAll('[data-setting-row]')]
    const radius = parseFloat(root.getPropertyValue('--p-radius')) || 0
    const r = (n) => Math.round(n * 10) / 10
    // Two controls of one row overlapping is a layout fault the eye can miss.
    const overlap = rows.some((rw) => {
      const boxes = [...rw.querySelectorAll('[data-row-control] > *')].map((c) => c.getBoundingClientRect()).filter((b) => b.width > 0)
      return boxes.some((a, i) => boxes.some((b, j) => j > i && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1))
    })
    return {
      label: label ? ratio(ink(label), panelGround) : 0,
      sub: sub ? ratio(ink(sub), panelGround) : 0,
      icon: tile ? ratio(ink(tile), over(parse(getComputedStyle(tile).backgroundColor), panelGround)) : 0,
      warn: warnEl ? ratio(ink(warnEl), panelGround) : null,
      chosen: chosen ? parse(getComputedStyle(chosen).backgroundColor) : null,
      hoverHi: parse(root.getPropertyValue('--p-hover-hi').trim()),
      accent,
      accentButtons: accentButtons.map((b) => b.textContent.trim()),
      sideways: frame.scrollWidth > frame.clientWidth + 1 || document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      rowMin: rows.length ? Math.min(...rows.map((x) => x.getBoundingClientRect().height)) : 0,
      tile: tile ? r(tile.getBoundingClientRect().width) : 0,
      panelRadius: panelEl ? parseFloat(getComputedStyle(panelEl).borderTopLeftRadius) : 0,
      wantRadius: Math.max(4, radius + 3),
      overlap,
      rail: Math.round(frame.querySelector('nav[aria-label="Settings pages"]').getBoundingClientRect().width)
    }
  })

// EVERY SWITCH IS ONE SWITCH (#318; owner, 2026-10-07: "toggles differ in
// look i like the teal with black not the green and white"). The switches on
// the page, grouped by state: each group must be ONE look (the button's and
// the knob's classes, the track's and the knob's computed colours). The Win+E
// row drew its own, the accent with a white knob, beside the core's.
const switchLooksOf = (win) =>
  win.evaluate(() => {
    const bg = (el) => getComputedStyle(el).backgroundColor
    return [...document.querySelectorAll('[data-settings-page] [role="switch"]')].map((sw) => {
      const knob = sw.firstElementChild
      return {
        label: sw.getAttribute('aria-label'),
        on: sw.getAttribute('aria-checked') === 'true',
        look: JSON.stringify([sw.className, knob?.className ?? '', bg(sw), knob ? bg(knob) : '']),
        // The markup with the state's own colour classes taken out: the same
        // for every switch drawn by the one component, on or off.
        shape: JSON.stringify([sw.className, knob?.className ?? ''].map((c) => c.split(/\s+/).filter((t) => !/^(enabled:hover:|disabled:)?(bg|brightness|opacity)-/.test(t)).join(' ')))
      }
    })
  })

/**
 * THE SETTINGS LOOK (#292; owner, 2026-10-05: the approved v1 "Grouped cards",
 * with no accent bar on the chosen rail item). Every page in a dark and a
 * light style: label and subtext 4.5:1 on the panel as composited, the icon
 * 3:1 on its tile, a warning subtext 4.5:1, the chosen rail page the GREY fill
 * and never the accent, Save changes the only accent-filled buttons, rows at
 * least 58px with a 32px tile, the panel's corner the style's roundness plus
 * 3px (Void 2px gives 5px, Glacier 14px gives 17px), nothing sideways at 1600
 * and 900px or with Font size Large, the icon rail under 760px and
 * from the title bar's toggle. A screenshot of every page in both schemes,
 * LOOKED AT before a change is called done (#20 in Prism Terminal).
 *
 * In `e2e:ui`, RUNNER-SAFE: the frame, sections and rows are the core's,
 * so a core bump that breaks Prism's settings layout is held here. Nothing
 * reads a window material or assumes this machine.
 */
export async function settingsLookScenario(fixtures) {
  console.log('settings look')
  const root = join(tmpdir(), `${PROFILE_NAME}-settings-look`)
  rmSync(root, { recursive: true, force: true })
  mkdirSync(root, { recursive: true })
  setExtraEnv({ PRISM_E2E_NVIDIA: '0' })
  let app
  let win
  const kept = styleKeeper()
  // The window's size is SAVED in the shared profile: the scenarios after
  // this one must start at the size they always did.
  let sizeBefore = null
  try {
    ;({ app, win } = await launch(join(fixtures, 'README.md')))
    sizeBefore = await app.evaluate(({ BrowserWindow }) => (globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0]).getSize())
    const setSize = (w, h) => app.evaluate(({ BrowserWindow }, s) => (globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0]).setSize(s[0], s[1]), [w, h])
    await setSize(1600, 1000)
    await win.waitForSelector('.browse-viewer-toolbar', { timeout: 15000 })
    await kept.set(win, 'aurora')
    await settingsPage(win, 'appearance')
    ok((await win.locator('[data-settings-tab="appearance"]').getAttribute('aria-current')) === 'page', 'Settings opens on Appearance')
    const rail = await win.evaluate(() => [...document.querySelectorAll('[data-settings-tab]')].map((b) => b.getAttribute('data-settings-tab')))
    ok(
      JSON.stringify(rail) === JSON.stringify(['appearance', 'explorer', 'media', 'diagnostics', 'about']),
      `the rail runs Appearance, Explorer, Media, Diagnostics, About (${rail.join(', ')})`
    )
    const pages = [
      ['appearance'],
      ['explorer'],
      ['media', 'visualizer'],
      ['media', 'progress'],
      ['diagnostics'],
      ['about']
    ]
    for (const [scheme, style] of [['dark', 'aurora'], ['light', 'paper']]) {
      await switchStyle(win, style)
      ok(await until(() => win.evaluate((m) => document.documentElement.dataset.mode === m, scheme), 6000, 50), `in a ${scheme} style (${style})`)
      for (const [page, view] of pages) {
        await settingsPage(win, page)
        if (view) await win.locator(`[data-seg="${view}"]`).click()
        await win.mouse.move(5, 5)
        await sleep(450)
        const name = view ? `${page}-${view}` : page
        if (page === 'explorer') {
          const sws = await switchLooksOf(win)
          for (const state of [true, false]) {
            const group = sws.filter((x) => x.on === state)
            const looks = [...new Set(group.map((x) => x.look))]
            ok(
              looks.length <= 1,
              `${scheme} explorer: every ${state ? 'on' : 'off'} switch has one look (${group.map((x) => x.label).join(', ')}: ${looks.join(' | ')})`
            )
          }
          ok(sws.some((x) => x.on), `${scheme} explorer: an on switch is measured (${sws.filter((x) => x.on).map((x) => x.label).join(', ')})`)
          // Win+E is off and unavailable outside a packaged build, so it cannot
          // be measured on: it is held to the same markup as the others, which
          // is the core's component and so the core's on look.
          const winE = sws.find((x) => x.label === 'Open in place of File Explorer')
          ok(!!winE && sws.every((x) => x.shape === winE.shape), `${scheme} explorer: the Win+E switch is the core's (${winE?.shape})`)
        }
        const m = await settingsLookOf(win)
        ok(m.label >= 4.5 && m.sub >= 4.5, `${scheme} ${name}: label and subtext read on the panel (${m.label.toFixed(1)}:1, ${m.sub.toFixed(1)}:1)`)
        ok(m.icon >= 3, `${scheme} ${name}: the icon reads 3:1 on its tile (${m.icon.toFixed(1)}:1)`)
        ok(
          !!m.chosen && m.chosen.rgb.map(Math.round).join() === m.hoverHi.rgb.map(Math.round).join() && Math.abs(m.chosen.a - m.hoverHi.a) < 0.02,
          `${scheme} ${name}: the chosen rail page is the grey fill (${JSON.stringify(m.chosen)})`
        )
        ok(!!m.chosen && m.chosen.rgb.map(Math.round).join() !== m.accent.rgb.map(Math.round).join(), `${scheme} ${name}: and not the accent`)
        ok(m.accentButtons.every((b) => b === 'Save changes'), `${scheme} ${name}: the only accent-filled buttons are Save changes (${JSON.stringify(m.accentButtons)})`)
        ok(!m.sideways, `${scheme} ${name}: nothing scrolls sideways at 1600px`)
        ok(m.rowMin >= 57.5 && m.tile === 32, `${scheme} ${name}: rows at least 58px, a 32px icon tile (${m.rowMin}, ${m.tile})`)
        ok(m.panelRadius === m.wantRadius, `${scheme} ${name}: the panel's corner is the style's plus 3px (${m.panelRadius} of ${m.wantRadius})`)
        ok(!m.overlap, `${scheme} ${name}: no two controls of a row overlap`)
        await win.screenshot({ path: join(SHOTS, `settings-${name}-${scheme}.png`) })
      }
    }
    // The theme's ROUNDNESS rounds the panels: Void (2px) and Glacier (14px).
    for (const [style, want] of [['new-void', 5], ['glacier', 17]]) {
      await switchStyle(win, style)
      await settingsPage(win, 'appearance')
      ok(
        await until(async () => (await settingsLookOf(win)).panelRadius === want, 3000, 50),
        `${style}: the panels' corners are ${want}px (${(await settingsLookOf(win)).panelRadius})`
      )
      await win.screenshot({ path: join(SHOTS, `settings-appearance-${style}.png`) })
    }
    await switchStyle(win, 'aurora')
    // Font size Large zooms the page by 1.12: nothing overflows.
    const size = await gotoPref(win, 'tree-size')
    await size.locator('#tree-size').click()
    await win.locator('[data-pref="tree-size"] [role="option"]:has-text("Large")').click()
    ok(await until(() => win.evaluate(() => localStorage.getItem('prism.tree.size') === 'large'), 3000, 50), 'Font size is Large')
    for (const [page, view] of pages) {
      await settingsPage(win, page)
      if (view) await win.locator(`[data-seg="${view}"]`).click()
      await sleep(250)
      ok(!(await settingsLookOf(win)).sideways, `Large: ${view ?? page} scrolls nothing sideways`)
    }
    await win.screenshot({ path: join(SHOTS, 'settings-large.png') })
    await (await gotoPref(win, 'tree-size')).locator('#tree-size').click()
    await win.locator('[data-pref="tree-size"] [role="option"]:has-text("Default")').click()
    // 900px: the full rail, nothing sideways. Under 760px of the FRAME the rail
    // is icons and Find a setting a magnifier.
    await settingsPage(win, 'appearance')
    await setSize(900, 800)
    await sleep(500)
    ok(!(await settingsLookOf(win)).sideways, 'nothing scrolls sideways at 900px')
    ok((await settingsLookOf(win)).rail >= 200, `at 900px the rail has its names (${(await settingsLookOf(win)).rail}px)`)
    await setSize(700, 700)
    ok(await until(async () => (await settingsLookOf(win)).rail <= 60, 3000, 50), `under 760px the rail is icons (${(await settingsLookOf(win)).rail}px)`)
    ok(!(await win.locator('[data-settings-tab="appearance"] span').last().isVisible()), 'with the page names hidden')
    ok(!(await settingsLookOf(win)).sideways, 'and nothing scrolls sideways')
    const find = win.locator('[data-settings-find]')
    await find.click()
    await win.keyboard.type('font')
    ok(await until(async () => (await find.evaluate((el) => el.getBoundingClientRect().width)) > 200, 3000, 50), 'the magnifier opens the field over the pane')
    await win.screenshot({ path: join(SHOTS, 'settings-narrow-search.png') })
    await win.keyboard.press('Escape')
    await setSize(1600, 1000)
    await sleep(300)
    // Prism's own compact rail, from the title bar's toggle, is the same icons.
    await win.locator('[data-title-bar] [data-panel-toggle]').click()
    ok(await until(async () => (await settingsLookOf(win)).rail <= 60, 3000, 50), `the title bar's toggle collapses the rail to icons (${(await settingsLookOf(win)).rail}px)`)
    // Each page is a 40px tile there, as in the narrow layout: the chosen
    // fill was an 18px sliver round the icon before (review of #292).
    const tileW = await win.evaluate(() => Math.round(document.querySelector('[data-settings-tab][aria-current="page"]').getBoundingClientRect().width))
    ok(tileW >= 38 && tileW <= 42, `and each page is a 40px tile there (${tileW}px)`)
    await win.screenshot({ path: join(SHOTS, 'settings-compact.png') })
    await win.locator('[data-title-bar] [data-panel-toggle]').click()
    ok(await until(async () => (await settingsLookOf(win)).rail >= 200, 3000, 50), 'and back')
  } finally {
    setExtraEnv({})
    if (win) await kept.restore(win)
    await win?.evaluate(() => localStorage.removeItem('prism.tree.size')).catch(() => {})
    if (sizeBefore) await app?.evaluate(({ BrowserWindow }, s) => (globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0]).setSize(s[0], s[1]), sizeBefore).catch(() => {})
    await app?.close().catch(() => {})
  }
}

/** The wall as the page has it. */
const wallState = (win) =>
  win.evaluate(() => {
    const wall = document.querySelector('[data-theme-wall]')
    const cards = [...document.querySelectorAll('[data-theme-card]')]
    const more = document.querySelector('[data-wall-more]')
    const chev = document.querySelector('[data-wall-chevron]')
    const inline = [wall, ...cards].filter((el) => el.style.height || el.style.transform || el.style.opacity).length
    return {
      ids: cards.map((c) => c.getAttribute('data-theme-card')),
      shown: cards.filter((c) => !c.hasAttribute('data-hid')).map((c) => c.getAttribute('data-theme-card')),
      checked: cards.filter((c) => c.getAttribute('aria-checked') === 'true').map((c) => c.getAttribute('data-theme-card')),
      more: more?.textContent?.trim() ?? '',
      expanded: more?.getAttribute('aria-expanded'),
      chevron: chev ? getComputedStyle(chev).transform : '',
      anims: wall ? wall.getAnimations({ subtree: true }).length : -1,
      inline,
      moving: wall?.hasAttribute('data-moving'),
      height: wall ? wall.getBoundingClientRect().height : 0
    }
  })

/** Press Show all / Show fewer and sample the wall's height every 25ms until
 *  it settles (or `ms`). */
const pressAndSample = (win, ms = 600) =>
  win.evaluate(
    (ms) =>
      new Promise((done) => {
        const wall = document.querySelector('[data-theme-wall]')
        const heights = [wall.getBoundingClientRect().height]
        document.querySelector('[data-wall-more]').click()
        const t0 = performance.now()
        const iv = setInterval(() => {
          heights.push(wall.getBoundingClientRect().height)
          if (performance.now() - t0 > ms) {
            clearInterval(iv)
            done(heights)
          }
        }, 25)
      }),
    ms
  )

const monotonic = (hs, dir) => hs.every((h, i) => i === 0 || (dir > 0 ? h >= hs[i - 1] - 0.5 : h <= hs[i - 1] + 0.5))

export async function themeWallScenario(fixtures) {
  console.log('theme wall')
  const { app, win } = await launch(join(fixtures, 'README.md'))
  const kept = styleKeeper()
  let draftBefore
  const blurbs = Object.fromEntries(
    JSON.parse(readFileSync(join(ROOT, 'src', 'renderer', 'src', 'lib', 'themes', 'catalogue.json'), 'utf8')).map((t) => [
      t.id,
      t.blurb.replace(/\s*Kept from the current set\.\s*$/, '')
    ])
  )
  const setDraft = (d) =>
    win.evaluate((v) => {
      if (v === null) localStorage.removeItem('prism.style.draft')
      else localStorage.setItem('prism.style.draft', v)
      window.dispatchEvent(new StorageEvent('storage', { key: 'prism.style.draft', storageArea: localStorage }))
    }, d)
  const bg = () => win.evaluate(() => document.documentElement.style.getPropertyValue('--p-bg'))
  const stored = () => win.evaluate(() => localStorage.getItem('prism.style'))
  const focused = () => win.evaluate(() => document.activeElement?.getAttribute('data-theme-card') ?? null)
  const sizeBefore = await app.evaluate(({ BrowserWindow }) => (globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0]).getSize())
  try {
    await app.evaluate(({ BrowserWindow }) => (globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0]).setSize(1600, 1000))
    draftBefore = await win.evaluate(() => localStorage.getItem('prism.style.draft'))
    await setDraft(null)
    await kept.set(win, 'aurora')
    const row = await gotoPref(win, 'style-theme')
    const head = (await row.textContent()) ?? ''
    ok(head.includes('Themes') && head.includes('Choose your look.'), `the Themes card opens on its header row (${head.trim()})`)
    ok((await win.locator('[data-settings-section="style-theme"] h3').count()) === 0, 'and has no section heading above it')
    ok((await win.locator('[data-pref="mode"]').count()) === 0, 'there is no Colour mode row')
    let w = await wallState(win)
    const own = w.ids.filter((id) => !THEME_ORDER.includes(id))
    ok(JSON.stringify(w.ids.slice(0, 18)) === JSON.stringify(THEME_ORDER), `the wall lists the 18 in the approved order, then own copies (${w.ids.join(', ')})`)
    ok(JSON.stringify(w.shown) === JSON.stringify(THEME_ORDER.slice(0, 6)), `collapsed, it shows exactly the current row (${w.shown.join(', ')})`)
    ok(w.more === `Show all ${w.ids.length} themes` && w.expanded === 'false', `under it: "${w.more}", not expanded`)
    ok(JSON.stringify(w.checked) === '["aurora"]', `Aurora is the chosen card (${w.checked})`)
    const ring = await win.evaluate(() => {
      const pv = document.querySelector('[data-theme-card="aurora"] .theme-card-pv')
      const probe = document.createElement('i')
      probe.style.color = 'var(--p-accent-solid)'
      document.body.appendChild(probe)
      const accent = getComputedStyle(probe).color
      probe.remove()
      const cs = getComputedStyle(pv)
      // The page's zoom: a 100px box inside it as the window lays it out.
      const ruler = document.createElement('div')
      ruler.style.width = '100px'
      pv.parentElement.appendChild(ruler)
      const zoom = ruler.getBoundingClientRect().width / 100
      ruler.remove()
      return { outline: cs.outlineColor, width: cs.outlineWidth, offset: cs.outlineOffset, zoom, accent, check: !!pv.querySelector('[data-theme-check]'), checks: document.querySelectorAll('[data-theme-check]').length }
    })
    // 2px, snapped to whole device pixels (1.78px at 225%).
    const px = (v) => Math.abs(parseFloat(v) - 2) < 0.5
    ok(
      ring.outline === ring.accent && px(ring.width) && px(ring.offset),
      `the chosen ring is 2px of --p-accent-solid, 2px out (${JSON.stringify(ring)})`
    )
    ok(ring.check && ring.checks === 1, 'and its band carries the one check')
    const titles = await win.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-theme-card]')].map((c) => [c.getAttribute('data-theme-card'), c.getAttribute('title')])))
    ok(THEME_ORDER.every((id) => titles[id] === blurbs[id]), 'every card\'s tooltip is its theme\'s description')
    ok(!((await win.locator('[data-style-wall]').textContent()) ?? '').includes('Suggested'), 'nothing says "Suggested"')
    await win.mouse.move(5, 5)
    await win.screenshot({ path: join(SHOTS, 'theme-wall-dark-collapsed.png') })

    // Show all: the height only grows, then every card, "Show fewer", the
    // chevron turned, nothing left running or inline.
    let hs = await pressAndSample(win)
    w = await wallState(win)
    ok(hs.length > 8 && monotonic(hs, 1) && hs[hs.length - 1] > hs[0] + 100, `Show all: the height only grows (${hs.map(Math.round).join(' ')})`)
    ok(hs.slice(1, 6).some((h) => h > hs[0] + 1 && h < hs[hs.length - 1] - 1), 'and it moves there, not in one jump')
    ok(w.shown.length === w.ids.length && JSON.stringify(w.shown.slice(0, 18)) === JSON.stringify(THEME_ORDER), `then all ${w.ids.length} are shown, in order`)
    ok(w.more === 'Show fewer' && w.expanded === 'true', `the control says "${w.more}", expanded`)
    ok(/^matrix\(-1, ?0(\.0+)?, ?-?0(\.0+)?, ?-1/.test(w.chevron), `the chevron is turned 180 degrees (${w.chevron})`)
    ok(w.anims === 0 && w.inline === 0 && !w.moving, `nothing left running, inline or clipped (${w.anims} animations, ${w.inline} inline)`)
    await win.screenshot({ path: join(SHOTS, 'theme-wall-dark-expanded.png') })
    hs = await pressAndSample(win)
    w = await wallState(win)
    ok(monotonic(hs, -1) && hs[hs.length - 1] < hs[0] - 100, `Show fewer: the height only shrinks (${hs.map(Math.round).join(' ')})`)
    ok(JSON.stringify(w.shown) === JSON.stringify(THEME_ORDER.slice(0, 6)) && w.anims === 0 && w.inline === 0, 'and ends on the current row, settled')

    // A second press 100ms in reverses from where the wall is.
    const rev = await win.evaluate(
      () =>
        new Promise((done) => {
          const wall = document.querySelector('[data-theme-wall]')
          const more = document.querySelector('[data-wall-more]')
          const hs = []
          more.click()
          setTimeout(() => {
            const at = wall.getBoundingClientRect().height
            more.click()
            requestAnimationFrame(() =>
              requestAnimationFrame(() => {
                hs.push(wall.getBoundingClientRect().height)
                setTimeout(() => done({ at, next: hs[0], end: wall.getBoundingClientRect().height }), 450)
              })
            )
          }, 100)
        })
    )
    w = await wallState(win)
    ok(Math.abs(rev.next - rev.at) < 40 && rev.next <= rev.at + 1, `a second press 100ms in reverses from the measured height (${Math.round(rev.at)} then ${Math.round(rev.next)})`)
    ok(w.shown.length === 6 && w.anims === 0 && w.inline === 0, `and ends collapsed, settled (${Math.round(rev.end)}px)`)

    // Reduced motion: the end state in the same frame, no animation.
    await win.emulateMedia({ reducedMotion: 'reduce' })
    const instant = await win.evaluate(() => {
      const wall = document.querySelector('[data-theme-wall]')
      document.querySelector('[data-wall-more]').click()
      return {
        shown: [...document.querySelectorAll('[data-theme-card]')].filter((c) => !c.hasAttribute('data-hid')).length,
        anims: wall.getAnimations({ subtree: true }).length
      }
    })
    ok(instant.anims === 0 && instant.shown === w.ids.length, `reduced motion: every card at once, no animation (${JSON.stringify(instant)})`)
    await win.locator('[data-wall-more]').click()
    await win.emulateMedia({ reducedMotion: 'no-preference' })

    // THE KEYS. Tab lands on the chosen card; the next Tab leaves the wall.
    await win.evaluate(() => {
      const r = document.querySelector('[data-pref="style-theme"]')
      r.tabIndex = -1
      r.focus()
    })
    await win.keyboard.press('Tab')
    ok((await focused()) === 'aurora', `Tab lands on the chosen card (${await focused()})`)
    // Focus is the hover's fill, never a ring (#272), focused against unfocused.
    const look = await win.evaluate(() => {
      const a = document.querySelector('[data-theme-card="aurora"]')
      const b = document.querySelector('[data-theme-card="new-void"]')
      const cs = (el) => {
        const s = getComputedStyle(el)
        return { image: s.backgroundImage, outline: s.outlineStyle, ring: s.boxShadow, edge: getComputedStyle(el.querySelector('.theme-card-pv')).outlineStyle }
      }
      return { on: cs(a), off: cs(b) }
    })
    ok(look.on.image !== 'none' && look.off.image === 'none', `a focused card wears the hover fill (${look.on.image.slice(0, 40)})`)
    ok(look.on.outline === 'none' && look.on.ring === 'none', 'and no outline or ring of focus')
    await win.screenshot({ path: join(SHOTS, 'theme-wall-focused.png') })
    await win.keyboard.press('Tab')
    ok(await win.evaluate(() => !document.activeElement?.closest('[data-theme-wall]')), 'the next Tab leaves the wall (one stop)')
    await win.locator('[data-theme-card="aurora"]').focus()

    // Right PREVIEWS: the window repaints, nothing is stored.
    const auroraBg = await bg()
    await win.keyboard.press('ArrowRight')
    ok(await until(async () => (await bg()) !== auroraBg, 2000, 25), `Right repaints the window (--p-bg ${auroraBg} to ${await bg()})`)
    ok((await stored()) === 'aurora', 'and stores nothing (prism.style is still aurora)')
    ok(await until(async () => (await focused()) === 'new-void', 2000, 25), 'the focus moves to Void')
    ok(JSON.stringify((await wallState(win)).checked) === '["new-void"]', 'and Void is the chosen card')
    await win.keyboard.press('Enter')
    ok(await until(async () => (await stored()) === 'new-void', 2000, 25), 'Enter keeps it (prism.style is new-void)')
    ok(((await win.locator('[data-wall-say]').textContent()) ?? '') === 'Void kept', 'and says so')

    // A draft on Void, then Down past the row: the wall opens, Glacier is
    // previewed, the draft hidden; Escape gives Void and its draft back.
    await setDraft(JSON.stringify({ font: 'mono' }))
    const voidBg = await bg()
    const monoFont = await win.evaluate(() => document.documentElement.style.getPropertyValue('--p-font'))
    await win.locator('[data-theme-card="new-void"]').focus()
    await win.keyboard.press('ArrowDown')
    ok(await until(async () => (await wallState(win)).expanded === 'true', 2000, 25), 'Down past the row opens the wall')
    ok(await until(async () => (await focused()) === 'glacier', 2000, 25), `and lands on Glacier (${await focused()})`)
    ok((await bg()).startsWith('rgba('), `previewing see-through Glacier (${await bg()})`)
    await sleep(400)
    await win.screenshot({ path: join(SHOTS, 'theme-wall-preview-glacier.png') })
    await win.keyboard.press('Home')
    ok(await until(async () => (await focused()) === 'aurora', 2000, 25), 'Home goes to the first')
    await win.keyboard.press('End')
    const last = (await wallState(win)).ids.at(-1)
    ok(await until(async () => (await focused()) === last, 2000, 25), `End to the last (${last})`)
    await win.keyboard.press('Escape')
    ok(await until(async () => (await bg()) === voidBg, 2000, 25), 'Escape goes back to Void')
    ok((await win.locator('[data-settings-page]').count()) === 1, 'and leaves Settings open')
    ok((await focused()) === 'new-void', 'with the focus on its card')
    ok((await stored()) === 'new-void', 'nothing was stored on the way')
    ok(
      (await win.evaluate(() => localStorage.getItem('prism.style.draft'))) === JSON.stringify({ font: 'mono' }) &&
        (await win.evaluate(() => document.documentElement.style.getPropertyValue('--p-font'))) === monoFont,
      'and the draft is intact, painted again'
    )
    await setDraft(null)

    // Holding Right across all 18 repaints at key-repeat speed: no frame
    // over 50ms (spec 10). WHILE HELD, and MEASURED AS THE PAGE'S OWN WORK
    // (2026-10-14, the flake found):
    //  - The window's glass waits for the arrows to rest (theme.ts,
    //    MATERIAL_SETTLE_MS = 160, #298) because that switch IS a frame of
    //    about 50 ms. This check used to keep counting 200 ms past the last
    //    press, so that deliberate after-the-hold frame fell inside it and
    //    failed it at random (49 to 56 ms after the last card). Only frames
    //    that start before the last press plus 120 ms are the hold's.
    //  - A long-animation-frame entry is a frame the renderer's main thread
    //    spent 50 ms or more on (script, style, layout, paint). The gap
    //    between two rAF callbacks also counts the OS not scheduling a parked,
    //    invisible window; the gaps are still printed, as the diagnosis.
    await win.locator('[data-theme-card="new-void"]').focus()
    await win.keyboard.press('Home')
    await win.evaluate(() => {
      window.__frames = []
      window.__presses = []
      window.__loaf = []
      window.__loafObserver = new PerformanceObserver((list) => {
        for (const e of list.getEntries())
          window.__loaf.push([e.startTime, e.duration, e.blockingDuration ?? 0])
      })
      window.__loafObserver.observe({ type: 'long-animation-frame', buffered: false })
      let last = performance.now()
      const tick = (t) => {
        window.__frames.push([t, t - last])
        last = t
        if (window.__frames.length < 400) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    await sleep(100)
    for (let i = 0; i < 17; i++) {
      await win.evaluate(() => window.__presses.push([performance.now(), document.activeElement?.getAttribute('data-theme-card')]))
      await win.keyboard.press('ArrowRight')
      await sleep(33)
    }
    await sleep(200)
    const { frames, presses, loaf, start } = await win.evaluate(() => {
      window.__loafObserver?.disconnect()
      return {
        frames: window.__frames.slice(2),
        presses: window.__presses,
        loaf: window.__loaf,
        start: window.__frames[2]?.[0] ?? 0
      }
    })
    const after = (t) => [...presses].reverse().find((p) => p[0] <= t)?.[1] ?? 'start'
    const gaps = frames
      .filter((f) => f[1] >= 34)
      .map(([t, d]) => `${Math.round(d)}ms after ${after(t)}`)
    const held = (presses.at(-1)?.[0] ?? 0) + 120
    const busy = loaf.filter(([t]) => t >= start && t < held).map(([t, d]) => `${Math.round(d)}ms after ${after(t)}`)
    const settled = loaf.filter(([t]) => t >= held).map(([, d]) => `${Math.round(d)}ms`)
    ok(
      busy.length === 0,
      `holding Right across all 18: no frame where the page worked 50ms or more (${busy.join(', ') || 'none'}; after the arrows rest, the glass: ${settled.join(', ') || 'none'}; frame gaps: ${gaps.join(', ') || 'none over 34ms'})`
    )
    ok((await focused()) === 'pearl', `and ends on Pearl (${await focused()})`)
    await win.keyboard.press('Escape')
    ok(await until(async () => (await bg()) === voidBg, 2000, 25), 'Escape goes back from there too')

    // Screenshots of the page in each kind of theme, for the eye.
    await win.mouse.move(5, 5)
    for (const id of ['paper', 'glacier', 'orchid', 'midnight-hc', 'daylight-hc']) {
      await switchStyle(win, id)
      await sleep(350)
      await win.screenshot({ path: join(SHOTS, `theme-wall-${id}.png`) })
    }
    await switchStyle(win, 'paper')
    await sleep(350)
    if ((await win.locator('[data-wall-more]').getAttribute('aria-expanded')) !== 'true') await win.locator('[data-wall-more]').click()
    await sleep(450)
    await win.screenshot({ path: join(SHOTS, 'theme-wall-light-expanded.png') })
    ok(own.length >= 0, `own copies after the 18: ${own.length}`)
  } finally {
    await win.emulateMedia({ reducedMotion: 'no-preference' }).catch(() => {})
    await setDraft(draftBefore ?? null).catch(() => {})
    await kept.restore(win)
    await app.evaluate(({ BrowserWindow }, s) => (globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0]).setSize(s[0], s[1]), sizeBefore).catch(() => {})
    await app.close().catch(() => {})
  }
}

/**
 * THE THEMES WHERE THEY ARE WORN (#298): a code file and the Explorer in a
 * dark, a warm, a monochrome light, both high contrast and a see-through
 * theme. The code colours are the theme's own tokens (they left index.css),
 * and the screenshots are for the eye, against the mockup's.
 */
export async function themeLooksScenario(fixtures) {
  console.log('theme looks')
  const { app, win } = await launch(join(fixtures, 'code', 'main.py'))
  const kept = styleKeeper()
  const catalogue = JSON.parse(readFileSync(join(ROOT, 'src', 'renderer', 'src', 'lib', 'themes', 'catalogue.json'), 'utf8'))
  try {
    await win.waitForSelector('.cm-content', { timeout: 10000 })
    for (const id of ['aurora', 'jade', 'crimson', 'chalk', 'midnight-hc', 'daylight-hc', 'orchid']) {
      await kept.set(win, id)
      await sleep(350)
      const t = catalogue.find((x) => x.id === id)
      const code = await win.evaluate(() => {
        const cs = getComputedStyle(document.documentElement)
        return { keyword: cs.getPropertyValue('--p-code-keyword').trim(), string: cs.getPropertyValue('--p-code-string').trim(), tag: cs.getPropertyValue('--p-code-tag').trim() }
      })
      ok(code.keyword === t.code.keyword && code.string === t.code.string && code.tag === t.code.tag, `${id}: the code colours are the theme's (${JSON.stringify(code)})`)
      await win.mouse.move(5, 5)
      await win.screenshot({ path: join(SHOTS, `theme-code-${id}.png`) })
    }
    await win.locator('[data-pinned] [role="tab"]').first().click()
    for (const id of ['aurora', 'carbon', 'jade', 'crimson', 'paper', 'midnight-hc', 'glacier', 'pearl']) {
      await switchStyle(win, id)
      await sleep(350)
      await win.screenshot({ path: join(SHOTS, `theme-explorer-${id}.png`) })
    }
  } finally {
    await kept.restore(win)
    await app.close().catch(() => {})
  }
}

/**
 * SAVED THEMES MOVE ONCE (#298, spec 4), in two real profiles: one on Onyx
 * with an unsaved edit and two own copies (one dark, one light, both grown
 * out of Onyx), one on Driftwood with Colour mode left on light. After the
 * launch: Onyx is Void WITH ITS GLASS as an unsaved edit, Driftwood is Carbon
 * (the old mode is not read), the own copies are the last cards and
 * unchanged but for their base, the one quiet line names the old theme,
 * nothing reset to Aurora, the marker is set; a theme pick takes the line away.
 */
export async function themeMigrationScenario(fixtures) {
  console.log('theme migration')
  const dark = { id: 'custom-0-1-Customtheme1', name: 'Custom theme 1', blurb: 'Glass over true black.', mode: 'dark', material: 'acrylic', bg: '#000000', side: '#141414', title: '#141414', text: '#eef0f4', folderIcon: '#8bb1fd', iconMode: 'kind', icon: '#8a8e99', accent: '#ff5500', font: 'system', size: '12.5', corners: '2', borders: 'faint', custom: true, base: 'default' }
  const light = { ...dark, id: 'custom-0-2-Customtheme2', name: 'Custom theme 2', mode: 'light', material: 'solid', bg: '#f8f4ed', side: '#f1ebe1', title: '#e9e2d5', text: '#241f18', accent: '#92400e' }
  const cases = [
    { name: 'onyx', seed: { 'prism.style': 'default', 'prism.style.draft': JSON.stringify({ accent: '#22aa66' }), 'prism.style.presets': JSON.stringify([dark, light]), 'prism.mode': 'dark' }, want: 'new-void', retired: 'Onyx', mapped: 'Void' },
    { name: 'driftwood', seed: { 'prism.style': 'driftwood', 'prism.mode': 'light' }, want: 'carbon', retired: 'Driftwood', mapped: 'Carbon' },
    // Ember and Obsidian retired after the first pass (#316): a profile
    // already on the first marker moves once more, to Jade.
    { name: 'ember', seed: { 'prism.style': 'ember', 'prism.style.v': '2', 'prism.mode': 'dark' }, want: 'jade', retired: 'Ember', mapped: 'Jade' },
    { name: 'obsidian', seed: { 'prism.style': 'obsidian', 'prism.style.v': '2', 'prism.mode': 'dark' }, want: 'jade', retired: 'Obsidian', mapped: 'Jade' },
    // Ruby, placed on Ember by the first pass and never repicked (its line
    // still says Ruby), follows to Crimson, the red #316 added.
    { name: 'ruby', seed: { 'prism.style': 'ember', 'prism.style.v': '2', 'prism.style.retired': 'Ruby', 'prism.mode': 'dark' }, want: 'crimson', retired: 'Ruby', mapped: 'Crimson' }
  ]
  for (const c of cases) {
    const profile = `${PROFILE}-migrate-${c.name}`
    rmSync(profile, { recursive: true, force: true })
    seedPreferences(profile, { 'prism.onboarded': '1', 'prism.sidebar': '1', 'prism.newtab.mode': 'folder', 'prism.newtab.folder': fixtures, ...c.seed })
    const { app, win } = await launchProbed({ profile, tabs: { active: 0, tabs: [explorerTab('fixture-explorer', fixtures)] } })
    try {
      const keys = await win.evaluate(() =>
        Object.fromEntries(['prism.style', 'prism.style.draft', 'prism.style.presets', 'prism.style.v', 'prism.style.retired', 'prism.mode'].map((k) => [k, localStorage.getItem(k)]))
      )
      ok(keys['prism.style'] === c.want, `${c.name}: the saved theme is now ${c.want} (${keys['prism.style']})`)
      ok(keys['prism.style.v'] === '4', `${c.name}: the marker is set`)
      ok(keys['prism.style.retired'] === c.retired, `${c.name}: the old name is kept for the one line (${keys['prism.style.retired']})`)
      if (c.name === 'onyx') {
        const draft = JSON.parse(keys['prism.style.draft'] ?? '{}')
        ok(draft.acrylic === 55 && draft.accent === '#22aa66', `onyx: its glass is an unsaved edit of Void, level 55, the edit kept (${keys['prism.style.draft']})`)
        ok(await win.evaluate(() => document.documentElement.style.getPropertyValue('--p-bg').startsWith('rgba(')), 'onyx: the window is see-through')
        const presets = JSON.parse(keys['prism.style.presets'] ?? '[]')
        ok(JSON.stringify(presets) === JSON.stringify([{ ...dark, base: 'new-void' }, { ...light, base: 'new-void' }]), 'onyx: both own copies are kept field for field, their base mapped')
      } else if (c.name === 'driftwood') {
        ok(keys['prism.mode'] === 'dark', `driftwood: the old light mode was not read; the boot mirror says dark (${keys['prism.mode']})`)
      }
      await settingsPage(win, 'appearance')
      const line = win.locator('[data-theme-retired]')
      ok(((await line.textContent()) ?? '').trim() === `Your theme ${c.retired} was retired, ${c.mapped} is the closest.`, `${c.name}: the one quiet line (${(await line.textContent())?.trim()})`)
      const w = await wallState(win)
      if (c.name === 'onyx') ok(JSON.stringify(w.ids.slice(-2)) === JSON.stringify([dark.id, light.id]), `onyx: the own copies are the last cards (${w.ids.slice(-2)})`)
      ok(JSON.stringify(w.checked) === JSON.stringify([c.want]), `${c.name}: the chosen card is ${c.want}, nothing reset to Aurora (${w.checked})`)
      await win.screenshot({ path: join(SHOTS, `theme-migration-${c.name}.png`) })
      // A card in the collapsed wall's one row, not the chosen one: the
      // chosen card's row may not hold Aurora.
      const other = w.shown.find((id) => id !== c.want)
      await win.locator(`[data-theme-card="${other}"]`).click()
      ok(await until(async () => (await line.count()) === 0, 3000, 50), `${c.name}: a theme pick takes the line away`)
      ok((await win.evaluate(() => localStorage.getItem('prism.style.retired'))) === null, `${c.name}: and its key`)
    } finally {
      await app.close().catch(() => {})
      await sleep(900)
      rmSync(profile, { recursive: true, force: true })
    }
  }
}

/**
 * ONBOARDING IS THREE STEPS, THE FIRST THE THEME WALL (#298, spec 5): a
 * profile that has not been through setup gets three dots and the same wall
 * on step one; picking Paper from Aurora plays the sweep and lands light;
 * Start stores the theme.
 */
export async function onboardingThemeScenario(fixtures) {
  console.log('onboarding theme')
  const profile = `${PROFILE}-onboarding`
  rmSync(profile, { recursive: true, force: true })
  seedPreferences(profile, { 'prism.newtab.mode': 'folder', 'prism.newtab.folder': fixtures })
  const { app, win } = await launchProbed({ profile, tabs: { active: 0, tabs: [explorerTab('fixture-explorer', fixtures)] } })
  try {
    await win.locator('button:has-text("Get started")').click({ timeout: 15000 })
    ok((await win.locator('[data-ob-dots] > span').count()) === 3, `three steps (${await win.locator('[data-ob-dots] > span').count()} dots)`)
    const step = (await win.locator('.ob-deal h1').first().textContent()) ?? ''
    ok(step.includes('Choose your look.'), `step one is the theme step (${step})`)
    ok((await win.locator('[data-onboarding-wall] [data-theme-wall]').count()) === 1, 'with the theme wall on it')
    const w = await wallState(win)
    ok(w.shown.length === 6 && w.checked[0] === 'aurora', `collapsed to Aurora's row (${w.shown.join(', ')})`)
    await sleep(900) // the step deals in
    await win.screenshot({ path: join(SHOTS, 'onboarding-theme.png') })
    await win.locator('[data-wall-more]').click()
    await sleep(400)
    await win.locator('[data-theme-card="paper"]').click()
    ok(await until(async () => (await win.locator('.ob-sweep').count()) === 1, 1000, 20), 'picking Paper from Aurora plays the sweep')
    ok(await until(() => win.evaluate(() => document.documentElement.dataset.mode === 'light'), 3000, 50), 'and lands light')
    ok(await until(async () => (await win.locator('.ob-sweep').count()) === 0, 3000, 50), 'the sweep ends')
    await sleep(600)
    await win.screenshot({ path: join(SHOTS, 'onboarding-theme-paper.png') })
    await win.locator('button:has-text("Next")').click()
    await win.locator('button:has-text("Next")').click()
    await win.locator('button:has-text("Start using Prism")').click()
    ok(
      await until(() => win.evaluate(() => localStorage.getItem('prism.onboarded') === '1' && localStorage.getItem('prism.style') === 'paper'), 3000, 50),
      'Start stores the theme (paper) and the setup as done'
    )
  } finally {
    await app.close().catch(() => {})
    await sleep(900)
    rmSync(profile, { recursive: true, force: true })
  }
}

/**
 * FIND A SETTING (#292; spec 1.2, 1.3, 1.6): every row in Prism's index is
 * found by its own label and opened, landing on screen, flashed and holding
 * the keyboard (the Media half that holds it switched to); by keyboard alone
 * from the field to a control; Escape clears the field and only an EMPTY field
 * lets Escape close Settings; no status line without a query; a word that
 * matches nothing says so. The index is read as text from the app's own
 * `settingsIndex.ts` and the lists, as the gate reads `options.ts`.
 */
export async function settingsSearchScenario(fixtures) {
  console.log('settings search')
  setExtraEnv({ PRISM_E2E_NVIDIA: '0' })
  let app
  let sizeBefore = null
  try {
    const started = await launch(join(fixtures, 'README.md'))
    app = started.app
    const win = started.win
    sizeBefore = await app.evaluate(({ BrowserWindow }) => (globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0]).getSize())
    await app.evaluate(({ BrowserWindow }) => (globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0]).setSize(1600, 1000))
    const labelOf = {}
    for (const file of [
      'packages/term-core/renderer/settings/diagnosticsOptions.ts',
      'src/renderer/src/components/settings/appOptions.ts'
    ])
      for (const m of readFileSync(join(ROOT, file), 'utf8').matchAll(/\{\s*id: '([a-z-]+)'[^}]*\}/g))
        if (!m[0].includes('onlyWhere')) labelOf[m[1]] = (m[0].match(/label: '([^']+)'/) ?? [])[1]
    const order = readFileSync(join(ROOT, 'src/renderer/src/components/settings/settingsIndex.ts'), 'utf8')
    const rowOrder = order.slice(order.indexOf('ROW_ORDER'), order.indexOf('] as const'))
    const ids = [...rowOrder.matchAll(/'([a-z-]+)'/g)].map((m) => m[1]).filter((id) => labelOf[id])
    ok(ids.length >= 30, `the index covers every row drawn on this PC (${ids.length})`)
    const find = win.locator('[data-settings-find]')
    const status = win.locator('[data-settings-page] [role="status"]')
    await win.click('[aria-label="Settings"]')
    await find.waitFor({ timeout: 8000 })
    ok((await status.count()) === 0, 'with nothing typed there is no status line')
    ok((await find.getAttribute('data-owns-escape')) === null, 'an empty field does not claim Escape')
    await find.fill('font')
    ok((await find.getAttribute('data-owns-escape')) !== null, 'a field holding text does')
    // ESCAPE: the field's first, then Settings'. Prism's own capture-phase
    // Escape closes Settings, and must stand down while the field holds text.
    await find.press('Escape')
    ok((await find.inputValue()) === '' && (await win.locator('[data-settings-page]').count()) === 1, 'Escape with text clears the field and leaves Settings open')
    await find.press('Escape')
    ok(await until(async () => (await win.locator('[data-settings-page]').count()) === 0, 3000, 50), 'Escape on an empty field closes Settings')
    await win.click('[aria-label="Settings"]')
    await find.waitFor({ timeout: 8000 })
    // Every row's controls are a group named by the row's label.
    await gotoPref(win, 'tab-width')
    ok((await win.locator('[data-pref="tab-width"] [role="group"]').getAttribute('aria-label')) === labelOf['tab-width'], 'a row names its controls by its label')
    // EVERY ROW, BY ITS OWN LABEL (spec 1.6). Some labels are shared (the
    // Glow, Cycle and Move of each Media half), so the row is looked for
    // among the results rather than as the first.
    const misses = []
    for (const id of ids) {
      await find.fill(labelOf[id])
      const hit = win.locator(`[data-settings-page] [role="option"][data-hit="${id}"]`)
      if (!(await until(async () => (await hit.count()) === 1, 3000, 30))) {
        misses.push(`${id}: not found`)
        continue
      }
      const first = await win.locator('[data-settings-page] [role="option"]').first().getAttribute('data-hit')
      if (labelOf[first] !== labelOf[id]) misses.push(`${id}: first result is ${first}`)
      await hit.click()
      const landed = await until(
        () =>
          win.evaluate((pref) => {
            const row = document.querySelector(`[data-pref="${pref}"]`)
            if (!row) return null
            const r = row.getBoundingClientRect()
            const onScreen = r.bottom > 0 && r.top < innerHeight
            return onScreen && row.hasAttribute('data-flash') && row.contains(document.activeElement) ? true : null
          }, id),
        4000,
        30
      )
      if (!landed) misses.push(`${id}: not on screen, flashed and focused`)
      if ((await find.inputValue()) !== '') misses.push(`${id}: the field kept its text`)
    }
    ok(misses.length === 0, `every row is found by its label and opened (${JSON.stringify(misses)})`)
    // THE SIDEBAR POSITION (#304): one search finds the Explorer's row (the
    // project tab's second row went with the projects, 2026-10-26).
    await find.fill('sidebar position')
    ok(
      await until(async () => (await win.locator('[data-settings-page] [role="option"][data-hit="explorer-side"]').count()) === 1, 3000, 50),
      'Sidebar position finds the Explorer row'
    )
    await find.fill('')
    // KEYBOARD ONLY: the field, Down, Enter, and the control has the focus.
    await find.focus()
    await win.keyboard.type('explorer menu')
    ok(await until(async () => ((await status.textContent().catch(() => '')) ?? '').includes('result'), 3000, 50), `a status line says how many (${await status.textContent().catch(() => '')})`)
    await win.keyboard.press('ArrowDown')
    ok(await win.evaluate(() => document.activeElement?.getAttribute('role') === 'option'), 'Down moves to the first result')
    await win.screenshot({ path: join(SHOTS, 'settings-search.png') })
    await win.keyboard.press('Enter')
    ok(
      await until(() => win.evaluate(() => !!document.activeElement?.closest('[data-pref="explorer-verb"]')), 4000, 30),
      "Enter opens it with the keyboard on the row's control"
    )
    ok((await win.locator('[data-settings-tab="explorer"]').getAttribute('aria-current')) === 'page', 'on the page that holds it')
    // A Media row opens its own half of the page.
    await find.fill('control band')
    await win.locator('[data-settings-page] [role="option"]').first().click()
    ok(
      await until(async () => (await win.locator('[data-seg="progress"][aria-pressed="true"]').count()) === 1 && (await win.locator('[data-pref="transport-bg"]').count()) === 1, 3000, 50),
      'a Progress bar row opens Media on its Progress bar half'
    )
    // While results are up the rail chooses nothing; Escape clears.
    await find.focus()
    await win.keyboard.type('colour')
    await until(async () => (await status.count()) === 1, 3000, 50)
    ok((await win.locator('[data-settings-tab][aria-current="page"]').count()) === 0, 'while results are up no page is chosen in the rail')
    await win.keyboard.press('Escape')
    ok((await find.inputValue()) === '' && (await status.count()) === 0, 'Escape clears the field and the status line goes')
    ok((await win.locator('[data-settings-page]').count()) === 1, 'and Settings stays open')
    // TEXT TYPED, THE KEYBOARD ELSEWHERE (review of #292): Escape did nothing
    // at all. It now takes the keyboard back to the field, and the next one
    // clears it there; Settings stays open throughout.
    await find.fill('font')
    await win.locator('[data-settings-tab="explorer"]').focus()
    await win.keyboard.press('Escape')
    ok(
      (await win.locator('[data-settings-page]').count()) === 1 && (await win.evaluate(() => document.activeElement?.hasAttribute('data-settings-find'))),
      'Escape with text and the focus on the rail takes the keyboard to the field'
    )
    await win.keyboard.press('Escape')
    ok((await find.inputValue()) === '' && (await win.locator('[data-settings-page]').count()) === 1, 'and the next Escape clears it, Settings still open')
    // Nothing found.
    await find.fill('zebra')
    ok(await until(async () => ((await status.textContent().catch(() => '')) ?? '') === 'No results', 3000, 50), 'a word that matches nothing says No results')
    ok(((await win.locator('[data-settings-nothing]').textContent()) ?? '').includes('Nothing matches zebra'), 'and the pane says what was not found')
    await win.screenshot({ path: join(SHOTS, 'settings-search-empty.png') })
    await find.fill('')
    // THE RAIL BY KEYBOARD (spec 1.3): Tab from the field lands on the rail,
    // Up and Down walk it and Home and End jump, and Settings keeps them: the
    // folder behind does not page.
    await find.focus()
    await win.keyboard.press('Tab')
    const at = () => win.evaluate(() => document.activeElement?.getAttribute('data-settings-tab') ?? document.activeElement?.tagName ?? null)
    ok((await at()) === 'appearance', `Tab from the field lands on the rail's first page (${await at()})`)
    await win.keyboard.press('ArrowDown')
    ok((await at()) === 'explorer', `Down walks the rail (${await at()})`)
    await win.keyboard.press('End')
    ok((await at()) === 'about', `End jumps to the last (${await at()})`)
    await win.keyboard.press('Home')
    ok((await at()) === 'appearance', `Home to the first (${await at()})`)
    await win.keyboard.press('ArrowDown')
    await win.keyboard.press('ArrowDown')
    await win.keyboard.press('ArrowDown')
    await win.keyboard.press('Enter')
    ok((await win.locator('[data-settings-tab="diagnostics"]').getAttribute('aria-current')) === 'page', 'Enter opens it, and the rail says it is the page')
  } finally {
    setExtraEnv({})
    if (sizeBefore) await app?.evaluate(({ BrowserWindow }, s) => (globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0]).setSize(s[0], s[1]), sizeBefore).catch(() => {})
    await app?.close().catch(() => {})
  }
}

/**
 * A SEE-THROUGH STYLE IS SEE-THROUGH EVERYWHERE (#294; owner, 2026-10-06, of
 * Prism on a glass style: "the top bar and settings sidebar don't follow the
 * acrylic of acrylic themes, they should, it should be everywhere", and of the
 * Explorer: "the preview also isn't acrylic"). Every surface that IS the
 * window's ground wears the style's see-through ground ONCE: the coats of
 * every box under a point, composited, come to the ground's own alpha. Two
 * translucent coats of Onyx's black read as an opaque slab (0.9 twice is
 * 0.99), which is what the owner saw. Measured on the title bar, the tab
 * strip, the one-row bar of a hidden title bar, the Settings rail and page,
 * and the Explorer's list and preview pane with text, code, markdown, a
 * picture, a PDF and a film in it, and a file opened under the address bar. Menus, dialogs and pills are flat on purpose: not grounds.
 */
export async function seeThroughScenario(fixtures) {
  console.log('see-through')
  const dir = join(fixtures, 'seethrough')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'notes.txt'), Array.from({ length: 12 }, (_, i) => `line ${i + 1}`).join('\n'))
  writeFileSync(join(dir, 'main.ts'), Array.from({ length: 12 }, (_, i) => `export const v${i} = ${i}`).join('\n'))
  writeFileSync(join(dir, 'notes.md'), '# Notes\n\nA short page.\n')
  copyFileSync(join(fixtures, 'one.png'), join(dir, 'one.png'))
  copyFileSync(join(fixtures, 'sample.pdf'), join(dir, 'sample.pdf'))
  copyFileSync(join(fixtures, 'ep1.mp4'), join(dir, 'ep1.mp4'))
  // A document (DocView's canvas), an archive, a sound and a kind Prism does
  // not read: every viewer the preview can hold.
  writeFileSync(join(dir, 'letter.rtf'), '{\\rtf1\\ansi Dear reader,\\par a short letter.}')
  copyFileSync(join(fixtures, 'zips', 'bundle.zip'), join(dir, 'bundle.zip'))
  writeFileSync(join(dir, 'mystery.qqq'), Buffer.from([0, 1, 2, 3, 250, 251, 252, 253]))
  {
    // One second of silence, 8 kHz mono 16-bit.
    const n = 8000 * 2
    const wav = Buffer.alloc(44 + n)
    wav.write('RIFF', 0)
    wav.writeUInt32LE(36 + n, 4)
    wav.write('WAVEfmt ', 8)
    wav.writeUInt32LE(16, 16)
    wav.writeUInt16LE(1, 20)
    wav.writeUInt16LE(1, 22)
    wav.writeUInt32LE(8000, 24)
    wav.writeUInt32LE(16000, 28)
    wav.writeUInt16LE(2, 32)
    wav.writeUInt16LE(16, 34)
    wav.write('data', 36)
    wav.writeUInt32LE(n, 40)
    writeFileSync(join(dir, 'tone.wav'), wav)
  }
  const { app, win } = await launch(join(dir, 'notes.md'))
  const kept = styleKeeper()
  /** The coats under a box (`coatsUnder`, above). */
  const coatsOf = (sel, at) => coatsUnder(win, sel, at)
  const groundAlpha = () => groundAlphaOf(win)
  const oneCoat = async (label, sel, want, at) => {
    let m = null
    await until(async () => {
      m = await coatsOf(sel, at)
      return !!m && Math.abs(m.total - want) <= 0.02
    }, 3000, 100)
    ok(
      !!m && Math.abs(m.total - want) <= 0.02,
      `${label}: one coat of the see-through ground (${m ? `${m.total.toFixed(3)} of ${want.toFixed(3)} at ${m.x},${m.y}: ${m.coats.join(' + ')}` : 'not found'})`
    )
  }
  try {
    await win.waitForSelector('[data-testid="browse-list"], .browse-viewer-toolbar', { timeout: 15000 })
    await kept.set(win, 'glacier')
    ok(await until(async () => (await groundAlpha()) < 1, 6000, 50), 'Glacier is a see-through style')
    const want = await groundAlpha()
    await win.mouse.move(2, 400)
    await sleep(700)

    // The chrome, the title bar shown.
    await oneCoat('the title bar', '[data-title-bar]', want)
    await oneCoat('the tab strip', '[role="tablist"]', want)

    // A file of its own (a viewer tab): its viewer and what is round it.
    for (const [label, sel] of [
      ['the viewer', '[data-workspace-viewer]'],
      ['the viewer\x27s address bar', '.browse-viewer-toolbar'],
      ['the viewer\x27s places', '.browse-viewer-places']
    ])
      if (await win.locator(sel).count()) await oneCoat(label, sel, want)
      else console.log(`  (no ${label} on this tab)`)

    // The Explorer, and its preview for each kind of file: a file handed
    // over opens there.
    await handoff(join(dir, 'notes.txt'))
    ok(await until(() => win.evaluate(() => !!document.querySelector('[data-browse-preview]')?.getClientRects().length), 10000), 'the Explorer shows a preview pane')
    await oneCoat('the Explorer list', '[data-testid="browse-list"]', want)
    await oneCoat('the Explorer address bar', '.folder-browser > .browse-toolbar', want)
    await oneCoat('the Explorer places', '.folder-browser .browse-places', want)
    await oneCoat('the Explorer status line', '.folder-browser .browse-status', want)
    for (const name of ['notes.txt', 'main.ts', 'notes.md', 'one.png', 'sample.pdf', 'ep1.mp4', 'letter.rtf', 'bundle.zip', 'tone.wav', 'mystery.qqq']) {
      await win.locator(`[data-testid="browse-list"] [data-browse-path$="${name}"]`).click()
      await until(
        () => win.evaluate((n) => document.querySelector('[data-testid="browse-list"] [aria-selected="true"]')?.getAttribute('data-browse-path')?.endsWith(n) ?? false, name),
        8000
      )
      await win.mouse.move(2, 400)
      await sleep(900)
      await oneCoat(`the preview pane with ${name}`, '[data-browse-preview]', want)
      await win.screenshot({ path: join(SHOTS, `see-through-preview-${name.replace('.', '-')}.png`) })
    }

    // Opened: a double click shows the file in the Explorer's own view.
    await win.locator(`[data-testid="browse-list"] [data-browse-path$="main.ts"]`).dblclick()
    ok(await until(() => win.locator('.browse-viewer-toolbar').count().then((n) => n > 0), 8000), 'a double click opens the file under the address bar')
    await win.mouse.move(2, 400)
    await sleep(900)
    await oneCoat('the opened file', '[data-workspace-viewer]', want)
    await oneCoat('its address bar', '.browse-viewer-toolbar', want)
    if (await win.locator('.browse-viewer-places').count()) await oneCoat('its places', '.browse-viewer-places', want)
    await win.screenshot({ path: join(SHOTS, 'see-through-opened.png') })

    // Settings: the rail and the page.
    await settingsPage(win, 'appearance')
    await win.mouse.move(2, 400)
    await sleep(600)
    await oneCoat('the Settings rail', '[data-settings-page] > nav', want)
    // Along its top margin, over the page's own ground: what the cards
    // below hold is content.
    await oneCoat('the Settings page', '[data-settings-page] > .p-scroll', want, 10)
    await win.screenshot({ path: join(SHOTS, 'see-through-settings.png') })
    await win.click('[aria-label="Settings"]')
    await sleep(400)

    // One row: the title bar hidden.
    await setTitleBar(win, 'hidden')
    await win.mouse.move(2, 400)
    await sleep(700)
    await oneCoat('the one-row bar of a hidden title bar', '[data-title-bar="tabs"]', want)
    await win.screenshot({ path: join(SHOTS, 'see-through-one-row.png') })
    await setTitleBar(win, 'shown')
  } finally {
    await kept.restore(win)
    await app.close().catch(() => {})
  }
}

/**
 * THE DIAGNOSTICS LOG (#322; owner, 2026-10-07: "implement some robust logging
 * and debugging into the program especially to catch stalls for example in
 * explorer or in general"). Each problem is made on purpose and then found in
 * <profile>\logs\diag.jsonl, the file the owner's "it stalled just now" is read
 * from: a 2.5 s busy loop in the page (a page-stall naming the script, the
 * crumbs before it, and the stack main took while it spun), a call main
 * answers after 600 ms (`e2e:slow-ipc`, --e2e only), a thrown error and a
 * rejected promise. Then Settings > Diagnostics: Open folder (recorded, never
 * opened, under --e2e), Mark, and Detailed logging kept across a relaunch.
 * The core's own scenario in Prism Terminal, on Prism's wiring.
 *
 * In `e2e:ui`, RUNNER-SAFE: the page, the log and the bridge are the
 * core's, so a core bump that breaks Prism's log is held here. The profile is
 * shared, so the log folder is emptied first and Detailed logging is taken
 * back off after (it lives in <profile>\diag.json, which every later
 * scenario would otherwise start verbose from).
 */
export async function diagLogScenario(fixtures) {
  console.log('diagnostics log')
  rmSync(DIAG_DIR, { recursive: true, force: true })
  rmSync(join(PROFILE, 'diag.json'), { force: true })
  let app
  let win
  try {
    ;({ app, win } = await launch(join(fixtures, 'README.md')))
    const session = await diagHas((l) => l.k === 'session')
    ok(
      !!session && session.src === 'main' && session.e2e === true && session.verbose === false && typeof session.version === 'string' && session.pid > 0,
      `a session line opens the log (${JSON.stringify(session && { version: session.version, electron: session.electron, verbose: session.verbose })})`
    )
    // The Explorer tab in front: a tab-switch, from the page.
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    ok(!!(await diagHas((l) => l.k === 'crumb' && l.a === 'tab-switch' && l.src === 'page')), 'putting the Explorer tab in front is a tab-switch crumb, from the page')

    // THE TRACE BUFFER FILLED, more than once over, so the lag's trace below
    // shows it holds the newest events and not the first ones after launch.
    await win.evaluate(async () => {
      for (let i = 0; i < 20_000; i++) {
        await window.prism.appVersion()
        if (i % 10 === 0) await new Promise((r) => setTimeout(r, 1))
      }
    })

    // A STALL: 2.5 s of the page's thread, started by a named timer.
    await win.evaluate(() => {
      setTimeout(function diagE2eBusy() {
        const end = performance.now() + 2500
        while (performance.now() < end) {
          /* spin */
        }
      }, 0)
    })
    const stall = await diagHas((l) => l.k === 'page-stall' && l.ms >= 2000)
    ok(!!stall && stall.src === 'page', `the busy loop is a page-stall (${stall?.ms} ms)`)
    const scripts = Array.isArray(stall?.scripts) ? stall.scripts : []
    ok(
      scripts.some((x) => x && (x.fn === 'diagE2eBusy' || /setTimeout/i.test(x.invoker ?? ''))),
      `with the script that ran named (${JSON.stringify(scripts)})`
    )
    const crumbs = Array.isArray(stall?.crumbs) ? stall.crumbs : []
    ok(crumbs.some((c) => c && c.a === 'tab-switch'), `and the crumbs said before it (${JSON.stringify(crumbs)})`)
    // The stack main took while the page spun, written because a page-stall
    // overlapping it arrived. It needs the Document-Policy header main adds.
    const stack = await diagHas((l) => l.k === 'page-stack', 6000)
    ok(
      !!stack && /diagE2eBusy/.test(stack.stack ?? '') && stack.ms >= 2000,
      `main took the spinning page's stack (${stack ? `${stack.ms} ms, ${String(stack.stack).split('\n')[1]?.trim()}` : 'none'})`
    )

    // A SLOW CALL: main answers after 600 ms.
    ok((await win.evaluate(() => window.prism.e2eSlowIpc())) === true, 'the slow call answers')
    const slow = await diagHas((l) => l.k === 'ipc-slow' && l.ch === 'e2e:slow-ipc')
    ok(!!slow && slow.ms >= 500 && slow.ok === true, `and is an ipc-slow line naming its channel (${slow?.ms} ms)`)

    // A MAIN LAG CARRIES ITS PROFILE (2026-10-12, lagProfiler.ts): 1.3 s of
    // main's own thread, in a named function, is a main-lag line naming a
    // .cpuprofile in the log folder whose stacks hold that function.
    await app.evaluate(() => {
      setTimeout(function diagE2eMainBusy() {
        const end = performance.now() + 1300
        while (performance.now() < end) {
          /* spin */
        }
      }, 0)
    })
    const lag = await diagHas((l) => l.k === 'main-lag' && l.ms >= 1000)
    if (lag) MADE_LAGS.add(lag.t)
    ok(!!lag && typeof lag.profile === 'string' && /^lag-.*\.cpuprofile$/.test(lag.profile), `the busy main is a main-lag naming its profile (${lag?.ms} ms, ${lag?.profile})`)
    const prof = lag?.profile ? join(DIAG_DIR, lag.profile) : ''
    const landed = await until(() => {
      try {
        return JSON.parse(readFileSync(prof, 'utf8'))
      } catch {
        return null
      }
    }, 10000, 100)
    ok(
      !!landed && Array.isArray(landed.nodes) && landed.nodes.some((n) => n?.callFrame?.functionName === 'diagE2eMainBusy'),
      `and the profile holds the function that spun (${landed ? `${landed.nodes?.length} nodes` : 'not written'})`
    )
    const said = await diagHas((l) => l.k === 'lag-profile' && l.profile === lag?.profile)
    ok(
      !!said && said.jsMs >= 1000 && /diagE2eMainBusy/.test(said.top?.[0] ?? ''),
      `and a lag-profile line says it was JavaScript, in that function (${JSON.stringify(said && { jsMs: said.jsMs, nativeMs: said.nativeMs, top: said.top?.[0] })})`
    )
    // AND A CHROMIUM TRACE (2026-10-27, nativeTrace.ts): the same lag names a
    // .pftrace whose toplevel events hold the 1.3 s task and where it was
    // posted from, the view a freeze outside JavaScript needs.
    ok(typeof lag?.trace === 'string' && /^lag-.*\.pftrace$/.test(lag.trace), `the main-lag names its Chromium trace (${lag?.trace})`)
    // Chromium writes the file from every process, which took more than 15 s
    // on the CI runner: wait for the dump's own `lag-trace` line, then read.
    const dumped = await diagHas((l) => l.k === 'lag-trace' && l.trace === lag?.trace, 90000)
    ok(!!dumped && !dumped.missing, `the trace dump finished (${JSON.stringify(dumped && { dumpMs: dumped.dumpMs, err: dumped.err })})`)
    const traced = (() => {
      try {
        return traceSlices(readFileSync(join(DIAG_DIR, lag.trace)))
      } catch (e) {
        return String(e)
      }
    })()
    // The spin's own length, not merely a long one: a clock read wrong says hours.
    const longTask = Array.isArray(traced) ? traced.find((s) => s.thread === 'CrBrowserMain' && s.cats.includes('toplevel') && s.ms >= 1250 && s.ms < lag.ms + 1000) : null
    ok(!!longTask, `and the trace holds the long task (${Array.isArray(traced) ? `${traced.length} slices, ${longTask ? `${Math.round(longTask.ms)} ms ${longTask.name}` : 'none as long as the lag'}` : traced})`)
    ok(/\(.+\)$/.test(longTask?.from ?? ''), `which says where it was posted from (${longTask?.from})`)

    // ERRORS: thrown in a timer, so it reaches the page's own handler (one
    // thrown inside evaluate is Playwright's), and a rejection nobody holds.
    await win.evaluate(() => {
      setTimeout(() => {
        throw new Error('diag-e2e-thrown')
      }, 0)
      void Promise.reject(new Error('diag-e2e-rejected'))
    })
    const thrown = await diagHas((l) => l.k === 'page-error' && /diag-e2e-thrown/.test(l.msg ?? ''))
    ok(!!thrown && /diag-e2e-thrown/.test(thrown.stack ?? ''), 'a thrown error is a page-error, with its stack')
    ok(!!(await diagHas((l) => l.k === 'page-rejection' && /diag-e2e-rejected/.test(l.msg ?? ''))), 'a rejected promise is a page-rejection')

    // THE PAGE: the folder, Mark, Detailed logging.
    const folderRow = await gotoPref(win, 'diag-folder')
    ok(!!(await diagHas((l) => l.k === 'crumb' && l.a === 'settings-page' && l.page === 'diagnostics')), 'opening the page is a crumb')
    const shownDir = await until(async () => ((await folderRow.textContent()) ?? '').includes(DIAG_DIR), 5000, 100)
    ok(!!shownDir, `Log files shows the folder the log is in (${await folderRow.textContent()})`)
    await folderRow.locator('button').click()
    const opened = await until(
      () => app.evaluate(() => globalThis.__e2eOpenedPaths ?? []).then((x) => x.some((p) => String(p).toLowerCase() === DIAG_DIR.toLowerCase()) || false),
      4000,
      100
    )
    ok(!!opened, 'Open folder opens that folder (recorded under --e2e)')
    const markAt = Date.now()
    await win.locator('[data-diag-mark]').click()
    ok(!!(await until(async () => await win.locator('[data-diag-mark] span').last().isVisible(), 2000, 50)), 'Mark says Marked')
    const mark = await diagHas((l) => l.k === 'mark')
    ok(!!mark && mark.src === 'page' && Math.abs(Date.parse(mark.t) - markAt) < 3000, `and stamps the moment in the log (${mark?.t})`)
    const sw = win.locator('[data-pref="diag-verbose"] [role="switch"]')
    ok((await sw.getAttribute('aria-checked')) === 'false', 'Detailed logging is off by default')
    await sw.click()
    ok(!!(await diagHas((l) => l.k === 'verbose' && l.on === true)), 'switching it on is a line')
    // The log's own diag: channels are never timed, so an app call.
    await win.evaluate(() => window.prism.appVersion())
    ok(!!(await diagHas((l) => l.k === 'ipc' && l.ch && !l.ch.startsWith('diag:'))), 'and every call is logged from then on')
    await quitForLog(app)
    app = null
    ok(readDiag().at(-1)?.k === 'quit', `a quit is the session's last line (${readDiag().at(-1)?.k})`)
    await sleep(900) // let the single-instance lock go

    // KEPT ACROSS A RELAUNCH: main reads it from <userData>\diag.json.
    ;({ app, win } = await launch(join(fixtures, 'README.md')))
    const second = await diagHas((l, i, all) => l.k === 'session' && all.slice(0, i).some((x) => x.k === 'session'))
    ok(!!second && second.verbose === true, `the next session starts detailed (${second?.verbose})`)
    await gotoPref(win, 'diag-verbose')
    ok(
      !!(await until(async () => (await win.locator('[data-pref="diag-verbose"] [role="switch"]').getAttribute('aria-checked')) === 'true', 5000, 100)),
      'and the switch says so'
    )
    // Off again through the switch, the way the owner would.
    await win.locator('[data-pref="diag-verbose"] [role="switch"]').click()
    ok(!!(await diagHas((l) => l.k === 'verbose' && l.on === false)), 'and switching it off is a line too')
    ok(readDiag().every((l) => !l.bad), 'every line in the file is one JSON object')
  } finally {
    await app?.close().catch(() => {})
    await sleep(600)
    // Whatever happened above, the scenarios after this one start quiet.
    rmSync(join(PROFILE, 'diag.json'), { force: true })
  }
}

/**
 * THE EXPLORER ON THE TIMELINE (#322): a folder opened by a double click is an
 * `open-folder` crumb saying where, why (`navigate`), how long and how many
 * rows; a column header pressed is a `sort` crumb naming the column and the
 * direction. These two are what a stall in the Explorer is read against.
 */
export async function explorerDiagScenario(fixtures) {
  console.log('explorer diagnostics')
  const dir = join(fixtures, 'diag-folder')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, 'inner'), { recursive: true })
  for (let i = 0; i < 6; i++) writeFileSync(join(dir, `file-${i}.txt`), 'x'.repeat(i + 1))
  rmSync(DIAG_DIR, { recursive: true, force: true })
  setExtraEnv(NO_INDEX)
  let app
  let win
  let verboseOn = false
  try {
    const started = await launch(join(fixtures, 'README.md'))
    app = started.app
    win = started.win
    setExtraEnv({})
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 10000 })
    const row = win.locator('[data-testid="browse-list"] [data-browse-path$="diag-folder"]')
    await row.waitFor({ timeout: 10000 })
    const target = await row.getAttribute('data-browse-path')
    await row.dblclick()
    ok(
      await until(async () => (await win.locator('[data-testid="browse-list"] [data-browse-path$=".txt"]').count()) === 6, 10000),
      'the folder opens'
    )
    const open = await diagHas((l) => l.k === 'crumb' && l.a === 'open-folder' && String(l.path ?? '').toLowerCase() === String(target).toLowerCase() && l.reason === 'navigate')
    ok(!!open, `opening it is an open-folder crumb, reason navigate (${JSON.stringify(open)})`)
    ok(!!open && typeof open.ms === 'number' && open.ms >= 0, `with how long the read took (${open?.ms} ms)`)
    ok(!!open && open.entries === 7, `and how many rows it has (${open?.entries}, 6 files and a folder)`)
    ok(!!open && typeof open.cached === 'boolean' && !open.unreadable, `and whether a cache painted first (${open?.cached})`)
    // ONE READ, ONE CRUMB (review of #322): the location effect joins the
    // navigation's read and must not say it again. Given time to.
    const key = String(target).toLowerCase()
    const opens = () => readDiag().filter((l) => l.k === 'crumb' && l.a === 'open-folder' && String(l.path ?? '').toLowerCase() === key)
    await sleep(800)
    ok(opens().length === 1, `the navigation is one open-folder crumb, not two (${opens().map((l) => l.reason).join(', ')})`)
    // Detailed logging, so a quick background read is written as well. By
    // the switch: the page keeps its own copy of the setting.
    await (await gotoPref(win, 'diag-verbose')).locator('[role="switch"]').click()
    verboseOn = true
    ok(!!(await diagHas((l) => l.k === 'verbose' && l.on === true)), 'Detailed logging is on')
    await win.click('[aria-label="Settings"]')
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.locator('.folder-browser nav.browse-path .browse-crumb button[aria-current="location"]').waitFor({ timeout: 10000 })
    // The folder already shown, asked for again: no location moves, and the
    // navigation's marker must not swallow the next read's crumb.
    await win.locator('.folder-browser nav.browse-path .browse-crumb button[aria-current="location"]').click()
    ok(!!(await until(() => opens().filter((l) => l.reason === 'navigate').length === 2, 10000, 100)), 'asking for the folder on screen again is a navigate crumb')
    // FOCUS TRUSTS A LIVE WATCH (perf review, 2026-10-28, finding 10): the
    // folder is watched and was read a moment ago, so coming back to the
    // window reads nothing (it used to re-read every time, beside the watch).
    await win.evaluate(() => window.dispatchEvent(new Event('focus')))
    await sleep(1500)
    ok(!opens().some((l) => l.reason === 'focus'), `a focus on a watched, fresh folder reads nothing (${opens().map((l) => l.reason).join(', ')})`)
    const sortedBefore = readDiag().filter((l) => l.k === 'crumb' && l.a === 'sort').length
    await win.locator('.browse-list-area .browse-columns .browse-column-name').click()
    const sort = await diagHas((l, i, all) => l.k === 'crumb' && l.a === 'sort' && all.slice(0, i + 1).filter((x) => x.k === 'crumb' && x.a === 'sort').length > sortedBefore)
    ok(!!sort && sort.key === 'name' && (sort.direction === 'asc' || sort.direction === 'desc'), `pressing the Name header is a sort crumb (${JSON.stringify(sort && { key: sort.key, direction: sort.direction })})`)
  } finally {
    setExtraEnv({})
    // The profile is shared and Detailed logging outlives a relaunch.
    if (verboseOn) await win?.evaluate(() => window.prism.diagSetVerbose(false)).catch(() => {})
    await app?.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}
