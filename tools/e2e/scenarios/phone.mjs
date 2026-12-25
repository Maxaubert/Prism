/** The e2e's scenarios for Prism on the phone. Run through run.mjs, which holds the order. */
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { OTHER_ROOT } from '../fixtures.mjs'
import { clearPng, launch, ok, pairPhone, phoneAuth, PROFILE, SHOTS, sleep } from '../harness.mjs'

/**
 * A second window of the app's own Chromium standing in for the phone
 * (2026-09-06, #104). The harness ships playwright-core and no browser
 * binary, so the phone page is loaded into a plain sandboxed BrowserWindow
 * with no preload, which is what a phone's browser is to the server: a
 * remote page and a fetch. Parked like the main window (opacity 0, off the
 * desktop, no taskbar entry) rather than hidden, for the same reason: a
 * hidden window stops answering clicks. Playwright drives it over CDP.
 */
/**
 * The phone's window, parked like every other. Scenarios that hand the page a
 * token open it on `/pair` (a bare 405, no page) and then go to `/`: opened on
 * the page itself, it boots with the token a PREVIOUS scenario's phone left in
 * this origin's storage and starts browsing that phone's folder, and those
 * requests read the token afresh each time, so the new phone was moved there
 * (2026-10-14).
 */
async function openPhoneWindow(app, url) {
  const appeared = app.waitForEvent('window', { timeout: 15000 })
  await app.evaluate(({ BrowserWindow }, target) => {
    const w = new BrowserWindow({
      width: 390,
      height: 844,
      show: false,
      focusable: false,
      skipTaskbar: true,
      // A page that asks for fullscreen must not take the DISPLAY with it
      // (2026-09-07): the phone scenario presses the player's own fullscreen
      // button, and a parked window granted it moves to 0,0 at the size of
      // the screen - invisible at opacity 0, and still an invisible sheet
      // over whatever the owner is doing, which is the very thing parking
      // exists to prevent. Blink enters fullscreen either way, which is what
      // the assertion is about: `document.fullscreenElement` is the page's
      // own state and the window is Electron's answer to it.
      fullscreenable: false,
      webPreferences: { sandbox: true }
    })
    w.setOpacity(0)
    w.setPosition(-4000, -4000)
    w.showInactive()
    void w.loadURL(target)
  }, url)
  const page = await appeared
  await page.waitForLoadState('domcontentloaded')
  return page
}

/** Hand a phone window the cookie a paired phone would hold. Open on `/pair`
 *  first: the cookie is for that origin. */
async function givePhoneCookie(page, token) {
  // Through the browser, not document.cookie: an HttpOnly prism_phone left by
  // an earlier scenario on 127.0.0.1 (cookies ignore the port) cannot be
  // overwritten from a script, and the page would sit on the pairing screen.
  const url = new URL(page.url()).origin
  try {
    await page.context().addCookies([{ name: 'prism_phone', value: token, url, httpOnly: true, sameSite: 'Strict' }])
  } catch {
    await page.evaluate((t) => {
      document.cookie = `prism_phone=${t}; path=/`
    }, token)
  }
}

/**
 * Prism on your phone (2026-09-06, #104): the server comes up on the switch,
 * a phone pairs with the tab's code, browses the folder and plays a picture
 * and a film over the LAN routes, and a phone the PC forgets is back on the
 * pairing screen. Under --e2e the server binds loopback only, so the
 * "phone" is a second window of the app's own Chromium on 127.0.0.1.
 *
 * The film's FULLSCREEN is proved here too (2026-09-07): the control is on
 * the player, and the standard route still puts the PAGE fullscreen, header
 * and all. Only that one route, on purpose - this host has the standard API,
 * so the prefixed and the iOS branch belong to `fullscreen.test.ts`, which
 * asks hosts written to have nothing else.
 */
export async function phoneScenario(fixtures) {
  console.log('phone: pair, browse, play over the LAN server')
  const { app, win } = await launch(join(fixtures, 'one.png'))
  let page = null
  try {
    const { base, token, root, state, status } = await pairPhone(win)
    ok(state.on === true, 'the server reports on')
    ok(typeof state.port === 'number', 'the server has a port')
    ok(state.addresses[0] === '127.0.0.1', 'under --e2e it binds loopback only')
    ok(
      !!state.code && /^[A-Z2-9]{6}$/.test(state.code.code),
      'a six-character code is issued for the tab'
    )
    // A CODE DIES WITH THE DIALOG (2026-10-15): closing it drops every code
    // it showed, so a code read off the screen cannot pair a phone later.
    {
      const shown = await win.evaluate(() => window.prism.phoneGet(null))
      await win.evaluate(() => window.prism.phoneCodeDrop())
      await sleep(200)
      const late = await fetch(`${base}/pair`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: shown.code?.code ?? '', name: 'too late' })
      })
      ok(!!shown.code && late.status !== 200, `a code is refused once the dialog closed (${late.status})`)
    }
    ok(!!state.code && state.code.svg.startsWith('<svg'), 'the QR renders as SVG')
    ok(status === 200, 'pairing succeeds')
    ok(root.toLowerCase() === fixtures.toLowerCase(), 'the phone starts in the folder the PC is showing')
    ok((await fetch(`${base}/api/me`)).status === 401, 'no token, no answer')
    const auth = phoneAuth(token)
    const dir = await (
      await fetch(`${base}/api/dir?path=${encodeURIComponent(fixtures)}`, { headers: auth })
    ).json()
    ok(dir.files.some((f) => f.name === 'one.png'), 'the listing carries the fixture')
    // THE WALL IS THE EXPLORER'S (2026-10-14): a file in a folder this phone
    // never listed is refused, and a share is never listed.
    const unlisted = await fetch(`${base}/m/${encodeURIComponent('C:\\Windows\\win.ini')}`, { headers: auth })
    ok(unlisted.status === 403, 'a file in a folder the phone never listed is refused')
    const share = await fetch(`${base}/api/dir?path=${encodeURIComponent('\\\\localhost\\c$')}`, { headers: auth })
    ok(share.status === 403, 'a network share is refused')
    const ranged = await fetch(
      `${base}/m/${encodeURIComponent(join(fixtures, 'ep1.mp4'))}`,
      { headers: { ...auth, range: 'bytes=0-99' } }
    )
    ok(
      ranged.status === 206 && (ranged.headers.get('content-range') ?? '').startsWith('bytes 0-99/'),
      'media answers a Range with 206'
    )
    await ranged.arrayBuffer()

    // The dialog on the PC lists the phone.
    await win.click('[aria-label="More"]')
    await win.click('[role="menuitem"]:has-text("Phone")')
    await win.waitForSelector('[data-phone-dialog]', { timeout: 5000 })
    await win.waitForSelector('[data-phone-row]', { timeout: 5000 }).catch(() => {})
    ok((await win.locator('[data-phone-row]').count()) === 1, 'the dialog lists the paired phone')
    ok(
      (await win.locator('[data-phone-dialog] [data-phone-trust]').textContent()) === 'Pair only on a network you trust.',
      'the dialog says to pair on a network you trust'
    )
    await win.screenshot({ path: join(SHOTS, 'phone-dialog.png') })
    await win.keyboard.press('Escape')

    // The phone page itself. A spent code lands on the pairing screen.
    page = await openPhoneWindow(app, `${base}/?code=${state.code.code}`)
    // A FINGER rather than a pointer (2026-09-08, #107): Chromium's touch
    // emulation is what flips `(pointer: coarse)` and what makes a dispatched
    // touch arrive as a touch pointer, which is the whole difference between
    // this page and the app window. Set before the page is loaded again, so
    // everything below is laid out and pressed the way a phone lays it out
    // and presses it.
    const cdp = await app.context().newCDPSession(page)
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 })
    await page.waitForSelector('[data-phone-pairing]', { timeout: 10000 })
    ok(true, 'a spent code lands on the pairing screen')
    ok(
      (await page.locator('[data-phone-pairing] [data-phone-trust]').textContent()) === 'Pair only on a network you trust.',
      'and the pairing screen says to pair on a network you trust'
    )
    // A second code for the same tab: the first was spent above.
    const again = await win.evaluate(() =>
      window.prism.phoneCode(
        ((t) => t?.getAttribute('title') ?? t?.dataset.tipTitle)(document.querySelector('[data-tab-role]:not([data-pinned]) [role="tab"][aria-selected="true"]')) ?? ''
      )
    )
    ok(!!again.code && again.code.code !== state.code.code, 'a fresh code replaces the spent one')
    await page.goto(`${base}/?code=${again.code.code}`)
    await page.waitForSelector('[data-phone-file]', { timeout: 10000 })
    ok(
      (await page.locator('[data-phone-file][data-kind="image"]').count()) >= 1,
      'the phone lists pictures'
    )

    // SIZED FOR A THUMB (2026-09-08, owner, after an iPad: the rows in the
    // file explorer are too small). 44px is the platform floor rather than a
    // taste - Apple asks for 44pt, Google for 48dp - and the ROW is deliberately
    // taller again, because a list is scrolled past as well as tapped. Measured
    // rather than read off the stylesheet: the row's height is a Tailwind class
    // reading a token in another file, and a measurement is the only thing that
    // proves the two still meet.
    ok(
      await page.evaluate(() => matchMedia('(pointer: coarse)').matches),
      'the emulated phone reports a coarse pointer'
    )
    const rowH = await page
      .locator('[data-phone-file]')
      .first()
      .evaluate((el) => el.getBoundingClientRect().height)
    ok(rowH >= 44, `an explorer row is at least a finger tall (${rowH}px)`)

    // LIST OR GRID (#135): the header's pair switches the folder to tiles,
    // a picture tile's thumbnail arrives from the PC over /api/thumb, and
    // the choice survives a reload.
    ok((await page.locator('[data-phone-view="list"][aria-pressed="true"]').count()) === 1, 'the list is the view to begin with')
    await page.click('[data-phone-view="grid"]')
    await page.waitForSelector('[data-phone-grid]', { timeout: 5000 })
    ok((await page.locator('[data-phone-grid] [data-phone-file]').count()) >= 1, 'the grid shows the files as tiles')
    // THE NAME IS A CAPTION UNDER THE TILE, CENTRED (#143): its box starts
    // below the square's bottom edge, and its text is centred on the square.
    const tileName = await page.evaluate(() => {
      const tile = document.querySelector('[data-phone-grid] [data-phone-file]')
      const box = tile?.querySelector('span')?.getBoundingClientRect()
      const nameEl = tile?.querySelector('[data-phone-tile-name]')
      const name = nameEl?.getBoundingClientRect()
      if (!box || !name) return null
      return {
        below: name.top >= box.bottom - 1,
        centred: Math.abs(name.left + name.width / 2 - (box.left + box.width / 2)) < 2,
        align: getComputedStyle(nameEl).textAlign
      }
    })
    ok(tileName?.below === true, "a tile's name sits under its box")
    ok(tileName?.centred === true && tileName?.align === 'center', 'and is centred on it')
    // AND THE LIST/GRID PAIR IS A TOGGLE (#143): one pill, the active half
    // filled, the other not.
    const toggle = await page.evaluate(() => {
      const on = document.querySelector('[data-phone-view][aria-pressed="true"]')
      const off = document.querySelector('[data-phone-view][aria-pressed="false"]')
      const pill = document.querySelector('[data-phone-view-toggle]')
      if (!on || !off || !pill) return null
      const bg = (el) => getComputedStyle(el).backgroundColor
      return { onBg: bg(on), offBg: bg(off), samePill: on.parentElement === pill && off.parentElement === pill }
    })
    ok(toggle?.samePill === true, 'list and grid share one pill')
    ok(!!toggle && toggle.onBg !== toggle.offBg && toggle.onBg !== 'rgba(0, 0, 0, 0)', `the active half is filled (${toggle?.onBg} against ${toggle?.offBg})`)
    await page.screenshot({ path: join(SHOTS, 'phone-grid.png') })
    await page
      .waitForFunction(() => [...document.querySelectorAll('[data-phone-thumb]')].some((i) => i.naturalWidth > 0), null, { timeout: 15000 })
      .catch(() => {})
    const thumbW = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll('[data-phone-thumb]')].map((i) => i.naturalWidth)))
    ok(thumbW > 0 && thumbW <= 320, `a picture tile's thumbnail arrives from the PC (${thumbW}px wide)`)
    // A CLEAR PNG'S TILE IS THE CHECKER, NOT BLACK (#477, owner 2026-11-01:
    // "a checkerboard"). The PNG stores black under its clear corners, as
    // most do; the reload below lists it.
    writeFileSync(join(fixtures, 'zz-clear.png'), clearPng())
    await page.reload()
    await page.waitForSelector('[data-phone-grid]', { timeout: 10000 })
    ok((await page.locator('[data-phone-view="grid"][aria-pressed="true"]').count()) === 1, 'and the grid is still the view after a reload')
    {
      const clearTile = page.locator('[data-phone-grid] [data-phone-file]:has-text("zz-clear.png") [data-phone-thumb]')
      await clearTile.scrollIntoViewIfNeeded().catch(() => {})
      await page
        .waitForFunction(
          () => {
            const i = [...document.querySelectorAll('[data-phone-grid] [data-phone-file]')]
              .find((t) => t.textContent?.includes('zz-clear.png'))
              ?.querySelector('[data-phone-thumb]')
            return !!i && i.naturalWidth > 0 && i.classList.contains('p-checker')
          },
          null,
          { timeout: 15000 }
        )
        .catch(() => {})
      // The thumbnail itself kept its alpha: its corner is clear, not black.
      const thumbCorner = await clearTile.evaluate(async (img) => {
        const c = document.createElement('canvas')
        c.width = img.naturalWidth
        c.height = img.naturalHeight
        const g = c.getContext('2d')
        g.drawImage(img, 0, 0)
        return [...g.getImageData(1, 1, 1, 1).data]
      }).catch(() => null)
      ok(thumbCorner?.[3] === 0, `the clear PNG's thumbnail keeps its alpha (corner ${JSON.stringify(thumbCorner)})`)
      // And what the tile SHOWS there is the viewer's checker: the pixels on
      // screen, read back from a screenshot of the tile.
      const sampleTile = async () => {
        const shot = await clearTile.screenshot().catch(() => null)
        return shot
          ? await page.evaluate(async (b64) => {
              const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0))
              const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
              const c = document.createElement('canvas')
              c.width = bmp.width
              c.height = bmp.height
              const g = c.getContext('2d')
              g.drawImage(bmp, 0, 0)
              const img = [...document.querySelectorAll('[data-phone-thumb].p-checker')][0]
              const css = img ? getComputedStyle(img) : null
              const rgb = (hex) => {
                // The build's CSS minifier shortens #ffffff to #fff.
                const s = hex.trim().replace('#', '')
                const h = s.length === 3 ? [...s].map((ch) => ch + ch).join('') : s
                return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16))
              }
              const root = getComputedStyle(document.documentElement)
              return {
                // Inside the clear band, past the tile's rounded corner (which
                // shows the page behind it at the very edge).
                px: [...g.getImageData(Math.round(bmp.width * 0.12), Math.round(bmp.height * 0.12), 1, 1).data].slice(0, 3),
                a: rgb(root.getPropertyValue('--p-checker-a')),
                b: rgb(root.getPropertyValue('--p-checker-b')),
                bg: css?.backgroundImage ?? ''
              }
            }, shot.toString('base64'))
          : null
      }
      const near = (p, q) => !!p && !!q && p.every((v, i) => Math.abs(v - q[i]) <= 6)
      const seen = await sampleTile()
      ok(
        !!seen && (near(seen.px, seen.a) || near(seen.px, seen.b)),
        `the clear tile's corner is the checker, not black (${JSON.stringify(seen?.px)} against ${JSON.stringify(seen?.a)} / ${JSON.stringify(seen?.b)})`
      )
      ok(!!seen && seen.bg.includes('linear-gradient'), 'the tile draws the checker pattern behind the picture')
      await page.screenshot({ path: join(SHOTS, 'phone-grid-clear.png') })
      // And in light mode, the theme's PALE pair (index.css `[data-mode='light']`):
      // the checker follows the theme, and a pale corner here is the checker's,
      // since the dark-mode sample above already ruled out a baked-in colour.
      const mode = await page.evaluate(() => {
        const was = document.documentElement.dataset.mode ?? null
        document.documentElement.dataset.mode = 'light'
        return was
      })
      const light = await sampleTile()
      ok(
        !!light && near(light.a, [255, 255, 255]) && near(light.b, [230, 232, 238]) && (near(light.px, light.a) || near(light.px, light.b)),
        `in light mode the clear tile's corner is the pale checker (${JSON.stringify(light?.px)} against ${JSON.stringify(light?.a)} / ${JSON.stringify(light?.b)})`
      )
      await page.screenshot({ path: join(SHOTS, 'phone-grid-clear-light.png') })
      await page.evaluate((was) => {
        if (was === null) delete document.documentElement.dataset.mode
        else document.documentElement.dataset.mode = was
      }, mode)
      // The photo tile next to it stays a plain JPEG over no checker.
      const photoChecker = await page.evaluate(() =>
        [...document.querySelectorAll('[data-phone-grid] [data-phone-file]')]
          .filter((t) => !/\.(png|gif|webp)\b/i.test(t.textContent ?? ''))
          .some((t) => t.querySelector('[data-phone-thumb]')?.classList.contains('p-checker'))
      )
      ok(!photoChecker, 'no other kind of tile gets the checker')
    }
    await page.click('[data-phone-view="list"]')
    await page.waitForSelector('[data-phone-file]:not([data-phone-grid] *)', { timeout: 5000 })
    await page.click('[data-phone-file]:has-text("one.png")')
    await page.waitForSelector('[data-phone-viewer][data-kind="image"] img', { timeout: 10000 })
    await page
      .waitForFunction(
        () => (document.querySelector('[data-phone-viewer] img')?.naturalWidth ?? 0) > 0,
        null,
        { timeout: 10000 }
      )
      .catch(() => {})
    const natural = await page
      .locator('[data-phone-viewer] img')
      .first()
      .evaluate((el) => el.naturalWidth)
    ok(natural > 0, 'the picture loads over the LAN route')
    await page.screenshot({ path: join(SHOTS, 'phone-image.png') })
    await page.click('[aria-label="Back to the folder"]')
    await page.click('[data-phone-file]:has-text("ep1.mp4")')
    await page.waitForSelector('[data-phone-viewer][data-kind="video"] video', { timeout: 10000 })
    let ready = true
    await page
      .waitForFunction(() => (document.querySelector('video')?.readyState ?? 0) >= 1, null, {
        timeout: 15000
      })
      .catch(() => {
        ready = false
      })
    ok(ready, 'the video has metadata over the LAN route')
    // A TAPPED FILM PLAYS (2026-09-14, #139): the tap on the row above is the
    // pick, and nothing here has pressed play.
    let tapped = true
    await page
      .waitForFunction(() => document.querySelector('video')?.paused === false, null, { timeout: 5000 })
      .catch(() => {
        tapped = false
      })
    ok(tapped, 'a film the phone was tapped onto is playing, with no play pressed')
    await page.screenshot({ path: join(SHOTS, 'phone-video.png') })

    /*
     * A TAP ASKS FOR THE CONTROLS, AND THE NEXT ONE PAUSES (2026-09-08,
     * owner, after an iPad). A mouse has a pointer on screen, so a click on a
     * bare picture pausing is what the desktop has always done and still
     * does; a finger has none, so the first tap after the chrome hid was a
     * pause nobody asked for. Three things are asserted, and the middle one
     * is the whole point: the film is STILL PLAYING after the tap that
     * brought the controls back.
     *
     * The taps are dispatched as touches rather than clicked, because the
     * rule is the POINTER TYPE (`lib/tapChrome`): a click here would be a
     * mouse and would prove the desktop's behaviour instead.
     */
    const tapAt = async (x, y) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    }
    // Out of the transport's way first: hiding is decided from what is TRUE
    // when the clock fires, the bar's own `:hover` included, and the pointer
    // was last left on the row that opened the file.
    await page.mouse.move(5, 5)
    await page.evaluate(() => {
      const v = document.querySelector('video')
      v.muted = true
      // LOOPED, because the fixture film is 1.5 seconds and the chrome hides
      // after 2.6: a film that ends is a film that is paused, and the clock
      // never hides the controls over a paused picture. Measured the hard way
      // - the first run of this asserted a hide that could not happen.
      v.loop = true
      void v.play().catch(() => {})
    })
    await page.waitForSelector('[data-transport-row] button', { timeout: 10000 })
    const btnH = await page
      .locator('[data-transport-row] button')
      .first()
      .evaluate((el) => el.getBoundingClientRect().height)
    ok(btnH >= 44, `a transport button is at least a finger tall (${btnH}px)`)
    // The transport MOUNTS and UNMOUNTS rather than fading, so its absence is
    // the chrome being down. It only hides while the film is PLAYING.
    const hid = await page
      .waitForSelector('[data-transport-row]', { state: 'detached', timeout: 10000 })
      .then(
        () => true,
        () => false
      )
    ok(hid, 'the chrome hides itself while the film plays')
    const stage = await page.locator('[data-phone-stage]').boundingBox()
    await tapAt(stage.x + stage.width / 2, stage.y + stage.height / 2)
    const backUp = await page
      .waitForSelector('[data-transport-row]', { timeout: 5000 })
      .then(
        () => true,
        () => false
      )
    ok(backUp, 'a tap with the chrome hidden brings the controls back')
    ok(
      await page.evaluate(() => document.querySelector('video')?.paused === false),
      'and the film is still playing, which is what a phone means by that tap'
    )
    // Clear of the double-tap window (which goes fullscreen) and well inside
    // the chrome's own 2.6s clock, so the second tap is one with the controls
    // showing rather than a second reveal.
    await sleep(700)
    await tapAt(stage.x + stage.width / 2 + 40, stage.y + stage.height / 2)
    const paused = await page
      .waitForFunction(() => document.querySelector('video')?.paused === true, null, {
        timeout: 5000
      })
      .then(
        () => true,
        () => false
      )
    ok(paused, 'and a second tap, with them showing, pauses')

    // Fullscreen, on the player that could not (2026-09-07, owner: "i cant go
    // fullscreen in the player on mobile"). Two things only are asserted here,
    // and the second one is why: the control IS on a film, and the STANDARD
    // route still enters fullscreen and takes the phone's header with it, so
    // the host that every desktop and Android has behaves exactly as it did.
    // The other two routes cannot be reached from here at all - the app's own
    // Chromium standing in for the phone HAS `requestFullscreen`, and a route
    // is picked by what the host has - so the prefixed and the iOS branch are
    // `fullscreen.test.ts`'s, against hosts written to have only those. A
    // browser that has the standard API can prove nothing about an iPhone.
    const fsButton = page.locator('[data-phone-viewer] button[title="Fullscreen (F)"]')
    // The transport MOUNTS and UNMOUNTS rather than fading, so the button
    // exists only while the chrome is awake; a move wakes it either way.
    await page.mouse.move(195, 700)
    await fsButton.first().waitFor({ timeout: 10000 })
    ok(true, 'a film on the phone carries the fullscreen control')
    await fsButton.first().click()
    const wentFull = await page
      .waitForFunction(() => document.fullscreenElement === document.documentElement, null, {
        timeout: 5000
      })
      .then(
        () => true,
        () => false
      )
    ok(wentFull, 'the standard route puts the page itself fullscreen')
    // WAITED FOR, not counted: `fullscreenElement` is set the moment the host
    // says yes and the header goes one render later, so a count taken on the
    // same tick is a coin toss rather than a check.
    const headerGone = await page
      .waitForSelector('[data-phone-title]', { state: 'detached', timeout: 5000 })
      .then(
        () => true,
        () => false
      )
    ok(headerGone, 'and the header goes with it, which is what the page-first order buys')
    // Left through the DOCUMENT, which is the API's one asymmetry, and the
    // way back must come from the host rather than from the tap: a header
    // that stayed hidden is a page with no way back to the folder.
    await page.evaluate(() => document.exitFullscreen?.())
    await page.waitForSelector('[data-phone-title]', { timeout: 5000 })
    ok(true, 'leaving it again brings the header back, heard from the host')

    // The page paired with nothing in its storage, so it is a SECOND phone
    // with a token of its own beside the one Node paired above.
    // The page's token is an HttpOnly cookie it cannot read, and the old
    // storage key stays empty (2026-11-20).
    ok((await page.evaluate(() => localStorage.getItem('prism.phone.token'))) === null, 'the page keeps no token in storage')
    ok(!(await page.evaluate(() => document.cookie)).includes('prism_phone'), 'its script cannot read the cookie')
    const both = await win.evaluate(() => window.prism.phoneGet(null))
    ok(both.phones.length === 2 && both.phones.every((p) => !('token' in p)), 'the page paired as its own phone, and the dialog is given no token')

    // Forget both from the PC: the phone's next request is a 401 and it re-pairs.
    const after = await win.evaluate(async (ids) => {
      for (const i of ids) await window.prism.phoneForget(i, null)
      return window.prism.phoneGet(null)
    }, both.phones.map((p) => p.id))
    ok(after.phones.length === 0, 'the dialog lists nobody once both are forgotten')
    await page.click('[aria-label="Back to the folder"]')
    await page.reload()
    await page.waitForSelector('[data-phone-pairing]', { timeout: 10000 })
    ok(true, 'a forgotten phone lands on the pairing screen')
    ok(
      (await fetch(`${base}/api/me`, { headers: auth })).status === 401,
      'the forgotten token is refused'
    )
  } finally {
    rmSync(join(fixtures, 'zz-clear.png'), { force: true })
    await page?.close().catch(() => {})
    // Off again, or the profile's phone.json carries the switch into every
    // scenario after this one.
    await win.evaluate(() => window.prism.phoneSetOn(false, null)).catch(() => {})
    await app.close()
  }
}

/**
 * The phone's transcode (2026-09-06, #105). The route first, from Node, with
 * a `can` list a phone without Dolby or MKV would send: the answer, the
 * playlist Prism writes up front, the first segment timed, init.mp4, the
 * last segment, and a picture that has to be re-encoded (Xvid). Then the
 * stream is PLAYED, in the app's own Chromium standing in for an Android:
 * it has no native HLS, so hls.js feeds the element through MSE, and a seek
 * has to land where the playlist says, which is what `-copyts` is for.
 */
export async function phoneHlsScenario(fixtures) {
  console.log('phone: an mkv with Dolby audio plays over HLS, and seeks')
  const dolby = join(fixtures, 'av', 'dolby.mkv')
  const { app, win } = await launch(dolby)
  let page = null
  try {
    const { base, token, status } = await pairPhone(win)
    ok(status === 200, 'the phone pairs')
    const auth = phoneAuth(token)
    const can = 'h264,aac,mp4,mse'
    const play = await (
      await fetch(`${base}/api/play?path=${encodeURIComponent(dolby)}&can=${can}`, { headers: auth })
    ).json()
    ok(play.mode === 'hls' && play.copyVideo === true, 'an h264 mkv with ac3 is HLS with the picture copied')
    // A file's tracks ride on the answer (#120), and a pick is its own job.
    // tracks.mkv, not dolby.mkv: the Dolby fixture's whole point is a track
    // the element cannot play, and a second, playable one would make it hear.
    const tracksFile = join(fixtures, 'av', 'tracks.mkv')
    const two = await (
      await fetch(`${base}/api/play?path=${encodeURIComponent(tracksFile)}&can=${can}`, { headers: auth })
    ).json()
    ok(Array.isArray(two.tracks) && two.tracks.length === 2 && two.tracks[1].title === 'Commentary', `the answer lists both audio tracks (${JSON.stringify(two.tracks)})`)
    const commentary = two.tracks?.[1]?.index
    const picked = await (
      await fetch(`${base}/api/play?path=${encodeURIComponent(tracksFile)}&can=${can}&audio=${commentary}`, { headers: auth })
    ).json()
    ok(picked.mode === 'hls' && picked.audio === commentary && picked.url !== two.url, 'a picked track is a different stream')
    ok(Math.abs(play.duration - 6) < 1, `the answer carries the duration (${play.duration}s)`)
    ok(/^\/hls\/[0-9a-f]{16}\/index\.m3u8$/.test(play.url ?? ''), 'the stream url names a job and carries no token')
    const at = (name) => `${base}${play.url.replace('index.m3u8', name)}`
    const pl = await (await fetch(at('index.m3u8'), { headers: auth })).text()
    ok(!pl.includes(token) && !pl.includes('?t='), 'the playlist names no token')
    ok(
      pl.includes('#EXT-X-PLAYLIST-TYPE:VOD') && pl.includes('1.m4s') && pl.trim().endsWith('#EXT-X-ENDLIST'),
      'the playlist lists every segment up front, and ends'
    )
    const t0 = Date.now()
    const seg0 = await fetch(at('0.m4s'), { headers: auth })
    const seg0Bytes = seg0.status === 200 ? (await seg0.arrayBuffer()).byteLength : 0
    ok(seg0.status === 200 && seg0Bytes > 1000, `segment 0 arrives (${Date.now() - t0}ms, ${seg0Bytes} bytes)`)
    const init = await fetch(at('init.mp4'), { headers: auth })
    ok(init.status === 200 && (await init.arrayBuffer()).byteLength > 0, 'init.mp4 arrives')
    const seg1 = await fetch(at('1.m4s'), { headers: auth })
    ok(seg1.status === 200 && (await seg1.arrayBuffer()).byteLength > 0, 'the last segment arrives')
    ok((await fetch(at('9.m4s'), { headers: auth })).status === 404, 'a segment past the film is refused')
    // A second phone, paired on a fresh code for the same tab: the job is
    // the first phone's, and the answer is 404 rather than 403, which would
    // confirm that a stream exists.
    const again = await win.evaluate(() =>
      window.prism.phoneCode(
        ((t) => t?.getAttribute('title') ?? t?.dataset.tipTitle)(document.querySelector('[data-tab-role]:not([data-pinned]) [role="tab"][aria-selected="true"]')) ?? ''
      )
    )
    const other = await fetch(`${base}/pair`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: again.code?.code ?? '', name: 'e2e phone two' })
    })
    const otherToken = /^prism_phone=([0-9a-f]+);/.exec(other.headers.get('set-cookie') ?? '')?.[1] ?? ''
    ok(
      !!otherToken && (await fetch(`${base}${play.url}`, { headers: phoneAuth(otherToken) })).status === 404,
      'another phone gets no stream'
    )

    const xvidFile = join(fixtures, 'av', 'xvid.avi')
    const xvid = await (
      await fetch(`${base}/api/play?path=${encodeURIComponent(xvidFile)}&can=${can}`, { headers: auth })
    ).json()
    ok(xvid.mode === 'hls' && xvid.copyVideo === false, 'xvid is re-encoded')
    const tx = Date.now()
    const xseg = await fetch(`${base}${xvid.url.replace('index.m3u8', '0.m4s')}`, { headers: auth })
    const xBytes = xseg.status === 200 ? (await xseg.arrayBuffer()).byteLength : 0
    ok(
      xseg.status === 200 && xBytes > 1000,
      `a re-encoded segment arrives (${Date.now() - tx}ms, nvenc or openh264 if the GPU refused)`
    )

    // Playback through hls.js in the app's Chromium, which has no native
    // HLS. The page is handed Node's token, so it is the same phone and the
    // same job as above.
    page = await openPhoneWindow(app, `${base}/pair`)
    await givePhoneCookie(page, token)
    await page.goto(`${base}/`)
    // The tab is rooted at the film's own folder, so the file is on the
    // first screen.
    await page.waitForSelector('[data-phone-file]', { timeout: 10000 })
    await page.click('[data-phone-file]:has-text("dolby.mkv")')
    await page.waitForSelector('[data-phone-viewer][data-kind="video"] video', { timeout: 10000 })
    // hls.js owns the element in two states, both of them right: no src at
    // all while the dynamic import is still in flight, and a blob: object
    // URL once attachMedia has run (a warm chunk cache attaches before this
    // evaluate does). Only a real url (http, fsmedia) would mean the page
    // handed the playlist to the element itself.
    const src = await page.evaluate(() => document.querySelector('video')?.getAttribute('src'))
    ok(src === null || src.startsWith('blob:'), `hls.js owns the element: src is ${src ?? 'none'}`)
    // play() is fired and NOT awaited: its promise settles only when playback
    // starts or the element itself errors, and with hls.js owning the source
    // a fatal hls.js error does neither, so an evaluate that returned the
    // promise parked the whole suite (measured: half an hour, on a run whose
    // job the 30s reaper had long since removed). The wait below is the
    // assertion, and it has a timeout, so a stream that never plays is a
    // recorded failure naming this step rather than a hang.
    await page.evaluate(() => {
      const v = document.querySelector('video')
      v.muted = true
      void v.play().catch(() => {})
    })
    let played = true
    await page
      .waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > 0.5, null, {
        timeout: 20000
      })
      .catch(() => {
        played = false
      })
    ok(played, 'hls.js plays the stream')
    await page.screenshot({ path: join(SHOTS, 'phone-hls.png') })
    await page.evaluate(() => {
      document.querySelector('video').currentTime = 4.2
    })
    let landed = true
    await page
      .waitForFunction(
        () => {
          const v = document.querySelector('video')
          return !!v && v.currentTime > 4.3 && v.currentTime < 6 && !v.paused
        },
        null,
        { timeout: 20000 }
      )
      .catch(() => {
        landed = false
      })
    ok(landed, 'a seek into the second segment lands where the playlist says (copyts)')
    ok(
      await page.evaluate(() => (document.querySelector('video')?.webkitDecodedFrameCount ?? 1) > 0),
      'frames decode'
    )
    // THE COG CARRIES THE TRACKS (#120): on the phone there is no right-click
    // menu, so the audio pick lives in the settings cog, and a pick is a new
    // stream from the PC that resumes where the old one was. The two-track
    // file, opened by its place in the URL (a reload lands where it says).
    await page.goto(`${base}/?open=${encodeURIComponent(tracksFile)}`)
    await page.waitForSelector('[data-phone-viewer][data-kind="video"] video', { timeout: 15000 })
    await page.evaluate(() => {
      const v = document.querySelector('video')
      v.muted = true
      void v.play().catch(() => {})
    })
    await page.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > 1.5, null, { timeout: 20000 })
    await page.mouse.move(120, 200) // wake the chrome: the transport unmounts on its idle clock
    await page.click('[aria-label="Player settings"]')
    await page.waitForSelector('[data-menu-row="audio"]', { timeout: 5000 })
    // A BOTTOM SHEET, SIZED FOR A THUMB (#145): the menu spans the stage
    // rather than hanging off the cog, its rows are at the floor, and it
    // sits above the transport rather than over it.
    const sheet = await page.evaluate(() => {
      const menu = document.querySelector('[data-player-menu]')
      const bar = document.querySelector('[data-transport-row]')
      if (!menu || !bar) return null
      const m = menu.getBoundingClientRect()
      const rows = [...menu.querySelectorAll('[role="menuitem"]')].map((r) => r.getBoundingClientRect().height)
      return { w: m.width, vw: window.innerWidth, bottom: m.bottom, barTop: bar.getBoundingClientRect().top, minRow: Math.min(...rows), font: getComputedStyle(menu.querySelector('[role="menuitem"]')).fontSize }
    })
    ok(!!sheet && sheet.w >= sheet.vw * 0.9, `the cog's menu is a sheet across the stage (${sheet?.w} of ${sheet?.vw}px)`)
    ok(!!sheet && sheet.minRow >= 44, `its rows are at the floor (${sheet?.minRow}px)`)
    ok(!!sheet && sheet.bottom <= sheet.barTop + 1, 'and it sits above the transport')
    ok(sheet?.font === '16px', `read at the phone's size (${sheet?.font})`)
    await page.screenshot({ path: join(SHOTS, 'phone-cog.png') })
    await page.click('[data-menu-row="picture"]')
    ok((await page.locator('[data-menu-section="picture"] [role="menuitemradio"]').count()) === 5, 'the cog offers the five aspect ratios')
    await page.click('[data-menu-back]')
    await page.click('[data-menu-row="subtitles"]')
    ok((await page.locator('[data-menu-section="subtitles"] [role="menuitemradio"]').count()) === 1, 'and Subtitles with Off alone, nothing found and no Add on the phone')
    await page.click('[data-menu-back]')
    await page.click('[data-menu-row="audio"]')
    await page.waitForSelector('[data-menu-section="audio"]', { timeout: 5000 })
    // Unmuted from here (#137): a pick must not silence the element, since
    // on the phone the pick IS the element's stream. The scenario muted it
    // for autoplay's sake; the film is playing now, so it may sound again.
    const before = await page.evaluate(() => {
      const v = document.querySelector('video')
      v.muted = false
      return { t: v.currentTime, src: v.getAttribute('src') }
    })
    await page.click('[data-menu-section="audio"] button:has-text("Commentary")')
    let switched = true
    await page
      .waitForFunction(
        (was) => {
          const v = document.querySelector('video')
          return !!v && v.getAttribute('src') !== was && v.currentTime > 0.5 && !v.paused
        },
        before.src,
        { timeout: 20000 }
      )
      .catch(() => {
        switched = false
      })
    const after = await page.evaluate(() => document.querySelector('video')?.currentTime ?? -1)
    ok(switched, `the pick swaps the stream and it plays (src changed, t=${after.toFixed(2)})`)
    ok(after >= before.t - 0.5, `and it resumes where the old stream was (was ${before.t.toFixed(2)}, now ${after.toFixed(2)})`)
    await sleep(400)
    ok(await page.evaluate(() => document.querySelector('video')?.muted === false), 'and the picked track is heard: the element is not muted (#137)')
    await page.keyboard.press('Escape')
    // REMEMBERED (#124): a reload of the film asks for the picked track from
    // the start, and the cog's row says so.
    await sleep(600)
    await page.goto(`${base}/?open=${encodeURIComponent(tracksFile)}`)
    await page.waitForSelector('[data-phone-viewer][data-kind="video"] video', { timeout: 15000 })
    await page.waitForFunction(() => !!document.querySelector('video')?.getAttribute('src'), null, { timeout: 20000 })
    await page.mouse.move(120, 200)
    await page.click('[aria-label="Player settings"]')
    await page.waitForSelector('[data-menu-row="audio"]', { timeout: 5000 })
    ok(((await page.locator('[data-menu-value="audio"]').textContent()) ?? '').includes('Commentary'), 'reopened on the phone, the film comes back on the picked track')
    await page.keyboard.press('Escape')
    // The phone log (2026-09-12, #116): one timeline, the server's asks and
    // the page's own player events, in userData/phone/phone.log. The page
    // posts in five-second batches, so the wait is the batch.
    await sleep(5500)
    const log = readFileSync(join(PROFILE, 'phone', 'phone.log'), 'utf8')
    ok(/ play "e2e phone" dolby\.mkv -> job [0-9a-f]{16} \(copy h264 video/.test(log), 'the log has the play answer')
    ok(/ ask [0-9a-f]{16} #0 served/.test(log), 'and the segment asks')
    ok(/ phone "e2e phone" [\d.]+ hls\.js \S+ attached/.test(log), 'and the page reports hls.js attaching')
    ok(/ phone "e2e phone" [\d.]+ (playing|sample|seeking) t=/.test(log), 'and what its player saw')
    // ONE position store (#118): what the PC's window writes for a film is
    // what the phone reads over /api/pos, by path, and the other way round.
    await win.evaluate((p) => window.prism.positionSet(p, 2400), dolby)
    await sleep(600) // the store saves on a 400ms debounce
    const posUrl = `${base}/api/pos?path=${encodeURIComponent(dolby)}`
    ok((await (await fetch(posUrl, { headers: auth })).json()).t === 2400, 'the phone reads the place the PC left a film at')
    await fetch(posUrl, { method: 'POST', headers: auth, body: JSON.stringify({ t: 3000 }) })
    ok((await win.evaluate((p) => window.prism.positionGet(p), dolby)) === 3000, 'and the PC reads the place the phone reached')
    await sleep(600) // the debounce again, before the file is read
    ok(
      JSON.parse(readFileSync(join(PROFILE, 'positions.json'), 'utf8'))[dolby.toLowerCase()]?.t === 3000,
      'kept in positions.json by lower-cased path'
    )
  } finally {
    await page?.close().catch(() => {})
    await win.evaluate(() => window.prism.phoneSetOn(false, null)).catch(() => {})
    await app.close()
  }
}

/**
 * Documents on the phone (2026-09-07, #106): markdown, code, a pdf, a comic
 * and an archive, each through the SAME viewer the PC mounts, over the
 * read-only routes. Three things are measured here that the unit tests
 * cannot: a markdown's own picture arrives (the per-phone grant, end to
 * end through the media route), a member viewed out of a zip arrives (the
 * extract grant, the same way), and the touch pass: a tap on the comic's
 * right third turns the page, and the archive's rows grow to a finger's
 * 44px under a coarse pointer, which Chromium's touch emulation supplies.
 * The heavy chunks are watched too: nothing of pdf.js or CodeMirror is
 * fetched until the file that needs it is opened.
 *
 * SEARCH ends it (2026-09-07), and this is its home because this fixture
 * tree has depth: `buried.py` is three folders down, which is the file a
 * page browsing one level at a time never reaches by tapping, and `ext:py`
 * is an operator the phone implements none of - it asks the PC, which
 * answers with the sidebar's own `searchFiles`.
 */
export async function phoneDocsScenario(fixtures) {
  console.log('phone: documents, code, a pdf, a comic and an archive over the LAN server')
  const { app, win } = await launch(join(fixtures, 'README.md'))
  let page = null
  try {
    // Named: a tab a previous scenario left restored can be the one in front.
    const { base, token, status } = await pairPhone(win, fixtures)
    ok(status === 200, 'the phone pairs')
    page = await openPhoneWindow(app, `${base}/pair`)
    // The phone page's own errors, printed as they happen: a viewer that
    // fails to mount over the wire otherwise reads as a bare timeout.
    page.on('pageerror', (e) => console.warn('  phone page error:', e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') console.warn('  phone console:', m.text())
    })
    await givePhoneCookie(page, token)
    // A finger rather than a pointer: Chromium's touch emulation is what
    // flips `(pointer: coarse)` and what makes a dispatched touch arrive as
    // a touch pointer. Set before the reload so the page is laid out for it.
    const cdp = await app.context().newCDPSession(page)
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 })
    await page.goto(`${base}/`)
    await page.waitForSelector('[data-phone-file]', { timeout: 10000 })
    const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches)
    ok(coarse, 'the emulated phone reports a coarse pointer')
    const loadedChunks = () =>
      page.evaluate(() =>
        performance.getEntriesByType('resource').map((e) => e.name.split('/').pop() ?? '')
      )
    const before = await loadedChunks()
    ok(
      !before.some((n) => /pdf|CodeView|codemirror/i.test(n)),
      'neither pdf.js nor CodeMirror is fetched for the folder listing'
    )
    const decodes = (el) =>
      el.complete && el.naturalWidth > 0
        ? true
        : new Promise((r) => {
            el.addEventListener('load', () => r(true), { once: true })
            el.addEventListener('error', () => r(false), { once: true })
            setTimeout(() => r(false), 8000)
          })

    // Markdown, formatted, with its own picture granted to this phone.
    await page.click('[data-phone-file]:has-text("README.md")')
    await page.waitForSelector('[data-phone-viewer][data-kind="text"] .p-md h1', { timeout: 15000 })
    ok((await page.textContent('.p-md h1')) === 'Prism', 'markdown renders formatted (h1)')
    ok((await page.locator('[aria-label="Edit"]').count()) === 0, 'no pencil on the phone')
    const local = page.locator('.p-md img[src^="/m/"]').first()
    await local.waitFor({ timeout: 10000 }).catch(() => {})
    ok((await local.count()) === 1, 'a local image resolves to the /m/ route, not fsmedia://')
    ok(await local.evaluate(decodes), 'the markdown\'s own picture decodes (the per-phone grant)')
    await page.screenshot({ path: join(SHOTS, 'phone-md.png') })

    // Code, read-only, wrapped by the phone's default.
    await page.click('[aria-label="Back to the folder"]')
    await page.click('[data-phone-folder]:has-text("code")')
    await page.waitForSelector('[data-phone-file]:has-text("main.py")', { timeout: 10000 })
    await page.click('[data-phone-file]:has-text("main.py")')
    await page.waitForSelector('[data-phone-viewer] .cm-content', { timeout: 15000 })
    ok(
      (await page.locator('.cm-content[contenteditable="false"]').count()) === 1,
      'the editor is read-only'
    )
    // WAITED for, not read once: the editor mounts empty and the text arrives
    // over the wire a moment later, so a same-tick read is a coin toss (it
    // failed one full run and passed the two after it).
    await page
      .waitForFunction(
        () => /class Greeter/.test(document.querySelector('.cm-content')?.textContent ?? ''),
        null,
        { timeout: 10000 }
      )
      .catch(() => {})
    ok(
      /class Greeter/.test((await page.textContent('.cm-content')) ?? ''),
      'the source is on screen'
    )
    ok((await page.locator('.cm-lineWrapping').count()) >= 1, 'code wraps by default on the phone')
    ok(
      (await page.evaluate(() => localStorage.getItem('prism.code.wrap'))) === 'on',
      'the wrap default was written once into the preference'
    )
    const withCode = await loadedChunks()
    ok(
      withCode.some((n) => /CodeView/i.test(n)),
      'the editor chunk was fetched for the code file and not before'
    )
    await page.screenshot({ path: join(SHOTS, 'phone-code.png') })

    // A pdf: pdf.js pages, its worker and side data over the static route.
    await page.click('[aria-label="Back to the folder"]')
    await page.click('[aria-label="Up"]')
    await page.waitForSelector('[data-phone-file]:has-text("sample.pdf")', { timeout: 10000 })
    await page.click('[data-phone-file]:has-text("sample.pdf")')
    await page.waitForSelector('[data-phone-viewer][data-kind="pdf"] canvas', { timeout: 20000 })
    ok((await page.locator('[data-phone-viewer] canvas').count()) >= 1, 'a pdf page canvas renders')
    await page.screenshot({ path: join(SHOTS, 'phone-pdf.png') })

    // A comic: the page list around the picture viewer, turned by a tap.
    await page.click('[aria-label="Back to the folder"]')
    await page.click('[data-phone-folder]:has-text("comics")')
    await page.waitForSelector('[data-phone-file]:has-text("story.cbz")', { timeout: 10000 })
    await page.click('[data-phone-file]:has-text("story.cbz")')
    await page.waitForSelector('[data-phone-viewer][data-kind="comic"] img[alt]', { timeout: 15000 })
    // The page is read off the picture's alt, as the PC scenario reads it:
    // the counter lives in the chrome, which nothing has woken yet.
    const shownPage = () => page.getAttribute('[data-phone-viewer] img[alt]', 'alt')
    ok((await shownPage()) === 'page1.png', `the comic opens on page one (${await shownPage()})`)
    ok(await page.locator('[data-phone-viewer] img').first().evaluate(decodes), 'the first page decodes (the comic directory grant)')
    // The chrome wakes on mount and settles a moment later, so this WAITS for
    // it to go rather than counting on the same tick, which caught it still up
    // on one cold run.
    await page
      .waitForFunction(() => !document.body.textContent?.includes('Page 1 of 3'), null, {
        timeout: 8000
      })
      .catch(() => {})
    ok(
      (await page.locator('text=Page 1 of 3').count()) === 0,
      'with nothing touched, the chrome is down'
    )
    const stage = await page.locator('[data-owns-arrows]').boundingBox()
    const tapAt = async (x, y) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    }
    const pageBecomes = async (alt) => {
      let got = true
      await page
        .waitForFunction((a) => document.querySelector('[data-phone-viewer] img[alt]')?.getAttribute('alt') === a, alt, {
          timeout: 5000
        })
        .catch(() => {
          got = false
        })
      return got
    }
    await tapAt(stage.x + stage.width * 0.9, stage.y + stage.height / 2)
    ok(await pageBecomes('page2.png'), 'a tap on the right third turns the page')
    ok(
      (await page.locator('text=Page 2 of 3').count()) === 1,
      'and the tap wakes the chrome, so the counter says where you are'
    )
    await tapAt(stage.x + stage.width * 0.1, stage.y + stage.height / 2)
    ok(await pageBecomes('page1.png'), 'a tap on the left third turns it back')
    await tapAt(stage.x + stage.width * 0.5, stage.y + stage.height / 2)
    await sleep(300)
    ok((await shownPage()) === 'page1.png', 'a tap in the middle turns nothing')
    await page.screenshot({ path: join(SHOTS, 'phone-comic.png') })

    // An archive: listed, no write verbs, a member viewed through its grant.
    await page.click('[aria-label="Back to the folder"]')
    await page.click('[aria-label="Up"]')
    await page.click('[data-phone-folder]:has-text("zips")')
    await page.waitForSelector('[data-phone-file]:has-text("phone.zip")', { timeout: 10000 })
    await page.click('[data-phone-file]:has-text("phone.zip")')
    await page.waitForSelector('[data-phone-viewer][data-kind="archive"] [data-arc-row]', {
      timeout: 15000
    })
    ok((await page.locator('[data-arc-row]').count()) === 2, 'the archive lists its members')
    const rowH = await page.locator('[data-arc-row]').first().evaluate((el) => el.getBoundingClientRect().height)
    ok(rowH >= 44, `a row is a finger tall under a coarse pointer (${rowH}px)`)
    const verbs = (await page.locator('[data-phone-viewer] button').allTextContents()).join(' | ')
    ok(
      !/Extract|Add files|Rename|Delete|Copy/.test(verbs),
      `no write or clipboard verb is offered (${verbs || 'no buttons'})`
    )
    await page.locator('[data-arc-row]', { hasText: 'pic.png' }).first().dblclick()
    await page.waitForSelector('[data-phone-viewer] img', { timeout: 15000 })
    ok(
      await page.locator('[data-phone-viewer] img').first().evaluate(decodes),
      'a member viewed out of the zip decodes (the extract grant)'
    )
    ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      'the archive view does not run past the phone screen (audit #90)'
    )
    await page.screenshot({ path: join(SHOTS, 'phone-archive.png') })

    // Search (2026-09-07). The folder you are in and everything below it
    // (2026-10-14: there is no root any more), so this walks back to the top
    // of the fixtures first, by its crumb. `ext:py` is the proof that
    // the GRAMMAR IS THE DESKTOP'S - no substring over a name answers it, and
    // the phone implements none of it: the field asks the PC, which answers
    // with the very `searchFiles` the sidebar's box gets. `buried.py` is why
    // it is worth having at all: three folders down, which a page that
    // browses one level at a time never reaches by tapping.
    await page.click('[aria-label="Back to the folder"]')
    await page.locator('[data-phone-crumb]', { hasText: basename(fixtures) }).last().click()
    await page.waitForSelector('[data-phone-crumb][aria-current="location"]', { timeout: 10000 })
    await page.click('[data-phone-search-open]')
    await page.fill('[data-phone-search]', 'ext:py')
    await page.waitForSelector('[data-phone-hit]', { timeout: 10000 })
    await page
      .waitForFunction(() => document.querySelectorAll('[data-phone-hit]').length === 2, null, {
        timeout: 10000
      })
      .catch(() => {})
    const pyHits = await page.locator('[data-phone-hit]').count()
    ok(pyHits === 2, `ext:py answers the two python files and nothing else (${pyHits})`)
    ok(
      (await page.locator('[data-phone-hit]', { hasText: 'buried.py' }).count()) === 1 &&
        (await page.locator('[data-phone-hit]', { hasText: 'main.py' }).count()) === 1,
      'both, from two different folders'
    )
    ok((await page.locator('[data-phone-file]').count()) === 0, 'the results replace the folder')

    /*
     * AND THE ROWS STAY WHILE THE NEXT ANSWER IS IN FLIGHT (2026-09-08,
     * owner: "search on mobile is very slow"). The walk itself answers in
     * tens of milliseconds; what was slow was the 180ms debounce plus a
     * Wi-Fi round trip with the list BLANK for all of it. So a keystroke
     * narrows the answer already on screen, locally, with the desktop's own
     * matcher, and the walk's reply replaces it whole.
     *
     * SAMPLED rather than asked once: a single count taken after typing is a
     * race against the very round trip this is about, and the failure being
     * checked for is a blank list that lasts a couple of hundred milliseconds
     * and then fills again. A frame-by-frame minimum cannot miss it.
     */
    await page.evaluate(() => {
      const w = window
      w.__phone = { min: Infinity, minPending: Infinity, pendingSeen: false }
      const tick = () => {
        const n = document.querySelectorAll('[data-phone-hit]').length
        w.__phone.min = Math.min(w.__phone.min, n)
        if (document.querySelector('[data-phone-searching]')) {
          w.__phone.pendingSeen = true
          w.__phone.minPending = Math.min(w.__phone.minPending, n)
        }
        w.__phoneRaf = requestAnimationFrame(tick)
      }
      tick()
    })
    // Typed rather than filled, so it GROWS the query: only a query that
    // contains the last one can be a narrowing of it, which is the test that
    // makes the local filter sound rather than lucky.
    await page.locator('[data-phone-search]').pressSequentially(' b')
    await page
      .waitForFunction(
        () =>
          document.querySelectorAll('[data-phone-hit]').length === 1 &&
          !document.querySelector('[data-phone-searching]'),
        null,
        { timeout: 10000 }
      )
      .catch(() => {})
    const sampled = await page.evaluate(() => {
      cancelAnimationFrame(window.__phoneRaf)
      return window.__phone
    })
    ok(sampled.pendingSeen, 'the header says a search is running')
    ok(
      sampled.minPending >= 1,
      `the rows stay on screen while it runs (fewest ${sampled.minPending})`
    )
    ok(sampled.min === 1, `and the list never went blank (fewest ${sampled.min} rows)`)
    ok(
      (await page.locator('[data-phone-hit]', { hasText: 'buried.py' }).count()) === 1 &&
        (await page.locator('[data-phone-hit]').count()) === 1,
      'the narrowing kept exactly the row the PC then agreed with'
    )

    await page.fill('[data-phone-search]', 'buried')
    await page
      .waitForFunction(() => document.querySelectorAll('[data-phone-hit]').length === 1, null, {
        timeout: 10000
      })
      .catch(() => {})
    const row = (await page.locator('[data-phone-hit]').first().textContent()) ?? ''
    ok(/buried\.py/.test(row), `a word in the name finds it (${row.trim()})`)
    ok(
      /level-two/.test(row),
      'and the row names the folder it is in, which is what tells two of a name apart'
    )
    await page.click('[data-phone-hit]:has-text("buried.py")')
    // The editor mounts BEFORE the file's text has arrived from the PC, so
    // the text is waited for, not read once: read once, this failed in
    // four full runs out of four under load and passed alone every time.
    let opened = true
    await page
      .waitForFunction(() => /VALUE = 42/.test(document.querySelector('[data-phone-viewer] .cm-content')?.textContent ?? ''), null, {
        timeout: 15000
      })
      .catch(() => {
        opened = false
      })
    ok(
      opened,
      'a hit opens exactly as a folder row does'
    )
    await page.screenshot({ path: join(SHOTS, 'phone-search.png') })

    // One X, two steps: it empties a field that holds something and closes an
    // empty one, so clearing lands you back in the folder you were in rather
    // than taking the field away mid-thought.
    await page.click('[aria-label="Back to the folder"]')
    ok((await page.locator('[data-phone-hit]').count()) === 1, 'closing the file keeps the hits')
    await page.click('[data-phone-search-clear]')
    await page.waitForSelector('[data-phone-file]', { timeout: 5000 })
    ok(
      (await page.locator('[data-phone-search]').count()) === 1,
      'the first X empties the field and the folder is back under it'
    )
    await page.click('[data-phone-search-clear]')
    await page.waitForSelector('[data-phone-search-open]', { timeout: 5000 })
    ok((await page.locator('[data-phone-search]').count()) === 0, 'the second X closes it')
  } finally {
    await page?.close().catch(() => {})
    await win.evaluate(() => window.prism.phoneSetOn(false, null)).catch(() => {})
    await app.close()
  }
}

/**
 * The phone's TABS, its PLACE, and the two rows around them (2026-09-08,
 * #107, all four from one hands-on session). Each is something only a live PC
 * can answer, which is why they are here rather than in a unit test.
 *
 * THE WHOLE PC, LIKE THE EXPLORER (2026-10-14, owner: "basically just on the
 * explorer, meaning youre not tied down to a specific project"). The phone
 * starts in the folder the PC is showing; the drawer is the Explorer's places
 * (Quick access and This PC's drives); the top crumb is This PC, which is the
 * places page and has no Up; a drive lists; and a folder NO TAB HOLDS lists
 * and opens its file, which is the widened wall doing exactly the one thing
 * it widened to do. A file in a folder the phone never listed stays refused.
 *
 * A RELOAD COMES BACK WHERE YOU WERE ("if im in a subfolder and reload i
 * should be there, or a movie i should be on the movie"). Both halves, since
 * they are two different reads of the same URL: a folder two levels down, and
 * then a file in it, which comes back from that folder's own listing.
 *
 * THE CRUMB ROW'S SEPARATORS GO BETWEEN THE NAMES: counted rather than
 * eyeballed, at a depth where "one fewer than the levels" is more than one
 * chevron. A trailing chevron beside the Up chevron reads as a back and a
 * forward button, one of which does nothing.
 *
 * AND A FILE ROW SAYS HOW BIG IT IS, in the desktop's own units.
 */
export async function phoneExplorerScenario(fixtures) {
  console.log('phone: the whole PC like the Explorer, a reload, the crumb row and a size')
  const { app, win } = await launch(join(fixtures, 'one.png'))
  let page = null
  try {
    const { base, token, root, status } = await pairPhone(win)
    ok(status === 200, 'the phone pairs')
    ok(root.toLowerCase() === fixtures.toLowerCase(), 'it starts in the folder the PC is showing')
    const auth = phoneAuth(token)
    // Refused BEFORE the phone has listed it, like any folder it never opened.
    const otherFile = `${base}/m/${encodeURIComponent(join(OTHER_ROOT, 'bad.json'))}`
    ok((await fetch(otherFile, { headers: auth })).status === 403, 'a file in a folder the phone never listed is refused')

    page = await openPhoneWindow(app, `${base}/pair`)
    page.on('pageerror', (e) => console.warn('  phone page error:', e.message))
    await givePhoneCookie(page, token)
    await page.goto(`${base}/`)
    await page.waitForSelector('[data-phone-file]', { timeout: 10000 })

    // THE DRAWER IS THE EXPLORER'S PLACES, read fresh every time it opens.
    await page.click('[data-phone-places-open]')
    await page.waitForSelector('[data-phone-sheet] [data-phone-drive]', { timeout: 10000 })
    const drawer = await page.evaluate(() => {
      const sheet = document.querySelector('[data-phone-sheet]')
      const first = sheet?.querySelector('[data-phone-drive]')
      return {
        title: sheet?.getAttribute('aria-label') ?? '',
        quick: [...(sheet?.querySelectorAll('[data-phone-place]') ?? [])].map((e) => (e.textContent ?? '').trim()),
        drives: [...(sheet?.querySelectorAll('[data-phone-drive]') ?? [])].map((e) => e.getAttribute('data-phone-drive')),
        h: first?.getBoundingClientRect().height ?? 0
      }
    })
    ok(drawer.title === 'Places', `the drawer is titled Places (${drawer.title})`)
    ok(
      ['Downloads', 'Documents', 'Pictures'].every((n) => drawer.quick.includes(n)),
      `it lists Quick access (${drawer.quick.join(', ')})`
    )
    ok(drawer.drives.some((d) => /^c:\\$/i.test(d ?? '')), `and This PC's drives (${drawer.drives.join(', ')})`)
    ok(drawer.h >= 56, `a drive row is a row (${drawer.h}px)`)
    await sleep(300) // past the slide-in, so the shot is the drawer and not its entrance
    await page.screenshot({ path: join(SHOTS, 'phone-drawer.png') })
    // The scrim is the drawer's own dismissal: a tap beside it puts it away.
    await page.click('[data-phone-drawer-scrim]', { position: { x: 360, y: 400 } })
    await page.waitForSelector('[data-phone-sheet]', { state: 'detached', timeout: 5000 })
    ok(true, 'a tap on the ground beside the drawer closes it')

    // THIS PC is the top crumb, and the places page: no Up, no search.
    await page.locator('[data-phone-crumb]').first().click()
    await page.waitForSelector('[data-phone-places] [data-phone-drive]', { timeout: 10000 })
    ok((await page.locator('[aria-label="Up"]').count()) === 0, 'This PC has no Up arrow to press at all')
    ok((await page.locator('[data-phone-search-open]').count()) === 0, 'and no search over the whole PC')
    const atPc = await (await fetch(`${base}/api/me`, { headers: auth })).json()
    ok(atPc.here === null, `showing This PC makes it where the phone is (${atPc.here})`)
    await page.screenshot({ path: join(SHOTS, 'phone-this-pc.png') })
    // A drive lists like any folder.
    await page.locator('[data-phone-places] [data-phone-drive]').first().click()
    await page.waitForSelector('[data-phone-folder]', { timeout: 15000 })
    ok(true, 'a drive lists its folders')

    // A FOLDER NO TAB HOLDS, reached by its place: it lists and its file opens.
    await page.goto(`${base}/?at=${encodeURIComponent(OTHER_ROOT)}`)
    await page.waitForSelector('[data-phone-file]:has-text("bad.json")', { timeout: 10000 })
    ok((await fetch(otherFile, { headers: auth })).status === 200, 'once listed, its file is served')
    await page.click('[data-phone-file]:has-text("bad.json")')
    await page.waitForSelector('[data-phone-viewer]', { timeout: 15000 })
    ok(true, 'and opens on the phone')
    const there = await (await fetch(`${base}/api/me`, { headers: auth })).json()
    ok(
      (there.here ?? '').toLowerCase() === OTHER_ROOT.toLowerCase(),
      `the PC remembers the phone is there (${there.here})`
    )

    // Back to the fixtures for the depth checks.
    await page.goto(`${base}/?at=${encodeURIComponent(fixtures)}`)
    await page.waitForSelector('[data-phone-file]:has-text("README.md")', { timeout: 10000 })

    // Two levels down, which is the depth that makes the chevron count worth
    // taking: at one level "one fewer" and "none at all" are the same number.
    await page
      .locator('[data-phone-folder]')
      .filter({ hasText: /^\s*docs\s*$/ })
      .click()
    await page.waitForSelector('[data-phone-folder]', { timeout: 10000 })
    await page
      .locator('[data-phone-folder]')
      .filter({ hasText: /^\s*media\s*$/ })
      .click()
    await page.waitForSelector('[data-phone-file]:has-text("prism.webp")', { timeout: 10000 })
    const trail = () =>
      page.evaluate(() => {
        const nav = document.querySelector('nav[aria-label="Folder"]')
        const chevrons = [...(nav?.querySelectorAll('span[aria-hidden="true"]') ?? [])].filter(
          (s) => (s.textContent ?? '').trim() === '›'
        )
        return {
          levels: nav?.querySelectorAll('[data-phone-crumb]').length ?? 0,
          chevrons: chevrons.length
        }
      })
    // This PC, the drive, every folder down to the fixtures, then docs and media.
    const depth = fixtures.split(/[\\/]/).filter(Boolean).length + 3
    const crumbs = await trail()
    ok(crumbs.levels === depth, `the crumb row has a level per folder from This PC (${crumbs.levels} of ${depth})`)
    ok(
      crumbs.chevrons === crumbs.levels - 1,
      `and one fewer chevron than levels (${crumbs.chevrons} for ${crumbs.levels})`
    )

    // THE FOLDER YOU ARE IN IS IN VIEW (audit #38): at this depth the trail is
    // wider than the row, and the row must show its END, the current crumb.
    const curVisible = await page.evaluate(() => {
      const nav = document.querySelector('nav[aria-label="Folder"]')
      const cur = nav?.querySelector('[aria-current="location"]')
      if (!nav || !cur) return false
      const n = nav.getBoundingClientRect()
      const c = cur.getBoundingClientRect()
      return c.left >= n.left - 1 && c.right <= n.right + 1
    })
    ok(curVisible, 'the crumb row shows the folder you are in, not the start of the trail')

    // HOW BIG IT IS, in the desktop's own units: a size that reads differently
    // on the phone is a second formatter nobody asked for.
    const size = (
      (await page.textContent('[data-phone-file]:has-text("prism.webp") [data-phone-size]')) ?? ''
    ).trim()
    ok(/^\d+(\.\d+)? (B|KB|MB|GB|TB)$/.test(size), `a file row says how big it is (${size})`)

    // THE RELOAD, first half: the folder. The URL is checked as well as the
    // screen, because a page that came back to the right folder by remembering
    // it somewhere else would pass the screen half and lose the file half.
    ok(
      /[\\/]docs[\\/]media$/i.test(new URL(page.url()).searchParams.get('at') ?? ''),
      'the folder is in the URL'
    )
    await page.reload()
    await page.waitForSelector('[data-phone-file]:has-text("prism.webp")', { timeout: 15000 })
    const afterReload = await trail()
    ok(
      afterReload.levels === depth,
      `a reload comes back to the folder it was in (${afterReload.levels} levels)`
    )

    // Second half: the file. It is restored from the folder's OWN LISTING, so
    // what is waited for is the viewer, not a route of its own.
    await page.click('[data-phone-file]:has-text("prism.webp")')
    await page.waitForSelector('[data-phone-viewer][data-kind="image"] img', { timeout: 15000 })
    const url = new URL(page.url())
    ok(/prism\.webp$/i.test(url.searchParams.get('open') ?? ''), 'the open file is in the URL')
    ok(url.searchParams.get('at') === null, 'and the folder is not, since one place is never two')
    await page.reload()
    await page.waitForSelector('[data-phone-viewer][data-kind="image"] img', { timeout: 15000 })
    ok(true, 'a reload with a file open comes back on that file')
    await page
      .waitForFunction(
        () => (document.querySelector('[data-phone-viewer] img')?.naturalWidth ?? 0) > 0,
        null,
        { timeout: 15000 }
      )
      .catch(() => {})
    ok(
      (await page.locator('[data-phone-viewer] img').first().evaluate((el) => el.naturalWidth)) > 0,
      'and the picture is on screen, not a folder with a viewer over it'
    )
    await page.screenshot({ path: join(SHOTS, 'phone-place.png') })
  } finally {
    await page?.close().catch(() => {})
    // Off again, or the profile's phone.json carries the switch into every
    // scenario after this one.
    await win.evaluate(() => window.prism.phoneSetOn(false, null)).catch(() => {})
    await app.close()
  }
}
