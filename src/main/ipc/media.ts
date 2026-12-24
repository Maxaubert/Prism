import { ipcMain } from 'electron'
import { CALL, PUSH } from '@shared/channels'
import type { ConvertResult } from '@shared/ipcTypes'
import { basename, dirname, extname } from 'path'
import { extendDesktopDirectories, insideDesktop } from '../desktopAccess'
import { userPaths } from '../paths'
import { AUDIO_SCHEME } from '../audioSidecar'
import { FIRST_AUDIO, needsSidecar } from '../ffmpeg'
import { cancelConversion, convertVideo, planConversion } from '../videoConvert'
import { createConvertWaiters, type ConvertAsk } from '../convertWaiters'
import { cancelPeaks, loadPeaks } from '../peaks'
import { isMidi, renderMidi } from '../midi'
import { pickedTracks, readAsVtt, sidecarsFor, type SubTrack } from '../subtitles'
import type { MediaProbe } from '@shared/types'
import { exists } from '../fsUtil'
import { MEDIA_SCHEME } from '../mediaProtocol'
import { ffmpegTools, fluidTools } from '../bundledTools'
import { openDialog } from '../dialogs'
import { windows } from '../appState'
import type { MainCtx, ReadyCtx } from './context'
import { E2E } from '../appState'
import type { LiveResult } from '@shared/ipcTypes'

/** E2E only: a film takes the live transcode (movHevc), as the phone's e2e
 *  forces an encode: every film for '1', else those with this in their path
 *  (movWalk: one live film among direct ones). Inert outside `--e2e`. */
const FORCE_LIVE = E2E ? (process.env.PRISM_E2E_FORCE_LIVE ?? '') : ''
const forcedLive = (p: string): boolean => FORCE_LIVE === '1' || (!!FORCE_LIVE && p.includes(FORCE_LIVE))
/** E2E only: the player sees no picture on films with this in their path. */
const NO_PICTURE = E2E ? (process.env.PRISM_E2E_NO_PICTURE ?? '') : ''

/** Subtitles, the audio sidecar, peaks and probes, MIDI, video conversion, documents. */
export function registerMediaIpc(ctx: MainCtx, ready: ReadyCtx): void {
  const { pickedSubs, readable, wall } = ctx
  const { docHtmlOf, probeCached, live, positions } = ready
  /* ----- subtitles ----- */

  // Sidecar tracks for a video (same name, same folder or Subs/), and their
  // text as WebVTT. Same wall as everything else: inside the root only.
  ipcMain.handle(CALL.subsFor, async (_e, p: string): Promise<SubTrack[]> => {
    if (!insideDesktop(p)) return []
    const tracks = await sidecarsFor(p)
    extendDesktopDirectories(
      dirname(p),
      tracks.map((track) => dirname(track.path))
    )
    // The ones chosen by hand before, in the dialog below: that choice still
    // stands after a restart. Only the files, never their folders, and only
    // from main's own record, not from what a page says was chosen.
    const picked = await pickedTracks(tracks, await positions.pickedFor(p))
    for (const t of picked) pickedSubs.add(t.path)
    return [...tracks, ...picked]
  })
  /**
   * A subtitle file the user points at (2026-08-27), for the tracks the
   * name-matching cannot find: a differently named .srt, or one kept
   * somewhere else entirely.
   *
   * The dialog IS the consent, which is why the answer is remembered as
   * readable - it can sit outside every root, and the root wall would
   * otherwise refuse the file the user just chose.
   */
  ipcMain.handle(CALL.subsPick, async (e, near?: string): Promise<SubTrack | null> => {
    const r = await openDialog(
      {
        properties: ['openFile'],
        ...(typeof near === 'string' && (await exists(dirname(near)))
          ? { defaultPath: dirname(near) }
          : {}),
        filters: [{ name: 'Subtitles', extensions: ['srt', 'vtt', 'ass', 'ssa'] }]
      },
      e.sender
    )
    if (r.canceled || !r.filePaths.length) return null
    const p = r.filePaths[0]
    pickedSubs.add(p)
    if (typeof near === 'string') void positions.notePicked(near, p)
    return { path: p, label: basename(p) }
  })
  ipcMain.handle(CALL.subsRead, async (_e, p: string): Promise<string | null> =>
    insideDesktop(p) || pickedSubs.has(p) ? readAsVtt(p, ffmpegTools()?.ffmpeg) : null
  )

  /* ----- audio Chromium cannot decode ----- */

  const sidecarUrl = (p: string, stream: number, duration: number): string =>
    `${AUDIO_SCHEME}://track/${encodeURIComponent(p)}?s=${stream}&d=${duration}`

  // Ask before playing: what does this file hold, does its audio need Prism's
  // own decoder, and is there one? The renderer plays the answer's url beside
  // the video (which stays silent by itself, having no decoder for the track
  // either), or IN PLACE of the file for an audio-only viewer.
  /**
   * The waveform transport's envelope. Computed by ffmpeg here and streamed,
   * because the renderer's old way - fetch the file, decodeAudioData the lot
   * - took 7.4GB on a 2GB film and threw at the end of it.
   */
  ipcMain.handle(CALL.mediaPeaks, async (_e, p: string): Promise<number[] | null> => {
    if (!readable(p)) return null
    const tools = ffmpegTools()
    if (!tools?.ffprobe) return null
    // A known answer comes back without probing; otherwise the probe runs
    // INSIDE the queued job, through the shared cache, so a cancel during it
    // is not lost and the player's own probe is reused (review, 2026-10-16).
    return loadPeaks(tools.ffmpeg, p, async () => {
      const info = await probeCached(p)
      return info?.audio && info.duration ? info.duration : 0
    })
  })
  // The waveform's viewer moved on: the decode of a whole film behind it is
  // for nobody (review, 2026-10-16). Counted per ask, so another tab on the
  // same file keeps its job.
  ipcMain.on(CALL.mediaPeaksCancel, (_e, p: string) => {
    if (typeof p === 'string') cancelPeaks(p)
  })
  ipcMain.handle(CALL.mediaProbe, async (_e, p: string): Promise<MediaProbe> => {
    const none: MediaProbe = { ffmpeg: false, needed: false }
    if (!readable(p)) return none
    // A MIDI file is a score, not a recording: it has to be synthesised
    // before there is anything to play. The answer comes back at once so the
    // player can say so, and the rendering is asked for separately - loading
    // a 23MB soundfont takes a moment, and an <audio> pointed at the .mid
    // meanwhile would flash "can't be played".
    if (isMidi(p)) {
      const fluid = await fluidTools()
      return { ffmpeg: !!fluid, needed: true, synth: true, codec: 'midi' }
    }
    if (!ffmpegTools()) return none
    const info = await probeCached(p)
    // No ffprobe, or a container it could not read: the renderer still has a
    // second way in (its decoder byte counter), so offer the first track
    // blind rather than nothing.
    if (!info) return { ffmpeg: true, needed: false, blind: true }
    const plan = planConversion(info, extname(p))
    // A converted copy carries its own sound, so the sidecar stands down.
    const needed = !plan.needed && needsSidecar(info.audio?.codec, extname(p))
    const base: MediaProbe = {
      ffmpeg: true,
      needed,
      videoCodec: info.videoCodec ?? undefined,
      videoProfile: info.video?.profile,
      ...(forcedLive(p) && info.videoCodec ? { forceLive: true } : {}),
      ...(NO_PICTURE && p.includes(NO_PICTURE) ? { noPicture: true } : {}),
      fps: info.fps ?? undefined,
      convert: plan.needed ? { reason: plan.reason ?? 'codec', quick: plan.copyVideo } : undefined
    }
    // More than one track: offer them all, each with the url that plays it.
    // One track needs no picker, and a picker with one row is chrome.
    const tracks =
      info.duration > 0 && info.tracks.length > 1
        ? info.tracks.map((t) => ({
            index: t.index,
            codec: t.codec,
            channels: t.channels,
            language: t.language,
            title: t.title,
            url: sidecarUrl(p, t.index, info.duration)
          }))
        : undefined
    if (!info.audio || info.duration <= 0) return { ...base, blind: true, tracks }
    return {
      ...base,
      codec: info.audio.codec,
      channels: info.audio.channels,
      layout: info.audio.layout,
      url: sidecarUrl(p, info.audio.index, info.duration),
      tracks
    }
  })

  // Render a score. Separate from the probe because it can take seconds:
  // the player shows that it is working rather than an error.
  ipcMain.handle(CALL.audioSynth, async (_e, p: string): Promise<string | null> => {
    if (!readable(p)) return null
    const fluid = await fluidTools()
    if (!fluid || !isMidi(p)) return null
    try {
      const wav = await renderMidi(fluid, p, userPaths.converted())
      wall.grantExtracted(wav)
      wall.grantServable(wav)
      return `${MEDIA_SCHEME}://local/${encodeURIComponent(wav)}`
    } catch {
      return null
    }
  })

  // The blind route: the renderer watched its own decoder produce no audio
  // and knows the duration the element reported, so it can ask for the first
  // audio track without anything having probed the file.
  ipcMain.handle(CALL.audioBlind, (_e, p: string, duration: number): string | null => {
    if (!readable(p)) return null
    if (!Number.isFinite(duration) || duration <= 0) return null
    if (!ffmpegTools()) return null
    return sidecarUrl(p, FIRST_AUDIO, duration)
  })

  // Video Chromium cannot show: convert it once, then play the copy. The
  // renderer waits on this and shows progress; a file already converted
  // comes back immediately.
  const convertDir = userPaths.converted
  /** Source file -> the viewers waiting for its copy. Two tabs can hold the
   *  same film and share ONE conversion (2026-08-28); a viewer now counts
   *  from the moment it asks, so a cancel during the probe is no longer lost
   *  (review, 2026-10-16, see convertWaiters.ts). */
  const converting = createConvertWaiters(cancelConversion)
  /**
   * WHAT EACH WINDOW IS STILL WAITING FOR (tab tear-off step 1, 2026-10-29):
   * a page that closes never sends its cancel, so its asks are cancelled
   * here when it goes, or a film nobody can see goes on converting. The asks
   * themselves, per source: each is over once, by the page's own cancel or by
   * its answer. A count took a cancelled ask off twice when its ffmpeg ended
   * after the user had come back, and the new ask could not be cancelled.
   */
  const pageAsks = new Map<number, Map<string, Set<ConvertAsk>>>()
  const asksOf = (sender: Electron.WebContents): Map<string, Set<ConvertAsk>> => {
    let asks = pageAsks.get(sender.id)
    if (!asks) {
      const id = sender.id
      asks = new Map()
      pageAsks.set(id, asks)
      sender.once('destroyed', () => {
        for (const [source, open] of pageAsks.get(id) ?? []) for (let i = open.size; i > 0; i -= 1) converting.cancel(source)
        pageAsks.delete(id)
      })
    }
    return asks
  }
  /** One of this page's asks is over: this one, or the oldest when the page
   *  only names the film. False when it was not open any more. */
  const settle = (page: number, source: string, ask?: ConvertAsk): boolean => {
    const asks = pageAsks.get(page)
    const open = asks?.get(source)
    const over = ask ?? open?.values().next().value
    if (!open || !over || !open.delete(over)) return false
    if (!open.size) asks?.delete(source)
    return true
  }
  ipcMain.handle(
    CALL.videoConvert,
    async (e, p: string): Promise<ConvertResult> => {
      // Read once, while the page is alive (review, 2026-10-29): a window
      // that closes mid-conversion leaves a destroyed sender, and reading its
      // id in `finally` would throw out of the handler.
      const page = e.sender.id
      if (!readable(p)) return { error: 'outside the folder' }
      const tools = ffmpegTools()
      if (!tools?.ffprobe) return { error: 'no decoder available' }
      // Joined BEFORE the first await: the renderer cancels in its effect
      // cleanup, and arrowing away while main was still probing used to drop
      // that cancel and leave a whole re-encode running for nobody (review,
      // 2026-10-16). The probe is the shared one the player already asked.
      const ask = converting.join(p)
      const mine = asksOf(e.sender)
      mine.set(p, (mine.get(p) ?? new Set<ConvertAsk>()).add(ask))
      try {
        const info = await probeCached(p)
        const plan = planConversion(info, extname(p))
        if (!plan.needed) return { error: 'nothing to convert' }
        if (ask.cancelled) return { error: 'cancelled' }
        const handle = await convertVideo(
          tools.ffmpeg,
          p,
          convertDir(),
          plan,
          info?.duration ?? 0,
          // To EVERY window, by path (2026-10-29): a second window opening
          // the same film joins this job and must see it move too, and a
          // window that has closed is never sent to (a throw here would land
          // in ffmpeg's stdout handler, uncaught).
          (pct) => void windows.sendToAll(PUSH.videoProgress, { path: p, pct })
        )
        if (!converting.started(ask, handle.out)) return { error: 'cancelled' }
        const out = await handle.done
        wall.grantExtracted(out) // the copy is ours to serve, wherever it sits
        wall.grantServable(out)
        return { url: `${MEDIA_SCHEME}://local/${encodeURIComponent(out)}` }
      } catch (err) {
        return { error: err instanceof Error ? err.message : 'conversion failed' }
      } finally {
        converting.done(ask)
        settle(page, p, ask)
      }
    }
  )
  // Nobody is waiting for this any more: the viewer moved on to another
  // file while a whole film was being re-encoded behind it (2026-08-28).
  ipcMain.on(CALL.videoCancel, (e, source: string) => {
    if (typeof source !== 'string') return
    // Only a page that asked can take its ask back: a cancel that crossed the
    // answer on the way must not count against another window's film.
    if (settle(e.sender.id, source)) converting.cancel(source)
  })

  /* ----- a picture this PC cannot decode (2026-11-08, liveVideo.ts) ----- */

  /** Windows whose close is already heard, so each gets ONE listener. */
  const livePages = new Set<number>()
  ipcMain.handle(CALL.videoLive, async (e, p: string): Promise<LiveResult> => {
    if (typeof p !== 'string' || !readable(p)) return { error: 'outside the folder' }
    if (!live) return { error: 'no decoder available' }
    const page = e.sender.id
    if (!livePages.has(page)) {
      livePages.add(page)
      // A window that closes never says it let go: its transcodes stop here.
      e.sender.once('destroyed', () => {
        livePages.delete(page)
        void live.stopPage(page)
      })
    }
    // The probe is handed over unawaited: the job's hold is taken now, so a
    // stop for this open that arrives while it is probing is not lost.
    return live.open(page, p, probeCached(p))
  })
  ipcMain.on(CALL.videoLiveStop, (e, p: string) => {
    if (typeof p === 'string') void live?.stop(e.sender.id, p)
  })

  // Office and ebook documents: converted to HTML in main, sanitised there
  // too, so nobody else's markup reaches a renderer that can see window.prism.
  ipcMain.handle(CALL.docHtml, async (_e, p: string): Promise<string | null> => {
    if (!readable(p)) return null
    return docHtmlOf(p)
  })
}
