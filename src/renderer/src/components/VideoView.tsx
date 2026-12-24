import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { useMediaControls } from '../hooks/useMediaControls'
import { usePlayerPrefs } from '../lib/prefs/playerPrefs'
import { useSubtitles } from '../hooks/useSubtitles'
import { useSidecarAudio } from '../hooks/useSidecarAudio'
import { usePlayableVideo } from '../hooks/usePlayableVideo'
import { Transport } from './Transport'
import { PlayerMenu } from './PlayerMenu'
import { VolumeReadout } from './VolumeReadout'
import { IconFull } from './icons/transport'
import { useWaveform } from '../hooks/useWaveform'
import type { TransportStyle } from '../lib/transport'
import { useMediaLook } from '../lib/viz/mediaLook'
import { startsOnIntent, wasPlaying, whenIntended } from '../lib/playState'
import { ContextMenu, type MenuItem } from './ContextMenu'
import { StageNotice } from './StageNotice'
import { videoMenu } from '../menus/viewers/video'
import { videoHasFrame } from '../lib/copyImage'
import type { AudioTrackOffer } from '@shared/types'
import { VIDEO_FITS, fitStyle, type VideoFit } from '../lib/videoFit'
import { useBackgroundPause } from '../hooks/useBackgroundPause'
import { tapVerb } from '../lib/tapChrome'
import { Icon } from './icons/Icon'
import { attachLive } from '../lib/liveHls'
import { filmErrorShows, isPlatformCodec, rescueLive } from '../lib/liveRoute'
import { useFilmWatch } from '../hooks/useFilmWatch'
import { useFilmAutostart } from '../hooks/useFilmAutostart'
import { useShutFilm } from '../hooks/useShutFilm'
import { listenOn, ownDocument, useViewerWindows } from '../lib/ownWindow'

/** What a track is called in the picker: its own name if it has one, then the
 *  language, then what it actually is - "English - AC-3 5.1". A file that says
 *  nothing at all still gets a number, so the rows can be told apart. */
function trackLabel(t: AudioTrackOffer, i: number): string {
  const LANGS: Record<string, string> = {
    eng: 'English',
    fra: 'French',
    fre: 'French',
    deu: 'German',
    ger: 'German',
    spa: 'Spanish',
    ita: 'Italian',
    jpn: 'Japanese',
    nor: 'Norwegian',
    swe: 'Swedish',
    dan: 'Danish',
    nld: 'Dutch',
    por: 'Portuguese',
    rus: 'Russian',
    kor: 'Korean',
    zho: 'Chinese',
    chi: 'Chinese'
  }
  const channels =
    t.channels >= 8
      ? '7.1'
      : t.channels >= 6
        ? '5.1'
        : t.channels === 2
          ? 'stereo'
          : t.channels === 1
            ? 'mono'
            : ''
  const codec = t.codec
    ? t.codec
        .replace(/^ac3$/i, 'AC-3')
        .replace(/^eac3$/i, 'E-AC-3')
        .toUpperCase()
    : ''
  const name = t.title || LANGS[t.language.toLowerCase()] || t.language || `Track ${i + 1}`
  const detail = [codec, channels].filter(Boolean).join(' ')
  return detail ? `${name} - ${detail}` : name
}

/** How long the controls stay after the last sign of life, in ms. */
const CHROME_IDLE = 2600

// The video player: the shared media hook + Transport, on a black stage with a
// video frame, an auto-hiding control overlay, click-to-play,
// and fullscreen. Everything transport-related lives in the shared pieces; this
// file only adds the video-specific stage behaviour.

/** Below this much band (percent) the controls sit on the film: they carry a
 *  shadow and the light ink. */
const FAINT_BAND = 55

export function VideoView({
  url,
  path,
  onToggleFullscreen,
  onAutoAdvance,
  onStep,
  canStep,
  transportStyle,
  transportBg,
  background = false,
  volumeKey,
  fullscreen = false,
  preview = false,
  shut = false,
  attach,
  audioTrack,
  onAudioTrack
}: {
  url: string
  /** The file's real path, for finding sidecar subtitles next to it. */
  path: string
  onToggleFullscreen: () => void
  /** Autoplay's exit: the app moves to the next video in the folder. */
  onAutoAdvance: () => void
  /** The menu's Next / Previous: the next VIDEO in the folder, stepping over
   *  everything else - the rule autoplay already follows at the end of a file. */
  onStep: (dir: 1 | -1) => void
  /** Whether there IS one that way, so a row can be greyed rather than dead. */
  canStep: (dir: 1 | -1) => boolean
  transportStyle: TransportStyle
  /** How solid the band behind the controls is, 0-100%. */
  transportBg: number
  /** Mounted but not on screen: this tab is not the one in front. The film
   *  plays on (that is the whole point), but it owns no keyboard, shows no
   *  controls and opens no menus - see lib/mediaDeck. */
  background?: boolean
  /** Whose volume this is: the tab's, for the session (lib/tabs/tabVolume). */
  volumeKey?: string
  /** Fullscreen paints the stage BLACK, whatever the theme says (2026-08-28):
   *  a film fills the screen and the letterbox is part of the picture, so a
   *  light theme's paper-white bars, or an accent-tinted ground, are the
   *  app leaking into the film. Windowed, the theme is the theme. */
  fullscreen?: boolean
  /** IN THE EXPLORER'S PREVIEW (owner, 2026-11-08: "hide settings and
   *  fullscreen buttons from the preview for videos"): play, the bar and the
   *  volume only. The cog and fullscreen belong to full view. */
  preview?: boolean
  /** Behind the Explorer's list with the preview shut (owner, 2026-11-09): it
   *  stays mounted but silent, starts nothing and holds no live job. */
  shut?: boolean
  /** A host that switches audio by STREAM rather than by sidecar (#120): the
   *  phone, where a pick is a new playlist from the PC. When given, the
   *  pickers call it and tick `audioTrack`, and the sidecar is never asked. */
  audioTrack?: number | null
  onAudioTrack?: (index: number | null) => void
  /** The phone's hls.js hook (2026-09-06, #105): a device with no native HLS
   *  needs a library to feed the element through MSE, and that library owns
   *  `src`. When given, the element is rendered WITHOUT src and `attach` is
   *  called with it; its return detaches. Nothing else in the viewer changes:
   *  `url` is still the key everything else turns on. */
  attach?: (el: HTMLMediaElement) => () => void
}): JSX.Element {
  const video = useRef<HTMLVideoElement>(null)
  // The film's own window too: the preview window draws it in another (`lib/ownWindow.ts`).
  const wins = useViewerWindows(video)
  // A file Chromium cannot open at all is converted first, and what plays is
  // the copy. Everything downstream (subtitles, waveform, the audio decoder)
  // then deals with an ordinary mp4. A picture THIS PC cannot decode (an
  // iPhone's HEVC without platform support, 2026-11-08) plays as a live
  // transcode instead, fed through hls.js: never on the phone, whose host
  // (`attach`) has its own per-device route.
  // The volume readout on the picture: a timestamp, not a boolean, so every
  // notch of the wheel restarts the same clock rather than stacking timers.
  const [volFlash, setVolFlash] = useState(0)
  const playable = usePlayableVideo(path, url, !attach, shut)
  const src = playable.src
  const liveAttach = useMemo(
    () => (playable.live && src ? attachLive(src, path) : undefined),
    [playable.live, src, path]
  )
  const feed = attach ?? liveAttach
  // THE ELEMENT'S SOURCE IS WRITTEN HERE, AFTER THE LAST ONE LET GO (owner,
  // 2026-11-08: a film after a live one was a black screen that would not
  // start). React writes a `src` prop during the commit, and the effect
  // tearing down hls.js ran a moment later: its detach took the attribute
  // away again (an attach still running when the commit landed makes hls.js
  // believe the src is its own), and `load()` left the element empty, with
  // no error and no way to ever start. One effect owns both ways of feeding
  // the element, so the order is always: the old feed stops, then the new
  // film goes in.
  const directSrc = feed ? undefined : src
  useEffect(() => {
    const el = video.current
    if (!el) return
    if (feed) return feed(el)
    if (directSrc) {
      if (el.getAttribute('src') !== directSrc) el.setAttribute('src', directSrc)
    } else if (el.hasAttribute('src')) {
      // Taking the attribute away does not stop the element (the spec's
      // words: only a NEW src reloads), so a direct start the probe has just
      // overruled went on loading, or sounding, and its refusal landed after
      // the live route had taken over and read as the live film's error
      // (review, 2026-11-09). `load()` with no src ends that start for good.
      el.removeAttribute('src')
      el.load()
    }
    return undefined
  }, [feed, url, directSrc])
  const prefs = usePlayerPrefs()
  const subtitles = useSubtitles(path)
  const peaks = useWaveform(
    path,
    !background && (transportStyle === 'wave' || transportStyle === 'wavebold')
  )
  // How solid the band behind the controls is, 0-100% (2026-08-25). Opaque by
  // default - the bar as it has always looked - and a slider all the way down
  // to nothing, where the picture runs to the bottom of the frame. Three styles
  // never had a band and still do not: an edge hairline, an outline rail and a
  // floating capsule are their own shape.
  const bandable =
    transportStyle !== 'edge' && transportStyle !== 'outline' && transportStyle !== 'island'
  const bandPct = bandable ? Math.max(0, Math.min(100, transportBg)) : 0
  const look = useMediaLook()
  const v = look.viz
  const barFx = {
    palette: look.resolveTheme(v.barTheme).palette,
    glow: v.barGlow,
    cycle: v.barCycle,
    move: v.barMove
  }
  // How the picture sits in the frame, and the right-click menu that changes
  // it. Per file: a ratio forced on one video means nothing for the next.
  const [fit, setFit] = useState<VideoFit>('fit')
  /**
   * The menu, and the element it was opened over.
   *
   * The element is captured HERE rather than read from the ref when a row is
   * picked: the rows are built during the render that draws the menu, and
   * reading a ref from there is what the refs rule exists to stop. It is the
   * same element for the life of one menu, so capturing it costs nothing.
   */
  const [menu, setMenu] = useState<{
    x: number
    y: number
    hasFrame: boolean
    el: HTMLVideoElement | null
    at: EventTarget
  } | null>(null)
  // Reset on the way IN to a new file rather than in an effect: a ratio forced
  // on one video means nothing for the next, and the same shape the sidebar
  // uses for its selection (an effect here cascades a second render).
  // Keyed by PATH, not url (#124): the phone's audio pick swaps the url for
  // the same film, and the ratio you chose must not reset on it.
  const [fitFor, setFitFor] = useState(path)
  if (fitFor !== path) {
    setFitFor(path)
    setFit('fit')
  }
  /** A pick is remembered for this file (#124); the reset above is not. */
  const pickFit = useCallback(
    (id: VideoFit) => {
      setFit(id)
      window.prism.memorySet(path, { fit: id })
    },
    [path]
  )

  const [chromeOn, setChromeOn] = useState(true)
  /**
   * When the last thing happened. The chrome hides on a CLOCK reading this,
   * not on a timer that each wake cancels and replaces (2026-08-25): a timer
   * only has to miss one reset to leave the controls up for ever, and one
   * sticky flag - a menu that closed without saying so, a pointer that
   * entered the bar and never left because the bar unmounted under it - was
   * enough to do exactly that.
   */
  // Zero until the first effect: reading the clock during render is impure.
  const lastWake = useRef(0)
  // The settings menu pins the chrome while it is open: an invisible menu
  // would keep eating clicks and the first Escape.
  const menuOpen = useRef(false)

  const showChrome = useCallback(() => {
    lastWake.current = Date.now()
    setChromeOn(true)
  }, [])

  /** The clock. Hiding is decided from what is TRUE at the moment it fires -
   *  the element's own :hover included - so nothing can be left stuck on. */
  useEffect(() => {
    // Only while the controls are up (perf review, 2026-10-28): once hidden
    // there is nothing for the clock to decide, and every way back
    // (`showChrome`, a pause) sets `chromeOn`, which starts it again.
    if (!chromeOn) return
    if (!lastWake.current) lastWake.current = Date.now()
    const t = window.setInterval(() => {
      if (Date.now() - lastWake.current < CHROME_IDLE) return
      const el = video.current
      if (!el || el.paused || menuOpen.current) return
      // Reaching for the scrubber and pausing your hand should not make the
      // thing you are reaching for disappear. Asked of the DOM, so it cannot
      // be a flag that failed to clear.
      if (ownDocument(el).querySelector('[data-transport]:hover')) return
      setChromeOn(false)
    }, 250)
    return () => window.clearInterval(t)
  }, [video, chromeOn])

  const onMenuOpen = useCallback(
    (open: boolean) => {
      const was = menuOpen.current
      menuOpen.current = open
      // Opening pins the chrome; a real close restarts the clock. A close
      // reported while it was ALREADY closed is the menu unmounting with the
      // bar - and waking on that put the controls straight back up every time
      // they hid, which is the third form this same bug took.
      if (open || was) showChrome()
    },
    [showChrome]
  )

  useBackgroundPause(video)

  /* Which audio track is playing (2026-08-28). Null is the file's own
   * default, which Chromium plays itself whenever it can. A PICK always goes
   * through Prism's decoder, because Chromium exposes no way to switch tracks
   * on a <video> - so the picture is muted and the chosen track plays beside
   * it, on the same clock the Dolby sidecar already runs on. Per file: the
   * commentary you chose on one film means nothing about the next. */
  const [trackFor, setTrackFor] = useState(path)
  const [ownTrack, setOwnTrack] = useState<number | null>(null)
  if (trackFor !== path) {
    setTrackFor(path)
    setOwnTrack(null)
  }
  // On a stream-switching host the track is the host's (a new playlist);
  // here it is the sidecar's. One pair of names for the pickers either way.
  const track = onAudioTrack ? (audioTrack ?? null) : ownTrack
  const setTrack = useCallback(
    (index: number | null) => {
      if (onAudioTrack) onAudioTrack(index)
      else setOwnTrack(index)
      window.prism.memorySet(path, { audio: index }) // remembered for this file (#124)
    },
    [onAudioTrack, path]
  )
  // What the PC remembers for this file (#124): the ratio and, on the
  // sidecar host, the track. The phone applies its own remembered track
  // before it asks for the stream, so it is not applied twice here.
  useEffect(() => {
    let live = true
    void window.prism
      .memoryGet(path)
      .catch(() => null)
      .then((m) => {
        if (!live || !m) return
        if (m.fit && VIDEO_FITS.some((f) => f.id === m.fit)) setFit(m.fit as VideoFit)
        if (m.audio !== undefined && !onAudioTrack) setOwnTrack(m.audio)
      })
    return () => {
      live = false
    }
    // Once per file: the host flag does not change while a file is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path])
  // The row of the film ON SCREEN picked again (#139): the element is not
  // remounting, so `autoPlay` cannot hear it; a paused or finished film plays.
  useEffect(
    () =>
      whenIntended(url, () => {
        const el = video.current
        if (startsOnIntent(el, shut)) void el.play().catch(() => undefined)
      }),
    [url, shut]
  )
  useShutFilm(video, shut, url)
  const c = useMediaControls(video, {
    onFullscreen: onToggleFullscreen,
    onActivity: showChrome,
    onPlayChange: (playing) => {
      if (playing) {
        showChrome()
      } else {
        setChromeOn(true)
      }
    },
    errorMsg: 'This video can’t be played (unsupported codec or corrupt file).',
    errorAttempt: playable.route,
    resumeKey: url,
    resumePath: path,
    keys: !background,
    // A film's Up and Down walk the folder on the PC (#492); the phone's page
    // has no such walk, and a keyboard there keeps the volume.
    arrowsAreVolume: !window.prism.capabilities.explorer,
    volumeKey,
    // What a frame actually is, for the . and , keys.
    fps: playable.fps,
    // A picked track plays through the sidecar, so the file's own default
    // track must stop coming out of the picture - and this is the ONLY writer
    // of the element's mute, so nothing can undo it. ON THE SIDECAR HOST
    // ONLY (#137): on the phone the pick IS the element's own stream, and
    // muting it was the silence the owner met - every pick, the default's
    // own language included, and re-applied by the remembered track on
    // every reload, so nothing brought the sound back.
    forceMute: track !== null && !onAudioTrack,
    onVolume: () => setVolFlash(Date.now())
  })

  /**
   * Activity, heard at the WINDOW rather than only on this div (2026-08-25).
   *
   * The controls used to wake on React's own onMouseMove, which only fires for
   * events that reach this element and bubble. In fullscreen that is one
   * assumption too many: the pointer can land on the black around a letterboxed
   * picture, on an overlay, or on a surface that stops propagation, and the
   * chrome then stays hidden however hard you wave. Capture-phase listeners on
   * the window hear the move wherever it lands, and any keystroke counts too,
   * so a paused film always shows its transport even if something else claimed
   * the key first.
   */
  useEffect(() => {
    if (background) return
    const wake = (): void => showChrome()
    const unMove = listenOn(wins, 'pointermove', wake, { capture: true, passive: true })
    const unKey = listenOn(wins, 'keydown', wake, true)
    // own-window-ok: fullscreen is the Explorer page's alone (the preview window has none)
    document.addEventListener('fullscreenchange', wake)
    return () => {
      unMove()
      unKey()
      // own-window-ok: the fullscreen listener above
      document.removeEventListener('fullscreenchange', wake)
    }
  }, [showChrome, background, wins])

  /** The right-click menu; the rows and the reasons are in menus/viewers/video. */
  const menuItems = (hasFrame: boolean, el: HTMLVideoElement | null): MenuItem[] =>
    videoMenu({
      path,
      onStep,
      canStep,
      fit,
      pickFit,
      rate: c.rate,
      setRate: (r) => c.setRate(r),
      audioTracks,
      track,
      setTrack,
      trackLabel,
      subtitles,
      hasFrame,
      el
    })

  /**
   * What the pointer was when it landed, and what the screen was showing then
   * (owner, 2026-09-08, after an iPad: a tap while the chrome is hidden must
   * bring it up, not pause).
   *
   * Read at POINTERDOWN rather than at click, because between the finger
   * landing and the click there is room for something else to wake the chrome
   * (the window hears pointer moves, and a touch can fire one) - and a
   * click-time reading would then decide "the controls are showing" about a
   * tap the user aimed at a bare picture.
   * The default is a mouse with the chrome up, which is what a click carrying
   * no pointerdown at all (Enter on a focused element) has always done.
   */
  const tapDown = useRef({ type: 'mouse', chromeShown: true })

  // Click toggles play quietly - no centre icon at all (owner decision,
  // 2026-08-22): the transport says the state, the picture stays clean. A
  // FINGER gets one step more: see lib/tapChrome. The mouse is untouched.
  const clickToggle = (): void => {
    if (tapVerb(tapDown.current.type, tapDown.current.chromeShown) === 'reveal') {
      showChrome()
      return
    }
    c.togglePlay()
  }

  // Sound for tracks Chromium refuses to decode (Dolby Digital, DTS, TrueHD):
  // main decodes them and this plays the result beside the picture. The video
  // element needs no muting - it has no decoder for that track either, which
  // is the entire problem.
  const {
    state: sidecarState,
    url: sidecarUrl,
    ref: sidecarRef,
    videoCodec,
    tracks: audioTracks
  } = useSidecarAudio(path, video, c.vol, c.muted, onAudioTrack ? null : track)
  const [hushedUrl, setHushedUrl] = useState<string | null>(null)
  const silent = sidecarState === 'unavailable' && hushedUrl !== url

  // The other half of the same honesty. Prism decodes audio it cannot play,
  // but NOT video: MPEG-2, Xvid, WMV, Theora and ProRes all leave Chromium
  // with a file it will happily read the sound out of and show nothing for.
  // A black window with working sound is the most confusing possible result,
  // so name the codec that did it. Only when the file really has a picture:
  // an audio-only mkv is not broken, it just has no video.
  const [blindUrl, setBlindUrl] = useState<string | null>(null)
  // A picture the element could not decode is first handed to the live
  // transcode (2026-11-08, lib/liveRoute), so the notice below is the
  // phone's, whose host has no such route here. On the desktop a film the
  // live route cannot rescue either says so through its own error panel.
  const noPicture = blindUrl === url && hushedUrl !== url && !!attach
  const { goLive, live: isLive, converting: isConverting, converted: isConverted, route: filmRoute, forcedNoPicture } = playable
  useEffect(() => {
    const el = video.current
    if (!el || !videoCodec || isConverting || isConverted || isLive) return
    const t = window.setInterval(() => {
      // readyState >= 2 means metadata AND a frame's worth of data has been
      // considered, so a zero width by then is a decoder that gave up.
      if (el.readyState >= 2) setBlindUrl(el.videoWidth === 0 ? url : null)
    }, 900)
    return () => window.clearInterval(t)
  }, [url, videoCodec, video, isConverting, isConverted, isLive])
  // The element's last word: an error, or a frame's worth of data and no
  // picture, on a film with a picture, takes the live route once.
  useEffect(() => {
    if (attach) return
    const el = video.current
    if (
      rescueLive({
        codec: videoCodec,
        tried: isLive,
        converting: isConverting,
        converted: isConverted,
        failed: !!c.error,
        readyState: el?.readyState ?? 0,
        videoWidth: el?.videoWidth ?? 0
      }) &&
      (!!c.error || blindUrl === url)
    )
      goLive(c.error ? 'element-error' : 'no-width')
  }, [attach, videoCodec, isLive, isConverting, isConverted, c.error, blindUrl, url, goLive])

  // Every film gets its own watch: the first frame is logged, and a direct
  // start that shows nothing within a bounded time goes live for THIS film.
  useFilmWatch(video, {
    path,
    url,
    // Only once there is something in the element: a conversion or a live
    // job still starting is not a film failing to show.
    film: !attach && !!videoCodec && !!src,
    route: filmRoute,
    canRescue: !attach && !isLive && !isConverting && !isConverted,
    platform: isPlatformCodec(videoCodec),
    forcedNoPicture,
    onRescue: goLive
  })
  // A film meant to start says whether it did (#491, lib/filmDiag `autostart`).
  useFilmAutostart(video, { path, url, film: !attach && !shut && !!videoCodec && !!src, route: filmRoute })

  return (
    <div
      className={`group relative flex h-full w-full items-center justify-center ${
        fullscreen ? 'bg-black' : ''
      }`}
      // No mouse handlers here either, and for a measured reason: Chromium
      // fires `mousemove` when the layout changes under a STATIONARY cursor,
      // and the bar unmounting is such a change - so the controls hid and
      // woke themselves a frame later, for ever. Real movement arrives on the
      // window's pointermove, which content changes do not fire.
      // A size container: the forced ratios measure themselves against it
      // (lib/videoFit).
      style={{ cursor: chromeOn ? 'default' : 'none', containerType: 'size' }}
      // Right-click anywhere on the picture: the menu VLC taught everyone to
      // expect. The controls come up with it, as VLC's do.
      onContextMenu={(e) => {
        if (background) return
        e.preventDefault()
        showChrome()
        // Whether there is a frame is read HERE: a ref may not be touched
        // while rendering, and what matters is the state at the right-click.
        setMenu({
          x: e.clientX,
          y: e.clientY,
          hasFrame: videoHasFrame(video.current),
          el: video.current,
          at: e.currentTarget
        })
      }}
      // The wheel over the picture is the volume, VLC's oldest habit, and the
      // ONLY way past 100% (the slider stops there). 5% a notch, which is what
      // VLC steps by. No preventDefault: React attaches wheel passively, and
      // there is nothing behind the picture to scroll anyway.
      onWheel={(e) => {
        if (background) return
        c.bumpVol(e.deltaY < 0 ? 0.05 : -0.05)
        showChrome()
      }}
    >
      {playable.converting && (
        <div className="absolute inset-0 z-40 grid place-items-center bg-[var(--p-bg)]/92 p-8">
          <div className="flex w-[min(420px,80%)] flex-col items-center gap-3 text-center">
            <div className="text-sm text-[var(--p-text)]">
              {playable.quick ? 'Repacking this video' : 'Converting this video'}
            </div>
            <div className="text-[12px] text-[var(--p-dim)]">
              {playable.quick
                ? 'Chromium cannot open this container, so its streams are being copied into one it can. This is quick.'
                : 'Chromium cannot decode this video, so Prism is re-encoding it once. The copy is kept, so this happens only the first time.'}
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--p-line)]">
              <div
                className={`h-full rounded-full bg-[var(--p-accent-solid)] ${playable.pct === null ? 'p-agent-run w-1/3' : 'transition-[width] duration-300'}`}
                style={playable.pct === null ? undefined : { width: `${playable.pct}%` }}
              />
            </div>
            <div className="text-[11px] tabular-nums text-[var(--p-dim2)]">
              {playable.pct === null ? 'working' : `${playable.pct}%`}
            </div>
          </div>
        </div>
      )}
      {playable.error && (
        <StageNotice className="z-40 bg-[var(--p-bg)]/92 text-sm text-[var(--p-text-soft)]" text={`This video could not be converted (${playable.error}).`} op="video">
          This video could not be converted ({playable.error}).
        </StageNotice>
      )}
      {(silent || noPicture) && (
        <div
          role="status"
          className="pointer-events-auto absolute left-1/2 top-3 z-30 flex w-max max-w-[min(560px,86%)] -translate-x-1/2 items-center gap-2 rounded-full border border-[color:var(--p-divider)] bg-[var(--p-side-flat)]/95 px-3.5 py-1.5 text-[12px] text-[var(--p-text-soft)] shadow-[0_10px_28px_rgba(0,0,0,.45)]"
        >
          <svg
            viewBox="0 0 24 24"
            width={13}
            height={13}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            className="shrink-0 text-[var(--p-dim)]"
            aria-hidden
          >
            <path d="M4 9v6h4l5 4V5L8 9zM17 9l4 6m0-6-4 6" />
          </svg>
          <span className="min-w-0">
            {noPicture ? (
              <>
                No picture: Prism cannot decode this file&apos;s video
                {videoCodec ? ` (${videoCodec})` : ''}. The sound is unaffected.
              </>
            ) : (
              <>
                No sound: this file&apos;s audio needs a decoder Prism could not find. The picture
                is unaffected.
              </>
            )}
          </span>
          <button
            className="ml-1 shrink-0 rounded px-1 text-[var(--p-dim2)] hover:text-[var(--p-text)]"
            onClick={() => setHushedUrl(url)}
            aria-label="Dismiss"
            title="Dismiss"
          >
            <Icon name="close" size={11} weight="2.4" join={false} />
          </button>
        </div>
      )}
      {sidecarUrl && (
        // Hidden, and deliberately not a child of <video>: it is a second
        // element on its own clock, kept in step by useSidecarAudio.
        <audio
          ref={sidecarRef}
          src={sidecarUrl}
          // For the same reason as the video below: at over 100% this element
          // is the one being boosted, and a tainted one would go silent.
          crossOrigin="anonymous"
          preload="auto"
          className="hidden"
          aria-hidden
        />
      )}
      <video
        ref={video}
        // Volume over 100% routes this element through Web Audio, and a source
        // that is not CORS-clean feeds the graph SILENCE rather than sound -
        // permanently, since the routing outlives the setting that asked for
        // it. fsmedia:// answers with ACAO '*' and is registered corsEnabled,
        // so asking for the CORS fetch is all that was missing (2026-08-27).
        crossOrigin="anonymous"
        // iOS plays a <video> FULLSCREEN in its own native player unless it
        // is told otherwise, which on the phone page took the whole app off
        // screen the moment a film started. Inert everywhere else.
        playsInline
        // Play only what was ALREADY playing (2026-08-28, owner decision):
        // opening a file does not start it, and neither does restoring a
        // window full of tabs. A file whose player is being rebuilt mid-play
        // (a change of kind, a split view opening) carries on, and the
        // playlist records its own intent - see lib/playState.
        autoPlay={wasPlaying(url) && !shut}
        loop={prefs.loop}
        // Autoplay: the folder is a playlist. Loop wins while both are on
        // (a looping video never ends, so this simply doesn't fire).
        onEnded={() => prefs.autoplay && onAutoAdvance()}
        // Fill the stage and letterbox only on the axis that needs it. max-w/max-h
        // would cap the video at its intrinsic size, so anything smaller than the
        // window (e.g. a 720p file fullscreened) sat boxed in on all four sides.
        className={fitStyle(fit).className}
        style={fitStyle(fit).style}
        onPointerDown={(e) => {
          tapDown.current = { type: e.pointerType, chromeShown: chromeOn }
        }}
        onClick={clickToggle}
        // A double tap still goes fullscreen: nothing above preventDefaults or
        // swallows the click, so the second tap's dblclick arrives as it did.
        onDoubleClick={onToggleFullscreen}
        {...c.bind}
      >
        {/* Keyed by URL so switching tracks replaces the element: Chromium is
            happier remounting a track than watching its src change. */}
        {subtitles.vttUrl && (
          <track
            key={subtitles.vttUrl}
            default
            kind="subtitles"
            src={subtitles.vttUrl}
            label="Subtitles"
          />
        )}
      </video>

      {filmErrorShows({
        hasError: !!c.error,
        phone: !!attach,
        probed: sidecarState !== 'asking',
        hasPicture: !!videoCodec,
        tried: isLive,
        converting: isConverting,
        converted: isConverted
      }) && (
        <StageNotice className="bg-[var(--p-bg)]/90 text-sm text-[var(--p-text-soft)]" text={c.error ?? undefined} op="video">
          {c.error}
        </StageNotice>
      )}

      {/* The auto-hiding control overlay. MOUNTED and UNMOUNTED rather than
          faded in place: see p-chrome-in in index.css - a layer that goes
          to opacity 0 inside a fullscreen element and comes back is composited
          once and never repainted, so the controls were painted at the right
          place and never appeared. */}
      {/* What the wheel just did. Top-right, clear of the transport, and gone
          again in a moment: an indicator, not a control. The bar behind it
          runs to 200% with the 100% mark drawn on it, so a boost reads as a
          boost rather than as a number you have to know the ceiling of. */}
      {!background && <VolumeReadout flash={volFlash} vol={c.vol} muted={c.muted} />}

      {menu && !background && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          at={menu.at}
          items={menuItems(menu.hasFrame, menu.el)}
          onClose={() => setMenu(null)}
        />
      )}

      {chromeOn && !background && (
        <div
          data-transport
          // No mouse handlers of its own, deliberately: the bar UNMOUNTS when
          // the chrome hides, and an element removed under the pointer fires
          // its own mouseleave - wired to wake, that put the controls back up
          // the instant they went away, for ever. Moving the pointer already
          // wakes them (window listener), and resting on them is read from
          // :hover by the clock.
          // z-10 and a layer of its own, so nothing can order the picture over
          // the top of it.
          style={{
            animation: 'p-chrome-in 180ms ease-out',
            ...(bandPct > 0
              ? { background: `color-mix(in srgb, var(--p-title) ${bandPct}%, transparent)` }
              : {}),
            // Once the band is faint the controls sit on whatever the film is
            // showing, and a white sky reads as well as a night scene only if
            // they carry their own shadow. Dropped again when the band is
            // solid enough to do the job itself.
            ...(bandPct < FAINT_BAND ? { filter: 'drop-shadow(0 1px 3px rgba(0,0,0,.85))' } : {})
          }}
          className="pointer-events-none absolute inset-x-0 bottom-0 z-10"
        >
          <Transport
            c={c}
            style={transportStyle}
            peaks={peaks}
            bar={barFx}
            bare={bandPct === 0}
            onFilm={bandPct < FAINT_BAND}
            settings={
              preview ? undefined : (
                <PlayerMenu
                  c={c}
                  autoplayHint="video"
                  subtitles={{
                    tracks: subtitles.tracks,
                    active: subtitles.active,
                    onPick: subtitles.pick,
                    // The file dialog is the PC's; the phone has no way to add one.
                    onAdd: window.prism.capabilities.explorer ? () => subtitles.add() : undefined
                  }}
                  // The cog is the one control both hosts share (#120): the
                  // picture modes and the audio tracks the right-click menu
                  // offers live here too, since the phone has no such menu.
                  picture={{
                    options: VIDEO_FITS,
                    active: fit,
                    onPick: (id) => pickFit(id as VideoFit)
                  }}
                  audio={
                    audioTracks.length > 1
                      ? {
                          tracks: audioTracks.map((t, i) => ({
                            index: t.index,
                            label: trackLabel(t, i)
                          })),
                          active: track,
                          onPick: setTrack
                        }
                      : undefined
                  }
                  onOpenChange={onMenuOpen}
                />
              )
            }
            extra={
              preview ? undefined : (
                <button
                  className="grid place-items-center hover:text-[var(--color-accent-hi)]"
                  onClick={onToggleFullscreen}
                  title="Fullscreen (F)"
                >
                  {IconFull}
                </button>
              )
            }
          />
        </div>
      )}
    </div>
  )
}
