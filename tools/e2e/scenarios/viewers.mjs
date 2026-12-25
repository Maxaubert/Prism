/** The e2e's scenarios for the viewers: documents, code, pictures, and what opens a file. Run through run.mjs, which holds the order. */
import { execFileSync } from 'node:child_process'
import {
  appendFileSync,
  chmodSync,
  copyFileSync,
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
import { tmpdir } from 'node:os'
import { FFMPEG } from '../fixtures.mjs'
import {
  clearPng,
  explorerAt,
  FOLDER_LIST,
  HAS_FFMPEG,
  HERE,
  inZip,
  launch,
  launchWith,
  listRow,
  NO_INDEX,
  ok,
  pickStyleSegment,
  ROOT,
  sameDir,
  SHOTS,
  sleep,
  toList,
  typePath,
  until,
  viewFile,
  viewing
} from '../harness.mjs'

export async function mdScenario(fixtures) {
  console.log('markdown viewer');
  const { app, win } = await launch(join(fixtures, 'README.md'))
  try {
    await win.waitForSelector('.p-md h1', { timeout: 10000 })
    ok((await win.textContent('.p-md h1')) === 'Prism', 'h1 renders')
    ok((await win.locator('.p-md pre code').count()) >= 1, 'fenced code renders')
    ok((await win.locator('.p-md table, .p-md ul, .p-md li').count()) >= 1, 'lists render')

    const badges = win.locator('.p-md img[src^="https://img.shields.io"]')
    ok((await badges.count()) === 3, 'three shields.io badges present')
    const badgeLoaded = await badges
      .first()
      .evaluate((el) =>
        el.complete && el.naturalWidth > 0
          ? true
          : new Promise((r) => {
              el.addEventListener('load', () => r(true), { once: true })
              el.addEventListener('error', () => r(false), { once: true })
              setTimeout(() => r(false), 8000)
            })
      )
    if (badgeLoaded) ok(true, 'badge loads from the network')
    else console.warn('  warn  badge did not load (offline?)')

    const local = win.locator('.p-md img[src^="fsmedia://"]').first()
    ok((await local.count()) === 1 || (await win.locator('.p-md img[src^="fsmedia://"]').count()) >= 1, 'local image resolves to fsmedia://')
    ok(
      await local.evaluate((el) =>
        el.complete && el.naturalWidth > 0
          ? true
          : new Promise((r) => {
              el.addEventListener('load', () => r(true), { once: true })
              el.addEventListener('error', () => r(false), { once: true })
              setTimeout(() => r(false), 8000)
            })
      ),
      'local image decodes'
    )
    // Nothing executable survives sanitizing.
    ok((await win.locator('.p-md script, .p-md iframe').count()) === 0, 'no scripts or iframes')

    // GitHub fidelity: align="center" really centers (Tailwind's preflight
    // used to blockify images out of it), and lists keep their bullets.
    ok(
      await win.evaluate(() => {
        const md = document.querySelector('.p-md')
        const icon = md.querySelector('img[src*="icon"]')
        const col = md.getBoundingClientRect()
        const r = icon.getBoundingClientRect()
        return Math.abs(r.left + r.width / 2 - (col.left + col.width / 2)) < 4
      }),
      'align="center" centers the header image'
    )
    ok(
      await win.evaluate(() => getComputedStyle(document.querySelector('.p-md ul')).listStyleType === 'disc'),
      'bullet lists keep their discs'
    )

    // A rendered README takes no focus, and in FULL VIEW the arrows are its
    // own anyway (owner, 2026-10-28): Down scrolls it and never pages away.
    const mdRow = () => viewing(win)
    ok(
      await win.evaluate(() => !document.activeElement?.closest('[data-doc-scroller]')),
      'an opened README takes no focus'
    )
    await win.keyboard.press('ArrowDown')
    await sleep(700)
    ok(((await mdRow()) ?? '').includes('README.md'), 'Down in full view stays on the README')
    await viewFile(win, 'README.md')
    await win.waitForSelector('.p-md h1', { timeout: 10000 })
    await sleep(400)

    await win.click('.p-md h1')
    await sleep(300)
    ok(
      await win.evaluate(() => !!document.activeElement?.closest('[data-doc-scroller]')),
      'clicking the page focuses the document'
    )
    ok(((await mdRow()) ?? '').includes('README.md'), 'and the folder stays put')
    // The find bar follows the file: a re-read under it used to leave the old
    // count and the old highlights.
    const readme = join(fixtures, 'README.md')
    const before = readFileSync(readme, 'utf8')
    try {
      const counter = (t) =>
        win
          .waitForFunction((want) => document.querySelector('[data-find-bar]')?.textContent.includes(want), t, { timeout: 10000 })
          .then(() => true, () => false)
      writeFileSync(readme, before + '\n\nquokka\n')
      await win.waitForFunction(() => document.querySelector('.p-md').textContent.includes('quokka'), undefined, { timeout: 10000 })
      await win.keyboard.press('Control+f')
      await win.fill('[data-find-bar] input', 'quokka')
      ok(await counter('1 of 1'), 'find counts the match')
      writeFileSync(readme, before + '\n\nquokka quokka\n')
      ok(await counter('1 of 2'), 'and counts again when the file is rewritten under the bar')
      await win.keyboard.press('Escape')
      await win.waitForSelector('[data-find-bar]', { state: 'detached', timeout: 5000 })
    } finally {
      writeFileSync(readme, before)
    }
    await win.click('.p-md h1')
    await win.keyboard.press('Escape')
    await sleep(300)
    ok(!win.isClosed(), 'Escape releases the document without closing the window')
    await win.screenshot({ path: join(SHOTS, 'markdown.png') })
    ok(!win.isClosed(), 'window survives the round trip')
  } finally {
    await app.close()
  }
}

export async function pdfScenario(fixtures) {
  console.log('pdf viewer')
  const { app, win } = await launch(join(fixtures, 'sample.pdf'))
  try {
    await win.waitForSelector('canvas', { timeout: 15000 })
    ok((await win.locator('canvas').count()) >= 1, 'a page canvas renders')
    ok((await win.locator('[data-page]').count()) === 3, 'three page frames')

    await sleep(800) // the fit settles once every page has been measured
    const over = await win.evaluate(() => {
      const box = document.querySelector('[data-doc-scroller]')
      return box ? box.scrollWidth - box.clientWidth : -1
    })
    ok(over <= 0, `a pdf opens with no horizontal overflow (over by ${over}px)`)

    ok(await win.locator('text=/\\/ 3/').first().isVisible().catch(() => false), 'pill shows / 3')
    // A document OPENS FITTED now, so the pill need not read 100% - a page
    // wider than the window would otherwise open already overflowing, which is
    // being zoomed in on the reader's behalf. What 100% MEANS is unchanged and
    // is still the thing worth asserting, so press it and then measure.
    await win.click('button[title="Default zoom (0)"]')
    await sleep(400)
    ok((await win.locator('button[title="Default zoom (0)"]').textContent()) === '100%', 'the 100% button reads 100%')
    ok(
      await win.evaluate(() => {
        const page = document.querySelector('[data-page="1"]')
        return Math.abs(page.getBoundingClientRect().width - 612 * 1.9) < 2
      }),
      '100% really is 1.9 pdf units'
    )
    // NO HORIZONTAL SCROLLBAR ON OPEN, which is the property rather than any
    // particular zoom. A document that opens overflowing has been zoomed in on
    // the reader's behalf, and a bar for ONE pixel of rounding looks exactly
    // the same as a bar for a page that is genuinely too wide.
    await win.waitForSelector('.p-pdf-textlayer span', { timeout: 10000 })
    ok((await win.locator('.p-pdf-textlayer span').count()) > 0, 'text layer present')

    // Focus decides here too, and this has to be checked before anything in
    // the scenario legitimately focuses the document (the find bar does).
    // Straight off the sidebar the pdf has taken no focus, so the vertical
    // keys belong to the folder rather than silently flipping pages under a
    // user who was only browsing.
    ok(
      await win.evaluate(() => !document.activeElement?.closest('[data-doc-scroller]')),
      'an opened pdf takes no focus'
    )

    await win.keyboard.press('Control+f')
    await win.waitForSelector('[data-owns-escape] input', { timeout: 5000 })
    await win.keyboard.type('grape')
    await win.waitForFunction(
      () => /5/.test(document.querySelector('[data-owns-escape]')?.textContent ?? ''),
      undefined,
      { timeout: 10000 }
    )
    const counter = await win.textContent('[data-owns-escape] span')
    ok(counter?.trim() === '1 of 5', `find counts five matches (got "${counter?.trim()}")`)
    await win.keyboard.press('Enter')
    ok((await win.textContent('[data-owns-escape] span'))?.trim() === '2 of 5', 'Enter steps to 2 of 5')
    await win.keyboard.press('Shift+Enter')
    ok((await win.textContent('[data-owns-escape] span'))?.trim() === '1 of 5', 'Shift+Enter steps back')
    await win.screenshot({ path: join(SHOTS, 'pdf-find.png') })

    await win.keyboard.press('Escape')
    await sleep(300)
    ok((await win.locator('[data-owns-escape]').count()) === 0, 'Escape closes the find bar')
    ok(!win.isClosed(), 'window survives Escape')

    // The find bar just handed focus back to the document, so give it back to
    // nobody first: this is about what an untouched pdf does with the keys.
    const selected = () => viewing(win)
    await win.evaluate(() => document.activeElement?.blur())
    // PageUp, not PageDown: sample.pdf sorts last in this folder, so a Down
    // would stop at the edge and prove nothing either way.
    await win.keyboard.press('PageUp')
    await sleep(700)
    ok(!((await selected()) ?? '').includes('sample.pdf'), 'PageUp pages the FOLDER while the pdf is unfocused')
    ok((await win.locator('canvas').count()) === 0, 'and really left the pdf')

    await viewFile(win, 'sample.pdf')
    await win.waitForSelector('[data-page="1"]', { timeout: 15000 })
    await sleep(600)

    // Click into the document and it owns them, exactly as an editor would.
    await win.click('[data-page="1"]', { position: { x: 40, y: 300 } })
    await sleep(300)
    ok(
      await win.evaluate(() => !!document.activeElement?.closest('[data-doc-scroller]')),
      'clicking the page focuses the document'
    )
    await win.keyboard.press('PageDown')
    await sleep(500)
    ok((await win.inputValue('input[aria-label="Page number"]')) === '2', 'now PageDown flips to page 2')

    // Escape hands the keys back without closing the window.
    await win.keyboard.press('Escape')
    await sleep(300)
    ok(
      await win.evaluate(() => !document.activeElement?.closest('[data-doc-scroller]')),
      'Escape releases the document'
    )
    ok(!win.isClosed(), 'and does not close the window')
    await win.screenshot({ path: join(SHOTS, 'pdf.png') })

    // 100% IS A WIDTH ON SCREEN, not 1.9x whatever the page measures. A
    // 1822pt-wide page used to render 3462 CSS px across at "100%". The
    // document opens FITTED now, so press 100% before measuring what it means.
    await win.click('button[title="Default zoom (0)"]')
    await sleep(400)
    const letterW = await win.evaluate(
      () => document.querySelector('[data-page="1"]').getBoundingClientRect().width
    )
    ok(Math.abs(letterW - 612 * 1.9) < 2, `a letter page is unchanged at 100% (${letterW.toFixed(0)}px)`)

    // Escape gives up a typed page number; leaving the field commits one.
    const pageWas = await win.inputValue('input[aria-label="Page number"]')
    const pageOther = pageWas === '3' ? '1' : '3'
    await win.click('input[aria-label="Page number"]', { clickCount: 3 })
    await win.keyboard.type(pageOther)
    await win.keyboard.press('Escape')
    await sleep(700)
    ok((await win.inputValue('input[aria-label="Page number"]')) === pageWas, 'Escape in the page box stays on the page')

    // Links. Page 1 carries three annotations in the fixture and Prism must
    // render exactly two: the /Launch at calc.exe is refused, and that
    // refusal is the point of the whole layer.
    await win.click('input[aria-label="Page number"]', { clickCount: 3 })
    await win.keyboard.type('1')
    await win.keyboard.press('Enter')
    await sleep(700)
    await win.waitForSelector('[data-page="1"] .p-pdf-annots button', { timeout: 10000 })
    ok(
      (await win.locator('[data-page="1"] .p-pdf-annots button').count()) === 2,
      'two link boxes on page 1: the Launch at an executable is not one of them'
    )

    // The boxes are percentages of the page, so a zoom must not move them off
    // their text. Measure the box against its page both ways.
    const boxFrac = async () =>
      win.evaluate(() => {
        const page = document.querySelector('[data-page="1"]')
        const b = page.querySelector('.p-pdf-annots button')
        const pr = page.getBoundingClientRect()
        const br = b.getBoundingClientRect()
        return { x: (br.left - pr.left) / pr.width, y: (br.top - pr.top) / pr.height }
      })
    const before = await boxFrac()
    await win.hover('[data-page="1"]', { position: { x: 40, y: 40 } })
    await win.click('button[title="Zoom in (+)"]')
    await sleep(700)
    const after = await boxFrac()
    ok(
      Math.abs(before.x - after.x) < 0.002 && Math.abs(before.y - after.y) < 0.002,
      `the boxes stay on their text through a zoom (dx=${Math.abs(before.x - after.x).toFixed(4)})`
    )
    await win.click('button[title="Default zoom (0)"]')
    await sleep(500)

    // The external one leaves the app and NOT inside it. Under --e2e main
    // RECORDS it on __e2eOpenedLinks instead of handing it to the shell (#222),
    // so no run opens a browser tab; this read the old shell stub, which
    // nothing calls any more, and saw an empty list.
    const heldLinks = (await app.evaluate(() => globalThis.__e2eOpenedLinks?.length)) ?? 0
    await win.locator('[data-page="1"] .p-pdf-annots button').first().click()
    await sleep(500)
    const opened = ((await app.evaluate(() => globalThis.__e2eOpenedLinks)) ?? []).slice(heldLinks)
    ok(
      opened.length === 1 && opened[0] === 'https://example.com/docs',
      `the external link goes to the shell, once, with its own url (${JSON.stringify(opened)})`
    )
    ok((await win.inputValue('input[aria-label="Page number"]')) === '1', 'and did not move the document')

    // The internal one jumps to page 3, and to the /XYZ y on it rather than
    // to the top of it.
    await win.locator('[data-page="1"] .p-pdf-annots button').nth(1).click()
    await sleep(800)
    ok((await win.inputValue('input[aria-label="Page number"]')) === '3', 'the internal link jumps to page 3')
    const landed = await win.evaluate(() => {
      const box = document.querySelector('[data-doc-scroller]')
      const page = document.querySelector('[data-page="3"]')
      return page.getBoundingClientRect().top - box.getBoundingClientRect().top
    })
    // /XYZ top 500 on a 792pt page is 292pt down, times the 1.9 default scale
    // = ~555px, so page 3's top edge sits that far ABOVE the scroller's, less
    // the gap goToPage leaves. Landing at the top of the page would put this
    // at about +24 instead.
    ok(landed < -450 && landed > -640, `and lands at the destination y, not the top (${landed.toFixed(0)}px)`)

    // The pill's buttons take real CLICKS (they once sat under the text
    // layer's z-index and swallowed nothing but hover).
    await win.hover('[data-page="2"]', { position: { x: 40, y: 40 } })
    await win.click('button[title="Zoom in (+)"]')
    ok((await win.textContent('button[title="Default zoom (0)"]')) === '118%', 'clicking + zooms to 118%')
    await win.click('button[title="Default zoom (0)"]')
    ok((await win.textContent('button[title="Default zoom (0)"]')) === '100%', 'clicking the label resets to 100%')
    await win.click('button[title="Fullscreen (F)"]')
    await sleep(900)
    // BORDERLESS (2026-09-03): fullscreen is the window covering its display
    // with its resize borders dropped, never the OS flag - see the sandwich
    // scenario for the why. The main window is the one that is resizable
    // in the ordinary state; the shroud is a second BrowserWindow.
    const fsMeasure = () =>
      app.evaluate(({ BrowserWindow, screen }) => {
        const w = globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows().find((x) => x.getTitle() !== '' || x.getBounds().width > 200) ?? BrowserWindow.getAllWindows()[0]
        const b = w.getBounds()
        const d = screen.getDisplayMatching(b).bounds
        return { covers: b.width >= d.width && b.height >= d.height, rs: w.isResizable() }
      })
    const fsIn = await fsMeasure()
    ok(fsIn.covers && !fsIn.rs, 'clicking fullscreen goes fullscreen')
    await win.keyboard.press('f')
    await sleep(900)
    const fsOut = await fsMeasure()
    ok(fsOut.rs, 'F leaves fullscreen again')

    // A PDF's Properties knows its pages.
    await win.locator('.browse-viewer-toolbar [aria-label="Back"]').click()
    await win.waitForSelector(FOLDER_LIST, { timeout: 10000 })
    await listRow(win, 'sample.pdf').click({ button: 'right' })
    await win.click('[role="menuitem"]:has-text("Properties")')
    await win.waitForFunction(
      () => /Pages/.test(document.querySelector('[role="dialog"]')?.textContent ?? ''),
      undefined,
      { timeout: 10000 }
    )
    ok(/Pages\s*3/.test(((await win.textContent('[role="dialog"]')) ?? '').replace(/\s+/g, ' ')), 'pdf properties show 3 pages')
    await win.click('button:has-text("Close")')
  } finally {
    await app.close()
  }
}

export async function editScenario(fixtures) {
  console.log('editing in place')
  const notes = join(fixtures, 'notes.txt')
  const { app, win } = await launch(notes)
  try {
    await win.waitForSelector('.cm-content', { timeout: 10000 })
    // Plain text has no rendered form to toggle away from, so it has no pencil:
    // it is simply editable where it sits.
    ok((await win.locator('[aria-label="Edit"]').count()) === 0, 'no pencil on a plain text file')
    ok((await win.locator('.cm-lineNumbers').count()) === 0, 'prose gets no line-number gutter')
    ok((await win.textContent('.cm-content')).startsWith('alpha beta'), 'the text is there to edit')

    await win.locator('.cm-line').first().click()
    await win.keyboard.press('Control+End')
    await win.keyboard.type('gamma')
    await sleep(200)
    ok((await win.locator('[aria-label="Unsaved changes"]').count()) === 1, 'the bar grows a dirty dot')

    // Leaving a dirty file now asks NOTHING - and must not cost the text.
    await viewFile(win, 'README.md')
    await win.waitForSelector('.p-md h1', { timeout: 10000 })
    ok((await win.locator('[role="dialog"]').count()) === 0, 'leaving unsaved text asks nothing')
    ok(
      (await win.locator('[aria-label="Unsaved changes"]').count()) === 1,
      'and the file it left keeps its unsaved dot'
    )
    await viewFile(win, 'notes.txt')
    await win.waitForSelector('.cm-content', { timeout: 10000 })
    await sleep(500)
    ok(
      (await win.textContent('.cm-content')).includes('gamma'),
      'coming back shows the edits, not what is on disk'
    )

    await win.locator('.cm-line').first().click()
    await win.keyboard.press('Control+s')
    await sleep(600)
    ok(readFileSync(notes, 'utf-8').includes('gamma'), 'Ctrl+S writes the file in place')
    ok((await win.locator('[aria-label="Unsaved changes"]').count()) === 0, 'saving clears the dot')

    // Undo stays in its own file (2026-12-24): the editor is one for them all,
    // and Ctrl+Z in the next file used to bring this one's text along.
    writeFileSync(join(fixtures, 'undo-next.txt'), 'only this file\n')
    await sleep(1500)
    await viewFile(win, 'undo-next.txt')
    await win.waitForFunction(
      () => (document.querySelector('.cm-content')?.textContent ?? '').includes('only this file'),
      null,
      { timeout: 10000 }
    )
    await win.locator('.cm-line').first().click()
    await win.keyboard.press('Control+z')
    await sleep(300)
    ok(
      (await win.textContent('.cm-content')).includes('only this file'),
      'Ctrl+Z in the next file leaves its text alone'
    )
    ok((await win.locator('[aria-label="Unsaved changes"]').count()) === 0, 'and nothing there is unsaved')
    rmSync(join(fixtures, 'undo-next.txt'), { force: true })

    // Markdown is the one kind that keeps the pencil: it has a rendered form.
    await viewFile(win, 'README.md')
    await win.waitForSelector('.p-md h1', { timeout: 10000 })
    ok((await win.locator('[aria-label="Edit"]').count()) === 1, 'markdown keeps the pencil')
    await win.click('[aria-label="Edit"]')
    // .cm-content EXISTS before the file has loaded into it - CodeMirror
    // creates the container when the view is constructed and the text
    // arrives over IPC a frame or two later (measured: ~85ms). Waiting for
    // the element and then reading it was a race this scenario had all
    // along; wait for the content itself.
    await win.waitForFunction(
      () => (document.querySelector('.cm-content')?.textContent ?? '').length > 0,
      null,
      { timeout: 5000 }
    )
    ok(
      (await win.textContent('.cm-content')).startsWith('<div align="center">'),
      'the pencil shows raw markdown source'
    )
    await win.screenshot({ path: join(SHOTS, 'edit-md.png') })
    await win.click('button:has-text("Done")') // clean: straight back to the view
    await win.waitForSelector('.p-md h1', { timeout: 5000 })
    ok(true, 'Done leaves a clean editor without asking')
    ok(!win.isClosed(), 'window survives the round trip')
  } finally {
    await app.close()
  }
}

/**
 * A file rewritten underneath the open editor (2026-08-31).
 *
 * The folder watcher landed before this and only refreshed the tree, so an
 * agent in Prism's own terminal could rewrite the open file and the editor
 * went on showing a frozen copy - which one Ctrl+S then wrote back over the
 * agent's work. The negative case matters as much as the positive: Prism's
 * OWN save emits a dir:changed about a second later (a muted directory is
 * deferred, not dropped), and that must never raise the question.
 */
export async function reloadScenario(fixtures) {
  console.log('the file changed on disk')
  const notes = join(fixtures, 'reload.txt')
  writeFileSync(notes, 'first version\n')
  const { app, win } = await launch(notes)
  try {
    await win.waitForFunction(
      () => (document.querySelector('.cm-content')?.textContent ?? '').includes('first version'),
      null,
      { timeout: 10000 }
    )

    // Clean: swap silently, no question.
    writeFileSync(notes, 'rewritten by something else\n')
    await win.waitForFunction(
      () => (document.querySelector('.cm-content')?.textContent ?? '').includes('rewritten by'),
      null,
      { timeout: 10000 }
    )
    ok(true, 'a clean editor takes the new version silently')
    ok((await win.locator('[role="dialog"]').count()) === 0, 'and asks nothing about it')
    ok(
      (await win.locator('[aria-label="Unsaved changes"]').count()) === 0,
      'the swap does not mark the file dirty against text nobody typed'
    )

    // Undo must not walk back to the version that is no longer on disk: that
    // is how a Ctrl+Z followed by a Ctrl+S overwrites the other program.
    await win.locator('.cm-line').first().click()
    await win.keyboard.press('Control+z')
    await sleep(300)
    ok(
      (await win.textContent('.cm-content')).includes('rewritten by'),
      'and Ctrl+Z cannot walk back to the stale text'
    )

    // Our OWN save must not look like somebody else's write.
    await win.keyboard.press('Control+End')
    await win.keyboard.type('mine')
    await sleep(200)
    await win.keyboard.press('Control+s')
    await sleep(2500) // past the 1.2s mute and the watcher's quiet window
    ok(
      (await win.locator('[role="dialog"]').count()) === 0,
      "Prism's own save does not raise the question, late event and all"
    )
    ok(readFileSync(notes, 'utf-8').includes('mine'), 'and it really wrote')

    // Dirty: ask, and Keep mine keeps the typing.
    await win.keyboard.type('-typed')
    await sleep(300)
    writeFileSync(notes, 'a third version from outside\n')
    await win.waitForSelector('[role="dialog"]', { timeout: 10000 })
    ok(true, 'unsaved edits raise the question instead')
    await win.click('[role="dialog"] button:has-text("Keep mine")')
    await sleep(400)
    ok(
      (await win.textContent('.cm-content')).includes('-typed'),
      'Keep mine leaves the buffer exactly as it was'
    )

    // And the other answer takes the disk version.
    writeFileSync(notes, 'the version that wins\n')
    await win.waitForSelector('[role="dialog"]', { timeout: 10000 })
    await win.click('[role="dialog"] button:has-text("Reload from disk")')
    await win.waitForFunction(
      () => (document.querySelector('.cm-content')?.textContent ?? '').includes('version that wins'),
      null,
      { timeout: 10000 }
    )
    ok(true, 'Reload from disk takes theirs')
    // The star clears a beat after the text lands; wait for it rather than
    // reading it on the same tick (it flaked once under a full-suite load).
    const clean = await win
      .waitForFunction(() => document.querySelectorAll('[aria-label="Unsaved changes"]').length === 0, null, { timeout: 5000 })
      .then(() => true, () => false)
    ok(clean, 'and the file is clean again afterwards')

    // One Reload reads the disk ONCE (audit 2026-11-18, #533): typing after it
    // and then going fullscreen and back used to re-run the old answer and put
    // the disk text over the new typing.
    await win.locator('.cm-line').last().click()
    await win.keyboard.press('Control+End')
    await win.keyboard.type('-after-reload')
    await sleep(300)
    await win.keyboard.press('F11')
    await sleep(900)
    await win.keyboard.press('F11')
    await sleep(900)
    ok(
      (await win.textContent('.cm-content')).includes('-after-reload'),
      'typing after a Reload survives fullscreen and back'
    )

    // A change on disk while fullscreen holds edits is asked about on the way
    // out (2026-12-24): nothing else would raise it until the folder changed again.
    await win.keyboard.press('F11')
    await sleep(900)
    writeFileSync(notes, 'written while in fullscreen\n')
    await sleep(2500)
    ok((await win.locator('[role="dialog"]').count()) === 0, 'fullscreen holds the question back')
    await win.keyboard.press('F11')
    const asked = await win.waitForSelector('[role="dialog"]', { timeout: 10000 }).then(() => true, () => false)
    ok(asked, 'and leaving fullscreen asks it')
    if (asked) await win.click('[role="dialog"] button:has-text("Keep mine")')
  } finally {
    await app.close()
  }
}

/**
 * Files that grow, files too big to open, and files Prism cannot read at all
 * (2026-08-31).
 *
 * The safety property is the one worth asserting: none of these three may
 * ever be saveable. A followed log that reported a buffer would be starred in
 * the tree and offered under "Save all changes" on the way out, which is how
 * a partial tail ends up written over a 900MB file.
 */
export async function tailScenario(fixtures) {
  console.log('following, tailing and bytes')
  const grow = join(fixtures, 'grow.log')
  const huge = join(fixtures, 'huge.log')
  writeFileSync(grow, 'line one\n')
  // Just over the editor's 64MB ceiling, with a marker at the very end so the
  // assertion proves it is the TAIL and not the head.
  const block = 'x'.repeat(1023) + '\n'
  const chunks = []
  for (let i = 0; i < 66 * 1024; i += 1) chunks.push(block)
  chunks.push('THE-VERY-LAST-LINE\n')
  writeFileSync(huge, chunks.join(''))

  const { app, win } = await launch(grow)
  try {
    await win.waitForFunction(
      () => (document.querySelector('.cm-content')?.textContent ?? '').includes('line one'),
      null,
      { timeout: 10000 }
    )

    // Follow it, from the context menu.
    await win.click('.cm-content', { button: 'right' })
    await win.waitForSelector('[role="menu"]', { timeout: 5000 })
    await win.click('[role="menuitem"]:has-text("Follow the file")')
    await sleep(400)
    ok((await win.locator('text=Following this file').count()) === 1, 'following says so')

    appendFileSync(grow, 'line two\n')
    await win.waitForFunction(
      () => (document.querySelector('.cm-content')?.textContent ?? '').includes('line two'),
      null,
      { timeout: 10000 }
    )
    ok(true, 'a followed file grows in the editor')
    ok(
      (await win.locator('[aria-label="Unsaved changes"]').count()) === 0,
      'and the appended text is NOT an unsaved change'
    )

    // Stop, and it is an ordinary editable file again.
    await win.click('.cm-content', { button: 'right' })
    await win.waitForSelector('[role="menu"]', { timeout: 5000 })
    await win.click('[role="menuitem"]:has-text("Follow the file")')
    await sleep(600)
    ok((await win.locator('text=Following this file').count()) === 0, 'stopping puts the banner away')
    await win.locator('.cm-line').first().click()
    await win.keyboard.press('Control+End')
    await win.keyboard.type('typed')
    await sleep(300)
    ok(
      (await win.locator('[aria-label="Unsaved changes"]').count()) === 1,
      'and the file is editable again afterwards'
    )
    await win.keyboard.press('Control+s')
    await sleep(500)
    ok(readFileSync(grow, 'utf-8').includes('typed'), 'which really saves')

    // A file past the 64MB ceiling shows its END instead of an apology.
    await viewFile(win, 'huge.log')
    await win.waitForSelector('text=Showing the end of this file', { timeout: 20000 })
    // CodeMirror only renders the lines in view, so the marker at the very
    // end of a 2MB tail is not in the DOM until we go there.
    await win.locator('.cm-line').first().click()
    await win.keyboard.press('Control+End')
    await win.waitForFunction(
      () => (document.querySelector('.cm-content')?.textContent ?? '').includes('THE-VERY-LAST-LINE'),
      null,
      { timeout: 20000 }
    )
    ok(true, 'a file too big for the editor shows its tail')
    ok(
      (await win.locator('text=Showing the end of this file').count()) === 1,
      'and says so, with the real size'
    )
    ok(
      (await win.locator('[aria-label="Unsaved changes"]').count()) === 0,
      'a tail is never an unsaved change'
    )
    appendFileSync(huge, 'AND-THEN-MORE\n')
    await win.waitForFunction(
      () => (document.querySelector('.cm-content')?.textContent ?? '').includes('AND-THEN-MORE'),
      null,
      { timeout: 10000 }
    )
    ok(true, 'and it keeps following')

  } finally {
    await app.close()
    for (const f of [huge, grow]) rmSync(f, { force: true })
  }
}

/**
 * A file Prism cannot read at all can still show its bytes (2026-08-31).
 *
 * Launched on directly, because the tree hides unviewable files: the only
 * route to this screen is Windows handing the file over, which is exactly
 * why the screen exists.
 */
export async function hexScenario(fixtures) {
  console.log('showing the bytes')
  const bin = join(fixtures, 'mystery.qqq')
  writeFileSync(bin, Buffer.from([0x50, 0x52, 0x49, 0x53, 0x4d, 0x00, 0x01, 0xff]))
  const { app, win } = await launch(bin)
  try {
    await win.waitForSelector('button:has-text("Show the bytes")', { timeout: 15000 })
    ok(true, 'an unreadable file offers its bytes')
    await win.click('button:has-text("Show the bytes")')
    await win.waitForSelector('text=Page 1 of 1', { timeout: 10000 })
    // The page arrives over a Range request a frame or two later; the header
    // above it is there from the first render, so waiting on that is a race.
    await win.waitForFunction(
      () => !(document.querySelector('.font-mono')?.textContent ?? '').includes('Reading'),
      null,
      { timeout: 10000 }
    )
    const dump = await win.textContent('.font-mono')
    ok(dump.includes('50 52 49 53 4d 00 01 ff'), `the row reads the file's bytes (${JSON.stringify(dump.trim())})`)
    ok(dump.includes('PRISM'), 'and the ascii gutter shows the printable ones')
    ok(dump.includes('00000000'), 'with an offset column')
    await win.click('button:has-text("Close")')
    await sleep(300)
    ok((await win.locator('button:has-text("Show the bytes")').count()) === 1, 'and Close goes back')
  } finally {
    await app.close()
    rmSync(bin, { force: true })
  }
}

/**
 * THE PICTURE'S CONTROLS GET OUT OF THE WAY (2026-09-02), windowed and in
 * fullscreen alike.
 *
 * They used to be `opacity-0 group-hover:opacity-100`, a CSS hover on the
 * stage. Fine windowed, and exactly the pattern that failed for the video
 * transport in fullscreen, where a layer taken to zero opacity is composited
 * once and never repainted. So the cluster MOUNTS AND UNMOUNTS on the
 * transport's own clock, and this asserts the mounting rather than the opacity
 * - checking a class would pass while the element sat there invisible and
 * eating clicks.
 *
 * It also asserts the two do not share a row. The comic's page counter was at
 * bottom-4, which is where the zoom cluster lives, so they were drawn on top of
 * one another and the cluster's `+` and `1:1` showed through from behind the
 * counter.
 */
export async function chromeHideScenario(fixtures) {
  console.log('viewer chrome hides')
  const { app, win } = await launch(join(fixtures, 'comics', 'story.cbz'))
  const bar = () => win.locator('[data-viewer-chrome]')
  // A real regex. Written as a string, `\d` collapses to `d` and the locator
  // matches nothing, so the assertion below passed without testing anything.
  const pill = () => win.getByText(/Page \d+ of \d+/)
  try {
    const stage = win.locator('[data-owns-arrows]')
    await stage.waitFor({ state: 'visible', timeout: 20000 })
    const wakeInside = async () => {
      const box = await stage.boundingBox()
      await win.mouse.move(box.x + box.width / 2, box.y + box.height / 3)
      await win.mouse.move(box.x + box.width / 2 + 12, box.y + box.height / 3 + 8)
    }
    await wakeInside()
    await win.waitForSelector('[data-viewer-chrome]', { timeout: 20000 })
    ok(true, 'the control cluster wakes inside the comic viewer')

    // ONE BAR (owner, 2026-09-02). The counter used to be a second pill stacked
    // above the cluster, and before that the two were drawn on top of one
    // another - the counter won on z-index and the cluster's `+` and `1:1`
    // showed through from behind it. It lives INSIDE the bar now, which is what
    // this asserts: one element on screen, with the counter within it.
    const bars = await win.evaluate(() => {
      const all = [...document.querySelectorAll('[data-viewer-chrome]')]
      const counter = [...document.querySelectorAll('span')].filter((e) =>
        /^Page \d+ of \d+$/.test(e.textContent ?? '')
      )
      return {
        bars: all.length,
        counters: counter.length,
        inside: counter.length === 1 && !!all[0]?.contains(counter[0])
      }
    })
    ok(bars.bars === 1, `there is ONE control bar (${bars.bars})`)
    ok(bars.counters === 1, `and one page counter (${bars.counters})`)
    ok(bars.inside, 'and the counter is inside the bar, not a second one above it')

    // IT ANIMATES BOTH WAYS. Asserted from the computed style rather than by
    // catching it mid-fade, which would race the clock and be flaky: the
    // entrance is a keyframe (a freshly mounted element has no previous value
    // to transition FROM) and the exit is a transition.
    const anim = await win.evaluate(() => {
      const el = document.querySelector('[data-viewer-chrome]')
      const cs = el && getComputedStyle(el)
      return cs ? { name: cs.animationName, prop: cs.transitionProperty, dur: cs.transitionDuration } : null
    })
    ok(anim?.name === 'p-chrome-in', `it fades IN on a keyframe (${anim?.name})`)
    ok(
      anim.prop.includes('opacity') && parseFloat(anim.dur) > 0,
      `and carries an opacity transition for the way out (${anim?.prop} ${anim?.dur})`
    )

    // Park the pointer clear of the cluster so its own :hover cannot pin it,
    // then stop moving. The clock is 2.6s.
    await win.mouse.move(40, 60)
    await sleep(4200)
    ok((await bar().count()) === 0, 'it UNMOUNTS after a few seconds of stillness')
    ok((await pill().count()) === 0, 'and the page counter goes with it')

    // And comes back on movement, with no click.
    await wakeInside()
    await sleep(500)
    ok((await bar().count()) === 1, 'and comes back on pointer movement alone')

    // BUT NOT ON AN ARROW. Turning a page is the thing you came to do, and it
    // brought the bar back on every page of a comic read with the keyboard.
    await win.mouse.move(40, 60)
    await sleep(4200)
    ok((await bar().count()) === 0, 'it is away again')
    await win.keyboard.press('ArrowRight')
    await sleep(700)
    ok((await bar().count()) === 0, 'an ArrowRight page turn does NOT summon it')
    // While a key that changes what the bar SHOWS still does.
    await win.keyboard.press('r')
    await sleep(400)
    ok((await bar().count()) === 1, 'but R, which rotates, still does')

    // Hovering it holds it up: reaching for a button and pausing your hand
    // must not make the button disappear.
    const box = await bar().boundingBox()
    await win.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await sleep(4200)
    ok((await bar().count()) === 1, 'and hovering it holds it up past the clock')
  } finally {
    await app.close()
  }
}

/**
 * ZOOMING OUT HAS A FLOOR (2026-09-03). The old floor was fit or actual size,
 * whichever was smaller - and on a tiny image actual size is nothing: a 1x1
 * PNG could be wheeled down to a single screen pixel and kept going. The
 * longest on-screen edge now never drops under 64px.
 */
export async function zoomFloorScenario(fixtures) {
  console.log('zoom-out floor')
  const { app, win } = await launch(join(fixtures, 'two.png'))
  try {
    await win.waitForSelector('img[alt="two.png"]', { timeout: 15000 })
    await sleep(600)
    const stage = await win.locator('.p-checker').boundingBox()
    ok(!!stage, 'the picture wrapper is up')
    await win.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2)
    for (let i = 0; i < 40; i++) {
      await win.mouse.wheel(0, 120)
      await sleep(30)
    }
    await sleep(400)
    const b = await win.locator('.p-checker').boundingBox()
    const edge = Math.max(b.width, b.height)
    ok(edge >= 60, `a 1x1 image stops shrinking at the floor (${Math.round(edge)}px)`)
    ok(edge <= 110, `and the floor is the floor, not fit (${Math.round(edge)}px)`)

    // DOUBLE-CLICK IS FIT <-> ACTUAL SIZE (2026-09-03), not fit <-> double
    // fit, which on a tiny image was 200,000% of actual. From zoomed-out it
    // returns to fit; from fit it goes to actual size (the floor, here).
    await win.mouse.dblclick(stage.x + stage.width / 2, stage.y + stage.height / 2)
    await sleep(500)
    const atFit = await win.locator('.p-checker').boundingBox()
    ok(
      Math.abs(Math.max(atFit.width, atFit.height) - Math.max(stage.width, stage.height)) < 8,
      `double-click from zoomed-out returns to fit (${Math.round(atFit.height)}px)`
    )
    await win.mouse.dblclick(stage.x + stage.width / 2, stage.y + stage.height / 2)
    await sleep(500)
    const atActual = await win.locator('.p-checker').boundingBox()
    const ae = Math.max(atActual.width, atActual.height)
    ok(ae >= 60 && ae <= 110, `double-click from fit goes to actual size, clamped (${Math.round(ae)}px)`)
  } finally {
    await app.close()
  }
}

/**
 * A comic book (2026-08-31).
 *
 * Two things worth proving beyond "it opens". The page order is NUMERIC, so
 * page10 is last and not second - the fixture is unpadded on purpose. And the
 * arrow keys turn pages here and only here: everywhere else in Prism they
 * page the folder, and Ctrl+arrow still does, which is how you get to the
 * next book.
 */
export async function comicScenario(fixtures) {
  console.log('comic books')
  const { app, win } = await launch(join(fixtures, 'comics', 'story.cbz'))
  try {
    await win.waitForSelector('text=Page 1 of 3', { timeout: 20000 })
    ok(true, 'a .cbz opens on its first page')
    const shown = async () => (await win.getAttribute('img[alt]', 'alt')) ?? ''
    ok((await shown()) === 'page1.png', `and page one is page1.png (${await shown()})`)
    ok(
      (await win.locator('text=Page 1 of 3').count()) === 1,
      'ComicInfo.xml and the macOS resource fork are not pages'
    )

    await win.keyboard.press('ArrowRight')
    await sleep(400)
    ok((await shown()) === 'page2.png', 'Right turns the page')
    ok((await shown()) === 'page2.png', `to page2, not page10 (${await shown()})`)

    await win.keyboard.press('ArrowRight')
    await sleep(400)
    ok((await shown()) === 'page10.png', `and page10 sorts last, numerically (${await shown()})`)

    // The end is the end: Right again stays put rather than wrapping.
    await win.keyboard.press('ArrowRight')
    await sleep(300)
    ok((await shown()) === 'page10.png', 'the last page is the last page')

    await win.keyboard.press('ArrowLeft')
    // The page counter auto-hides on its own clock. Assert the image being
    // shown, which is the navigation result even after the chrome has faded.
    await win.waitForFunction(() => document.querySelector('img[alt]')?.getAttribute('alt') === 'page2.png', null, { timeout: 5000 })
    ok((await shown()) === 'page2.png', 'Left goes back')

    // UP AND DOWN are the folder now (2026-09-01): Left and Right belong to the
    // book, and Ctrl no longer buys the folder back because App does not handle
    // those keys at all. sequel.cbz sorts BEFORE story.cbz, so the way to it is
    // Up.
    await win.keyboard.press('ArrowUp')
    await sleep(1200)
    ok(
      ((await viewing(win)) ?? '').includes(
        'sequel'
      ),
      'Up pages the FOLDER, to the next comic'
    )

    // And coming back opens where the book was put down. The counter lives on
    // the auto-hiding bar and the two folder steps above outlast its idle
    // clock, so wake it the way a reader would - by moving the mouse.
    await win.keyboard.press('ArrowDown')
    await sleep(1500)
    await win.mouse.move(700, 400)
    await win.mouse.move(720, 420)
    await sleep(300)
    ok((await win.locator('text=Page 2 of 3').count()) === 1, 'a comic reopens where you left it')
    ok(!win.isClosed(), 'window survives the comic')
  } finally {
    await app.close()
  }
}

/**
 * 100% is a WIDTH ON SCREEN, not a multiple of the page's own size
 * (2026-08-31).
 *
 * pdf.js scales are relative to the page, so a flat "100% = 1.9 units" meant
 * an artbook with 1822pt pages opened three times the width of a letter
 * document and read as the viewer being broken.
 */
export async function pdfZoomScenario(fixtures) {
  console.log('pdf zoom baseline')
  const { app, win } = await launch(join(fixtures, 'bigpdf', 'big.pdf'))
  try {
    await win.waitForSelector('[data-page="1"] canvas', { timeout: 15000 })
    await sleep(600)
    // Opening FITTED is the point for a page this size - 1822pt at 100% is
    // 1163px, wider than the window this runs in - so the assertion is that it
    // does not overflow, and then that 100% still means what it means.
    ok(
      await win.evaluate(() => {
        const box = document.querySelector('[data-doc-scroller]')
        return !!box && box.scrollWidth <= box.clientWidth
      }),
      'a big-page document opens with no horizontal overflow'
    )
    await win.click('button[title="Default zoom (0)"]')
    await sleep(400)
    const w = await win.evaluate(
      () => document.querySelector('[data-page="1"]').getBoundingClientRect().width
    )
    ok(
      Math.abs(w - 612 * 1.9) < 3,
      `and lands the same width as a letter page (${w.toFixed(0)}px, letter is ${(612 * 1.9).toFixed(0)})`
    )
    await win.hover('[data-page="1"]', { position: { x: 40, y: 40 } })
    await win.click('button[title="Zoom in (+)"]')
    await sleep(400)
    ok(
      (await win.textContent('button[title="Default zoom (0)"]')) === '118%',
      'and the zoom ladder still reads in percent from there'
    )
  } finally {
    await app.close()
  }
}

export async function codeScenario(fixtures) {
  console.log('code viewer')
  const dir = join(fixtures, 'code')
  const { app, win } = await launch(join(dir, 'main.py'))
  const selected = () => viewing(win)
  const caretInFile = () =>
    win.evaluate(() => !!document.activeElement?.classList.contains('cm-content'))
  try {
    await win.waitForSelector('.cm-content', { timeout: 10000 })
    ok((await win.locator('.cm-line span').count()) > 5, 'python highlights into coloured tokens')
    ok((await win.locator('.cm-lineNumbers').count()) === 1, 'code gets a line-number gutter')
    ok((await win.locator('.cm-foldGutter').count()) === 1, 'and a fold gutter')
    ok((await win.locator('[aria-label="Edit"]').count()) === 0, 'no pencil on a code file')
    await win.screenshot({ path: join(SHOTS, 'code.png') })

    // The whole focus contract: a freshly opened file has no caret, so the
    // arrows still belong to the folder, exactly as they do for an image.
    ok(!(await caretInFile()), 'a freshly opened file has no caret')
    // ...and when the scroller DOES take focus, it must not draw Chromium's
    // ring around the whole document frame.
    ok(
      await win.evaluate(() => {
        const s = document.querySelector('.cm-scroller')
        s.focus()
        const focused = document.activeElement === s
        const ringless = getComputedStyle(s).outlineStyle === 'none'
        s.blur()
        return focused && ringless
      }),
      'a focused scroller draws no focus frame'
    )
    // In FULL VIEW a document keeps Up and Down (owner, 2026-10-28): they
    // scroll it, focused or not, and never page the folder.
    await win.keyboard.press('ArrowUp')
    await sleep(700)
    ok(((await selected()) ?? '').includes('main.py'), 'Up in full view stays on the file')

    // AND LEFT DOES NOT (2026-09-01). It is the viewer's key now, and a text
    // file has no use for it, so it must do nothing at all rather than page.
    const parked = await selected()
    await win.keyboard.press('ArrowLeft')
    await sleep(500)
    ok((await selected()) === parked, 'Left does not page the folder any more')
    await win.keyboard.press('ArrowRight')
    await sleep(500)
    ok((await selected()) === parked, 'and neither does Right')

    // Click into the text and the arrows become the caret's. Waiting for the
    // caret rather than sleeping at it: offscreen, the click takes a beat
    // longer to land and a fixed pause made this flaky.
    await win.locator('.cm-line').first().click()
    await win
      .waitForFunction(() => !!document.activeElement?.classList.contains('cm-content'), undefined, {
        timeout: 8000
      })
      .catch(() => {})
    ok(await caretInFile(), 'clicking into the text puts the caret in the file')
    const before = await selected()
    await win.keyboard.press('ArrowUp')
    await sleep(500)
    ok((await selected()) === before, 'the arrows stop paging once the caret is in the file')

    await win.keyboard.press('Escape')
    await sleep(300)
    ok(!(await caretInFile()), 'Escape hands focus back to the folder')
    ok(!win.isClosed(), 'Escape does not close the window')
    await win.keyboard.press('ArrowDown')
    await sleep(700)
    ok(((await selected()) ?? '').includes('main.py'), 'and the arrows still keep to the file')
    await win.keyboard.press('ArrowUp')
    await sleep(700)
    ok(((await selected()) ?? '').includes('main.py'), 'Up stays on the file when the caret is not in it')

    await win.locator('.cm-line').first().click()
    await win
      .waitForFunction(() => !!document.activeElement?.classList.contains('cm-content'), undefined, {
        timeout: 8000
      })
      .catch(() => {})
    const held = await selected()
    await win.keyboard.press('ArrowUp')
    await sleep(500)
    ok((await selected()) === held, 'but the caret takes Up once you click into the text')
    await win.keyboard.press('Escape')
    await sleep(300)

    // Squiggles, and the honest limit on them.
    await viewFile(win, 'broken.ts')
    await win.waitForSelector('.cm-lintRange-error', { timeout: 10000 })
    ok(true, 'a TypeScript syntax error gets a red underline')
    await win.screenshot({ path: join(SHOTS, 'code-error.png') })

    await viewFile(win, 'bad.json')
    await win.waitForSelector('.cm-lintRange-error', { timeout: 10000 })
    ok(true, "JSON's trailing comma gets one too")

    await viewFile(win, 'hello.sh')
    await sleep(1500) // past the linter's debounce, so absence means absence
    ok((await win.locator('.cm-line span').count()) > 3, 'shell is still coloured')
    ok(
      (await win.locator('.cm-lintRange-error').count()) === 0,
      'a stream-lexed language never claims an error'
    )

    // Focusing the editor searches its contents.
    await win.locator('.cm-content').click()
    await win.keyboard.press('Control+f')
    await win.waitForSelector('.cm-panel.cm-search', { timeout: 5000 })
    ok(true, 'Ctrl+F opens the code find bar')
    await win.keyboard.type('echo')
    await win.waitForSelector('.cm-searchMatch', { timeout: 8000 }).catch(() => {})
    ok((await win.locator('.cm-searchMatch').count()) >= 1, 'and finds a match')
    await win.screenshot({ path: join(SHOTS, 'code-find.png') })
  } finally {
    await app.close()
  }
}

/**
 * JSONC comments are comments (#312; owner, 2026-10-07: "comments in jsonc
 * arent read as comments in prism", with a wrangler.jsonc whose every // line
 * was plain text under a red squiggle). Fails on the old build, where .jsonc
 * went to the strict JSON grammar and JSON.parse.
 */
export async function jsoncScenario(fixtures) {
  console.log('JSONC comments read as comments')
  const dir = join(fixtures, 'jsonc')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    join(dir, 'wrangler.jsonc'),
    [
      '/**',
      ' * For more details on how to configure Wrangler, refer to:',
      ' * https://developers.cloudflare.com/workers/wrangler/configuration/',
      ' */',
      '{',
      '  "$schema": "node_modules/wrangler/config-schema.json",',
      '  "name": "my-worker",',
      '  "main": "src/index.ts",',
      '  "compatibility_date": "2025-04-01",',
      '  // "compatibility_flags": ["nodejs_compat"],',
      '  "observability": {',
      '    "enabled": true',
      '  },',
      '  /**',
      '   * Smart Placement',
      '   */',
      '  // "placement": { "mode": "smart" },',
      '  "assets": { "directory": "./public/" },',
      '}',
      ''
    ].join('\n')
  )
  // A well-known name with no .jsonc on it, and a trailing comma.
  writeFileSync(
    join(dir, 'tsconfig.json'),
    '{\n  // Base options\n  "compilerOptions": {\n    "strict": true, /* always */\n    "target": "ES2022",\n  },\n}\n'
  )
  // JSONC is not "anything goes": a missing comma is still an error.
  writeFileSync(join(dir, 'zbroken.jsonc'), '{\n  // fine\n  "a": 1\n  "b": 2\n}\n')

  const { app, win } = await launch(join(dir, 'wrangler.jsonc'))
  /** Every rendered span whose text is a comment, with its colour and the theme's. */
  const comments = () =>
    win.evaluate(() => {
      const probe = document.createElement('span')
      probe.style.color = 'var(--p-code-comment)'
      document.querySelector('.cm-content').appendChild(probe)
      const want = getComputedStyle(probe).color
      probe.remove()
      const spans = [...document.querySelectorAll('.cm-line span')]
        .filter((s) => /^\s*(\/\/|\/\*|\*)/.test(s.textContent))
        .map((s) => ({ text: s.textContent, color: getComputedStyle(s).color, italic: getComputedStyle(s).fontStyle }))
      const plain = getComputedStyle(document.querySelector('.cm-line')).color
      return { want, plain, spans }
    })
  try {
    await win.waitForSelector('.cm-content', { timeout: 10000 })
    await win.waitForFunction(() => document.querySelectorAll('.cm-line span').length > 5, undefined, { timeout: 10000 })
    await sleep(1500) // past the linter's debounce, so absence means absence
    ok((await win.locator('.cm-lintRange-error').count()) === 0, 'a wrangler.jsonc with comments has no squiggles')
    const c = await comments()
    ok(c.spans.length >= 6, `every comment line is its own token (got ${c.spans.length})`)
    ok(c.want !== c.plain, `the theme's comment colour differs from plain text (${c.want} vs ${c.plain})`)
    ok(
      c.spans.every((s) => s.color === c.want),
      `and every comment wears it (${c.spans.filter((s) => s.color !== c.want).map((s) => s.text).join(' | ') || 'all do'})`
    )
    ok(c.spans.every((s) => s.italic === 'italic'), 'in the comment style')
    await win.screenshot({ path: join(SHOTS, 'jsonc.png') })

    await viewFile(win, 'tsconfig.json')
    await win.waitForFunction(() => (document.querySelector('.cm-content')?.textContent ?? '').includes('compilerOptions'), undefined, { timeout: 10000 })
    await sleep(1500)
    ok((await win.locator('.cm-lintRange-error').count()) === 0, 'tsconfig.json takes comments and a trailing comma too')
    const t = await comments()
    ok(t.spans.length >= 2 && t.spans.every((s) => s.color === t.want), 'and colours them as comments')

    await viewFile(win, 'zbroken.jsonc')
    await win.waitForFunction(() => (document.querySelector('.cm-content')?.textContent ?? '').includes('"b": 2'), undefined, { timeout: 10000 })
    await win.waitForSelector('.cm-lintRange-error', { timeout: 10000 }).catch(() => {})
    const marked = await win.locator('.cm-lintRange-error').allTextContents()
    ok(marked.length === 1 && marked[0].startsWith('"'), `a missing comma in JSONC is still underlined, once (${JSON.stringify(marked)})`)
    await win.screenshot({ path: join(SHOTS, 'jsonc-error.png') })
  } finally {
    await app.close()
  }
}

export async function unsavedScenario(fixtures) {
  console.log('unsaved work')
  const notes = join(fixtures, 'notes.txt')
  const { app, win } = await launch(notes)
  // The tree that starred a dirty file is gone (2026-10-26): the title bar's dot
  // is the one mark of unsaved work, and the close question names the files.
  const dot = () => win.locator('[aria-label="Unsaved changes"]').count()
  try {
    await win.waitForSelector('.cm-content', { timeout: 10000 })
    ok((await dot()) === 0, 'a saved file gets no dot')

    await win.locator('.cm-line').first().click()
    await win.keyboard.press('Control+End')
    await win.keyboard.type('delta')
    await sleep(300)

    // The bar says there is unsaved work, the way every editor says it.
    ok((await dot()) === 1, 'the bar gains a dirty dot')
    await win.screenshot({ path: join(SHOTS, 'unsaved-star.png') })

    // Closing must not throw the buffer away in silence. This is the real
    // window close (main blocks it), not a renderer-side intercept.
    await win.evaluate(() => window.prism.close())
    await win.waitForSelector('text=/unsaved changes/i', { timeout: 5000 })
    ok(true, 'closing with unsaved text asks first')

    await win.click('button:has-text("Cancel")')
    await sleep(400)
    ok(!win.isClosed(), 'Cancel keeps the window open')
    ok((await dot()) === 1, 'and keeps the unsaved text')

    // A second file, edited and left: two buffers pending at once, which is
    // what "save all changes" is for.
    const readme = join(fixtures, 'README.md')
    await viewFile(win, 'README.md')
    await win.waitForSelector('.p-md h1', { timeout: 10000 })
    await win.click('[aria-label="Edit"]')
    await win.waitForSelector('.cm-content', { timeout: 10000 })
    // The editor in front: notes.txt's is still mounted behind it (a viewer
    // is kept for its tab), so the click goes by position, not by order.
    const live = await win.evaluate(() => {
      const r = [...document.querySelectorAll('.cm-content')].map((e) => e.getBoundingClientRect()).find((b) => b.width > 200 && b.height > 20)
      return r ? { x: r.x + 20, y: r.y + 10 } : null
    })
    await win.mouse.click(live.x, live.y)
    await win.keyboard.press('Control+End')
    await win.keyboard.type('epsilon')
    await sleep(400)
    ok((await dot()) === 1, 'the bar still says there is unsaved work, for both files')

    await win.evaluate(() => window.prism.close())
    await win.waitForSelector('text=/unsaved changes/i', { timeout: 5000 })
    const body = (await win.textContent('[role="dialog"]')) ?? ''
    ok(/notes\.txt/.test(body) && /README\.md/.test(body), `the question names both files, as they are spelled (said: ${JSON.stringify(body.slice(0, 120))})`)
    ok(body.includes('Save all changes') && body.includes('Discard'), 'and offers cancel / discard / save all')
    await win.screenshot({ path: join(SHOTS, 'unsaved-close.png') })

    await win.click('button:has-text("Save all changes")')
    await sleep(2000)
    ok(readFileSync(notes, 'utf-8').includes('delta'), 'Save all writes the first file')
    ok(readFileSync(readme, 'utf-8').includes('epsilon'), 'and the second')
    ok(win.isClosed(), 'and the window closes')
  } finally {
    await app.close().catch(() => {})
  }
}

export async function synthAndRawScenario(fixtures) {
  console.log('scores and camera raw')
  {
    // A .mid is a score: it has to be synthesised before there is anything to
    // play, and what the element plays is the rendering.
    const { app, win } = await launch(join(fixtures, 'av', 'arpeggio.mid'))
    try {
      await win.waitForSelector('audio', { state: 'attached', timeout: 30000 })
      await win.waitForFunction(
        () => (document.querySelector('audio')?.getAttribute('src') ?? '').includes('converted'),
        undefined,
        { timeout: 40000 }
      )
      ok(true, 'a MIDI file is synthesised and the player is given the rendering')
      await win.evaluate(() => document.querySelector('audio')?.play().catch(() => {}))
      await win.waitForFunction(
        () => (document.querySelector('audio')?.webkitAudioDecodedByteCount ?? 0) > 0,
        undefined,
        { timeout: 20000 }
      )
      ok(true, 'and it really makes a sound')
    } finally {
      await app.close()
    }
  }
  await sleep(1500)
  {
    // A raw file: the camera's own embedded preview, which is what every fast
    // viewer shows.
    const { app, win } = await launch(join(fixtures, 'av', 'photo.cr2'))
    try {
      await win.waitForSelector('img', { timeout: 15000 })
      await win.waitForFunction(() => (document.querySelector('img')?.naturalWidth ?? 0) > 0, undefined, {
        timeout: 15000
      })
      ok(true, 'a camera raw shows its embedded preview')
      ok(
        await win.evaluate(() => document.querySelector('img').naturalWidth === 320),
        "at the preview's real size"
      )
    } finally {
      await app.close()
    }
  }
}

export async function documentScenario(fixtures) {
  console.log('office and ebook documents')
  // One window, walked through the folder: three launches in a row raced the
  // profile and the middle one lost.
  const { app, win } = await launch(join(fixtures, 'docs2', 'report.docx'))
  try {
    const show = async (name, expect_) => {
      if (name) await viewFile(win, name)
      await win.waitForSelector('[data-doc-scroller]', { timeout: 20000 })
      await win.waitForFunction((t) => document.body.innerText.includes(t), expect_, { timeout: 25000 })
      ok(true, (name ?? 'report.docx') + ' renders (found "' + expect_ + '")')
    }
    await show(null, 'The Quarterly Report')
    await show('letter.rtf', 'It worked.')
    await show('novel.epub', 'Chapter One')

    // The epub carried a script and a remote image; neither may reach the page.
    const html = await win.evaluate(() => document.querySelector('[data-doc-scroller]').innerHTML)
    ok(/Chapter One[\s\S]*Chapter Two/.test(html), 'an epub reads in spine order, not zip order')
    ok(!/stealTheSession/.test(html), 'its script never reaches the page')
    ok(!/tracker\.example/.test(html), 'nor does a remote image it wanted to fetch')
    ok((await win.locator('[data-doc-scroller] script').count()) === 0, 'and no script element survives at all')
  } finally {
    await app.close()
  }
}

export async function unsupportedScenario(fixtures) {
  console.log('unsupported file')
  // Windows hands Prism anything whenever someone picks it out of "More apps",
  // which lists every installed application regardless of SupportedTypes. The
  // window must say so rather than sit empty. (.zip was the original specimen,
  // then .7z; both open for real now, so the specimen is an .exe.)
  const { app, win } = await launch(join(fixtures, 'misc', 'program.exe'))
  try {
    await win.waitForFunction(
      () => /can.t show EXE files/.test(document.body.textContent ?? ''),
      null,
      { timeout: 10000 }
    )
    const text = ((await win.textContent('body')) ?? '').replace(/\s+/g, ' ')
    ok(/can.t show EXE files/.test(text), 'the panel names the format')
    ok(/program\.exe/.test(text), 'the panel names the file')
    ok(/2\.0 KB/.test(text), 'the panel carries the size')
    // The file is not viewable, so nothing lists it: the panel is all there is.
    ok(
      (await win.locator('[data-testid="folder-browser"]').count()) === 0,
      'an unviewable file is the panel and nothing else'
    )
    await win.screenshot({ path: join(SHOTS, 'unsupported.png') })
    ok(!win.isClosed(), 'window survives an unopenable file')
    // WINDOWS HANDED IT TO US (#494): handing it straight back would be a loop.
    // The card stays, and only its own button sends it out.
    const opened = () => app.evaluate(() => globalThis.__e2eOpenedFiles ?? [])
    await sleep(800)
    ok((await opened()).length === 0, `a file Windows handed over is not handed back (${JSON.stringify(await opened())})`)
    const open = win.getByRole('button', { name: 'Open', exact: true })
    ok((await open.count()) === 1, 'the card offers Open')
    ok((await win.getByRole('button', { name: 'Show the bytes', exact: true }).count()) === 1, 'beside Show the bytes')
    if (await open.count()) await open.click()
    ok(await until(async () => (await opened()).length === 1, 5000), `Open on the card reaches the open route once (${JSON.stringify(await opened())})`)
    ok(/program\.exe$/i.test((await opened())[0] ?? ''), 'and it is that file')
  } finally {
    await app.close()
  }
}

/** ONLY A DELIBERATE OPEN STARTS A PROGRAM, AND ONCE (#494; review, 2026-11-09).
 *  The opens `opensInWindows` holds are the ones a person means. These are the
 *  ones nobody means: a held key, a press that landed on a row the watcher
 *  moved, a focus the card kept, a folder pin that is a file now. Nothing is
 *  ever started: under --e2e the open route records the path and stops. */
export async function openGuardsScenario(fixtures) {
  console.log('a held key, a moved row, a kept focus and a stale pin start nothing (#494)')
  const dir = join(fixtures, 'openguards')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const setup = join(dir, 'e-setup.exe')
  const gone = join(dir, 'gone.exe')
  writeFileSync(setup, 'not really a program\n')
  writeFileSync(join(dir, 'n.txt'), 'n\n')
  writeFileSync(join(dir, 'notes.txt'), 'the notes\n')
  mkdirSync(gone)
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'notes.txt'))
  let held = 0
  const calls = () => app.evaluate(() => globalThis.__e2eOpenedFiles ?? [])
  const nothing = async (what) => {
    await sleep(500)
    const got = await calls()
    ok(got.length === held, `${what}: nothing is handed to Windows (${JSON.stringify(got.slice(held))})`)
    held = got.length
  }
  const once = async (what, path = setup) => {
    ok(await until(async () => (await calls()).length > held, 5000), `${what}: the file goes to Windows`)
    await sleep(500)
    const got = (await calls()).slice(held)
    ok(got.length === 1 && sameDir(got[0] ?? '', path), `${what}: one call, for that file (${JSON.stringify(got)})`)
    held += got.length
  }
  const pick = async (name) => {
    const box = await listRow(win, name).boundingBox()
    await listRow(win, name).click({ position: { x: 30, y: box.height / 2 } })
    await sleep(300)
  }
  const hold = async (key) => {
    for (let i = 0; i < 4; i++) {
      await win.keyboard.down(key)
      await sleep(150)
    }
    await win.keyboard.up(key)
  }
  const toggleBtn = () => win.locator('[data-testid="folder-browser"] button[aria-label="Preview pane"]').first()
  const pressed = async () => (await toggleBtn().getAttribute('aria-pressed')) === 'true'
  const pane = (on) => until(async () => {
    if ((await pressed()) !== on) await toggleBtn().click()
    await sleep(150)
    return (await pressed()) === on
  }, 3000)
  const paneOpen = () => win.locator('[data-browse-preview]').getByRole('button', { name: 'Open', exact: true })
  try {
    await explorerAt(win, dir)
    await pane(false)

    /* ---------- a double-click whose rows moved under it ---------- */
    const box = await listRow(win, 'n.txt').boundingBox()
    const x = box.x + 30
    const y = box.y + box.height / 2
    await win.mouse.move(x, y)
    await win.mouse.down({ clickCount: 1 })
    await win.mouse.up({ clickCount: 1 })
    await sleep(200)
    // The watcher brings a new row above: setup slides under the pointer.
    writeFileSync(join(dir, 'a-new.txt'), 'arrived\n')
    const under = () =>
      win.evaluate(
        ([px, py]) =>
          document.elementFromPoint(px, py)?.closest('[data-browse-path]')?.getAttribute('data-browse-path') ?? '',
        [x, y]
      )
    ok(await until(async () => /e-setup\.exe$/i.test(await under()), 8000), `the row under the pointer moved (${await under()})`)
    await win.mouse.down({ clickCount: 2 })
    await win.mouse.up({ clickCount: 2 })
    await nothing('a double-click whose second press found another row')
    rmSync(join(dir, 'a-new.txt'))
    await until(async () => (await listRow(win, 'a-new.txt').count()) === 0, 8000)
    await sleep(300)
    // And a double-click on a row that stayed is still an open.
    await listRow(win, 'e-setup.exe').dblclick()
    await once('a double-click on a row that stayed')

    /* ---------- a held key ---------- */
    await pick('e-setup.exe')
    await listRow(win, 'e-setup.exe').focus()
    await hold('Enter')
    await once('Enter held on the row')

    await listRow(win, 'e-setup.exe').click({ button: 'right' })
    await win.getByRole('menuitem', { name: 'Pin to Quick access', exact: true }).click()
    const pin = win.locator('.browse-places .quick-access-pin[data-quick-access-path$="\\\\e-setup.exe" i]')
    ok(await until(async () => (await pin.count()) === 1, 5000), 'the file is pinned')
    await pin.focus()
    await hold('Enter')
    await once('Enter held on the pin')
    await pin.click({ button: 'right' })
    await win.getByRole('menuitem', { name: 'Unpin from Quick access', exact: true }).click()
    await until(async () => (await pin.count()) === 0, 5000)
    await toList(win)

    /* ---------- the card's Open keeps no hold on the keyboard ---------- */
    await pane(true)
    await pick('e-setup.exe')
    ok(await until(async () => (await paneOpen().count()) === 1, 8000), 'the card in the pane has Open')
    await paneOpen().focus()
    await hold('Enter')
    await once('Enter held on Open')
    await paneOpen().click()
    await once('a click on Open')
    await win.keyboard.press('Space')
    await nothing('Space after a click on Open')
    await pane(false)

    /* ---------- a typed path leaves the keyboard on the list ---------- */
    await pick('n.txt')
    await typePath(win, setup)
    await once('the path in the address field')
    ok(
      await until(() => win.evaluate(() => !!document.activeElement?.closest('.browse-list')), 3000),
      `after a typed program the keyboard is on the list (${await win.evaluate(() => document.activeElement?.tagName)})`
    )
    ok(
      await until(async () => (await listRow(win, 'n.txt').getAttribute('aria-selected')) === 'true', 3000),
      'and the row that was selected still is'
    )

    /* ---------- a folder pin that is a file now ---------- */
    await listRow(win, 'gone.exe').click({ button: 'right' })
    await win.getByRole('menuitem', { name: 'Pin to Quick access', exact: true }).click()
    const stale = win.locator('.browse-places .quick-access-pin[data-quick-access-path$="\\\\gone.exe" i]')
    ok(await until(async () => (await stale.count()) === 1, 5000), 'the folder is pinned')
    rmSync(gone, { recursive: true, force: true })
    writeFileSync(gone, 'a program where the folder was\n')
    await sleep(1500)
    await stale.click()
    await nothing('one click on a folder pin that is a file now')
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

/** A FILE PRISM CANNOT SHOW OPENS THE WAY WINDOWS WOULD (#494; owner,
 *  2026-11-09: "it shoudl be possible to opena exe instalelr"). The rule worth
 *  the most here: only a deliberate open starts anything. Nothing is ever
 *  started: under --e2e the open route records the path and stops. */
export async function opensInWindowsScenario(fixtures) {
  console.log('a file Prism cannot show opens the way Windows would (#494)')
  const AdmZip = (await import('adm-zip')).default
  const dir = join(fixtures, 'opensinwindows')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const setup = join(dir, 'setup.exe')
  // Not a program: nothing here could run even if the route were reached.
  writeFileSync(setup, 'not really a program\n')
  copyFileSync(join(fixtures, 'two.png'), join(dir, 'a-one.png'))
  copyFileSync(join(fixtures, 'two.png'), join(dir, 'z-two.png'))
  const zip = new AdmZip()
  zip.addFile('inner.exe', Buffer.from('a member, not a program\n'))
  zip.addFile('other.txt', Buffer.from('beside it\n'))
  // Sorts after the photos, so the walk below goes from photo to photo.
  zip.writeZip(join(dir, 'zz-members.zip'))
  // The first file is out of the way in a folder of its own: a text file in
  // the walk would take Down for its caret.
  mkdirSync(join(dir, 'start'), { recursive: true })
  writeFileSync(join(dir, 'start', 'notes.txt'), 'the notes\n')
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'start', 'notes.txt'))
  let windowMode = false
  let held = 0
  const calls = () => app.evaluate(() => globalThis.__e2eOpenedFiles ?? [])
  /** Nothing new reached the open route, given a moment to. */
  const nothing = async (what) => {
    await sleep(500)
    const got = await calls()
    ok(got.length === held, `${what}: nothing is handed to Windows (${JSON.stringify(got.slice(held))})`)
    held = got.length
  }
  /** Exactly one more call, for that file. */
  const handed = async (what, path = setup) => {
    ok(await until(async () => (await calls()).length > held, 5000), `${what}: the file goes to Windows (${(await calls()).length - held} call(s))`)
    await sleep(300)
    const got = (await calls()).slice(held)
    ok(got.length === 1 && sameDir(got[0] ?? '', path), `${what}: one call, for that file (${JSON.stringify(got)})`)
    held += got.length
  }
  const inList = async () => (await win.locator(FOLDER_LIST).count()) > 0 && (await win.locator('.browse-viewer-toolbar').count()) === 0
  const pick = async (name) => {
    const box = await listRow(win, name).boundingBox()
    await listRow(win, name).click({ position: { x: 30, y: box.height / 2 } })
    await sleep(300)
  }
  const toggleBtn = () => win.locator('[data-testid="folder-browser"] button[aria-label="Preview pane"]').first()
  const pressed = async () => (await toggleBtn().getAttribute('aria-pressed')) === 'true'
  const pane = (on) => until(async () => {
    if ((await pressed()) !== on) await toggleBtn().click()
    await sleep(150)
    return (await pressed()) === on
  }, 3000)
  const CARD = /can.t show EXE files/
  const paneText = () => win.evaluate(() => document.querySelector('[data-browse-preview]')?.innerText ?? '')
  const paneOpen = () => win.locator('[data-browse-preview]').getByRole('button', { name: 'Open', exact: true })
  try {
    await explorerAt(win, dir)
    await pane(false)
    ok(await app.evaluate(() => Array.isArray(globalThis.__e2eOpenedFiles)), 'under --e2e the open route records instead of opening')

    /* ---------- NEVER: selecting, arrowing, previewing, walking ---------- */
    await pick('setup.exe')
    await nothing('a click on the row')
    await listRow(win, 'setup.exe').focus()
    await win.keyboard.press('ArrowDown')
    await win.keyboard.press('ArrowUp')
    await nothing('arrowing past it')

    await pane(true)
    await pick('setup.exe')
    ok(await until(async () => CARD.test(await paneText()), 8000), `the pane shows the card (${JSON.stringify((await paneText()).slice(0, 120))})`)
    await nothing('the preview pane on it')
    await listRow(win, 'setup.exe').focus()
    await win.keyboard.press('ArrowUp')
    await sleep(200)
    await win.keyboard.press('ArrowDown')
    await sleep(200)
    await nothing('arrowing past it with the pane open')
    ok(await until(async () => (await paneOpen().count()) === 1, 5000), 'the card in the pane has Open')
    await pane(false)

    await pickStyleSegment(win, 'preview-opens', 'Window')
    windowMode = true
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 10000 })
    await pick('setup.exe')
    await listRow(win, 'setup.exe').focus()
    await win.keyboard.press('Space')
    const wins = () => app.evaluate(() => globalThis.__e2ePreviewWindows?.() ?? [])
    const inWindow = () =>
      win.evaluate(() => {
        const w = window.__prismPreviewWindow
        return !w || w.closed ? '' : (w.document.querySelector('[data-preview-window-body]')?.textContent ?? '')
      })
    ok(await until(async () => (await wins()).length === 1, 5000), 'Space on the row opens the preview window')
    ok(await until(async () => CARD.test(await inWindow()), 8000), `the preview window shows the card (${JSON.stringify((await inWindow()).slice(0, 120))})`)
    await nothing('the preview window on it')
    await listRow(win, 'setup.exe').focus()
    await win.keyboard.press('Space')
    await until(async () => (await wins()).length === 0, 3000)
    await pickStyleSegment(win, 'preview-opens', 'Panel')
    windowMode = false
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 10000 })
    await pane(false)

    // Full view: a walk through the folder from the photo beside it.
    await listRow(win, 'a-one.png').dblclick()
    ok(await until(async () => (await win.locator('.browse-viewer-toolbar').count()) > 0, 8000), 'a photo opens in full view')
    const cdp = await win.context().newCDPSession(win)
    await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
    ok(await until(async () => (await viewing(win)) === 'a-one.png', 8000), `the walk starts on the photo (${await viewing(win)})`)
    await sleep(300)
    // Down walks the folder here, and setup.exe sorts before the last photo.
    const seen = []
    for (let i = 0; i < 8 && (await viewing(win)) !== 'z-two.png'; i++) {
      await win.keyboard.press('ArrowDown')
      await sleep(450)
      seen.push(await viewing(win))
    }
    ok((await viewing(win)) === 'z-two.png', `Down walks the folder past the file Prism cannot show (${JSON.stringify(seen)})`)
    await nothing('walking the folder in full view')
    await toList(win)

    /* ---------- ONE EACH: every deliberate open ---------- */
    await listRow(win, 'setup.exe').dblclick()
    await handed('a double-click')
    ok(await inList(), 'and the list stays where it is')
    ok(!CARD.test(await win.evaluate(() => document.body.innerText)), 'no card says Prism cannot show it')

    await pick('setup.exe')
    await listRow(win, 'setup.exe').focus()
    await win.keyboard.press('Enter')
    await handed('Enter')
    ok(await inList(), 'Enter: the list stays where it is')

    await listRow(win, 'setup.exe').click({ button: 'right' })
    await win.getByRole('menuitem', { name: /^Open\s*Enter$/ }).click()
    await handed("the menu's Open")

    await typePath(win, setup)
    await handed('the path in the address field')
    ok(await inList(), 'the address field: the list stays where it is')
    ok(!(await win.evaluate(() => document.body.innerText)).includes('cannot be opened'), 'and it reports no error')

    await pane(true)
    await pick('setup.exe')
    await until(async () => (await paneOpen().count()) === 1, 8000)
    await nothing('the pane again')
    if (await paneOpen().count()) await paneOpen().click()
    await handed('Open on the card')
    await pane(false)

    /* ---------- a pin: a click is not an open, a double-click is ---------- */
    await listRow(win, 'setup.exe').click({ button: 'right' })
    await win.getByRole('menuitem', { name: 'Pin to Quick access', exact: true }).click()
    const pin = win.locator('.browse-places .quick-access-pin[data-quick-access-path$="\\\\setup.exe" i]')
    ok(await until(async () => (await pin.count()) === 1, 5000), 'the file is pinned')
    await pin.click()
    await nothing('one click on the pin')
    ok(await inList(), 'one click on the pin stays in the list')
    await pin.dblclick()
    await handed('a double-click on the pin')
    await pin.click({ button: 'right' })
    await win.getByRole('menuitem', { name: 'Unpin from Quick access', exact: true }).click()
    await until(async () => (await pin.count()) === 0, 5000)
    await explorerAt(win, dir)

    /* ---------- search results are rows ---------- */
    const search = win.locator('[data-testid="browse-search-button"]')
    const popup = win.locator('[data-testid="browse-search-popup"]')
    const field = popup.locator('input[role="combobox"]')
    await search.click()
    await field.fill('setup')
    await field.press('Control+Enter')
    ok(await until(async () => (await win.locator('[data-testid="browse-search-status"]').count()) === 1 && (await listRow(win, 'setup.exe').count()) === 1, 15000), 'a search lists the file')
    await pick('setup.exe')
    await nothing('a click on a search result')
    await listRow(win, 'setup.exe').dblclick()
    await handed('a double-click on a search result')
    await win.locator('[data-testid="browse-search-clear"]').click()
    await until(async () => (await win.locator('[data-testid="browse-search-status"]').count()) === 0, 5000)

    /* ---------- a zip's member stays as it is ---------- */
    await inZip(win, join(dir, 'zz-members.zip'))
    await listRow(win, 'inner.exe').dblclick()
    ok(await until(async () => CARD.test(await win.evaluate(() => document.body.innerText)), 15000), 'a member is still the card')
    await nothing('a double-click on a member of a zip')
    ok((await win.getByRole('button', { name: 'Open', exact: true }).count()) === 0, 'and its card has no Open')
    ok((await win.getByRole('button', { name: 'Show the bytes', exact: true }).count()) === 1, 'it keeps Show the bytes')
  } finally {
    if (windowMode) await pickStyleSegment(win, 'preview-opens', 'Panel').catch(() => {})
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

/** FULL VIEW KEEPS THE LIST'S ORDER, AND A DOCUMENT KEEPS THE ARROWS (owner,
 *  2026-10-28: in an Excel sheet "the arrow keys up and down navigate files
 *  while you're in it which it should not", and in full view "up goes down
 *  and down goes up"). The list sorted by date: Down from its first row opens
 *  its second row, not the next name. A workbook in full view: Down scrolls
 *  it and never leaves it, focused or not. */
export async function docArrowsScenario(fixtures) {
  console.log('full view: the list order, and documents keep the arrows')
  const dir = join(fixtures, 'docarrows')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  // Names a, b, c; dates c (oldest), a, b (newest): by date, c then a then b.
  const PNG_BYTES = readFileSync(join(ROOT, 'build', 'icon.png'))
  const now = Date.now() / 1000
  for (const [n, age] of [['a.png', 200], ['b.png', 100], ['c.png', 300]]) {
    writeFileSync(join(dir, n), PNG_BYTES)
    utimesSync(join(dir, n), now - age, now - age)
  }
  // A workbook long enough to scroll.
  const XLSX = (await import('xlsx')).default ?? (await import('xlsx'))
  const rows = Array.from({ length: 400 }, (_, r) => [`row ${r + 1}`, r * 3, `note ${r}`])
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'One')
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows.slice(0, 50)), 'Two')
  // A buffer, then our own write: SheetJS 0.20's ES build has no fs of its own (#535).
  writeFileSync(join(dir, 'w.xlsx'), XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }))
  utimesSync(join(dir, 'w.xlsx'), now - 50, now - 50)
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'w.xlsx'))
  const scroller = () => win.evaluate(() => {
    const el = [...document.querySelectorAll('[data-doc-scroller]')].find((e) => e.getClientRects().length)
    return el ? Math.round(el.scrollTop) : null
  })
  try {
    // 1. The workbook in full view, nothing clicked: Down scrolls it.
    ok(await until(async () => (await win.locator('.p-sheet').count()) === 1, 20000), 'the workbook opens in full view')
    await sleep(600)
    for (let i = 0; i < 5; i += 1) {
      await win.keyboard.press('ArrowDown')
      await sleep(120)
    }
    await sleep(400)
    ok((await win.locator('.p-sheet').count()) === 1, 'Down without a click stays on the workbook')
    const top = await scroller()
    ok(top !== null && top > 0, `and scrolls it (${top} px)`)
    await win.keyboard.press('ArrowUp')
    await sleep(400)
    ok((await scroller()) < top, `Up scrolls it back (${await scroller()} px)`)

    // 2. The list by date, oldest first: Down from its first row is its second.
    await explorerAt(win, dir)
    const header = win.locator('[aria-label^="Sort by date modified"]')
    await header.click()
    await sleep(400)
    const order = await win.evaluate(() =>
      [...document.querySelectorAll('[data-testid="browse-list"] [data-browse-path]')].map((r) => r.getAttribute('data-browse-path').split(/[\\/]/).pop())
    )
    ok(order.join(',') === 'c.png,a.png,b.png,w.xlsx' || order.join(',') === 'w.xlsx,b.png,a.png,c.png', `the list is by date (${order.join(', ')})`)
    const first = order[0] === 'c.png' ? 'c.png' : 'b.png'
    const second = order[0] === 'c.png' ? 'a.png' : 'a.png'
    await win.locator(`[data-testid="browse-list"] [data-browse-path$="${first}"]`).dblclick()
    const shown = () => win.evaluate(() => [...document.querySelectorAll('img[alt]')].find((i) => i.getClientRects().length)?.getAttribute('alt') ?? '')
    ok(await until(async () => (await shown()) === first, 10000), `${first} opens in full view`)
    await win.keyboard.press('ArrowDown')
    ok(await until(async () => (await shown()) === second, 5000), `Down opens the list's next row, ${second} (${await shown()})`)
    await win.keyboard.press('ArrowUp')
    ok(await until(async () => (await shown()) === first, 5000), `Up comes back to ${first} (${await shown()})`)
  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

/* ---------- THE IMAGE PACK (#78, owner, 2026-11-01) ---------- */

/**
 * A camera's EXIF and a Display P3 ICC profile, spliced in after a real
 * JPEG's SOI: what a phone writes, built by hand (the unit tests'
 * `photoBytes.testkit.ts` in JS). Big-endian TIFF: IFD0 (Make, Model, the
 * Exif pointer), then the Exif IFD (exposure, f-number, ISO, focal length).
 */
function withCameraExif(jpeg) {
  const ascii = (s) => Buffer.from(s + '\0', 'latin1')
  const make = ascii('Canon')
  const model = ascii('Canon EOS R6')
  // IFD0 at 8: 3 entries; its strings follow it; the Exif IFD after them.
  const ifd0At = 8
  const ifd0Len = 2 + 3 * 12 + 4
  const makeAt = ifd0At + ifd0Len
  const modelAt = makeAt + make.length
  const exifAt = modelAt + model.length
  const exifLen = 2 + 4 * 12 + 4
  const ratAt = exifAt + exifLen // three rationals, 8 bytes each
  const t = Buffer.alloc(ratAt + 24)
  t.write('MM\0*', 0, 'latin1')
  t.writeUInt32BE(ifd0At, 4)
  const entry = (at, tag, type, count, value) => {
    t.writeUInt16BE(tag, at)
    t.writeUInt16BE(type, at + 2)
    t.writeUInt32BE(count, at + 4)
    if (type === 3) t.writeUInt16BE(value, at + 8)
    else t.writeUInt32BE(value, at + 8)
  }
  t.writeUInt16BE(3, ifd0At)
  entry(ifd0At + 2, 0x010f, 2, make.length, makeAt)
  entry(ifd0At + 14, 0x0110, 2, model.length, modelAt)
  entry(ifd0At + 26, 0x8769, 4, 1, exifAt)
  make.copy(t, makeAt)
  model.copy(t, modelAt)
  t.writeUInt16BE(4, exifAt)
  entry(exifAt + 2, 0x829a, 5, 1, ratAt) // 1/250
  entry(exifAt + 14, 0x829d, 5, 1, ratAt + 8) // f/1.8
  entry(exifAt + 26, 0x8827, 3, 1, 400) // ISO
  entry(exifAt + 38, 0x920a, 5, 1, ratAt + 16) // 50mm
  for (const [i, [n, d]] of [[1, 250], [18, 10], [50, 1]].entries()) {
    t.writeUInt32BE(n, ratAt + i * 8)
    t.writeUInt32BE(d, ratAt + i * 8 + 4)
  }
  // A version 2 ICC profile whose one tag is its name.
  const name = Buffer.from('Display P3\0', 'latin1')
  const icc = Buffer.alloc(144 + 12 + name.length)
  icc.writeUInt32BE(icc.length, 0)
  icc.writeUInt32BE(0x02100000, 8)
  icc.write('mntrRGB XYZ ', 12, 'latin1')
  icc.write('acsp', 36, 'latin1')
  icc.writeUInt32BE(1, 128)
  icc.write('desc', 132, 'latin1')
  icc.writeUInt32BE(144, 136)
  icc.writeUInt32BE(12 + name.length, 140)
  icc.write('desc', 144, 'latin1')
  icc.writeUInt32BE(name.length, 152)
  name.copy(icc, 156)
  const seg = (marker, body) => {
    const h = Buffer.alloc(4)
    h.writeUInt16BE(marker, 0)
    h.writeUInt16BE(body.length + 2, 2)
    return Buffer.concat([h, body])
  }
  return Buffer.concat([
    jpeg.subarray(0, 2),
    seg(0xffe1, Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), t])),
    seg(0xffe2, Buffer.concat([Buffer.from('ICC_PROFILE\0', 'latin1'), Buffer.from([1, 1]), icc])),
    jpeg.subarray(2)
  ])
}

/** The card, when one is on screen (the preview pane's included). */
const photoCard = (win) =>
  win.evaluate(() => {
    // The front viewer's: a warm tab behind it is inert, and draws its card too.
    const el = [...document.querySelectorAll('[data-photo-info]')].find((e) => e.getClientRects().length && !e.closest('[inert]'))
    if (!el) return null
    const rows = Object.fromEntries(
      [...el.querySelectorAll('[data-photo-info-row]')].map((r) => [r.getAttribute('data-photo-info-row'), r.querySelector('dd')?.textContent ?? ''])
    )
    return {
      state: el.getAttribute('data-photo-info'),
      line: el.querySelector('[data-photo-info-line]')?.textContent ?? '',
      none: el.querySelector('[data-photo-info-none]')?.textContent ?? '',
      rows
    }
  })
const photoInfoStored = (win) => win.evaluate(() => localStorage.getItem('prism.photoInfo'))

/** The picture's right-click menu, its rows' labels. */
async function imageMenuRows(win) {
  const layer = win.locator('[data-image-layer]').first()
  await layer.click({ button: 'right' })
  await win.waitForSelector('[role="menu"]', { timeout: 5000 })
  return win.locator('[role="menu"] [role="menuitem"]').evaluateAll((els) => els.map((e) => (e.textContent ?? '').trim()))
}

/**
 * THE I KEY'S PHOTO INFO CARD (#78; owner, 2026-11-01, the image pack spec
 * approved as recommended). A JPEG with a camera's EXIF and a Display P3
 * profile: I shows the card with its rows; Down to a PNG with none, the card
 * stays and says so; I hides it; the picture menu's Photo info row toggles
 * it; typing in a field never toggles it; with the Explorer list focused and
 * no name taking the letter, I toggles it in the preview pane; with two
 * picture tabs open I toggles it once, and a held I counts once; a comic page
 * (no file of its own) offers no row and I does nothing.
 */
export async function photoInfoKeyScenario(fixtures) {
  console.log('the I key photo info card (#78)')
  if (!HAS_FFMPEG) {
    console.log(`  (no ffmpeg found (tried ${FFMPEG}), so there is no JPEG to put EXIF in: skipped)`)
    return
  }
  const dir = join(fixtures, 'photoinfo')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const raw = join(dir, 'raw.jpg')
  execFileSync(FFMPEG, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x240', '-frames:v', '1', raw], { windowsHide: true, stdio: 'ignore' })
  writeFileSync(join(dir, 'cam.jpg'), withCameraExif(readFileSync(raw)))
  rmSync(raw, { force: true })
  writeFileSync(join(dir, 'plain.png'), clearPng())
  // The arrows step every file in the folder: the PNG comes straight after
  // the JPEG, the text file last.
  writeFileSync(join(dir, 'z-notes.txt'), 'beside the photos\n')
  copyFileSync(join(fixtures, 'comics', 'story.cbz'), join(dir, 'story.cbz'))
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'cam.jpg'))
  try {
    await win.waitForSelector('[data-image-layer] img', { timeout: 15000 })
    await sleep(500)
    ok((await photoCard(win)) === null, 'no card until asked')

    // 1. I shows it, with what the camera wrote.
    await win.keyboard.press('i')
    const card = await until(async () => {
      const c = await photoCard(win)
      return c?.state === 'ready' && c.rows.Camera ? c : null
    }, 8000)
    ok(card?.rows.Camera === 'Canon EOS R6', `I shows the card with the camera (${card?.rows.Camera})`)
    ok(card?.rows.Exposure === '1/250s  f/1.8  ISO 400  50mm', `and the exposure (${card?.rows.Exposure})`)
    ok(card?.rows.Colour === 'Display P3', `and the colour profile's name (${card?.rows.Colour})`)
    ok(/^320 × 240 · 0\.1 MP · [\d.]+ (KB|B)$/.test(card?.line ?? ''), `the pixels line (${card?.line})`)
    const box = await win.evaluate(() => {
      const c = document.querySelector('[data-photo-info]')?.getBoundingClientRect()
      const s = document.querySelector('[data-image-layer]')?.parentElement?.getBoundingClientRect()
      return c && s ? { right: s.right - c.right, top: c.top - s.top } : null
    })
    ok(!!box && box.right >= 0 && box.right < 40 && box.top >= 0 && box.top < 40, `it sits in the stage's top-right corner (${JSON.stringify(box)})`)
    ok((await photoInfoStored(win)) === '1', 'and is remembered')
    await win.screenshot({ path: join(SHOTS, 'photo-info.png') })

    // 2. Down to a PNG with no camera data: the card stays and says so.
    await win.keyboard.press('ArrowDown')
    ok(await until(async () => (await viewing(win)).includes('plain.png'), 8000), 'Down steps to the PNG')
    const none = await until(async () => {
      const c = await photoCard(win)
      return c?.state === 'ready' && c.none ? c : null
    }, 8000)
    ok(none?.none === 'No camera details in this file', `the card stays and says there is nothing (${none?.none})`)
    ok(!!none && !('Camera' in none.rows), 'with no camera row from the last photo')
    ok(/^64 × 64 · /.test(none?.line ?? ''), `and this picture's pixels (${none?.line})`)

    // 3. I hides it.
    await win.keyboard.press('i')
    ok(await until(async () => (await photoCard(win)) === null, 3000), 'I again hides it')
    ok((await photoInfoStored(win)) === '0', 'and that is remembered too')

    // 4. The menu's row: present, unticked, and it toggles.
    let rows = await imageMenuRows(win)
    ok(rows.includes('Photo info'), `the picture's menu has Photo info (${rows.join(', ')})`)
    ok(rows.indexOf('Photo info') === rows.indexOf('Rotate') + 1, 'right after Rotate')
    await win.locator('[role="menu"] [role="menuitem"]:has-text("Photo info")').click()
    ok(await until(async () => (await photoCard(win)) !== null, 3000), 'the row turns the card on')
    const ticked = async () => {
      await win.locator('[data-image-layer]').first().click({ button: 'right' })
      await win.waitForSelector('[role="menu"]', { timeout: 5000 })
      const t = await win.locator('[role="menu"] [role="menuitem"]:has-text("Photo info") svg').count()
      return t
    }
    ok((await ticked()) === 1, 'and wears a tick while it is on')
    await win.locator('[role="menu"] [role="menuitem"]:has-text("Photo info")').click()
    ok(await until(async () => (await photoCard(win)) === null, 3000), 'picked again it turns the card off')

    // 5. Never while typing: the Explorer's address field takes the letter.
    await toList(win)
    await win.locator('[data-testid="browse-edit-path"]').click()
    const field = win.locator('.browse-path-form input')
    await field.waitFor({ timeout: 5000 })
    await field.press('End')
    await field.press('i')
    await sleep(300)
    ok((await photoInfoStored(win)) === '0', 'I typed in a field does not toggle the card')
    await win.keyboard.press('Escape')

    // 6. The Explorer list focused, cam.jpg previewed: no name starts with
    // "i", so the list's type-to-jump does not take the letter and the
    // viewer gets it, as R and F do (decision recorded in features.md).
    // The pane is opened if this profile has it shut, and shut again after.
    const paneShut = (await win.locator('.folder-browser[data-preview], .folder-browser [data-preview]').count()) === 0
    if (paneShut) await win.locator('.folder-browser button[aria-label="Preview pane"]').click()
    await listRow(win, 'cam.jpg').click()
    await sleep(800)
    const listHasFocus = await win.evaluate(() => !!document.activeElement?.closest('[data-testid="browse-list"]'))
    await win.keyboard.press('i')
    const inPreview = await until(async () => {
      const c = await photoCard(win)
      return c?.rows.Camera ? c : null
    }, 8000)
    ok(listHasFocus && !!inPreview, `with the list focused, I shows the card on the previewed photo (focus in list ${listHasFocus})`)
    await win.screenshot({ path: join(SHOTS, 'photo-info-preview.png') })
    await win.keyboard.press('i')
    ok(await until(async () => (await photoCard(win)) === null, 3000), 'and I hides it again')
    if (paneShut) await win.locator('.folder-browser button[aria-label="Preview pane"]').click()

    // 6b. Two picture tabs (review, 2026-11-01): every mounted picture
    // listens on the window and up to four stay mounted, so with two the
    // setting flipped twice and I did nothing. Tab 1 views cam.jpg, tab 2
    // plain.png; I on tab 2 toggles once. A held I (a key repeat) counts once.
    const tabSel = '[role="tablist"] [data-tab-role]:not([data-pinned]) [role="tab"]'
    const tabsBefore = await win.locator(tabSel).count()
    const firstTab = await win.locator(tabSel).evaluateAll((els) => els.findIndex((e) => e.getAttribute('aria-selected') === 'true'))
    await listRow(win, 'plain.png').click({ button: 'right' })
    await win.waitForSelector('[role="menu"]', { timeout: 5000 })
    await win.locator('[role="menuitem"]:has-text("Open in new tab")').click()
    ok(await until(async () => (await win.locator(tabSel).count()) === tabsBefore + 1, 5000), 'plain.png opens in a second tab')
    await win.locator(tabSel).nth(firstTab).click()
    await viewFile(win, 'cam.jpg')
    await win.locator(tabSel).last().click()
    ok(await until(async () => (await viewing(win)).includes('plain.png'), 8000), 'the second tab shows plain.png')
    await sleep(500)
    const pictures = await win.locator('[data-image-layer]').count()
    ok(pictures >= 2, `two pictures are mounted (${pictures})`)
    await win.keyboard.press('i')
    const two = await until(async () => {
      const c = await photoCard(win)
      return c?.state === 'ready' ? c : null
    }, 8000)
    ok(!!two && /^64 × 64 · /.test(two.line), `with two picture tabs, I shows the card on the one in front (${two?.line})`)
    ok((await photoInfoStored(win)) === '1', 'and the setting flipped once, to on')
    await win.keyboard.down('i')
    await win.keyboard.down('i')
    await win.keyboard.down('i')
    await win.keyboard.up('i')
    ok(await until(async () => (await photoCard(win)) === null, 3000), 'a held I hides it')
    await sleep(300)
    ok((await photoInfoStored(win)) === '0', `and the repeats did not flip it back (${await photoInfoStored(win)})`)
    await win.locator('[role="tablist"] [aria-label^="Close"]').last().click()
    ok(await until(async () => (await win.locator(tabSel).count()) === tabsBefore, 5000), 'the second tab closes')

    // 7. A comic page has no file of its own: no row, and I does nothing.
    await viewFile(win, 'story.cbz', 30000)
    await win.waitForSelector('[data-image-layer] img', { timeout: 20000 })
    await sleep(500)
    rows = await imageMenuRows(win)
    ok(!rows.includes('Photo info') && rows.includes('Rotate'), `a comic page's menu has no Photo info (${rows.join(', ')})`)
    await win.keyboard.press('Escape')
    await win.keyboard.press('i')
    await sleep(500)
    ok((await photoCard(win)) === null && (await photoInfoStored(win)) === '0', 'and I does nothing there')
  } finally {
    // The profile is shared: leave the card off for the scenarios after.
    await win.evaluate(() => localStorage.setItem('prism.photoInfo', '0')).catch(() => {})
    await app.close()
  }
}

/**
 * SAVE A COPY, TIDIED (#78; owner, 2026-11-01). A transparent PNG saved as
 * JPEG and as PNG through `PRISM_E2E_SAVE_TO` (never a native dialog): the
 * dialog would have opened in the photo's own folder with its name, the files
 * land, the JPEG's transparent corner is white, and the note names the file.
 * A read-only target says "Could not save the copy"; the photo itself as the
 * target is refused and left untouched; a cancel says nothing.
 */
export async function imageSaveCopyScenario(fixtures) {
  console.log('Save a copy (#78)')
  const dir = join(fixtures, 'savecopy')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const src = join(dir, 'clear.png')
  writeFileSync(src, clearPng())
  const srcBytes = readFileSync(src)
  writeFileSync(join(dir, 'notes.txt'), 'beside the picture\n')
  const ro = join(dir, 'locked.jpg')
  writeFileSync(ro, 'read-only')
  chmodSync(ro, 0o444)
  const { app, win } = await launchWith(NO_INDEX, src)
  const saveTo = (p) =>
    app.evaluate((_e, to) => {
      process.env.PRISM_E2E_SAVE_TO = to
    }, p)
  const asked = () => app.evaluate(() => globalThis.__e2eSaveDialog?.defaultPath ?? null)
  const note = () => win.locator('[data-toast]').first().textContent({ timeout: 200 }).catch(() => null)
  const save = async (format) => {
    await app.evaluate(() => {
      globalThis.__e2eSaveDialog = undefined
    })
    await win.locator('[data-image-layer]').first().click({ button: 'right' })
    await win.waitForSelector('[role="menu"]', { timeout: 5000 })
    await win.locator('[role="menu"] [role="menuitem"]:has-text("Save a copy")').hover()
    const item = win.locator('[role="menuitem"]').filter({ hasText: new RegExp(`^${format}$`) })
    if (!(await until(async () => (await item.count()) === 1, 4000))) {
      const seen = await win.locator('[role="menuitem"]').evaluateAll((els) => els.map((e) => `${(e.textContent ?? '').trim()}${e.disabled ? ' (disabled)' : ''}`))
      console.log(`  (no ${format} row; the menu shows: ${seen.join(', ')})`)
    }
    await item.click({ timeout: 5000 })
  }
  const noteGone = () => until(async () => (await note()) === null, 5000)
  try {
    await win.waitForSelector('[data-image-layer] img', { timeout: 15000 })
    await sleep(500)

    // JPEG: the photo's folder and name, the file, a white corner, the name in the note.
    const jpg = join(dir, 'out.jpg')
    await saveTo(jpg)
    await save('JPEG')
    const said = await until(async () => {
      const n = await note()
      return n && n.startsWith('Saved') ? n : null
    }, 8000)
    ok(said === 'Saved out.jpg', `the note names the saved file (${said})`)
    ok((await asked()) === join(dir, 'clear.jpg'), `the dialog would open in the photo's folder with its name (${await asked()})`)
    ok(existsSync(jpg) && readFileSync(jpg).subarray(0, 2).equals(Buffer.from([0xff, 0xd8])), 'the JPEG is on disk')
    if (HAS_FFMPEG) {
      const corner = execFileSync(FFMPEG, ['-loglevel', 'error', '-i', jpg, '-vf', 'format=rgb24,crop=1:1:0:0', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { windowsHide: true })
      ok(corner.length === 3 && [...corner].every((v) => v > 240), `the transparent corner is white in the JPEG (${[...corner]})`)
    }
    await noteGone()

    // PNG: same folder; the same format would be the photo itself, so "copy".
    const png = join(dir, 'out.png')
    await saveTo(png)
    await save('PNG')
    ok((await until(async () => ((await note()) === 'Saved out.png' ? true : null), 8000)) === true, 'the PNG note names it')
    ok((await asked()) === join(dir, 'clear copy.png'), `the PNG's suggested name is not the photo's own (${await asked()})`)
    ok(existsSync(png) && readFileSync(png).subarray(1, 4).toString('latin1') === 'PNG', 'the PNG is on disk')
    await noteGone()

    // #474 (owner, 2026-11-01): the Explorer's five formats here too. WebP,
    // AVIF and JPEG XL are made in main from the canvas's PNG, alpha kept.
    for (const [label, ext, magic] of [
      ['WebP', 'webp', (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP'],
      ['AVIF', 'avif', (b) => b.subarray(4, 12).toString('latin1') === 'ftypavif'],
      ['JPEG XL', 'jxl', (b) => (b[0] === 0xff && b[1] === 0x0a) || b.subarray(4, 8).toString('latin1') === 'JXL ']
    ]) {
      const to = join(dir, `out.${ext}`)
      await saveTo(to)
      await save(label)
      ok((await until(async () => ((await note()) === `Saved out.${ext}` ? true : null), 20000)) === true, `the ${label} note names it (${await note()})`)
      ok((await asked()) === join(dir, `clear.${ext}`), `the ${label} dialog would open on clear.${ext} (${await asked()})`)
      ok(existsSync(to) && magic(readFileSync(to)), `the ${label} is on disk, and is one`)
      if (HAS_FFMPEG && existsSync(to)) {
        const facts = probeCopy(to)
        ok(ext === 'avif' ? facts.length === 2 : /a/.test(facts[0].split(',')[2] ?? ''), `the ${label} keeps the alpha (${facts.join(' | ')})`)
      }
      await noteGone()
    }

    // A read-only target: the failure is said.
    await saveTo(ro)
    await save('JPEG')
    const failed = await until(async () => (await note()) ?? null, 8000)
    ok(failed === 'Could not save the copy', `a write that fails says so (${failed})`)
    ok(readFileSync(ro, 'utf8') === 'read-only', 'and the file there is untouched')
    await noteGone()

    // The photo itself: refused, untouched.
    await saveTo(src)
    await save('PNG')
    const refused = await until(async () => (await note()) ?? null, 8000)
    ok(refused === 'A copy cannot replace the original', `the photo itself is refused (${refused})`)
    ok(readFileSync(src).equals(srcBytes), 'and the original is untouched')
    await noteGone()

    // A cancel says nothing.
    await saveTo('')
    await save('JPEG')
    await sleep(1200)
    ok((await note()) === null, 'a cancel says nothing')
    await win.screenshot({ path: join(SHOTS, 'save-copy.png') })
  } finally {
    await app.evaluate(() => {
      delete process.env.PRISM_E2E_SAVE_TO
    }).catch(() => {})
    await app.close()
    chmodSync(ro, 0o666)
  }
}

/* ---------- SAVE COPIES AS (#474, owner 2026-11-01) ---------- */

const FFPROBE = FFMPEG.replace(/ffmpeg(\.exe)?$/i, 'ffprobe$1')

/** A JPEG with an EXIF orientation (6: turn right) and a maker's name, the
 *  shape a phone writes, so the copies can be checked for both. */
function withOrientationExif(jpeg, orientation, make) {
  const name = Buffer.from(make + '\0', 'latin1')
  const ifdLen = 2 + 2 * 12 + 4
  const t = Buffer.alloc(8 + ifdLen + name.length)
  t.write('II*\0', 0, 'latin1')
  t.writeUInt32LE(8, 4)
  t.writeUInt16LE(2, 8)
  t.writeUInt16LE(0x010f, 10) // Make, ASCII
  t.writeUInt16LE(2, 12)
  t.writeUInt32LE(name.length, 14)
  t.writeUInt32LE(8 + ifdLen, 18)
  t.writeUInt16LE(0x0112, 22) // Orientation, SHORT
  t.writeUInt16LE(3, 24)
  t.writeUInt32LE(1, 26)
  t.writeUInt16LE(orientation, 30)
  t.writeUInt32LE(0, 34)
  name.copy(t, 8 + ifdLen)
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), t])
  const head = Buffer.alloc(4)
  head.writeUInt16BE(0xffe1, 0)
  head.writeUInt16BE(body.length + 2, 2)
  return Buffer.concat([jpeg.subarray(0, 2), head, body, jpeg.subarray(2)])
}

/** ffprobe's facts of a copy: its streams' size and pixel format. */
const probeCopy = (file) =>
  execFileSync(FFPROBE, ['-v', 'error', '-show_entries', 'stream=width,height,pix_fmt', '-of', 'csv=p=0', file], { windowsHide: true })
    .toString()
    .trim()
    .split(/\r?\n/)

/** The Explorer at `dir`, these rows marked (Ctrl+click), right-click, Save
 *  copies as, `label`. */
async function saveCopiesOf(win, names, label) {
  const row = (n) => win.locator(`[data-testid="browse-list"] [data-browse-path$="\\\\${n}" i]`).first()
  await row(names[0]).locator('.browse-name-text').click()
  for (const n of names.slice(1)) await row(n).locator('.browse-name-text').click({ modifiers: ['Control'] })
  await sleep(250)
  await row(names[0]).locator('.browse-name-text').click({ button: 'right' })
  await win.waitForSelector('[role="menu"]', { timeout: 5000 })
  await win.locator('[role="menu"] [role="menuitem"]:has-text("Save copies as")').hover()
  const item = win.locator('[role="menuitem"]').filter({ hasText: new RegExp(`^${label}$`) })
  await until(async () => (await item.count()) === 1, 4000)
  await item.click({ timeout: 5000 })
}

const jobNote = (win) => win.locator('[data-job-note]').first().textContent({ timeout: 200 }).catch(() => null)
const marked = (win) =>
  win.evaluate(() =>
    [...document.querySelectorAll('[data-testid="browse-list"] [data-browse-path][aria-selected="true"]')].map(
      (r) => /[^\\]*$/.exec(r.getAttribute('data-browse-path') ?? '')?.[0]
    )
  )
/** Prism's job folders left in temp (`prism-copies-*`). */
const copiesTemps = () => readdirSync(tmpdir()).filter((n) => n.startsWith('prism-copies-'))

/**
 * SAVE COPIES AS, EVERY FORMAT (#474; owner, 2026-11-01): a clear PNG, a
 * phone JPEG turned by its EXIF and carrying a maker's name, and a text file,
 * marked in the Explorer and saved as JPEG, PNG, WebP, AVIF and JPEG XL. Each
 * copy is next to its original, under the format's extension, with its alpha
 * where the format has one (JPEG: on white), standing the way the viewer
 * shows it, and with no EXIF. A taken name becomes "name (2)" and the file
 * there is untouched; the text file is skipped and the done note says so;
 * what landed is what the list marks. Nothing is left in temp.
 */
export async function batchCopiesScenario(fixtures) {
  console.log('Save copies as, every format (#474)')
  if (!HAS_FFMPEG) {
    console.log('  (no ffmpeg: skipped)')
    return
  }
  const dir = join(fixtures, 'batchcopies')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'clear.png'), clearPng())
  const plain = join(dir, 'plain.jpg')
  execFileSync(FFMPEG, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x3060c0:s=200x100', '-frames:v', '1', plain], { windowsHide: true })
  writeFileSync(join(dir, 'phone.jpg'), withOrientationExif(readFileSync(plain), 6, 'SecretCam'))
  rmSync(plain)
  writeFileSync(join(dir, 'notes.txt'), 'not a picture\n')
  // A name the JPEG copy would take, already there.
  writeFileSync(join(dir, 'clear.jpg'), 'someone else\'s file')
  const tempsBefore = copiesTemps().length
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'notes.txt'))
  try {
    await explorerAt(win, dir)
    // The JPEG of phone.jpg would be phone.jpg itself: "phone (2).jpg".
    const formats = [
      ['JPEG', 'jpg', 'clear (2).jpg', 'phone (2).jpg'],
      ['PNG', 'png', 'clear (2).png', 'phone.png'],
      ['WebP', 'webp', 'clear.webp', 'phone.webp'],
      ['AVIF', 'avif', 'clear.avif', 'phone.avif'],
      ['JPEG XL', 'jxl', 'clear.jxl', 'phone.jxl']
    ]
    for (const [label, ext, clearName, phoneName] of formats) {
      await saveCopiesOf(win, ['clear.png', 'phone.jpg', 'notes.txt'], label)
      const note = await until(async () => {
        const n = await jobNote(win)
        return n && n.startsWith('Saved') ? n : null
      }, 60000)
      ok(note === 'Saved 2 copies, 1 skipped (not pictures)', `${label}: the done note (${note})`)
      const clear = join(dir, clearName)
      const phone = join(dir, phoneName)
      ok(existsSync(clear) && existsSync(phone), `${label}: both copies are next to their originals (${clearName}, ${phoneName})`)
      if (!existsSync(clear) || !existsSync(phone)) continue
      const clearFacts = probeCopy(clear)
      const phoneFacts = probeCopy(phone)
      // The phone photo is 200x100 turned right by its EXIF: the copy stands 100x200.
      ok(phoneFacts[0].startsWith('100,200'), `${label}: the copy stands as the viewer shows it (${phoneFacts[0]})`)
      ok(!readFileSync(phone).includes('SecretCam'), `${label}: no EXIF in the copy (the maker's name is gone)`)
      ok(!readFileSync(phone).includes(Buffer.from('Exif\0', 'latin1')), `${label}: no Exif block at all`)
      if (ext === 'jpg') {
        const corner = execFileSync(FFMPEG, ['-loglevel', 'error', '-i', clear, '-vf', 'format=rgb24,crop=1:1:0:0', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { windowsHide: true })
        ok([...corner].every((v) => v > 240), `JPEG: the clear corner is white (${[...corner]})`)
        ok(readFileSync(join(dir, 'clear.jpg'), 'utf8') === 'someone else\'s file', 'JPEG: the taken name\'s file is untouched')
        ok(readFileSync(join(dir, 'phone.jpg')).includes('SecretCam'), 'JPEG: and so is the original phone.jpg')
      } else if (ext === 'avif') {
        // AVIF carries alpha as a second, grey picture.
        ok(clearFacts.length === 2 && /gray/.test(clearFacts[1]), `AVIF: the alpha is its second picture (${clearFacts.join(' | ')})`)
        ok(phoneFacts.length === 1, `AVIF: an opaque photo has none (${phoneFacts.join(' | ')})`)
      } else {
        ok(/a|pal8/.test(clearFacts[0].split(',')[2] ?? ''), `${label}: the alpha is kept (${clearFacts[0]})`)
      }
      if (ext === 'png') ok(readFileSync(join(dir, 'clear.png')).equals(clearPng()), 'PNG: the original is untouched (its copy is "clear (2).png")')
      const marks = await until(async () => {
        const m = await marked(win)
        return m.length === 2 ? m : null
      }, 10000)
      ok(
        !!marks && marks.includes(clearName) && marks.includes(phoneName),
        `${label}: the list marks what landed (${marks ?? (await marked(win))})`
      )
      if (ext === 'jpg') await win.screenshot({ path: join(SHOTS, 'save-copies-done.png') })
      ok(await until(async () => (await jobNote(win)) === null, 10000), `${label}: the note goes by itself`)
    }
    ok(copiesTemps().length === tempsBefore, `nothing is left in temp (${copiesTemps().join(', ')})`)
  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * SAVE COPIES AS, FROM AN IPHONE'S HEIC (#474; owner, 2026-11-01: "the real
 * fix for 400 iPhone HEICs"; review the same day: the HEIC route had no test
 * anywhere). Two HEICs (`assets/gradient.heic`, which carries an EXIF maker
 * "SecretCam"), an SVG and a text file, marked and saved as JPEG: both HEICs
 * get a JPEG beside them at their own size with no EXIF; the SVG is a picture
 * no copy can be made of ("could not be read"), the text file is not a
 * picture; and the job folder, which held the decoded JPEGs, is gone.
 */
export async function batchCopiesHeicScenario(fixtures) {
  console.log('Save copies as, from HEIC (#474)')
  if (!HAS_FFMPEG) {
    console.log('  (no ffmpeg: skipped)')
    return
  }
  const dir = join(fixtures, 'batchcopies-heic')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const heic = readFileSync(join(HERE, 'assets', 'gradient.heic'))
  ok(heic.includes('SecretCam'), 'the HEIC fixture carries its EXIF maker')
  writeFileSync(join(dir, 'IMG_0412.HEIC'), heic)
  writeFileSync(join(dir, 'IMG_0413.heic'), heic)
  writeFileSync(join(dir, 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>')
  writeFileSync(join(dir, 'notes.txt'), 'not a picture\n')
  const tempsBefore = copiesTemps().length
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'notes.txt'))
  try {
    await explorerAt(win, dir)
    const started = Date.now()
    await saveCopiesOf(win, ['IMG_0412.HEIC', 'IMG_0413.heic', 'logo.svg', 'notes.txt'], 'JPEG')
    const note = await until(async () => {
      const n = await jobNote(win)
      return n && n.startsWith('Saved') ? n : null
    }, 60000)
    console.log(`  2 HEICs as JPEG in ${((Date.now() - started) / 1000).toFixed(1)} s`)
    ok(note === 'Saved 2 copies, 1 could not be read, 1 skipped (not pictures)', `the done note (${note})`)
    for (const name of ['IMG_0412.jpg', 'IMG_0413.jpg']) {
      const copy = join(dir, name)
      ok(existsSync(copy), `${name} is beside its HEIC`)
      if (!existsSync(copy)) continue
      const facts = probeCopy(copy)
      ok(facts[0].startsWith('640,480'), `${name}: the HEIC's own size (${facts[0]})`)
      ok(!readFileSync(copy).includes('SecretCam'), `${name}: no EXIF maker in the copy`)
      ok(!readFileSync(copy).includes(Buffer.from('Exif\0', 'latin1')), `${name}: no Exif block at all`)
      // The gradient's top-left is dark, its right edge red: a real decode.
      const px = execFileSync(FFMPEG, ['-loglevel', 'error', '-i', copy, '-vf', 'crop=1:1:639:0,format=rgb24', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { windowsHide: true })
      ok(px[0] > 200 && px[1] < 60, `${name}: the picture is the HEIC's (top-right ${[...px]})`)
    }
    ok(readFileSync(join(dir, 'IMG_0412.HEIC')).equals(heic), 'the HEIC itself is untouched')
    // The decoded JPEGs live in the job's folder (each one dropped as soon as
    // its copy is made: copyJobs.test.ts), so the folder gone is all of them gone.
    ok(await until(() => copiesTemps().length === tempsBefore, 10000), `no job folder, so no decoded JPEG, is left in temp (${copiesTemps().join(', ')})`)
  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * SAVE COPIES AS, A REAL-SIZE BATCH (#474: "measure on 20+ real-size photos
 * that the job never freezes the UI"). 24 photos of 4032x3024 (a phone's 12
 * MP, noisy so they weigh what photos weigh), Ctrl+A, JPEG XL. While it runs
 * the page's frames and main's answers are timed: neither may stall. Then
 * the same folder as AVIF, Cancel part way: the copies made stay, no more
 * come, the note says it stopped, and nothing is left in temp.
 *
 * REAL PHOTOS (review, 2026-11-01: generated frames are not photos): with
 * PRISM_E2E_COPIES_PHOTOS naming a folder, its pictures (JPEG, HEIC, any
 * kind) are the batch instead, copied in as IMG_01.<ext> and on. Nothing of
 * them is kept or shown; the folder is removed after.
 */
export async function batchCopiesLoadScenario(fixtures) {
  console.log('Save copies as, 24 real-size photos and Cancel (#474)')
  if (!HAS_FFMPEG) {
    console.log('  (no ffmpeg: skipped)')
    return
  }
  const dir = join(fixtures, 'batchcopies-load')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const given = process.env.PRISM_E2E_COPIES_PHOTOS
  if (given) {
    const pics = readdirSync(given).filter((n) => /\.(jpe?g|heic|heif|png|webp|tiff?)$/i.test(n)).sort()
    pics.forEach((n, i) => copyFileSync(join(given, n), join(dir, `IMG_${String(i + 1).padStart(2, '0')}${n.slice(n.lastIndexOf('.')).toLowerCase()}`)))
  } else
    execFileSync(
      FFMPEG,
      ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=4032x3024:r=1,noise=alls=24:allf=t', '-frames:v', '24', '-q:v', '3', join(dir, 'IMG_%02d.jpg')],
      { windowsHide: true }
    )
  writeFileSync(join(dir, 'notes.txt'), 'not a picture\n')
  const photos = readdirSync(dir).filter((n) => n.startsWith('IMG_'))
  const first = photos.sort()[0]
  const mb = photos.reduce((n, f) => n + statSync(join(dir, f)).size, 0) / 1048576
  console.log(`  ${photos.length} photos, ${mb.toFixed(0)} MB`)
  const tempsBefore = copiesTemps().length
  const { app, win } = await launchWith(NO_INDEX, join(dir, 'notes.txt'))
  const copies = (ext) => readdirSync(dir).filter((n) => n.endsWith(`.${ext}`))
  const markAll = async (label) => {
    const row = win.locator(`[data-testid="browse-list"] [data-browse-path$="\\\\${first}" i]`).first()
    await row.locator('.browse-name-text').click()
    await win.keyboard.press('Control+a')
    await sleep(300)
    await row.locator('.browse-name-text').click({ button: 'right' })
    await win.waitForSelector('[role="menu"]', { timeout: 5000 })
    await win.locator('[role="menu"] [role="menuitem"]:has-text("Save copies as")').hover()
    const item = win.locator('[role="menuitem"]').filter({ hasText: new RegExp(`^${label}$`) })
    await until(async () => (await item.count()) === 1, 4000)
    await item.click({ timeout: 5000 })
  }
  try {
    await explorerAt(win, dir)
    // The page's longest frame while the job runs.
    await win.evaluate(() => {
      const w = window
      w.__frames = { max: 0, n: 0, last: performance.now(), on: true }
      const tick = (t) => {
        const f = w.__frames
        if (!f.on) return
        f.max = Math.max(f.max, t - f.last)
        f.n += 1
        f.last = t
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    const started = Date.now()
    await markAll('JPEG XL')
    // Main's longest answer, asked every 50 ms while the job runs.
    let mainMax = 0
    let note = null
    while (Date.now() - started < 240000) {
      const t = Date.now()
      await app.evaluate(() => 1)
      mainMax = Math.max(mainMax, Date.now() - t)
      note = await jobNote(win)
      if (note) break
      await sleep(50)
    }
    const took = (Date.now() - started) / 1000
    const { frameMax, frames } = await win.evaluate(() => {
      window.__frames.on = false
      return { frameMax: Math.round(window.__frames.max), frames: window.__frames.n }
    })
    ok(frames > took * 10, `the page drew all along (${frames} frames)`)
    console.log(`  JPEG XL: ${photos.length} copies in ${took.toFixed(1)} s; longest frame ${frameMax} ms, longest main answer ${mainMax} ms`)
    ok(note === `Saved ${photos.length} copies, 1 skipped (not pictures)`, `the done note (${note})`)
    ok(copies('jxl').length === photos.length, `every photo has its copy (${copies('jxl').length})`)
    ok(frameMax < 250, `the page never froze while it ran (longest frame ${frameMax} ms)`)
    ok(mainMax < 250, `nor main (longest answer ${mainMax} ms)`)
    ok(await until(async () => (await jobNote(win)) === null, 10000), 'the note goes')

    // AVIF, then Cancel once a few have landed.
    await markAll('AVIF')
    ok(await until(async () => copies('avif').length >= 3, 120000), `copies land (${copies('avif').length})`)
    // Past a second the loading bar has the Cancel; the chip stands down for
    // the job on the tab in front (owner, 2026-11-09).
    const cancel = win.locator('[data-busy-cancel]')
    ok((await cancel.count()) === 1, 'the bar has a Cancel while it runs')
    await win.screenshot({ path: join(SHOTS, 'save-copies-running.png') })
    await cancel.click()
    const stopped = await until(async () => {
      const n = await jobNote(win)
      return n && n.startsWith('Stopped') ? n : null
    }, 20000)
    const atStop = copies('avif').length
    ok(!!stopped && new RegExp(`^Stopped, saved ${atStop} cop(y|ies), 1 skipped \\(not pictures\\)$`).test(stopped), `the note says it stopped, and what it saved (${stopped})`)
    ok(atStop < photos.length, `Cancel stopped it short (${atStop} of ${photos.length})`)
    ok((await win.locator('[data-busy-cancel],[data-job-cancel]').count()) === 0, 'and the Cancel is gone')
    await sleep(3000)
    ok(copies('avif').length === atStop, `no copy lands after Cancel (${copies('avif').length})`)
    const marks = await marked(win)
    ok(marks.length === atStop && marks.every((m) => m.endsWith('.avif')), `the copies made before Cancel are marked (${marks.length})`)
    ok(await until(() => copiesTemps().length === tempsBefore, 10000), `nothing is left in temp (${copiesTemps().join(', ')})`)
  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}
