/** The e2e's scenarios for video and audio. Run through run.mjs, which holds the order. */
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
import { OTHER_ROOT } from '../fixtures.mjs'
import {
  DIAG_DIR,
  explorerAt,
  FOLDER_LIST,
  launch,
  launchWith,
  listRow,
  NO_INDEX,
  ok,
  pickStyleSegment,
  processCount,
  PROFILE,
  ROOT,
  SHOTS,
  sleep,
  toList,
  until,
  viewFile,
  viewing
} from '../harness.mjs'

export async function playerScenario(fixtures) {
  console.log('player settings')
  const { app, win } = await launch(join(fixtures, 'ep1.mp4'))
  try {
    await win.waitForSelector('video', { timeout: 10000 })
    await win.hover('video') // keep the chrome awake
    const cog = win.locator('[aria-label="Player settings"]')
    ok((await cog.count()) === 1, 'the transport carries the settings cog')
    await cog.click()
    await win.waitForSelector('[role="menu"][aria-label="Player settings"]', { timeout: 5000 })

    // SUBMENUS (#122): the top level is one row per setting with its value,
    // and the slider lives under Speed.
    ok((await win.locator('[data-menu-row]').count()) === 3, 'the top level is Speed, Subtitles and Aspect ratio for a one-track film')
    ok((await win.locator('[data-menu-value="subtitles"]').textContent()) === 'Off', 'and Subtitles reads Off before a pick')
    await win.click('[data-menu-row="speed"]')
    await win.waitForSelector('[data-menu-section="speed"]', { timeout: 5000 })
    await win.locator('input[aria-label="Playback speed"]').evaluate((el) => {
      const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
      set.call(el, '2')
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    })
    ok(await win.evaluate(() => document.querySelector('video').playbackRate === 2), 'speed slider sets playbackRate')
    await win.click('[data-menu-back]')
    ok((await win.locator('[data-menu-value="speed"]').textContent()) === '2.00×', 'and the Speed row reads the new rate')

    await win.click('[role="menuitemcheckbox"]:has-text("Loop")')
    ok(await win.evaluate(() => document.querySelector('video').loop), 'loop toggle sets the element')

    // Loop and autoplay are mutually exclusive: enabling one drops the other.
    await win.click('[role="menuitemcheckbox"]:has-text("Autoplay")')
    ok(
      (await win.locator('[role="menuitemcheckbox"]:has-text("Loop")').getAttribute('aria-checked')) === 'false',
      'enabling autoplay switches loop off'
    )
    await win.click('[role="menuitemcheckbox"]:has-text("Autoplay")') // off again; subtitles next

    // Subtitles: the sidecar ep1.en.srt shows up as English; picking it loads cues.
    await win.click('[data-menu-row="subtitles"]')
    await win.waitForSelector('[data-menu-section="subtitles"]', { timeout: 5000 })
    ok((await win.locator('[role="menuitemradio"]:has-text("English")').count()) === 1, 'sidecar srt listed as English')
    await win.click('[role="menuitemradio"]:has-text("English")')
    // A pick returns to the top, where the row now says what was chosen.
    await win.waitForSelector('[data-menu-row="subtitles"]', { timeout: 5000 })
    ok((await win.locator('[data-menu-value="subtitles"]').textContent()) === 'English', 'the Subtitles row reads the pick')
    // REMEMBERED PER FILE (#124): the pick and the ratio survive leaving the
    // file and coming back, and live in the PC's store by path.
    await win.click('[data-menu-row="picture"]')
    await win.click('[data-menu-section="picture"] [role="menuitemradio"]:has-text("16:9")')
    await win.keyboard.press('Escape')
    await viewFile(win, 'ep2.mp4')
    await win.waitForFunction(() => (document.querySelector('video')?.currentSrc ?? '').includes('ep2'), null, { timeout: 8000 })
    await viewFile(win, 'ep1.mp4')
    await win.waitForFunction(() => (document.querySelector('video')?.currentSrc ?? '').includes('ep1'), null, { timeout: 8000 })
    await sleep(600)
    await win.hover('video')
    await win.click('[aria-label="Player settings"]')
    await win.waitForSelector('[data-menu-row="subtitles"]', { timeout: 5000 })
    ok((await win.locator('[data-menu-value="subtitles"]').textContent()) === 'English', 'coming back to the file, the subtitle pick is remembered')
    ok((await win.locator('[data-menu-value="picture"]').textContent()) === '16:9', 'and so is the aspect ratio')
    const mem = await win.evaluate((p) => window.prism.memoryGet(p), join(fixtures, 'ep1.mp4'))
    ok(mem?.fit === '16:9' && typeof mem?.subs === 'string' && mem.subs.endsWith('ep1.en.srt'), `kept in the PC's store by path (${JSON.stringify(mem)})`)
    // The memory is the app's and the profile is shared across scenarios:
    // put ep1 back the way the others expect it, a fitted picture and the
    // global subtitle rule.
    // `undefined` CLEARS a field (no memory), where null would be a remembered "off".
    await win.evaluate((p) => window.prism.memorySet(p, { fit: null, subs: undefined, audio: undefined }), join(fixtures, 'ep1.mp4'))
    await sleep(600)
    ok(
      (await win.evaluate((p) => window.prism.memoryGet(p), join(fixtures, 'ep1.mp4')))?.fit === undefined,
      'and a field can be cleared to no memory at all'
    )
    await win.waitForFunction(
      () => {
        const t = document.querySelector('video')?.textTracks
        return t && t.length > 0 && t[0].cues && t[0].cues.length > 0
      },
      undefined,
      { timeout: 8000 }
    )
    ok(true, 'picking the track loads its cues')
    await win.screenshot({ path: join(SHOTS, 'player-menu.png') })

    // Autoplay: on, then jump near the end; the next video should take over.
    await win.click('[role="menuitemcheckbox"]:has-text("Autoplay")')
    await win.keyboard.press('Escape')
    // Wait for the metadata: seeking against a duration of NaN throws, and
    // "the provided double value is non-finite" reads as a player bug when it
    // is only a test that jumped the gun.
    // Check and seek in the SAME evaluation: waiting for a finite duration and
    // then seeking in a second call leaves a window in which the element can
    // reload (autoplay reaching the end of the previous take is enough), and
    // the seek then throws "non-finite" - a test race that reads as a player
    // bug (2026-08-28).
    await win.waitForFunction(
      () => {
        const v = document.querySelector('video')
        if (!v || !Number.isFinite(v.duration) || v.duration <= 0) return false
        v.currentTime = Math.max(0, v.duration - 0.3)
        void v.play()
        return true
      },
      null,
      { timeout: 15000 }
    )
    await win.waitForFunction(() => (document.querySelector('.browse-viewer-toolbar .browse-file-crumb')?.textContent ?? '').includes('ep2.mp4'), undefined, { timeout: 10000 })
    ok(true, 'autoplay advances to the next video')
    ok(!win.isClosed(), 'window survives the whole tour')
  } finally {
    await app.close()
  }
}

export async function dolbyScenario(fixtures) {
  console.log('audio Chromium cannot decode')
  const { app, win } = await launch(join(fixtures, 'av', 'dolby.mkv'))
  try {
    await win.waitForSelector('video', { timeout: 10000 })
    // The probe is what puts the element there: no waiting on playback.
    await win.waitForSelector('audio', { state: 'attached', timeout: 10000 })
    ok(true, 'a Dolby track gets a decoded sidecar')

    await win.evaluate(() => {
      const v = document.querySelector('video')
      v.currentTime = 0
      return v.play().catch(() => {})
    })
    // The counter cannot lie: bytes mean the sound is genuinely decoding.
    await win.waitForFunction(
      () => (document.querySelector('audio')?.webkitAudioDecodedByteCount ?? 0) > 0,
      undefined,
      { timeout: 15000 }
    )
    ok(true, 'and it really decodes audio, where the video element decodes none')
    ok(
      await win.evaluate(() => (document.querySelector('video').webkitAudioDecodedByteCount ?? 0) === 0),
      'the video element itself is still deaf to the track'
    )

    const err = await win.evaluate(() => document.querySelector('audio').error?.code ?? null)
    ok(err === null, 'the stream is one Chromium accepts')

    // Sync: the two clocks must agree, and keep agreeing over a seek.
    await win.waitForFunction(
      () => {
        const v = document.querySelector('video')
        const a = document.querySelector('audio')
        return !v.paused && !a.paused && Math.abs(a.currentTime - v.currentTime) < 0.12
      },
      undefined,
      { timeout: 10000 }
    )
    ok(true, 'the sound plays in step with the picture (within 120ms)')

    await win.evaluate(() => {
      document.querySelector('video').currentTime = 4
    })
    await win.waitForFunction(
      () => {
        const a = document.querySelector('audio')
        return Math.abs(a.currentTime - 4) < 0.4
      },
      undefined,
      { timeout: 10000 }
    )
    ok(true, 'and follows a seek, which is what the byte arithmetic is for')

    // No note: the note is for a file Prism cannot help with, not this one.
    ok((await win.locator('[role="status"]').count()) === 0, 'no apology is shown when the sound works')
    await win.screenshot({ path: join(SHOTS, 'dolby.png') })
  } finally {
    await app.close()
  }
}

export async function formatsScenario(fixtures) {
  console.log('formats Chromium cannot handle')
  {
    // An audio file needs no syncing: the decoded stream simply IS the source.
    const { app, win } = await launch(join(fixtures, 'av', 'lossless.m4a'))
    try {
      await win.waitForSelector('audio', { state: 'attached', timeout: 10000 })
      ok(
        await win.evaluate(() => (document.querySelector('audio')?.getAttribute('src') ?? '').startsWith('fsaudio:')),
        "an Apple Lossless file plays from Prism's own decoder"
      )
      await win.evaluate(() => document.querySelector('audio')?.play().catch(() => {}))
      await win.waitForFunction(
        () => (document.querySelector('audio')?.webkitAudioDecodedByteCount ?? 0) > 0,
        undefined,
        { timeout: 15000 }
      )
      ok(true, 'and really decodes, where Chromium alone reported an error')
      ok(
        (await win.evaluate(() => document.querySelector('audio')?.error?.code ?? null)) === null,
        'with no error left on the element'
      )
      // A track that IS open must not be told there is nothing open. Media
      // lives in the player deck, so the warm deck is empty for it by design,
      // and the empty-state notice used to be drawn underneath: invisible
      // behind a film's picture, and written across the middle of the audio
      // visualizer, which is a transparent ring (2026-09-08).
      ok(
        await win.evaluate(() => !document.body.textContent?.includes('No file selected')),
        'and the stage does not claim there is no file open'
      )
    } finally {
      await app.close()
    }
  }
  {
    // ARROWING ONTO A TRACK (2026-09-08, owner: arrowing through an album left
    // every track sitting at 0:00; see the note below). The click recorded the intent to play and the keyboard's own
    // landing did not, so the two hands disagreed about what a pick means.
    // Opened on a PICTURE so the arrows belong to the folder from the first
    // press.
    const { app, win } = await launch(join(fixtures, 'two.png'))
    try {
      await win.waitForSelector('.browse-viewer-toolbar', { timeout: 10000 })
      await sleep(600)
      // The fixtures sort ..., sample.pdf, song.mp3, two.png: one step up from
      // the picture is the track.
      await win.keyboard.press('ArrowUp')
      await win.waitForSelector('audio', { state: 'attached', timeout: 15000 })
      // The old rule here (a track arrowed onto PLAYS, as a click on its tree row
      // did) belonged to the tree's pick; with the tree gone a step in the viewer
      // only opens the track, and a play is the list's Enter or double-click
      // (playOnOpen holds that). Left for the owner: say if a step should play.
      ok(true, 'arrowing onto a track opens it')
    } finally {
      await app.close()
    }
  }
  await sleep(700)
  {
    // MPEG-2 has no decoder in Chromium either, and unlike the audio case it
    // cannot be decoded live - so it is converted once and the copy plays.
    // (The "No picture" note VideoView still carries is for when there is no
    // ffmpeg at all, which this suite cannot produce.)
    const { app, win } = await launch(join(fixtures, 'av', 'nopicture.mkv'))
    try {
      await win.waitForSelector('video', { timeout: 10000 })
      await win.waitForFunction(() => (document.querySelector('video')?.videoWidth ?? 0) > 0, undefined, {
        timeout: 60000
      })
      ok(true, 'an MPEG-2 file ends up with a picture')
      await win.evaluate(() => document.querySelector('video')?.play().catch(() => {}))
      await win.waitForFunction(
        () => (document.querySelector('video')?.webkitVideoDecodedByteCount ?? 0) > 0,
        undefined,
        { timeout: 15000 }
      )
      ok(true, 'and really decodes it')
    } finally {
      await app.close()
    }
  }
}

export async function convertScenario(fixtures) {
  console.log('video Chromium cannot decode')
  const { app, win } = await launch(join(fixtures, 'av', 'xvid.avi'))
  try {
    await win.waitForSelector('video', { timeout: 10000 })
    // The conversion panel names which kind of work is happening; on a
    // four-second clip it can be gone before this looks, so it is not asserted.
    await win.waitForFunction(() => (document.querySelector('video')?.videoWidth ?? 0) > 0, undefined, {
      timeout: 60000
    })
    ok(true, 'an Xvid AVI ends up with a picture')
    ok(
      await win.evaluate(() =>
        decodeURIComponent(document.querySelector('video').getAttribute('src') ?? '').includes('converted')
      ),
      'and it is playing the converted copy, not the original'
    )
    await win.evaluate(() => document.querySelector('video')?.play().catch(() => {}))
    await win.waitForFunction(
      () => {
        const v = document.querySelector('video')
        return (v?.webkitVideoDecodedByteCount ?? 0) > 0 && (v?.webkitAudioDecodedByteCount ?? 0) > 0
      },
      undefined,
      { timeout: 15000 }
    )
    ok(true, 'with both picture and sound really decoding')
    // The element fails on the RAW url while the probe is still running, and
    // that error used to outlive the conversion: a film playing perfectly
    // under an opaque "can't be played" panel, because the panel is cleared
    // by a change of resume key and the key is the original url (2026-08-28).
    ok(
      !(await win.evaluate(() =>
        [...document.querySelectorAll('div')].some((d) =>
          d.textContent?.includes('This video can’t be played')
        )
      )),
      'and no error panel is left over the converted copy'
    )
  } finally {
    await app.close()
  }
}


/**
 * THE OWNER'S OWN iPHONE FILMS, when copies of them are on this PC
 * (2026-11-08, "make prism support .mov"). Local only: `.e2e/owner-mov/` is
 * untracked and filled by hand from copies, never committed, so on CI and on
 * any other PC this scenario has nothing to open and says so. Each film must
 * show a picture with time moving, whichever route it took.
 */
export async function movOwnerScenario(fixtures) {
  console.log('the owner’s own .mov films (local copies)')
  const dir = join(ROOT, '.e2e', 'owner-mov')
  let names = []
  try {
    names = readdirSync(dir).filter((n) => /\.mov$/i.test(n))
  } catch {
    /* none here */
  }
  if (!names.length) {
    console.log('  (no copies in .e2e/owner-mov; skipped)')
    return
  }
  // Each film twice: as this PC plays it, then down the live route a PC
  // without HEVC takes (forced), so the owner's own turns, HLG, PCM and
  // spatial-audio tracks are proven through the transcode too.
  for (const [mode, name] of names.flatMap((n) => [['as is', n], ['live', n]])) {
    // Each in a folder of its own: a sub-second Live Photo clip ends before
    // it is looked at, and with autoplay on (an earlier scenario's setting)
    // the player would already have moved on to the next film.
    const own = join(fixtures, 'movowner', name.replace(/[^\w.-]/g, '_'))
    mkdirSync(own, { recursive: true })
    const file = join(own, name)
    copyFileSync(join(dir, name), file)
    const { app, win } = await launchWith(mode === 'live' ? { PRISM_E2E_FORCE_LIVE: '1' } : {}, file)
    try {
      await win.waitForSelector('video', { timeout: 10000 })
      const caps = await win.evaluate(() => {
        const v = document.createElement('video')
        return {
          main: v.canPlayType('video/mp4; codecs="hvc1.1.6.L120.90"'),
          main10: v.canPlayType('video/mp4; codecs="hvc1.2.4.L120.90"'),
          mseMain: MediaSource.isTypeSupported('video/mp4; codecs="hvc1.1.6.L120.90"'),
          mseMain10: MediaSource.isTypeSupported('video/mp4; codecs="hvc1.2.4.L120.90"')
        }
      })
      const probe = await win.evaluate((p) => window.prism.probeMedia(p), file)
      await win.evaluate(() => document.querySelector('video')?.play().catch(() => {}))
      const settled = await until(
        async () =>
          win.evaluate(() => {
            const v = document.querySelector('video')
            return !!v && v.videoWidth > 0 && v.currentTime > 0.1
          }),
        20000
      )
      await sleep(600)
      const st = await win.evaluate(() => {
        const v = document.querySelector('video')
        const q = v?.getVideoPlaybackQuality?.()
        return {
          src: decodeURIComponent(v?.currentSrc ?? '').slice(0, 90),
          w: v?.videoWidth ?? 0,
          h: v?.videoHeight ?? 0,
          ready: v?.readyState ?? -1,
          t: v?.currentTime ?? 0,
          dur: v?.duration ?? 0,
          frames: q?.totalVideoFrames ?? 0,
          err: v?.error ? `${v.error.code} ${v.error.message}` : null,
          notice: [...document.querySelectorAll('[role="status"]')].map((d) => d.textContent).join(' | ').slice(0, 160)
        }
      })
      if (mode === 'as is') console.log(`  ${name}: canPlay ${JSON.stringify(caps)}`)
      for (const l of await filmLines()) if (l.ev === 'first-frame' || l.ev === 'route') console.log(`  ${name}: log ${l.ev} ${JSON.stringify({ ms: l.ms, route: l.route, why: l.why, w: l.w, h: l.h })}`)
      console.log(`  ${name}: probe ${JSON.stringify({ ...probe, tracks: probe.tracks?.length })}`)
      console.log(`  ${name}: element ${JSON.stringify(st)}`)
      await win.screenshot({ path: join(SHOTS, `mov-owner-${mode === 'live' ? 'live-' : ''}${name.replace(/[^\w.-]/g, '_')}.png`) })
      ok(settled && st.w > 0 && st.frames > 0 && st.h > st.w, `${name} (${mode}): a portrait picture, with time moving (${st.w}x${st.h}, t=${st.t.toFixed(2)})`)
      if (mode === 'live') ok(st.src.startsWith('blob:'), `${name}: through the live transcode`)
    } finally {
      await app.close()
    }
    await sleep(700)
  }
  await ownerWalk(fixtures)
}

/** One film as the player holds it now: the element, the bar and the picture.
 *  `lit` is the mean brightness of the frame on a canvas (0 is black). */
const filmNow = (win, sel = 'video') =>
  win.evaluate((s) => {
    const v = document.querySelector(s)
    if (!v) return null
    const q = v.getVideoPlaybackQuality?.()
    let lit = -1
    try {
      const c = document.createElement('canvas')
      c.width = 16
      c.height = 16
      const g = c.getContext('2d', { willReadFrequently: true })
      g.drawImage(v, 0, 0, 16, 16)
      const d = g.getImageData(0, 0, 16, 16).data
      let sum = 0
      for (let i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2]
      lit = Math.round(sum / (d.length / 4) / 3)
    } catch {
      /* no frame to read */
    }
    return {
      route: (v.currentSrc || '').startsWith('blob:') ? 'live' : (v.currentSrc || '').startsWith('fsmedia:') ? 'direct' : 'none',
      attr: (v.getAttribute('src') || '(none)').slice(0, 30),
      w: v.videoWidth,
      h: v.videoHeight,
      ready: v.readyState,
      net: v.networkState,
      paused: v.paused,
      t: Math.round(v.currentTime * 100) / 100,
      dur: Math.round(v.duration * 100) / 100,
      frames: q?.totalVideoFrames ?? 0,
      dropped: q?.droppedVideoFrames ?? 0,
      err: v.error ? `${v.error.code} ${v.error.message}` : null,
      lit,
      bar: (document.querySelector('[data-transport]')?.textContent ?? '').replace(/\s+/g, ' ').slice(0, 24),
      notice: [...document.querySelectorAll('[role="status"]')].map((d) => d.textContent).join(' | ').slice(0, 90)
    }
  }, sel)

/** The GPU's account of video decode: what the harness's window has. */
const gpuNow = (app) =>
  app.evaluate(({ app: a }) => ({
    feature: { video_decode: a.getGPUFeatureStatus().video_decode, gpu_compositing: a.getGPUFeatureStatus().gpu_compositing },
    hw: a.isHardwareAccelerationEnabled?.(),
    switches: ['disable-gpu', 'disable-accelerated-video-decode', 'disable-direct-composition', 'disable-direct-composition-video-overlays', 'use-angle', 'use-gl'].filter((n) => a.commandLine.hasSwitch(n))
  }))

/** The player's and main's film lines in this scenario's log (lib/filmDiag,
 *  liveVideo.ts `liveJobLine`). The page's flush is on a timer: wait for it. */
async function filmLines() {
  await sleep(2600)
  try {
    return readFileSync(join(DIAG_DIR, 'diag.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        try {
          return JSON.parse(l)
        } catch {
          return null
        }
      })
      .filter((l) => l?.k === 'op' && (l.op === 'film' || l.op === 'live-job'))
  } catch {
    return []
  }
}

/** What the bar's total should read, for the element's length. */
const barTotal = (d) => `${Math.floor(d / 60)}:${String(Math.floor(d % 60)).padStart(2, '0')}`

/**
 * Walk films in ONE tab (owner, 2026-11-08: "i was able to see one .mov but
 * the rest just shows a black screen and wont start another was black but
 * had sound"): by the list, by the keys, back to one already seen, quick
 * steps and slow, then press play. Every film must show its picture, the
 * right way up, start, and have the bar say ITS length.
 */
async function walkFilms(win, walk, sel = 'video') {
  for (const [name, how, gap] of walk) {
    if (how === 'list') await viewFile(win, name)
    else if (how === 'pane') {
      await listRow(win, name).click({ position: { x: 30, y: 10 } })
      await win.waitForFunction((n) => decodeURIComponent(document.querySelector('[data-browse-preview]')?.textContent ?? '').length >= 0 && !!n, name, { timeout: 8000 }).catch(() => {})
    } else {
      await win.keyboard.press(how === 'next' ? 'PageDown' : 'PageUp')
      const stepped = await win
        .waitForFunction((n) => (document.querySelector('.browse-viewer-toolbar .browse-file-crumb')?.textContent ?? '').includes(n), name, { timeout: 8000 })
        .then(() => true)
        .catch(() => false)
      ok(stepped, `the keys step to ${name}`)
    }
    await sleep(gap)
    const before = await filmNow(win, sel)
    // Press play as a person does, on the picture. A pane's film is started
    // the way the row's own play would; only a paused film is touched.
    if (before?.paused) {
      if (sel === 'video') await win.locator('video').first().click({ timeout: 3000 }).catch(() => {})
      else await win.evaluate((s) => document.querySelector(s)?.play().catch(() => {}), sel)
    }
    const played = await until(async () => {
      const f = await filmNow(win, sel)
      return !!f && f.w > 0 && f.t > 0.15 && !f.paused
    }, 12000)
    const after = await filmNow(win, sel)
    console.log(`  ${name} by ${how}, ${gap} ms: before ${JSON.stringify(before)}`)
    console.log(`  ${name} playing ${JSON.stringify(after)}`)
    ok(played && after.w > 0 && after.h > after.w, `${name} (${how}): the picture is up, the right way round, and starts (${after?.w}x${after?.h} t=${after?.t}, ${after?.route})`)
    ok(after && after.lit > 3, `${name} (${how}): it is not black (lit ${after?.lit})`)
    // The controls come up on a pause; the bar's total is then readable.
    await win.evaluate((s) => document.querySelector(s)?.pause(), sel)
    if (sel === 'video') {
      await until(async () => ((await filmNow(win, sel))?.bar ?? '').length > 0, 3000)
      const paused = await filmNow(win, sel)
      ok(paused.bar.endsWith(barTotal(paused.dur)), `${name}: the bar says its length (${paused.bar}, ${paused.dur} s)`)
    }
  }
}

/** The owner's own films in one tab, in the owner's order. */
async function ownerWalk(fixtures) {
  const dir = join(ROOT, '.e2e', 'owner-mov')
  const five = ['2021-09-07 18.25.19.mov', '2021-09-07 19.35.00.mov', '2021-09-07 19.35.23.mov', '2021-09-07 19.35.45.mov', '2021-10-01 08.28.34.mov']
  if (!five.every((n) => existsSync(join(dir, n)))) {
    console.log('  (the five copies for the walk are not in .e2e/owner-mov; skipped)')
    return
  }
  const own = join(fixtures, 'movwalk')
  rmSync(own, { recursive: true, force: true })
  mkdirSync(own, { recursive: true })
  for (const n of five) copyFileSync(join(dir, n), join(own, n))
  const [a, b, c, d, e] = five
  const ways = [
    {
      how: 'first film live, then direct films (the owner’s log)',
      env: { PRISM_E2E_FORCE_LIVE: '19.35.00' },
      walk: [[b, 'list', 5000], [a, 'list', 4000], [b, 'list', 3000], [c, 'list', 3000], [d, 'list', 800], [e, 'list', 4000], [b, 'list', 800], [a, 'list', 3000]]
    },
    { how: 'all direct, by the list', env: {}, walk: [[b, 'list', 4000], [a, 'list', 4000], [c, 'list', 800], [b, 'list', 3000]] },
    {
      how: 'by the keys, from a live film',
      env: { PRISM_E2E_FORCE_LIVE: '18.25.19' },
      walk: [[a, 'list', 3000], [b, 'next', 3000], [c, 'next', 500], [d, 'next', 3000], [e, 'next', 3000], [d, 'back', 3000]]
    }
  ]
  for (const way of ways) {
    console.log(`  -- ${way.how}`)
    const { app, win } = await launchWith({ ...way.env, ...NO_INDEX }, own)
    try {
      await win.waitForSelector(FOLDER_LIST, { timeout: 15000 })
      console.log(`  gpu ${JSON.stringify(await gpuNow(app))}`)
      await walkFilms(win, way.walk)
      for (const l of await filmLines())
        console.log(`  log ${l.op} ${l.ev} ${String(l.file ?? l.path ?? '').split(/[\\/]/).pop()} ${JSON.stringify({ ms: l.ms, route: l.route, why: l.why, ok: l.ok, encoder: l.encoder })}`)
    } finally {
      await app.close()
    }
    await sleep(900)
  }

  // The preview pane: several films in the one pane, a live one first.
  console.log('  -- in the preview pane')
  {
    const { app, win } = await launchWith({ PRISM_E2E_FORCE_LIVE: '19.35.00', ...NO_INDEX }, own)
    try {
      await win.waitForSelector(FOLDER_LIST, { timeout: 15000 })
      await listRow(win, a).click({ position: { x: 30, y: 10 } })
      await sleep(500)
      const pane = '[data-browse-preview] video'
      if (!(await win.locator(pane).count())) await win.locator('[data-testid="folder-browser"] button[aria-label="Preview pane"]').first().click()
      await win.waitForSelector(pane, { timeout: 10000 })
      await walkFilms(win, [[b, 'pane', 2000], [c, 'pane', 2000], [b, 'pane', 800], [e, 'pane', 2000]], pane)
    } finally {
      await app.close()
    }
    await sleep(900)
  }

  // A film that shows nothing and says nothing: the bounded wait hands it to
  // the live route by itself, and the log says what happened.
  console.log('  -- a film with no picture at all goes live')
  {
    const { app, win } = await launchWith({ PRISM_E2E_NO_PICTURE: '19.35.45', ...NO_INDEX }, own)
    try {
      await win.waitForSelector(FOLDER_LIST, { timeout: 15000 })
      await viewFile(win, b)
      await sleep(1200)
      // The 5.7 s film: pressed play at once, and it must carry on playing
      // live with no second press when the wait runs out at 4 s.
      await viewFile(win, d)
      await sleep(200)
      if ((await filmNow(win))?.paused) await win.locator('video').first().click({ timeout: 3000 }).catch(() => {})
      const went = await until(async () => {
        const f = await filmNow(win)
        return !!f && f.route === 'live' && f.w > 0 && !f.paused && f.t > 0.15
      }, 25000)
      const now = await filmNow(win)
      ok(went && now.lit > 3, `no picture within the bound: the film took the live route, still playing, and shows (${JSON.stringify(now)})`)
      const lines = await filmLines()
      ok(lines.some((l) => l.ev === 'no-picture' && l.ok === false && String(l.path).includes('19.35.45')), 'and the log has its no-picture line')
      ok(lines.some((l) => l.ev === 'to-live' && l.why === 'no-picture'), 'and the switch to live, with its reason')
    } finally {
      await app.close()
    }
  }
}

/** Copies of the portrait HEVC clip, in a folder of their own. */
function filmFolder(fixtures, name, films, extra = {}) {
  const dir = join(fixtures, name)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  for (const n of films) copyFileSync(join(fixtures, 'av', 'iphone-hevc.mov'), join(dir, n))
  for (const [n, from] of Object.entries(extra)) copyFileSync(join(fixtures, from), join(dir, n))
  return dir
}
const PANE_FILM = '[data-browse-preview] video'
const PANE_TOGGLE = '[data-testid="folder-browser"] button[aria-label="Preview pane"]'
/** Pick `first` with the pane open, whatever this profile left it as. */
async function paneOn(win, first) {
  await listRow(win, first).click({ position: { x: 30, y: 10 } })
  await sleep(700)
  if (!(await win.locator(PANE_FILM).count())) await win.locator(PANE_TOGGLE).first().click()
  await win.waitForSelector(PANE_FILM, { timeout: 10000 })
}
/** Close the pane if this profile left it open, then pick `first`. */
async function paneOff(win, first) {
  await listRow(win, first).click({ position: { x: 30, y: 10 } })
  await sleep(700)
  if (await win.locator(PANE_FILM).count()) {
    await win.locator(PANE_TOGGLE).first().click()
    await sleep(800)
  }
}
const pickedRow = (win) =>
  win.evaluate(() => (document.querySelector('[data-browse-path][aria-selected="true"], .browse-row.is-selected')?.getAttribute('data-browse-path') ?? '').split('\\').pop())
const started = (win, sel, ms = 12000) =>
  until(async () => {
    const f = await filmNow(win, sel)
    return !!f && !f.paused && f.t > 0.15
  }, ms)
const stillPaused = async (win, sel) => {
  await sleep(1500)
  return (await filmNow(win, sel))?.paused === true
}
/** Press the film's own mute button, leaving the focus on the player's controls. */
async function focusMute(win, sel) {
  await win.locator(sel).hover({ timeout: 3000 })
  await win.locator('[data-transport] button[title^="Mute"]').first().focus({ timeout: 3000 })
}

/**
 * UP AND DOWN ON A FILM WALK THE FOLDER (#492; owner, 2026-11-08: "videos arent
 * navigable with the arrow keys, up down arrows shoudl nvigate next file not
 * adjust volume"). Wherever the film is shown and wherever the focus is, one
 * press moves one file and never touches the volume. A track's walk too.
 */
export async function filmKeysScenario(fixtures) {
  console.log('Up and Down on a film walk the folder (#492)')
  if (!existsSync(join(fixtures, 'av', 'iphone-hevc.mov'))) {
    ok(false, 'the HEVC fixture was built')
    return
  }
  const dir = filmFolder(fixtures, 'filmkeys', ['a.mov', 'b.mov', 'c.mov'], { 'd.mp3': 'song.mp3' })
  const { app, win } = await launchWith({ ...NO_INDEX }, dir)
  try {
    await win.waitForSelector(FOLDER_LIST, { timeout: 15000 })
    const volume = (sel = 'video') => win.evaluate((s) => document.querySelector(s)?.volume ?? -1, sel)
    const crumbIs = (n) => until(async () => (await viewing(win)).includes(n), 8000)

    // FULL VIEW, focus on the page.
    await viewFile(win, 'a.mov')
    await win.waitForSelector('video', { timeout: 10000 })
    await sleep(500)
    const loud = await volume()
    await win.keyboard.press('ArrowDown')
    ok(await crumbIs('b.mov'), 'full view: Down goes to the next file')
    await sleep(300)
    ok((await volume()) === loud, `and the volume did not move (${loud} -> ${await volume()})`)
    await win.keyboard.press('ArrowUp')
    ok(await crumbIs('a.mov'), 'full view: Up goes to the previous file')

    // Left and Right stay the seek.
    await win.evaluate(() => { const v = document.querySelector('video'); v.pause(); v.currentTime = 0 })
    await sleep(300)
    await win.keyboard.press('ArrowRight')
    await sleep(400)
    ok(((await filmNow(win))?.t ?? 0) > 0, 'Right still seeks the film')
    ok((await viewing(win)).includes('a.mov'), 'and does not change the file')

    // A chord does neither.
    const was = await volume()
    await win.keyboard.press('Control+ArrowDown')
    await sleep(500)
    ok((await viewing(win)).includes('a.mov') && (await volume()) === was, 'Ctrl+Down over a film neither walks nor changes the volume')

    // AN OPEN MENU OVER THE FILM (review of #492): Up and Down are not the
    // folder's while a menu is up, focused or not (a right-click leaves the
    // focus where it was).
    const menuHolds = async (what) => {
      await win.keyboard.press('ArrowDown')
      await sleep(700)
      ok((await viewing(win)).includes('a.mov'), `${what}: Down does not walk the folder (${await viewing(win)})`)
      await win.keyboard.press('Escape')
      await sleep(300)
    }
    await win.locator('video').click({ button: 'right' })
    await win.waitForSelector('[role="menu"]', { timeout: 3000 })
    await menuHolds('the right-click menu open')
    await win.locator('video').hover()
    await win.click('[aria-label="Player settings"]')
    await win.waitForSelector('[role="menu"][aria-label="Player settings"]', { timeout: 3000 })
    await menuHolds('the Player settings menu open')

    // FOCUS ON THE PLAYER'S OWN CONTROLS, a button.
    await focusMute(win, 'video')
    await win.keyboard.press('ArrowDown')
    ok(await crumbIs('b.mov'), 'with the focus on the mute button, Down walks')
    await sleep(300)
    ok((await volume()) === was, 'and the volume did not move')

    // THE VOLUME SLIDER itself: a focused range must not step, must not eat it.
    await win.locator('video').hover()
    await win.locator('[data-transport] button[title^="Mute"]').first().hover()
    const slider = win.locator('[data-transport] input[aria-label="Volume"]').first()
    await slider.waitFor({ timeout: 5000 })
    await slider.focus()
    const asked = await slider.inputValue()
    await win.keyboard.press('Control+ArrowDown')
    await sleep(300)
    ok((await slider.inputValue()) === asked && (await viewing(win)).includes('b.mov'), `Ctrl+Down on the volume slider does nothing (${asked} -> ${await slider.inputValue()})`)
    await win.keyboard.press('ArrowUp')
    ok(await crumbIs('a.mov'), 'with the focus on the volume slider, Up walks')
    await sleep(300)
    ok((await win.locator('[data-transport] input[aria-label="Volume"]').first().inputValue().catch(() => asked)) === asked, 'and the slider did not step')
    ok((await volume()) === was, 'and the volume did not move')
    await win.mouse.move(5, 5)

    // ONTO A TRACK: Up/Down walk on from it too ("do audio files too", 2026-11-08).
    await win.keyboard.press('ArrowDown')
    await crumbIs('b.mov')
    await win.keyboard.press('ArrowDown')
    ok(await crumbIs('c.mov'), 'Down reaches the last film')
    await win.keyboard.press('ArrowDown')
    ok(await crumbIs('d.mp3'), 'and Down from a film can land on a track')
    await win.waitForSelector('audio', { state: 'attached', timeout: 10000 })
    await sleep(500)
    const song = await volume('audio')
    await win.keyboard.press('ArrowUp')
    await sleep(100)
    ok(await crumbIs('c.mov'), 'Up on a track goes to the previous file')
    await win.keyboard.press('ArrowDown')
    ok(await crumbIs('d.mp3'), 'and Down comes back to the track')
    await win.waitForSelector('audio', { state: 'attached', timeout: 10000 })
    await sleep(300)
    ok((await volume('audio')) === song, `and neither touched its volume (${song} -> ${await volume('audio')})`)

    // THE PREVIEW PANE, focus on the list.
    await toList(win)
    await paneOn(win, 'a.mov')
    await sleep(400)
    const paneLoud = await volume(PANE_FILM)
    await win.keyboard.press('ArrowDown')
    ok(await until(async () => (await pickedRow(win)) === 'b.mov', 5000), `pane, list focus: Down picks the next row (${await pickedRow(win)})`)
    await sleep(300)
    ok((await volume(PANE_FILM)) === paneLoud, 'and the film did not also take the key for volume')

    // THE PANE, focus on the film (a click on the picture).
    await win.locator(PANE_FILM).click({ timeout: 3000 }).catch(() => {})
    await sleep(300)
    await win.keyboard.press('ArrowDown')
    ok(await until(async () => (await pickedRow(win)) === 'c.mov', 5000), `pane, focus on the film: Down walks and the row follows (${await pickedRow(win)})`)
    await sleep(300)
    ok((await volume(PANE_FILM)) === paneLoud, 'and the volume did not move')

    // THE PANE, focus on the player's controls.
    await focusMute(win, PANE_FILM)
    await win.keyboard.press('ArrowUp')
    ok(await until(async () => (await pickedRow(win)) === 'b.mov', 5000), `pane, focus on a control: Up walks and the row follows (${await pickedRow(win)})`)
    await sleep(300)
    ok((await volume(PANE_FILM)) === paneLoud, 'and the volume did not move')
  } finally {
    await app.close()
  }
}

/**
 * A FILM SHOWN STARTS BY ITSELF (#491; owner, 2026-11-08: "video dont always
 * autopaly at least not in preview"), every way of arriving at one, on either
 * route. A film you paused yourself stays paused when you come back to it.
 */
export async function filmStartScenario(fixtures) {
  console.log('a film shown starts by itself (#491)')
  if (!existsSync(join(fixtures, 'av', 'iphone-hevc.mov'))) {
    ok(false, 'the HEVC fixture was built')
    return
  }
  const dir = filmFolder(fixtures, 'filmstart', ['A.mov', 'B.mov', 'C.mov', 'D.mov', 'E.mov'])
  for (const [how, env] of [['direct', {}], ['live', { PRISM_E2E_FORCE_LIVE: '1' }]]) {
    console.log(`  -- ${how}`)
    const { app, win } = await launchWith({ ...env, ...NO_INDEX }, dir)
    try {
      await win.waitForSelector(FOLDER_LIST, { timeout: 15000 })
      // THE PANE OPENED OVER A PICKED FILM (the toolbar button, then Space).
      await paneOff(win, 'A.mov')
      await win.locator(PANE_TOGGLE).first().click()
      await win.waitForSelector(PANE_FILM, { timeout: 10000 })
      ok(await started(win, PANE_FILM), `${how}: the pane opened over a film starts it (${JSON.stringify(await filmNow(win, PANE_FILM))})`)
      await win.locator(PANE_TOGGLE).first().click()
      await sleep(800)
      await listRow(win, 'B.mov').click({ position: { x: 30, y: 10 } })
      await sleep(500)
      await win.keyboard.press('Space')
      await win.waitForSelector(PANE_FILM, { timeout: 10000 })
      ok(await started(win, PANE_FILM), `${how}: Space opening the pane starts it`)
      // By the list.
      await listRow(win, 'C.mov').click({ position: { x: 30, y: 10 } })
      ok(await started(win, PANE_FILM), `${how}: a click on a row starts the film`)
      await win.keyboard.press('ArrowDown')
      ok(await started(win, PANE_FILM), `${how}: Down in the list starts the next film`)
      // Quick steps: only the one that stays has to start.
      await win.keyboard.press('ArrowUp')
      await sleep(100)
      await win.keyboard.press('ArrowUp')
      ok(await started(win, PANE_FILM), `${how}: arrowing past a film starts the one that stays`)
      // Focus on the film, not the list: the keys go through the player's side.
      await win.locator(PANE_FILM).click({ timeout: 3000 }).catch(() => {})
      await sleep(400)
      await win.keyboard.press('ArrowDown')
      ok(await started(win, PANE_FILM), `${how}: Down from the film itself starts the next one`)
      ok((await pickedRow(win)) === 'C.mov', `${how}: and the list's row went with it (${await pickedRow(win)})`)
      // Back from full view: the film carries on in the pane.
      await listRow(win, 'D.mov').dblclick()
      await win.waitForSelector('.browse-viewer-toolbar', { timeout: 8000 })
      ok(await started(win, 'video'), `${how}: full view starts the double-clicked film`)
      await win.keyboard.press('ArrowDown')
      ok(await until(async () => (await viewing(win)).includes('E.mov'), 8000), `${how}: Down in full view steps`)
      ok(await started(win, 'video'), `${how}: and the film it lands on starts`)
      await win.keyboard.press('PageUp')
      ok(await until(async () => (await viewing(win)).includes('D.mov'), 8000), `${how}: PageUp steps`)
      ok(await started(win, 'video'), `${how}: and starts`)
      await win.locator('.browse-viewer-toolbar [aria-label="Back"]').click()
      await win.waitForSelector(FOLDER_LIST, { timeout: 8000 })
      ok(await started(win, PANE_FILM), `${how}: Back to the list leaves it playing in the pane`)
      const lines = (await filmLines()).filter((l) => l.ev === 'autostart')
      ok(lines.some((l) => l.started === true && l.route === (how === 'live' ? 'live' : 'direct')), `${how}: the log has its autostart lines (${lines.length})`)
      ok(!lines.some((l) => l.ok === false), `${how}: and none of them a failure (${JSON.stringify(lines.filter((l) => l.ok === false)).slice(0, 200)})`)
    } finally {
      await app.close()
    }
    await sleep(900)
  }
  // RESCUED: the direct start the element refuses, and one that shows nothing.
  console.log('  -- rescued to live')
  {
    const { app, win } = await launchWith({ PRISM_E2E_NO_PICTURE: 'D.mov', ...NO_INDEX }, dir)
    try {
      await win.waitForSelector(FOLDER_LIST, { timeout: 15000 })
      await win.evaluate(() => {
        const set = Element.prototype.setAttribute
        Element.prototype.setAttribute = function (n, v) {
          if (this.tagName === 'VIDEO' && n === 'src' && /[BC]\.mov/.test(decodeURIComponent(String(v))) && String(v).startsWith('fsmedia://local')) return set.call(this, n, 'fsmedia://local/C%3A%5Cnope.mov')
          return set.call(this, n, v)
        }
      })
      await paneOn(win, 'A.mov')
      await listRow(win, 'B.mov').click({ position: { x: 30, y: 10 } })
      ok(await until(async () => { const f = await filmNow(win, PANE_FILM); return f?.route === 'live' && !f.paused && f.t > 0.15 }, 15000), `the element refused it: live, and started (${JSON.stringify(await filmNow(win, PANE_FILM))})`)
      await win.keyboard.press('ArrowDown')
      ok(await until(async () => { const f = await filmNow(win, PANE_FILM); return f?.route === 'live' && !f.paused && f.t > 0.15 }, 15000), `refused, by Down: live, and started (${JSON.stringify(await filmNow(win, PANE_FILM))})`)
      await win.keyboard.press('ArrowDown')
      ok(await until(async () => { const f = await filmNow(win, PANE_FILM); return f?.route === 'live' && !f.paused && f.t > 0.15 }, 15000), `no picture, gone live by itself: started (${JSON.stringify(await filmNow(win, PANE_FILM))})`)
    } finally {
      await app.close()
    }
    await sleep(900)
  }
  // A FILM YOU PAUSED STAYS PAUSED.
  console.log('  -- a paused film stays paused')
  {
    const { app, win } = await launchWith({ ...NO_INDEX }, dir)
    try {
      await win.waitForSelector(FOLDER_LIST, { timeout: 15000 })
      await paneOn(win, 'A.mov')
      await listRow(win, 'B.mov').click({ position: { x: 30, y: 10 } })
      ok(await started(win, PANE_FILM), 'B starts')
      await win.locator(PANE_FILM).click({ timeout: 3000 })
      await sleep(400)
      ok((await filmNow(win, PANE_FILM))?.paused, 'a click on the picture pauses it')
      // Step away and back with Up/Down from the film, not as a pick.
      await win.keyboard.press('ArrowDown')
      ok(await started(win, PANE_FILM), 'Down from it starts C')
      await win.locator(PANE_FILM).click({ timeout: 3000 }).catch(() => {})
      await sleep(400)
      await win.keyboard.press('ArrowUp')
      ok(await until(async () => (await pickedRow(win)) === 'B.mov', 5000), `Up comes back to B (${await pickedRow(win)})`)
      ok(await stillPaused(win, PANE_FILM), 'and B, which you paused, stays paused')
      // The pane closed and opened over it does not start it either.
      await win.locator(PANE_TOGGLE).first().click()
      await sleep(800)
      await win.locator(PANE_TOGGLE).first().click()
      await win.waitForSelector(PANE_FILM, { timeout: 10000 })
      ok(await stillPaused(win, PANE_FILM), 'and closing and opening the pane over it leaves it paused')
      // A real pick still plays, which is the rule since #139.
      await listRow(win, 'B.mov').click({ position: { x: 30, y: 10 } })
      ok(await started(win, PANE_FILM), 'a click on its row plays it (#139)')
    } finally {
      await app.close()
    }
    await sleep(900)
  }
  // A FILM NOBODY IS LOOKING AT STAYS SILENT (review of #491): a step behind
  // the list, and the same film in another tab.
  console.log('  -- a film nobody is looking at stays silent')
  {
    const quiet = filmFolder(fixtures, 'filmstart-quiet', ['A.mov', 'C.mov', 'E.mov'], { 'D.png': 'one.png', 'F.m4a': 'av/lossless.m4a' })
    const sounding = (win) => win.evaluate(() => [...document.querySelectorAll('video,audio')].filter((v) => !v.paused).length)
    const { app, win } = await launchWith({ ...NO_INDEX }, quiet)
    try {
      await win.waitForSelector(FOLDER_LIST, { timeout: 15000 })
      await listRow(win, 'D.png').click({ position: { x: 30, y: 10 } })
      await sleep(600)
      const toggle = win.locator(PANE_TOGGLE).first()
      if ((await toggle.getAttribute('aria-pressed')) === 'true') {
        await toggle.click()
        await sleep(700)
      }
      await viewFile(win, 'C.mov')
      await win.waitForSelector('video', { timeout: 10000 })
      await win.keyboard.press('ArrowDown')
      await until(async () => (await viewing(win)).includes('D.png'), 8000)
      await toList(win)
      await sleep(500)
      await win.evaluate(() => document.activeElement?.blur())
      await win.keyboard.press('ArrowDown')
      await sleep(2500)
      ok((await sounding(win)) === 0, `a step behind the list starts nothing (${await sounding(win)} playing)`)
      // Same film, another tab: a kept player that hears the other tab's intent
      // would be the film twice, one of them hidden.
      await viewFile(win, 'C.mov')
      await win.waitForSelector('video', { timeout: 10000 })
      await sleep(1500)
      await toList(win)
      await sleep(600)
      ok((await sounding(win)) === 0, 'Back with the pane shut stops it')
      await win.keyboard.press('Control+t')
      await sleep(1500)
      await explorerAt(win, quiet)
      await sleep(800)
      await viewFile(win, 'A.mov')
      await win.waitForSelector('video', { timeout: 10000 })
      await sleep(1200)
      await win.keyboard.press('ArrowDown')
      await sleep(2500)
      ok((await sounding(win)) === 1, `a film the other tab holds: stepped onto, it plays once (${await sounding(win)} playing)`)
      await toList(win)
      await listRow(win, 'C.mov').dblclick()
      await sleep(2500)
      ok((await sounding(win)) === 1, `and picked, it plays once (${await sounding(win)} playing)`)
      // A track played in full view stops on Back, pane open or not: only a
      // film carries on in the pane.
      await toList(win)
      await paneOn(win, 'A.mov')
      await listRow(win, 'F.m4a').dblclick()
      await win.waitForSelector('audio', { state: 'attached', timeout: 10000 })
      await until(() => win.evaluate(() => document.querySelector('audio')?.play().then(() => true, () => false)), 8000)
      await sleep(800)
      const tracking = await win.evaluate(() => !document.querySelector('audio').paused)
      await toList(win)
      await sleep(800)
      ok(tracking && (await win.evaluate(() => document.querySelector('audio')?.paused ?? true)), `Back with the pane open stops a track (playing before: ${tracking})`)
    } finally {
      await app.close()
    }
    await sleep(900)
  }
  // THE PLAYLIST: a film that ends hands over to one that plays.
  console.log('  -- a finished film hands over')
  {
    const { app, win } = await launchWith({ ...NO_INDEX }, dir)
    try {
      await win.waitForSelector(FOLDER_LIST, { timeout: 15000 })
      await viewFile(win, 'A.mov')
      await win.waitForSelector('video', { timeout: 10000 })
      await win.hover('video')
      await win.click('[aria-label="Player settings"]')
      await win.waitForSelector('[role="menu"][aria-label="Player settings"]', { timeout: 5000 })
      const box = win.locator('[role="menuitemcheckbox"]:has-text("Autoplay")').first()
      if ((await box.getAttribute('aria-checked')) !== 'true') await box.click()
      await win.keyboard.press('Escape')
      await sleep(300)
      await win.evaluate(() => {
        const v = document.querySelector('video')
        v.currentTime = Math.max(0, v.duration - 0.3)
        return v.play()
      })
      ok(await until(async () => (await viewing(win)).includes('B.mov'), 8000), 'the film ends and the next one is up')
      ok(await started(win, 'video'), `and the next one PLAYS (${JSON.stringify(await filmNow(win))})`)
      // The same in the pane, by the pref it shares with full view.
      await toList(win)
      await paneOn(win, 'C.mov')
      ok(await started(win, PANE_FILM), 'pane: the film it holds plays')
      await win.evaluate((s) => {
        const v = document.querySelector(s)
        v.currentTime = Math.max(0, v.duration - 0.3)
        return v.play()
      }, PANE_FILM)
      ok(await until(() => win.evaluate((s) => decodeURIComponent(document.querySelector(s)?.currentSrc ?? '').includes('D.mov'), PANE_FILM), 8000), 'pane: the film ends and the next one is up')
      ok(await started(win, PANE_FILM), 'and it plays there too')
      await win.evaluate((s) => document.querySelector(s)?.pause(), PANE_FILM)
      await viewFile(win, 'A.mov')
      await win.waitForSelector('video', { timeout: 10000 })
      await win.evaluate(() => document.querySelector('video')?.pause())
      await win.hover('video')
      await win.click('[aria-label="Player settings"]')
      await win.waitForSelector('[role="menu"][aria-label="Player settings"]', { timeout: 5000 })
      await win.locator('[role="menuitemcheckbox"]:has-text("Autoplay")').first().click()
      await win.keyboard.press('Escape')
    } finally {
      await app.close()
    }
  }
}


/**
 * THE FILM THAT MUST NOT GO ON WITHOUT YOU (owner, 2026-11-09: "if i close the
 * preview it pasuses then it plays jsut the aduio"). Refuses every direct src
 * whose film matches `names`, in the page and in any preview window it opens
 * (an element there has that window's own prototypes).
 */
const refuseFilms = (win, names) =>
  win.evaluate((n) => {
    const refused = new RegExp(n)
    const patch = (w) => {
      const set = w.Element.prototype.setAttribute
      w.Element.prototype.setAttribute = function (a, v) {
        if (this.tagName === 'VIDEO' && a === 'src' && refused.test(decodeURIComponent(String(v))) && String(v).startsWith('fsmedia://local')) return set.call(this, a, 'fsmedia://local/C%3A%5Cnope.mov')
        return set.call(this, a, v)
      }
    }
    patch(window)
    const open = window.open
    window.open = function (...a) {
      const w = open.apply(this, a)
      if (w) patch(w)
      return w
    }
  }, names)
/** Every player on the page, in both documents. */
const everyPlayer = (win) =>
  win.evaluate(() => {
    const docs = [['page', document]]
    const w = window.__prismPreviewWindow
    if (w && !w.closed) docs.push(['window', w.document])
    return docs.flatMap(([where, d]) =>
      [...d.querySelectorAll('video,audio')].map((v) => ({
        where,
        tag: v.tagName,
        paused: v.paused,
        muted: v.muted,
        t: Math.round(v.currentTime * 100) / 100,
        src: (v.currentSrc || '').slice(0, 24)
      }))
    )
  }).catch(() => [])
/** The film of this surface: 'none', 'shown' or 'playing'. */
const surfaceFilm = (win, mode) =>
  win.evaluate((m) => {
    const w = m === 'window' ? window.__prismPreviewWindow : window
    if (!w || w.closed) return { state: 'none' }
    const v = w.document.querySelector(m === 'window' ? '[data-preview-window-body] video' : '[data-browse-preview] video')
    if (!v) return { state: 'none' }
    return { state: !v.paused && v.currentTime > 0.15 ? 'playing' : 'shown', live: (v.currentSrc || '').startsWith('blob:'), paused: v.paused, t: v.currentTime }
  }, mode).catch(() => ({ state: 'none' }))
/** Main's live-job lines after `iso`. */
const jobsSince = async (iso) => (await filmLines()).filter((l) => l.op === 'live-job' && l.t > iso)

export async function filmCloseScenario(fixtures) {
  console.log('closing the preview stops the film and it stays stopped (owner, 2026-11-09)')
  if (!existsSync(join(fixtures, 'av', 'iphone-hevc.mov'))) {
    ok(false, 'the HEVC fixture was built')
    return
  }
  const names = Array.from({ length: 22 }, (_, i) => `F${String(i).padStart(2, '0')}.mov`)
  const dir = filmFolder(fixtures, 'filmclose', names)
  let n = 0
  const nextFilm = () => names[n++ % names.length]
  const cycle = async (win, label, { mode, way, moment, file }) => {
    await listRow(win, file).click({ position: { x: 30, y: 10 } })
    await sleep(300)
    await listRow(win, file).focus()
    if (mode === 'window') await win.keyboard.press('Space')
    else {
      if ((await win.locator(PANE_TOGGLE).first().getAttribute('aria-pressed')) !== 'true') await win.locator(PANE_TOGGLE).first().click()
    }
    const seen = await until(async () => (await surfaceFilm(win, mode)).state !== 'none', 8000)
    ok(seen, `${label}: the film came up`)
    if (moment === 'first-frame') await sleep(60)
    else if (moment === 'live-open') await sleep(450)
    else if (moment === 'rescue') await until(async () => (await surfaceFilm(win, mode)).live === true, 12000)
    else if (!(await until(async () => (await surfaceFilm(win, mode)).state === 'playing', 15000))) console.log(`  ${label}: never played before the close: ${JSON.stringify(await surfaceFilm(win, mode))}`)
    const t0 = await win.evaluate(() => new Date().toISOString())
    if (way === 'button') {
      if (mode === 'window') await win.evaluate(() => window.__prismPreviewWindow.document.querySelector('[data-preview-window-close]').click())
      else await win.locator(PANE_TOGGLE).first().click()
    } else {
      await listRow(win, file).focus()
      await win.keyboard.press(way)
    }
    // Sampled from the moment of the close: any element playing at any
    // instant after it is the sound with no picture.
    const samples = []
    const stopAt = Date.now() + 3500
    while (Date.now() < stopAt) {
      samples.push(await everyPlayer(win))
      await sleep(120)
    }
    const playing = samples.flat().filter((p) => !p.paused)
    const span = new Map()
    for (const p of samples.flat()) {
      const k = `${p.where}|${p.src}`
      span.set(k, { first: span.get(k)?.first ?? p.t, last: p.t })
    }
    const moved = [...span].filter(([, v]) => v.last - v.first > 0.25).map(([k, v]) => `${k} ${v.first}->${v.last}`)
    ok(playing.length === 0, `${label}: nothing plays after the close (${playing.length} samples, ${JSON.stringify(playing[0] ?? null)})`)
    ok(moved.length === 0, `${label}: and no time moves (${moved.join('; ') || 'none'})`)
    // A job the close raced (an open already in flight when the preview shut) may
    // start in main; it must be stopped, and a film playing steadily at the close
    // starts no job at all (a job for nobody: the owner's log of 03:22:35).
    const after = await jobsSince(t0)
    const startedJobs = after.filter((l) => l.ev === 'start')
    const running = [...new Set(startedJobs.map((l) => l.job))].filter((j) => !after.some((l) => l.job === j && (l.ev === 'kill' || l.ev === 'exit')))
    ok(running.length === 0, `${label}: no live job is left running for it (${JSON.stringify(running)})`)
    if (moment === 'playing') ok(startedJobs.length === 0, `${label}: and none starts for it (${startedJobs.length})`)
  }
  const CASES = [
    ['direct', {}, ['first-frame', 'playing']],
    ['live', { PRISM_E2E_FORCE_LIVE: '1' }, ['first-frame', 'live-open', 'playing']],
    ['rescue', {}, ['first-frame', 'rescue', 'playing']]
  ]
  const WAYS = { pane: ['button', 'Space'], window: ['Space', 'Escape', 'button'] }
  for (const [route, env, moments] of CASES) {
    console.log(`  -- ${route}`)
    n = 0
    const { app, win } = await launchWith({ ...env, ...NO_INDEX }, dir)
    let windowMode = false
    try {
      await win.waitForSelector(FOLDER_LIST, { timeout: 15000 })
      if (route === 'rescue') await refuseFilms(win, '\\.mov')
      if (await win.locator(PANE_FILM).count()) {
        await win.locator(PANE_TOGGLE).first().click()
        await sleep(700)
      }
      for (const moment of moments)
        for (const way of WAYS.pane) await cycle(win, `${route} pane ${moment} by ${way}`, { mode: 'pane', way, moment, file: nextFilm() })
      // The pane opened again over the same film plays it from where it was.
      {
        const file = nextFilm()
        await listRow(win, file).click({ position: { x: 30, y: 10 } })
        await sleep(300)
        await win.locator(PANE_TOGGLE).first().click()
        ok(await until(async () => (await surfaceFilm(win, 'pane')).t > 0.6, 15000), `${route}: the pane plays the film (${JSON.stringify(await surfaceFilm(win, 'pane'))})`)
        const was = (await surfaceFilm(win, 'pane')).t
        await win.locator(PANE_TOGGLE).first().click()
        await sleep(900)
        const stopped = await everyPlayer(win)
        ok(stopped.every((p) => p.paused), `${route}: the pane closed stops it (${JSON.stringify(stopped)})`)
        await win.locator(PANE_TOGGLE).first().click()
        ok(await until(async () => (await surfaceFilm(win, 'pane')).state === 'playing', 15000), `${route}: the pane opened again plays it (${JSON.stringify(await surfaceFilm(win, 'pane'))})`)
        const now = (await surfaceFilm(win, 'pane')).t
        ok(now >= was - 0.5, `${route}: and from where it was, not the start (${was} then ${now})`)
        await win.locator(PANE_TOGGLE).first().click()
        await sleep(700)
      }
      await explorerAt(win, dir)
      await pickStyleSegment(win, 'preview-opens', 'Window')
      windowMode = true
      await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
      await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 15000 })
      if ((await win.locator(PANE_TOGGLE).first().getAttribute('aria-pressed')) === 'true') {
        await win.locator(PANE_TOGGLE).first().click()
        await sleep(600)
      }
      await sleep(400)
      for (const moment of moments)
        for (const way of WAYS.window) await cycle(win, `${route} window ${moment} by ${way}`, { mode: 'window', way, moment, file: nextFilm() })
      // Reopening shows it playing again; a film you paused stays paused.
      const file = nextFilm()
      await cycle(win, `${route} window, again`, { mode: 'window', way: 'Space', moment: 'playing', file })
      await listRow(win, file).focus()
      await win.keyboard.press('Space')
      ok(await until(async () => (await surfaceFilm(win, 'window')).state === 'playing', 15000), `${route}: the window reopened over the film plays it (${JSON.stringify(await surfaceFilm(win, 'window'))})`)
      await win.evaluate(() => window.__prismPreviewWindow.document.querySelector('[data-preview-window-body] video').pause())
      await sleep(300)
      await listRow(win, file).focus()
      await win.keyboard.press('Space')
      await sleep(900)
      await win.keyboard.press('Space')
      await until(async () => (await surfaceFilm(win, 'window')).state !== 'none', 8000)
      await sleep(1200)
      const f = await surfaceFilm(win, 'window')
      ok(f.paused === true, `${route}: a film you paused stays paused when the window comes back (${JSON.stringify(f)})`)
      await listRow(win, file).focus()
      await win.keyboard.press('Space')
      await sleep(600)
    } finally {
      if (windowMode) await pickStyleSegment(win, 'preview-opens', 'Panel').catch(() => {})
      await app.close()
    }
    await sleep(900)
  }
}


/**
 * NO FLASH OF AN ERROR ON A FILM STILL ON ITS WAY (owner, 2026-11-09: "on mov
 * files in the preview it says cannot open this file for a brief second then
 * it plays the video"). Every change of the text is read as it happens (a
 * MutationObserver and every frame, in the page and the preview window), so a
 * flash of a few frames cannot be missed the way polling misses it. A file
 * nothing can rescue still says so.
 */
const FILM_ERRORS = 'can.t be played|cannot be opened|cannot open|could not be converted'
const watchErrors = (win) =>
  win.evaluate((re) => {
    const bad = new RegExp(re, 'i')
    window.__flashes = []
    const check = (doc, where) => {
      const m = bad.exec(doc.body?.textContent ?? '')
      if (m && !window.__flashes.some((f) => f.text === m[0] && f.where === where)) window.__flashes.push({ where, text: m[0], at: Math.round(performance.now()) })
    }
    const watch = (doc, where) => {
      check(doc, where)
      new doc.defaultView.MutationObserver(() => check(doc, where)).observe(doc.documentElement, { subtree: true, childList: true, characterData: true })
      const frame = () => {
        check(doc, where)
        doc.defaultView.requestAnimationFrame(frame)
      }
      doc.defaultView.requestAnimationFrame(frame)
    }
    watch(document, 'page')
    const open = window.open
    window.open = function (...a) {
      const w = open.apply(this, a)
      if (w) setTimeout(() => watch(w.document, 'window'), 0)
      return w
    }
  }, FILM_ERRORS)
const flashes = (win) => win.evaluate(() => window.__flashes ?? [])
const clearFlashes = (win) => win.evaluate(() => { window.__flashes = [] })

export async function filmFlashScenario(fixtures) {
  console.log('a film that can still be rescued shows no error (owner, 2026-11-09)')
  if (!existsSync(join(fixtures, 'av', 'iphone-hevc.mov'))) {
    ok(false, 'the HEVC fixture was built')
    return
  }
  const dir = filmFolder(fixtures, 'filmflash', ['A.mov', 'B.mov', 'C.mov', 'D.mov'], { 'Broken.mov': 'README.md' })
  const { app, win } = await launchWith({ ...NO_INDEX }, dir)
  let windowMode = false
  try {
    await win.waitForSelector(FOLDER_LIST, { timeout: 15000 })
    await watchErrors(win)
    await refuseFilms(win, '[ABCD]\\.mov')
    // THE PANE.
    await paneOn(win, 'A.mov')
    await listRow(win, 'B.mov').click({ position: { x: 30, y: 10 } })
    ok(await until(async () => { const f = await filmNow(win, PANE_FILM); return f?.route === 'live' && !f.paused && f.t > 0.15 }, 15000), `pane: refused, it plays live (${JSON.stringify(await filmNow(win, PANE_FILM))})`)
    let seen = await flashes(win)
    ok(seen.length === 0, `pane: no error text at any moment (${JSON.stringify(seen)})`)
    // FULL VIEW.
    await clearFlashes(win)
    await listRow(win, 'C.mov').dblclick()
    await win.waitForSelector('.browse-viewer-toolbar', { timeout: 8000 })
    ok(await until(async () => { const f = await filmNow(win, 'video'); return f?.route === 'live' && !f.paused && f.t > 0.15 }, 15000), `full view: refused, it plays live (${JSON.stringify(await filmNow(win, 'video'))})`)
    seen = await flashes(win)
    ok(seen.length === 0, `full view: no error text at any moment (${JSON.stringify(seen)})`)
    await win.locator('.browse-viewer-toolbar [aria-label="Back"]').click()
    await win.waitForSelector(FOLDER_LIST, { timeout: 8000 })
    await win.locator(PANE_TOGGLE).first().click()
    await sleep(800)
    // THE WINDOW.
    await clearFlashes(win)
    await explorerAt(win, dir)
    await pickStyleSegment(win, 'preview-opens', 'Window')
    windowMode = true
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 15000 })
    await listRow(win, 'D.mov').click({ position: { x: 30, y: 10 } })
    await sleep(300)
    await listRow(win, 'D.mov').focus()
    await win.keyboard.press('Space')
    ok(await until(async () => { const f = await surfaceFilm(win, 'window'); return f.state === 'playing' && f.live === true }, 15000), `window: refused, it plays live (${JSON.stringify(await surfaceFilm(win, 'window'))})`)
    seen = await flashes(win)
    ok(seen.length === 0, `window: no error text at any moment (${JSON.stringify(seen)})`)
    await listRow(win, 'D.mov').focus()
    await win.keyboard.press('Space')
    await sleep(700)
    // A REAL FAILURE STILL SAYS SO: not a film at all, renamed .mov.
    await pickStyleSegment(win, 'preview-opens', 'Panel')
    windowMode = false
    await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
    await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 15000 })
    await listRow(win, 'Broken.mov').click({ position: { x: 30, y: 10 } })
    await sleep(300)
    if (!(await win.locator(PANE_FILM).count())) await win.locator(PANE_TOGGLE).first().click()
    ok(await until(async () => new RegExp(FILM_ERRORS, 'i').test((await win.locator('[data-browse-preview]').textContent().catch(() => '')) ?? ''), 15000), `a file nothing can rescue says so (${(await win.locator('[data-browse-preview]').textContent().catch(() => '') ?? '').slice(0, 100)})`)
  } finally {
    if (windowMode) await pickStyleSegment(win, 'preview-opens', 'Panel').catch(() => {})
    await app.close()
  }
}

/**
 * THE AWKWARD CLOSES (review, 2026-11-09). The same promise as `filmClose`,
 * at the moments a person does not plan: toggled fast, shut and straight back,
 * stepped and shut, shut and off to another tab, a film at its end, the window
 * on and off under Space. And the two endings a film can have besides playing:
 * a refusal that lands after the probe chose live, and a rescue that fails too.
 */
const clickPane = (win, n, gap) =>
  win.evaluate(([n2, g]) => new Promise((done) => {
    let i = 0
    const go = () => {
      document.querySelector('[data-testid="folder-browser"] button[aria-label="Preview pane"]').click()
      if (++i < n2) setTimeout(go, g)
      else done()
    }
    go()
  }), [n, gap])
/** Nothing sounds or moves for a while, and no job stays behind, from `t0`. */
async function staysShut(win, label, t0) {
  const samples = []
  const stopAt = Date.now() + 2800
  while (Date.now() < stopAt) {
    samples.push(await everyPlayer(win))
    await sleep(110)
  }
  const playing = samples.flat().filter((p) => !p.paused)
  // A player mounted by the close seeks to its place once: that is no sound.
  const span = new Map()
  for (const sample of samples.slice(Math.floor(samples.length / 2))) {
    sample.forEach((p, i) => {
      const k = `${p.where}|${i}|${p.src}`
      span.set(k, { first: span.get(k)?.first ?? p.t, last: p.t })
    })
  }
  const moved = [...span].filter(([, v]) => v.last - v.first > 0.25).map(([k, v]) => `${k} ${v.first}->${v.last}`)
  ok(playing.length === 0, `${label}: nothing plays (${playing.length} samples, ${JSON.stringify(playing[0] ?? null)})`)
  ok(moved.length === 0, `${label}: no time moves (${moved.join('; ') || 'none'})`)
  const after = await jobsSince(t0)
  const running = [...new Set(after.filter((l) => l.ev === 'start').map((l) => l.job))].filter((j) => {
    const last = after.filter((l) => l.job === j).pop()
    return last.ev === 'start' || last.ev === 'encoder-fallback'
  })
  ok(running.length === 0, `${label}: no job left running (${JSON.stringify(running)})`)
}
/** The film of the tab in front (`surfaceFilm` takes the first player, and a
 * tab behind this one has its own). */
const frontFilm = (win, mode) =>
  mode === 'window'
    ? surfaceFilm(win, mode)
    : win.evaluate(() => {
        const v = document.querySelector('[data-browse-preview] [data-player-tab]:not([aria-hidden="true"]) video')
        if (!v) return { state: 'none' }
        return { state: !v.paused && v.currentTime > 0.15 ? 'playing' : 'shown', live: (v.currentSrc || '').startsWith('blob:'), paused: v.paused, t: v.currentTime }
      }).catch(() => ({ state: 'none' }))
const filmPlays = async (win, label, mode = 'pane', ms = 15000) => {
  const up = await until(async () => (await frontFilm(win, mode)).state === 'playing', ms)
  ok(up, `${label}: the film plays (${JSON.stringify(await frontFilm(win, mode))})`)
  if (!up) return
  // THE CLOCK STARTS WHEN THE FILM DOES (measured 2026-11-09). `playing` above
  // only says it is not paused and has a time past 0.15, which a live film
  // brought back on says at readyState 0, on the position it had kept: it took
  // 0.55 to 0.8 s to start, and then ran at 1x, so a fixed 900 ms from here was
  // mostly the wait. So: up to 5 s for the time to move at all, and then it has
  // to keep moving through the same 900 ms. One that never starts fails here,
  // and one that starts and sticks fails below.
  const a = (await frontFilm(win, mode)).t
  const started = await until(async () => (await frontFilm(win, mode)).t > a + 0.05, 5000, 40)
  const from = (await frontFilm(win, mode)).t
  if (!started) return ok(false, `${label}: and its time moves (stuck at ${a} for 5 s, now ${from})`)
  await sleep(900)
  const b = (await frontFilm(win, mode)).t
  ok(b > from + 0.2, `${label}: and its time moves (${a}, started, ${from} then ${b})`)
}
const nowIso = (win) => win.evaluate(() => new Date().toISOString())

export async function filmAbuseScenario(fixtures) {
  console.log('closing the preview at awkward moments (review, 2026-11-09)')
  if (!existsSync(join(fixtures, 'av', 'iphone-hevc.mov'))) {
    ok(false, 'the HEVC fixture was built')
    return
  }
  const names = Array.from({ length: 16 }, (_, i) => `G${String(i).padStart(2, '0')}.mov`)
  const dir = filmFolder(fixtures, 'filmabuse', names)
  for (const [route, env] of [['direct', {}], ['live', { PRISM_E2E_FORCE_LIVE: '1' }], ['rescue', {}]].filter(([r]) => !process.env.ABUSE_ROUTE || process.env.ABUSE_ROUTE.includes(r))) {
    console.log(`  -- ${route}`)
    let n = 0
    const next = () => names[n++ % names.length]
    const { app, win } = await launchWith({ ...env, ...NO_INDEX }, dir)
    try {
      await win.waitForSelector(FOLDER_LIST, { timeout: 15000 })
      if (route === 'rescue') await refuseFilms(win, '\\.mov')
      await paneOn(win, next())
      await sleep(600)
      const pick = async () => {
        const f = next()
        await listRow(win, f).click({ position: { x: 30, y: 10 } })
        await filmPlays(win, `${route}: ${f} before`)
      }
      for (const gap of [0, 40, 120, 300]) {
        await pick()
        const t0 = await nowIso(win)
        await clickPane(win, 5, gap)
        await staysShut(win, `${route} five toggles ${gap}ms, ends shut`, t0)
        await clickPane(win, 1, 0)
        await filmPlays(win, `${route} after five toggles ${gap}ms`)
      }
      for (const gap of [0, 40, 120, 300, 700]) {
        await pick()
        await clickPane(win, 2, gap)
        await filmPlays(win, `${route} shut and straight back, ${gap}ms`)
        await pick()
        await clickPane(win, 6, gap)
        await filmPlays(win, `${route} six toggles ${gap}ms, ends open`)
      }
      // A step, and the close on its heels.
      await pick()
      let t0 = await nowIso(win)
      await win.keyboard.press('ArrowDown')
      await clickPane(win, 1, 0)
      await staysShut(win, `${route} step then close`, t0)
      await win.keyboard.press('ArrowDown')
      await clickPane(win, 1, 0)
      await filmPlays(win, `${route} step while shut, then open`)
      // The close and a new tab at once, and back.
      t0 = await nowIso(win)
      await clickPane(win, 1, 0)
      await win.keyboard.press('Control+t')
      await sleep(600)
      await staysShut(win, `${route} close and new tab`, t0)
      await win.keyboard.press('Control+w')
      await sleep(600)
      await staysShut(win, `${route} back on its tab`, t0)
      await clickPane(win, 1, 0)
      await filmPlays(win, `${route} open after the tab`)
      // A film that reached its end, closed, opened again.
      await win.evaluate(() => { const v = document.querySelector('[data-browse-preview] video'); v.currentTime = Math.max(0, v.duration - 0.4) })
      const ended = await until(() => win.evaluate(() => document.querySelector('[data-browse-preview] video')?.ended === true), 9000)
      console.log(`  ${route}: reached the end: ${ended}`)
      t0 = await nowIso(win)
      await clickPane(win, 1, 0)
      await staysShut(win, `${route} ended then closed`, t0)
      await clickPane(win, 1, 0)
      await sleep(2500)
      const late = await surfaceFilm(win, 'pane')
      const text = (await win.locator('[data-browse-preview]').textContent().catch(() => '')) ?? ''
      ok(late.state !== 'none' && !new RegExp(FILM_ERRORS, 'i').test(text), `${route} ended, opened again: a film and no error (${JSON.stringify(late)}, ${text.slice(0, 80)})`)
      console.log(`  ${route}: ended film reopened: ${JSON.stringify(late)}`)
      // The window, on and off fast.
      await explorerAt(win, dir)
      await pickStyleSegment(win, 'preview-opens', 'Window')
      await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
      await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 15000 })
      if ((await win.locator(PANE_TOGGLE).first().getAttribute('aria-pressed')) === 'true') {
        await win.locator(PANE_TOGGLE).first().click()
        await sleep(600)
      }
      await sleep(400)
      const f = next()
      await listRow(win, f).click({ position: { x: 30, y: 10 } })
      await sleep(300)
      await listRow(win, f).focus()
      await win.keyboard.press('Space')
      await filmPlays(win, `${route} window`, 'window')
      for (const gap of [40, 120, 320]) {
        t0 = await nowIso(win)
        for (let i = 0; i < 5; i += 1) {
          await listRow(win, f).focus()
          await win.keyboard.press('Space')
          await sleep(gap)
        }
        await staysShut(win, `${route} window Space x5 ${gap}ms, ends shut`, t0)
        await listRow(win, f).focus()
        await win.keyboard.press('Space')
        await filmPlays(win, `${route} window back after ${gap}ms`, 'window')
      }
      await listRow(win, f).focus()
      await win.keyboard.press('Space')
      await sleep(600)
      t0 = await nowIso(win)
      await pickStyleSegment(win, 'preview-opens', 'Panel').catch(() => {})
      await win.locator('[role="tablist"] [data-pinned] [role="tab"]').click()
      await win.waitForSelector('[data-testid="browse-list"] .browse-row', { timeout: 15000 })
      await staysShut(win, `${route} window shut, then the Panel`, t0)
      const paneUp = (await win.locator(PANE_TOGGLE).first().getAttribute('aria-pressed')) === 'true'
      if (!paneUp) await clickPane(win, 1, 0)
      await filmPlays(win, `${route} the pane after the window`)
      t0 = await nowIso(win)
      await clickPane(win, 1, 0)
      await staysShut(win, `${route} and the pane closed`, t0)
    } finally {
      await app.close()
    }
    await sleep(900)
  }
  // A refusal that lands after the probe chose live: the abandoned direct
  // start's own error, while the job is still being opened.
  {
    const late = filmFolder(fixtures, 'filmlate', ['L0.mov', 'L1.mov'])
    const { app, win } = await launchWith({ PRISM_E2E_FORCE_LIVE: '1', ...NO_INDEX }, late)
    try {
      await win.waitForSelector(FOLDER_LIST, { timeout: 15000 })
      await watchErrors(win)
      await win.evaluate(() => {
        const rm = Element.prototype.removeAttribute
        Element.prototype.removeAttribute = function (a) {
          if (this.tagName === 'VIDEO' && a === 'src' && String(this.getAttribute('src')).startsWith('fsmedia://local')) {
            let aborted = false
            this.addEventListener('abort', () => (aborted = true), { once: true })
            setTimeout(() => !aborted && this.dispatchEvent(new Event('error')), 15)
          }
          return rm.call(this, a)
        }
      })
      await paneOn(win, 'L0.mov')
      await listRow(win, 'L1.mov').click({ position: { x: 30, y: 10 } })
      await filmPlays(win, 'late refusal')
      const seen = await flashes(win)
      ok(seen.length === 0, `a refusal landing after the probe chose live shows no error (${JSON.stringify(seen)})`)
    } finally {
      await app.close()
    }
    await sleep(900)
  }
  // A real film whose rescue fails too: a valid header, its picture data gone.
  {
    const bad = filmFolder(fixtures, 'filmbad', ['Bad.mov', 'Fine.mov'])
    const b = readFileSync(join(bad, 'Bad.mov'))
    const at = b.indexOf(Buffer.from('mdat'))
    const moov = b.indexOf(Buffer.from('moov'))
    const end = moov > at ? moov - 8 : b.length
    for (let i = at + 2004; i < end; i += 1) b[i] = 0xff
    writeFileSync(join(bad, 'Bad.mov'), b)
    const { app, win } = await launchWith({ ...NO_INDEX }, bad)
    try {
      await win.waitForSelector(FOLDER_LIST, { timeout: 15000 })
      await refuseFilms(win, 'Bad\\.mov')
      await paneOn(win, 'Fine.mov')
      await listRow(win, 'Bad.mov').click({ position: { x: 30, y: 10 } })
      const said = await until(async () => new RegExp(FILM_ERRORS, 'i').test((await win.locator('[data-browse-preview]').textContent().catch(() => '')) ?? ''), 40000)
      const state = await surfaceFilm(win, 'pane')
      const text = (await win.locator('[data-browse-preview]').textContent().catch(() => '')) ?? ''
      ok(said, `a film whose rescue fails too says so (${JSON.stringify(state)}, ${text.slice(0, 120)})`)
      const lines = (await filmLines()).filter((l) => /Bad\.mov/.test(l.path ?? l.file ?? '')).map((l) => JSON.stringify(l))
      console.log('  bad film lines:', lines.length)
    } finally {
      await app.close()
    }
  }
}

/**
 * A HEALTHY FILM STAYS ON ITS ROUTE (2026-11-08). Going live is a rescue for
 * a film that shows nothing, so a film the player shows well must never be
 * taken there: not for being scrubbed while paused, and not for a fade-in
 * from black. And a film the next one replaces stops at once, even when that
 * next film is still waiting for its live job.
 */
export async function movGuardScenario(fixtures) {
  console.log('a healthy film is left on its route (2026-11-08)')
  const plain = join(fixtures, 'av', 'iphone-hevc.mov')
  const dark = join(fixtures, 'av', 'hevc-dark-open.mov')
  if (!existsSync(plain) || !existsSync(dark)) {
    ok(false, 'the HEVC fixtures were built (needs libkvazaar in the bundled ffmpeg)')
    return
  }
  const dir = join(fixtures, 'movguard')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  for (const n of ['A_scrub.mov', 'B_film.mov', 'C_rescued.mov']) copyFileSync(plain, join(dir, n))
  copyFileSync(dark, join(dir, 'D_dark.mov'))

  // A paused HEVC film, past the bound, scrubbed: every seek drops readyState
  // for a moment, and that is no reason to transcode it.
  // Opened as a file, so it starts paused: a double-click in the list plays.
  let { app, win } = await launchWith({ ...NO_INDEX }, join(dir, 'A_scrub.mov'))
  try {
    await win.waitForSelector('video', { timeout: 15000 })
    await sleep(4800)
    const before = await filmNow(win)
    ok(before.route === 'direct' && before.w > 0 && before.paused, `the film is up, paused, direct (${JSON.stringify(before)})`)
    await win.evaluate(() => {
      const v = document.querySelector('video')
      window.__low = 0
      window.__all = 0
      window.__scrub = setInterval(() => {
        v.currentTime = Math.random() * 10
      }, 70)
      window.__ready = setInterval(() => {
        window.__all += 1
        if (v.readyState < 2) window.__low += 1
      }, 11)
    })
    await sleep(8000)
    console.log(`  scrub: readyState under 2 in ${await win.evaluate(() => { clearInterval(window.__scrub); clearInterval(window.__ready); return `${window.__low} of ${window.__all}` })} samples`)
    await sleep(800)
    const after = await filmNow(win)
    const went = (await filmLines()).filter((l) => l.ev === 'to-live' && String(l.path).includes('A_scrub'))
    ok(after.route === 'direct' && went.length === 0, `scrubbed while paused, it stays direct (${after.route}, ${JSON.stringify(went)})`)
  } finally {
    await app.close()
  }
  await sleep(800)

  // Three seconds of black, then a picture: a fade-in, not a dead decoder.
  ;({ app, win } = await launchWith({ ...NO_INDEX }, dir))
  try {
    await win.waitForSelector(FOLDER_LIST, { timeout: 15000 })
    await viewFile(win, 'D_dark.mov')
    await sleep(900)
    if ((await filmNow(win))?.paused) await win.locator('video').first().click({ timeout: 3000 }).catch(() => {})
    await until(async () => ((await filmNow(win))?.t ?? 0) > 3.6, 15000)
    const now = await filmNow(win)
    const lines = (await filmLines()).filter((l) => String(l.path).includes('D_dark'))
    ok(now.route === 'direct' && !lines.some((l) => l.ev === 'black' || l.ev === 'to-live'), `opening on black, it stays direct (${now.route}, ${JSON.stringify(lines.map((l) => l.ev))})`)
    ok(now.lit > 3, `and the picture comes up (lit ${now.lit})`)
  } finally {
    await app.close()
  }
  await sleep(800)

  // A film remembered as live, stepped to from one that is playing: the old
  // film must stop, not play on under the new film's name.
  ;({ app, win } = await launchWith({ PRISM_E2E_NO_PICTURE: 'C_rescued', ...NO_INDEX }, dir))
  try {
    await win.waitForSelector(FOLDER_LIST, { timeout: 15000 })
    await viewFile(win, 'C_rescued.mov')
    ok(await until(async () => (await filmNow(win))?.route === 'live', 20000), 'the film with no picture goes live, and is remembered')
    await viewFile(win, 'B_film.mov')
    await sleep(700)
    if ((await filmNow(win))?.paused) await win.locator('video').first().click({ timeout: 3000 }).catch(() => {})
    ok(await until(async () => { const f = await filmNow(win); return !!f && f.route === 'direct' && f.t > 0.2 && !f.paused }, 15000), 'the next film plays direct')
    await win.evaluate(() => {
      window.__old = 0
      window.__watch = setInterval(() => {
        const v = document.querySelector('video')
        if (v && !v.paused && !v.hasAttribute('src') && (v.currentSrc || '').startsWith('fsmedia')) window.__old += 1
      }, 8)
    })
    await win.keyboard.press('PageDown')
    ok(await until(async () => (await filmNow(win))?.route === 'live', 15000), 'stepping to the remembered film takes it live at once')
    const ghost = await win.evaluate(() => {
      clearInterval(window.__watch)
      return window.__old
    })
    ok(ghost === 0, `and the film before it stopped at once (played on for ${ghost} checks with no source)`)
    // Stopped while its ffmpeg still holds a file (Windows: EBUSY on the
    // delete): the job's folder must still go, and nothing may be thrown.
    await viewFile(win, 'B_film.mov')
    const liveDir = join(PROFILE, 'live')
    const left = () => (existsSync(liveDir) ? readdirSync(liveDir) : [])
    ok(await until(() => left().length === 0, 8000), `the live job's folder is gone (${left().join(', ')})`)
    await sleep(2600)
    const thrown = readFileSync(join(DIAG_DIR, 'diag.jsonl'), 'utf8').split('\n').filter((l) => l.includes('main-rejection'))
    ok(thrown.length === 0, `and main threw nothing while stopping it (${thrown.join(' ').slice(0, 200)})`)
  } finally {
    await app.close()
  }
  ok(await until(async () => (await processCount('ffmpeg.exe', '*movguard*')) === 0, 8000), 'and no ffmpeg is left behind')
}

/**
 * AN iPHONE'S HEVC .MOV PLAYS, WHATEVER THE PC CAN DECODE (owner,
 * 2026-11-08: "make prism support .mov, i dont think it does"). This PC
 * decodes HEVC through its GPU, so the film plays as it is and nothing is
 * transcoded: asserted first. Then the live route a PC WITHOUT HEVC takes is
 * forced (`PRISM_E2E_FORCE_LIVE`, as the phone's e2e forces an encode): the
 * picture plays through hls.js with its portrait turn kept, the bar knows the
 * whole length from the first second, a seek past what ffmpeg has made lands,
 * pause holds, and leaving the film leaves no ffmpeg on it. The preview pane
 * takes the same route. The fixture is synthetic (libkvazaar HEVC, AAC, a
 * quarter-turn display matrix); the owner's own films are `movOwner`.
 */
export async function movHevcScenario(fixtures) {
  console.log('an iPhone HEVC .mov plays, directly or live (2026-11-08)')
  const src = join(fixtures, 'av', 'iphone-hevc.mov')
  if (!existsSync(src)) {
    ok(false, 'the HEVC fixture was built (needs libkvazaar in the bundled ffmpeg)')
    return
  }
  const dir = join(fixtures, 'movhevc')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'IMG_0001.MOV')
  copyFileSync(src, file)
  writeFileSync(join(dir, 'notes.txt'), 'not a film')
  const transcodes = () => processCount('ffmpeg.exe', '*movhevc*IMG_0001*')
  const film = (sel = 'video') =>
    win.evaluate((s) => {
      const v = document.querySelector(s)
      if (!v) return null
      return {
        src: v.currentSrc || v.getAttribute('src') || '',
        w: v.videoWidth,
        h: v.videoHeight,
        t: v.currentTime,
        dur: v.duration,
        ready: v.readyState,
        paused: v.paused,
        frames: v.getVideoPlaybackQuality?.().totalVideoFrames ?? 0
      }
    }, sel)
  let app
  let win

  // 1. Direct, on a PC that decodes HEVC: the file itself, no transcode.
  ;({ app, win } = await launch(file))
  try {
    await win.waitForSelector('video', { timeout: 10000 })
    const can = await win.evaluate(() => document.createElement('video').canPlayType('video/mp4; codecs="hvc1.1.6.L120.90"'))
    await win.evaluate(() => document.querySelector('video')?.play().catch(() => {}))
    ok(await until(async () => ((await film())?.w ?? 0) > 0 && ((await film())?.t ?? 0) > 0.3, 20000), `the film plays (${JSON.stringify(await film())})`)
    const f = await film()
    if (can) {
      ok(f.src.startsWith('fsmedia://local/'), `this PC decodes HEVC (${can}): the file itself plays, no transcode (${f.src.slice(0, 40)})`)
      ok((await transcodes()) === 0, 'and no ffmpeg runs on it')
    } else {
      ok(f.src.startsWith('blob:'), 'this PC cannot decode HEVC: the live route plays it')
    }
    ok(f.w === 360 && f.h === 640, `the quarter turn is honoured: portrait (${f.w}x${f.h})`)
  } finally {
    await app.close()
  }
  await sleep(800)

  // 2. Forced live: the route a PC without HEVC takes.
  ;({ app, win } = await launchWith({ PRISM_E2E_FORCE_LIVE: '1' }, file))
  try {
    await win.waitForSelector('video', { timeout: 10000 })
    await win.evaluate(() => document.querySelector('video')?.play().catch(() => {}))
    ok(await until(async () => ((await film())?.w ?? 0) > 0 && ((await film())?.t ?? 0) > 0.5, 30000), `live: the picture plays, time moving (${JSON.stringify(await film())})`)
    let f = await film()
    ok(f.src.startsWith('blob:'), `through hls.js, not the file (${f.src.slice(0, 30)})`)
    ok(f.w === 360 && f.h === 640, `the transcode keeps the turn: portrait (${f.w}x${f.h})`)
    ok(f.frames > 0, `frames really decode (${f.frames})`)
    ok(Math.abs(f.dur - 12) < 0.6, `the bar knows the whole film from the start (${f.dur})`)
    ok((await win.locator('[data-transport]').textContent().catch(() => '')).includes('0:12'), 'and says 0:12')
    // A 12 s film is encoded whole in well under a second, so its ffmpeg may
    // already have finished: the job's folder is what proves a job exists.
    const liveDir = join(PROFILE, 'live')
    ok(existsSync(liveDir) && readdirSync(liveDir).length === 1, 'one live job, in main’s own folder')
    // A seek past what the first run has made: segment 2 of 3.
    await win.evaluate(() => {
      const v = document.querySelector('video')
      v.currentTime = 9
      void v.play().catch(() => {})
    })
    ok(await until(async () => { const g = await film(); return g.t >= 9.2 && g.ready >= 3 }, 20000), `a seek to 0:09 lands and plays on (${JSON.stringify(await film())})`)
    await win.evaluate(() => document.querySelector('video').pause())
    await sleep(400)
    const t0 = (await film()).t
    await sleep(700)
    f = await film()
    ok(f.paused && Math.abs(f.t - t0) < 0.05, `pause holds (${t0} -> ${f.t})`)
    await win.screenshot({ path: join(SHOTS, 'mov-hevc-live.png') })

    // Back to the list: the player is kept for the preview (the deck), and
    // the pane below carries on with the same stream.
    await toList(win)

    // The preview pane takes the same route.
    const box = await listRow(win, 'IMG_0001.MOV').boundingBox()
    await listRow(win, 'IMG_0001.MOV').click({ position: { x: 30, y: box.height / 2 } })
    await sleep(600)
    const pane = '[data-browse-preview] video'
    if (!(await win.locator(pane).count())) {
      await win.locator('[data-testid="folder-browser"] button[aria-label="Preview pane"]').first().click()
    }
    await win.waitForSelector(pane, { timeout: 10000 })
    await win.evaluate((s) => document.querySelector(s)?.play().catch(() => {}), pane)
    ok(await until(async () => { const g = await film(pane); return !!g && g.w > 0 && g.t > 0.3 && g.src.startsWith('blob:') }, 30000), `the preview pane shows it, the tab's kept player on the same live stream (${JSON.stringify(await film(pane))})`)
    await win.locator('[data-testid="folder-browser"] button[aria-label="Preview pane"]').first().click()
    ok(await until(async () => (await win.locator(pane).count()) === 0, 5000), 'the pane closes')
    ok(await until(async () => (await transcodes()) === 0, 8000), `and its ffmpeg stops with it (${await transcodes()})`)
    const left = () => (existsSync(liveDir) ? readdirSync(liveDir) : [])
    // The tab keeps its player while it holds the film (lib/mediaDeck), so
    // the film is let go by opening another file in that tab.
    await viewFile(win, 'notes.txt')
    ok(await until(() => left().length === 0, 8000), `the player gone, its job and segments are gone too (${left().join(', ')})`)
  } finally {
    await app.close()
  }
  ok(await until(async () => (await transcodes()) === 0, 8000), 'nothing transcoding after the app is gone')
  await sleep(800)

  // 3. A live film, then a direct one, in ONE tab (owner, 2026-11-08): the
  // direct film after a live one used to be an empty player.
  const walkDir = join(fixtures, 'movhevc-walk')
  rmSync(walkDir, { recursive: true, force: true })
  mkdirSync(walkDir, { recursive: true })
  copyFileSync(src, join(walkDir, 'IMG_0001.MOV'))
  copyFileSync(src, join(walkDir, 'IMG_0002.MOV'))
  ;({ app, win } = await launchWith({ PRISM_E2E_FORCE_LIVE: 'IMG_0001' }, walkDir))
  try {
    await win.waitForSelector(FOLDER_LIST, { timeout: 15000 })
    await walkFilms(win, [['IMG_0001.MOV', 'list', 2500], ['IMG_0002.MOV', 'list', 2500], ['IMG_0001.MOV', 'list', 800], ['IMG_0002.MOV', 'list', 1500]])
  } finally {
    await app.close()
  }
}
export async function stillsAndSubsScenario(fixtures) {
  console.log('stills and subtitles Chromium cannot read')
  {
    // A Targa: Chromium draws none of these, so a picture here means main
    // decoded it and served PNG.
    const { app, win } = await launch(join(fixtures, 'av', 'still.tga'))
    try {
      await win.waitForSelector('img', { timeout: 10000 })
      await win.waitForFunction(() => (document.querySelector('img')?.naturalWidth ?? 0) > 0, undefined, {
        timeout: 10000
      })
      ok(true, 'a Targa still is decoded and shown')
      ok(
        await win.evaluate(() => document.querySelector('img').naturalWidth === 160),
        'at its real size, not a placeholder'
      )
    } finally {
      await app.close()
    }
  }
  await sleep(700)
  {
    // SubStation Alpha: listed like any sidecar, converted on the way in.
    const { app, win } = await launch(join(fixtures, 'av', 'subbed.mp4'))
    try {
      await win.waitForSelector('video', { timeout: 10000 })
      await win.hover('video')
      await win.click('[aria-label="Player settings"]')
      await win.waitForSelector('[role="menu"][aria-label="Player settings"]', { timeout: 5000 })
      await win.click('[data-menu-row="subtitles"]')
      await win.waitForSelector('[data-menu-section="subtitles"]', { timeout: 5000 })
      ok(
        (await win.locator('[role="menuitemradio"]:has-text("Subtitles")').count()) > 0,
        'an .ass sidecar is offered as a track'
      )
      await win.click('[role="menuitemradio"]:has-text("Subtitles")')
      await win.waitForFunction(
        () => {
          const t = document.querySelector('video')?.textTracks
          return t && t.length > 0 && t[0].cues && t[0].cues.length > 0
        },
        undefined,
        { timeout: 10000 }
      )
      ok(true, 'and its cues load, converted to WebVTT by ffmpeg')
    } finally {
      await app.close()
    }
  }
}

/**
 * The video's right-click menu (2026-08-27): VLC-shaped, and the picture modes
 * it carries.
 */
export async function videoMenuScenario(fixtures) {
  console.log('the video menu')
  const { app, win } = await launch(join(fixtures, 'ep1.mp4'))
  try {
    await win.waitForSelector('video', { timeout: 15000 })
    // PAUSE it, and not only for quiet: the shared profile has autoplay on
    // from the player-settings scenario, and these fixtures are two seconds
    // long - left running, ep1 ends and ep2 is what the menu describes.
    await win.evaluate(() => {
      const v = document.querySelector('video')
      if (v) {
        v.muted = true
        v.pause()
      }
    })
    await sleep(1000)
    const rows = () => win.locator('[role="menuitem"]').allTextContents()
    const cls = () => win.evaluate(() => document.querySelector('video')?.className ?? '')
    const openMenu = async () => {
      // Escape only when a menu is up: with none, Escape closes the WINDOW,
      // which is the app behaving correctly and the test not.
      if (await win.locator('[role="menu"]').count()) await win.keyboard.press('Escape')
      await win.locator('video').click({ button: 'right', position: { x: 200, y: 150 } })
      await sleep(400)
      return rows()
    }

    const items = await openMenu()
    ok(items.some((t) => t.startsWith('Next video')), 'the menu offers Next video')
    ok(items.some((t) => t.startsWith('Previous video')), 'and Previous video')
    ok(items.some((t) => t.startsWith('Picture')), 'and the picture modes')
    ok(items.some((t) => t.startsWith('Speed')), 'and speed')
    ok(items.some((t) => t.startsWith('Subtitles')), 'and subtitles')
    ok(items.some((t) => t.includes('Explorer')), 'and the file itself')
    // Trimmed on purpose (owner, 2026-08-27): a click and a double-click
    // already play and fullscreen.
    ok(!items.some((t) => /^(Play|Pause)/.test(t)), 'and NOT play/pause')
    ok(!items.some((t) => t.startsWith('Fullscreen')), 'and not fullscreen')

    // The speed row carries the rate the cog's slider drives.
    ok(
      items.some((t) => /^Speed1\.00/.test(t.replace(/\s/g, ''))),
      `speed shows the current rate (${JSON.stringify(items.find((t) => t.startsWith('Speed')))})`
    )

    // Picture: fit is where it starts, fill crops instead.
    ok((await cls()).includes('object-contain'), 'the picture starts fitted to the window')
    await win.locator('[role="menuitem"]', { hasText: 'Picture' }).hover()
    await sleep(400)
    const modes = await rows()
    ok(!modes.some((t) => t.startsWith('Original size')), 'original size was cut, and is gone')
    await win.locator('[role="menuitem"]', { hasText: 'Fill window' }).click()
    await sleep(400)
    ok((await cls()).includes('object-cover'), 'Fill window crops instead of letterboxing')

    // Subtitles: the sidecar is found, and a file can be added by hand.
    await openMenu()
    await win.locator('[role="menuitem"]', { hasText: 'Subtitles' }).hover()
    await sleep(400)
    const subs = await rows()
    ok(subs.some((t) => t.includes('Add subtitle file')), 'subtitles can be pointed at a file by hand')

    // Next video: ep2 is the next VIDEO, and the images in between are stepped over.
    await openMenu()
    await win.locator('[role="menuitem"]', { hasText: 'Next video' }).click()
    await win
      .waitForFunction(() => /ep2/.test(document.querySelector('video')?.getAttribute('src') ?? ''), null, { timeout: 8000 })
      .catch(() => {})
    ok(
      /ep2/.test((await win.locator('video').getAttribute('src')) ?? ''),
      'Next video moves to the next VIDEO in the folder'
    )
    await openMenu()
    await win.locator('[role="menuitem"]', { hasText: 'Previous video' }).click()
    await win
      .waitForFunction(() => /ep1/.test(document.querySelector('video')?.getAttribute('src') ?? ''), null, { timeout: 8000 })
      .catch(() => {})
    ok(
      /ep1/.test((await win.locator('video').getAttribute('src')) ?? ''),
      'and Previous video comes back'
    )

    // Escape closes the MENU, not the window.
    await openMenu()
    await win.keyboard.press('Escape')
    await sleep(400)
    ok((await win.locator('[role="menu"]').count()) === 0, 'Escape closes the menu')
    ok((await win.locator('video').count()) === 1, 'and leaves the window alone')
  } finally {
    await app.close()
  }
}

/**
 * A paused film stays paused across a tab switch, and the cog's
 * "pause playback" choice (2026-08-26).
 */
export async function pauseScenario(fixtures) {
  console.log('pausing')
  const { app, win } = await launch(join(fixtures, 'ep1.mp4'))
  try {
    await win.waitForSelector('video', { timeout: 15000 })
    await win.evaluate(() => { const v = document.querySelector('video'); v.muted = true })
    await sleep(1200)
    const paused = () => win.evaluate(() => document.querySelector('video')?.paused ?? null)
    // The launch is the harness's seeded project (2026-09-22). That a film
    // Windows hands over PLAYS (#139) is proved where it now lands, in the
    // Explorer tab: openInExplorerScenario.
    ok(await win.evaluate(() => !!document.querySelector('video')), 'the film is on screen')
    await win.evaluate(() => { const v = document.querySelector('video'); v.pause(); v.currentTime = 0 })
    await sleep(300)
    ok((await paused()) === true, 'and pauses when told to')
    await win.evaluate(() => { void document.querySelector('video').play() })
    await sleep(400)
    ok((await paused()) === false, 'and plays when told to')
    await win.evaluate(() => document.querySelector('video').pause())
    await sleep(300)
    ok((await paused()) === true, 'a film pauses when told to')

    // Settings is a TAB, and a tab renders only while it is in front - which
    // used to take the film's element with it. Every tab holding media keeps
    // its player now (lib/mediaDeck), so switching is not a handoff at all:
    // the SAME element carries on, unseen.
    await win.evaluate(() => {
      const v = document.querySelector('video')
      v.dataset.stamp = 'first'
      window.__pauses = 0
      v.addEventListener('pause', () => { window.__pauses += 1 })
    })
    await win.locator('[aria-label="Settings"]').click()
    await sleep(900)
    const hidden = await win.evaluate(() => {
      const v = document.querySelector('video')
      return v ? { stamp: v.dataset.stamp, paused: v.paused, t: v.currentTime } : null
    })
    ok(hidden?.stamp === 'first', 'the player follows you: the element is still the one you left')
    ok(hidden?.paused === true, 'a film you had stopped is still stopped')

    // ...and a film that was RUNNING keeps running, with no pause in between.
    await win.evaluate(() => { const v = document.querySelector('video'); v.currentTime = 0.1; void v.play() })
    await sleep(500)
    const t1 = await win.evaluate(() => document.querySelector('video').currentTime)
    await win.locator('[data-tab]:not([data-pinned])').first().click()
    await sleep(700)
    const t2 = await win.evaluate(() => document.querySelector('video')?.currentTime ?? -1)
    ok(t2 > t1, 'the clock ran while another tab was in front')
    ok(
      (await win.evaluate(() => window.__pauses)) === 0,
      'and it never paused once: no pause-and-unpause on the way through'
    )
    ok(
      (await win.evaluate(() => document.querySelector('video')?.crossOrigin)) === 'anonymous',
      'the video is fetched CORS-clean, so a boost over 100% is loud and not silent'
    )
    ok((await win.locator('video').count()) === 1, 'and one player, never two')

    // A CLICK on a film PLAYS it (owner, 2026-09-03), which narrows the
    // 2026-08-28 rule rather than reversing it: a restore still arrives
    // paused. The click is the intent, and since #139 so is Explorer's.
    // Paused AT THE START: the fixtures are two seconds long and the shared
    // profile has autoplay-next on, so what is on screen here may already be
    // ep2, near its end - and a film that ENDS during the wait below reads
    // as paused, which is not what is being asked.
    await win.evaluate(() => { const v = document.querySelector('video'); v.pause(); v.currentTime = 0 })
    await viewFile(win, 'ep2.mp4')
    await win.waitForFunction(
      () => {
        const v = document.querySelector('video')
        return !!v && /ep2/i.test(v.currentSrc || v.src)
      },
      null,
      { timeout: 8000 }
    )
    await win.evaluate(() => { document.querySelector('video').muted = true })
    await sleep(900)
    ok(
      (await win.evaluate(() => document.querySelector('video')?.paused)) === false,
      'a film you CLICKED in the tree starts playing'
    )
    // AND THE ROW OF THE FILM ON SCREEN, picked again, plays it (#139): the
    // element is not remounting, so the intent has to reach the player that
    // holds it. Found by the full run, where autoplay-next had already
    // stepped onto ep2 before the click above, and the click did nothing.
    await win.evaluate(() => { const v = document.querySelector('video'); v.pause(); v.currentTime = 0 })
    await sleep(200)
    await viewFile(win, 'ep2.mp4')
    await sleep(600)
    ok(
      (await win.evaluate(() => document.querySelector('video')?.paused)) === false,
      'and clicking the row of the paused film on screen plays it'
    )
    // DELETE REACHES A FILM (owner, 2026-09-03): clicking the row hands the
    // video element the keyboard, and the row's own Delete handler never
    // saw the key. The tree listens at the window now, behind the typing
    // guard - and a focused video is not typing.
    await win.evaluate(() => document.querySelector('video')?.focus())
    await win.keyboard.press('Delete')
    await win.waitForSelector('[role="dialog"]', { timeout: 5000 })
    const q = await win.evaluate(() => document.querySelector('[role="dialog"]')?.textContent ?? '')
    ok(/ep2/i.test(q), `Delete over a focused film asks about that film (${q.slice(0, 60)})`)
    // ...and the film that is PLAYING actually goes (owner, 2026-09-03): it
    // holds a handle through the media stream and the Recycle Bin refuses a
    // file with one open, so the player is released first and the bin
    // asked after a beat, with retries.
    // The bin is REAL, and so is the loss: the video menu scenario later in
    // the run needs ep2 as its Next video. Stash a copy in the profile (not
    // in the fixtures, where the tree would count it) and put it back once
    // the app has let go.
    copyFileSync(join(fixtures, 'ep2.mp4'), join(PROFILE, 'ep2.stash'))
    await win.locator('[role="dialog"] button:text-is("Delete")').click()
    for (let i = 0; i < 40 && existsSync(join(fixtures, 'ep2.mp4')); i++) await sleep(200)
    ok(!existsSync(join(fixtures, 'ep2.mp4')), 'and a film that was playing is really in the bin')
    ok(
      (await win.locator('[role="dialog"]').count()) === 0,
      'with no "could not be moved" complaint'
    )
  } finally {
    await app.close()
    if (existsSync(join(PROFILE, 'ep2.stash')) && !existsSync(join(fixtures, 'ep2.mp4')))
      copyFileSync(join(PROFILE, 'ep2.stash'), join(fixtures, 'ep2.mp4'))
  }
}

/**
 * Play on open, and NOT on restore (2026-09-14, #139). A pick plays - here the
 * film's row in the tree; a file Windows hands over is proved to play in
 * openInExplorerScenario, where it lands since 2026-09-22 - and this is the
 * other half: the same film, back in a RESTORED tab
 * after a relaunch, sits paused - a window full of restored tabs starting
 * every film at once is what the 2026-08-28 rule exists to prevent, and it
 * stands. The relaunch arrives with ANOTHER root (a folder) so the restored
 * tab is a background tab, and its player mounts when the tab is visited,
 * which is the moment a user meets it.
 */
export async function playOnOpenScenario(fixtures) {
  console.log('play on open, not on restore')
  let { app, win } = await launch(join(fixtures, 'ep1.mp4'))
  try {
    await win.waitForSelector('video', { timeout: 15000 })
    await win.evaluate(() => { document.querySelector('video').muted = true })
    await viewFile(win, 'ep1.mp4')
    let playing = true
    await win
      .waitForFunction(() => document.querySelector('video')?.paused === false, null, { timeout: 5000 })
      .catch(() => {
        playing = false
      })
    ok(playing, 'a film picked in the tree plays without another click')
    await sleep(700) // tabs.json saves on a 400ms debounce
  } finally {
    await app.close()
  }
  await sleep(900)
  ;({ app, win } = await launch(OTHER_ROOT, true))
  try {
    const strip = '[role="tablist"]'
    await win.waitForSelector(strip, { timeout: 10000 })
    const rows = win.locator(`${strip} [data-tab-role]:not([data-pinned]) [role="tab"]`)
    ok((await rows.count()) === 2, `the film's tab came back beside the new one (${await rows.count()})`)
    await rows.filter({ hasNotText: 'other' }).first().click()
    await win.waitForSelector('video', { timeout: 15000 })
    await win.evaluate(() => { document.querySelector('video').muted = true })
    await sleep(1500)
    const state = await win.evaluate(() => {
      const v = document.querySelector('video')
      return v ? { paused: v.paused, src: decodeURIComponent(v.currentSrc || v.src || '') } : null
    })
    // ep1 or ep2: the shared profile has autoplay-next on, and a two-second
    // film that played has handed over to the next by the time it is closed.
    ok(/ep[12]/i.test(state?.src ?? ''), `the restored tab holds the film (${state?.src.slice(-20)})`)
    ok(state?.paused === true, 'and a RESTORED film is not playing')
  } finally {
    await app.close()
  }
}

export async function volumeScenario(fixtures) {
  console.log('volume')
  const { app, win } = await launch(join(fixtures, 'ep1.mp4'))
  try {
    await win.waitForSelector('video', { timeout: 15000 })
    await win.evaluate(() => { document.querySelector('video').muted = true })
    await sleep(1000)
    const readout = () => win.evaluate(() => document.querySelector('[aria-live="polite"]')?.textContent ?? null)
    const box = await win.locator('video').boundingBox()
    await win.mouse.move(box.x + box.width / 2, box.y + box.height / 2)

    // Both ways reach 200%: the column in the transport, and the wheel. The
    // column only EXISTS while it is being reached for (2026-08-28), so this
    // asks after hovering rather than of a hidden element.
    await win.locator('button[title^="Mute"]').hover()
    await sleep(350)
    ok(
      (await win.evaluate(() => document.querySelector('input[aria-label="Volume"]')?.max)) === '2',
      'the volume column runs to 200%'
    )
    await win.mouse.move(8, 380)
    await sleep(800)
    // ...and back over the picture, which is where the wheel means volume.
    await win.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    for (let i = 0; i < 4; i++) {
      await win.mouse.wheel(0, -100)
      await sleep(80)
    }
    await sleep(200)
    ok((await readout()) === '120%', 'the wheel goes past 100%, and says so on the picture')

    // ...and no further than 200%, however long you spin it.
    for (let i = 0; i < 30; i++) await win.mouse.wheel(0, -100)
    await sleep(300)
    ok((await readout()) === '200%', 'and stops at 200%')

    for (let i = 0; i < 8; i++) {
      await win.mouse.wheel(0, 100)
      await sleep(60)
    }
    await sleep(200)
    ok((await readout()) === '160%', 'and comes back down the same way')

    // It is an indicator, not a control: it goes away on its own.
    await sleep(1600)
    ok((await readout()) === null, 'the readout leaves when it has been read')

    // The column: taller than it was, and forgiving of a wobble off its edge.
    const slider = win.locator('input[aria-label="Volume"]')
    ok((await slider.count()) === 0, 'the column is not there until you go for it')
    await win.locator('button[title^="Mute"]').hover()
    await sleep(350)
    ok((await slider.count()) === 1, 'hovering the speaker brings it up')
    const column = await slider.boundingBox()
    ok(Math.round(column.height) === 105, 'and it is a quarter taller than it was')
    // A micro-movement off the edge must not take it away mid-aim.
    await win.mouse.move(column.x + column.width / 2, column.y - 30)
    await sleep(250)
    ok((await slider.count()) === 1, 'a step off the edge does not close it')
    await win.locator('button[title^="Mute"]').hover()
    await sleep(150)
    ok((await slider.count()) === 1, 'and coming back keeps it')
    // Walking away does.
    await win.mouse.move(8, 380)
    await sleep(900)
    ok((await slider.count()) === 0, 'leaving it alone closes it')
  } finally {
    await app.close()
  }
}

// A CLICK PAUSES A TRACK, A DOUBLE CLICK GOES FULLSCREEN (owner, 2026-11-28:
// "add to mp3 files that if you double click it fullscreens it and single
// click pauses it"), as on a film. The transport's own clicks stay its own.
export async function audioClicksScenario(fixtures) {
  console.log('a click on a track pauses it, a double click goes fullscreen')
  const dir = join(fixtures, 'audioclicks')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  {
    // Thirty seconds of silence, 8 kHz mono 16-bit: long enough never to end.
    const n = 8000 * 2 * 30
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
  const { app, win } = await launch(join(dir, 'tone.wav'))
  try {
    await win.waitForSelector('audio', { state: 'attached', timeout: 15000 })
    await until(() => win.evaluate(() => (document.querySelector('audio')?.readyState ?? 0) >= 1), 10000)
    const paused = () => win.evaluate(() => document.querySelector('audio')?.paused)
    // The middle of the stage, well above the transport.
    const box = await win.locator('[data-workspace-viewer]').boundingBox()
    const at = { x: box.x + box.width / 2, y: box.y + box.height * 0.35 }
    ok((await paused()) === true, 'a track opens paused')
    await win.mouse.click(at.x, at.y)
    ok(await until(async () => (await paused()) === false, 3000), 'one click on the stage plays it')
    await sleep(500) // past the double-click time, so the next is a click of its own
    await win.mouse.click(at.x, at.y)
    ok(await until(async () => (await paused()) === true, 3000), 'and the next pauses it')
    await sleep(500)

    // The transport is not the stage: a press on its play button toggles once.
    const play = win.locator('button[title^="Play"]').first()
    await play.click()
    ok(await until(async () => (await paused()) === false, 3000), 'the play button plays it')
    await sleep(500)
    ok((await paused()) === false, 'and the stage did not toggle it back')
    // Away and back, past the double-click time: a second press on the same
    // spot within it is not delivered to the button's handler (measured).
    await win.mouse.move(5, 5)
    await sleep(1500)
    await play.click()
    ok(await until(async () => (await paused()) === true, 3000), 'the pause button pauses it')
    await sleep(500)

    const covers = () =>
      app.evaluate(({ BrowserWindow, screen }) => {
        const w = globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0]
        const b = w.getBounds()
        const d = screen.getDisplayMatching(b).bounds
        return b.width >= d.width && b.height >= d.height
      })
    ok((await covers()) === false, 'windowed to begin with')
    await win.mouse.dblclick(at.x, at.y)
    ok(await until(covers, 4000), 'a double click on the stage goes fullscreen')
    await sleep(900)
    const fsBox = await win.locator('[data-workspace-viewer]').boundingBox()
    await win.mouse.dblclick(fsBox.x + fsBox.width / 2, fsBox.y + fsBox.height * 0.35)
    ok(await until(async () => (await covers()) === false, 4000), 'and another comes back to the window')
  } finally {
    await app.close()
  }
}

export async function fullscreenBlackScenario(fixtures) {
  console.log('fullscreen is black')
  const { app, win } = await launch(join(fixtures, 'ep1.mp4'))
  try {
    await win.waitForSelector('video', { timeout: 15000 })
    await win.evaluate(() => { document.querySelector('video').muted = true })
    await sleep(800)
    const stageBg = () =>
      win.evaluate(() => {
        const v = document.querySelector('video')
        const stage = v?.parentElement
        return stage ? getComputedStyle(stage).backgroundColor : null
      })
    // The box every viewer sits in (image, page, track, film): its ground is
    // the border round whatever is open (owner, 2026-11-26).
    const boxBg = () =>
      win.evaluate(() => {
        const box = document.querySelector('[data-workspace-viewer]')
        return box ? getComputedStyle(box).backgroundColor : null
      })
    const windowed = await stageBg()
    const boxWindowed = await boxBg()
    const themeBg = await win.evaluate(() => {
      const probe = document.createElement('div')
      probe.style.backgroundColor = 'var(--p-bg)'
      document.body.appendChild(probe)
      const c = getComputedStyle(probe).backgroundColor
      probe.remove()
      return c
    })
    ok(boxWindowed === themeBg, `windowed, the viewer box wears the theme (${boxWindowed}, --p-bg ${themeBg})`)
    await win.keyboard.press('F11')
    await sleep(900)
    // BORDERLESS, EXACT (2026-09-03): no OS fullscreen (its DWM animation is
    // what flashed), no topmost (Windows strips it). The window drops its
    // resize borders and covers the monitor exactly, which is what makes the
    // shell's own borderless-game detection put the taskbar beneath it.
    const covers = await app.evaluate(({ BrowserWindow, screen }) => {
      const w = (globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0])
      const b = w.getBounds()
      const d = screen.getDisplayMatching(b).bounds
      return { b, d, onTop: w.isAlwaysOnTop(), osFs: w.isFullScreen(), rs: w.isResizable() }
    })
    // >= rather than ==: the frame overhang survives setResizable(false)
    // (measured), and proud of the display is the right direction - no edge
    // left uncovered. The shell's fullscreen detection engages regardless.
    ok(
      covers.b.width >= covers.d.width && covers.b.height >= covers.d.height,
      `F11 covers the whole display (${covers.b.width}x${covers.b.height} of ${covers.d.width}x${covers.d.height})`
    )
    ok(!covers.rs, 'the screen edges are not live resize handles while the picture is up')
    ok(!covers.osFs, 'no OS fullscreen - its animation is what flashed')
    ok(!covers.onTop, 'and no always-on-top for the shell to strip')
    // The letterbox is part of the picture: a theme colour behind a film is
    // the app leaking into it (2026-08-28).
    ok((await stageBg()) === 'rgb(0, 0, 0)', 'the stage behind a fullscreen film is black')
    const boxFs = await boxBg()
    ok(boxFs === 'rgb(0, 0, 0)', `and so is the viewer box round any file, whatever the theme (${boxFs})`)

    // The `:fullscreen` rule no longer applies - there is no fullscreen element
    // in a borderless window - and the stage's own black above is what matters.
    await win.keyboard.press('F11')
    await sleep(900)
    ok((await stageBg()) === windowed, 'and the theme comes back on the way out')
    ok((await boxBg()) === boxWindowed, 'the viewer box too')
    const back = await app.evaluate(({ BrowserWindow, screen }) => {
      const w = (globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0])
      const b = w.getBounds()
      return { b, d: screen.getDisplayMatching(b).bounds, onTop: w.isAlwaysOnTop() }
    })
    ok(!back.onTop, 'the window stops floating above the taskbar')
    ok(
      back.b.width !== back.d.width || back.b.height !== back.d.height,
      `and goes back to its own size (${back.b.width}x${back.b.height})`
    )
    ok(
      await app.evaluate(({ BrowserWindow }) => (globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0]).isResizable()),
      'and is resizable again'
    )

    // FROM A MAXIMIZED WINDOW (2026-09-03): `setBounds` on a maximized window
    // is IGNORED by Windows - the owner's window is normally maximized, and
    // F11 left it at the work area with the taskbar still showing. Main drops
    // the maximized state first and puts it back on the way out.
    await app.evaluate(({ BrowserWindow }) => (globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0]).maximize())
    await sleep(600)
    await win.keyboard.press('F11')
    await sleep(900)
    const fromMax = await app.evaluate(({ BrowserWindow, screen }) => {
      const w = (globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0])
      const b = w.getBounds()
      const d = screen.getDisplayMatching(b).bounds
      return { b, d, maxed: w.isMaximized() }
    })
    ok(
      fromMax.b.height >= fromMax.d.height,
      `F11 from maximized still covers the taskbar (${fromMax.b.height} of ${fromMax.d.height})`
    )
    ok(!fromMax.maxed, 'the maximized state is dropped, or the bounds would not stick')
    await win.keyboard.press('F11')
    await sleep(900)
    ok(
      await app.evaluate(({ BrowserWindow }) => (globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0]).isMaximized()),
      'and comes back maximized, not restored'
    )
  } finally {
    // THE WINDOW'S STATE IS SAVED IN THE SHARED PROFILE: left maximized, every
    // later launch came up maximized, where `setSize` is ignored, and the
    // narrow-window checks of `columnHeaders` and `panelsAlign` measured a full
    // screen (MEASURED in the #292 review: those two fail after this one alone).
    await app.evaluate(({ BrowserWindow }) => (globalThis.__e2eMainWindow?.() ?? BrowserWindow.getAllWindows()[0]).unmaximize()).catch(() => {})
    await sleep(300)
    await app.close()
  }
}
