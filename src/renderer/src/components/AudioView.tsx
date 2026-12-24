import { useCallback, useEffect, useRef, useState, type JSX, type MouseEvent, type SyntheticEvent } from 'react'
import { useMediaControls } from '../hooks/useMediaControls'
import { ContextMenu, type MenuItem } from './ContextMenu'
import { audioMenu } from '../menus/viewers/audio'
import { usePlayerPrefs } from '../lib/prefs/playerPrefs'
import { Transport } from './Transport'
import { PlayerMenu } from './PlayerMenu'
import { Visualizer } from './Visualizer'
import { VolumeReadout } from './VolumeReadout'
import { StageNotice } from './StageNotice'
import { stageInk } from '../lib/stageInk'
import { useWaveform } from '../hooks/useWaveform'
import type { TransportStyle } from '../lib/transport'
import { useMediaLook } from '../lib/viz/mediaLook'
import { useDecodedSource } from '../hooks/useDecodedSource'
import { startsOnIntent, wasPlaying, whenIntended } from '../lib/playState'
import { useBackgroundPause } from '../hooks/useBackgroundPause'
import { tapVerb } from '../lib/tapChrome'

const SYNTH_FAILED = 'Prism could not synthesise this score.'

// The audio player: the chosen visualizer fills the window. Style, colour, and
// framing all come from the host's MediaLook (#29; Prism's is its Settings window). The
// filename stays in the title bar rather than on the glass. The <audio> element is
// hidden and crossorigin so the visualizer's AnalyserNode can read its samples.

function Logo(): JSX.Element {
  return (
    <div className="grid h-28 w-28 shrink-0 place-items-center rounded-3xl bg-gradient-to-br from-[#5b5bd6] via-[#9a6cff] to-[#ff9a8b] text-5xl text-[var(--p-text)] shadow-[0_12px_40px_rgba(120,90,255,0.35)]">
      ♪
    </div>
  )
}

// Some MP3s report duration Infinity until a seek forces Chromium to compute it,
// which leaves the scrubber stuck; nudge to the end and back once on load.
function forceDuration(e: SyntheticEvent<HTMLMediaElement>): void {
  const m = e.currentTarget
  if (m.duration === Infinity || Number.isNaN(m.duration)) {
    const onT = (): void => {
      m.removeEventListener('timeupdate', onT)
      m.currentTime = 0
    }
    m.addEventListener('timeupdate', onT)
    try {
      m.currentTime = 1e101
    } catch {
      /* seek not ready yet; ignore */
    }
  }
}

export function AudioView({
  url,
  path,
  name,
  fullscreen,
  onToggleFullscreen,
  onAutoAdvance,
  onStep,
  canStep,
  transportStyle,
  background = false,
  volumeKey,
  attach
}: {
  url: string
  /** The file's real path, for asking main whether Chromium can play it. */
  path: string
  name: string
  fullscreen: boolean
  onToggleFullscreen: () => void
  /** Autoplay's exit: the app moves to the next track in the folder. */
  onAutoAdvance: () => void
  /** Next/Previous TRACK, from the menu. Same rule as autoplay: the next file
   *  of this kind, stepping over photos and documents. */
  onStep?: (dir: 1 | -1) => void
  canStep?: (dir: 1 | -1) => boolean
  transportStyle: TransportStyle
  /** Mounted but not on screen: another tab is in front. The track plays on,
   *  with no controls, no keyboard and no visualizer - see lib/mediaDeck. */
  background?: boolean
  /** Whose volume this is: the tab's, for the session (lib/tabs/tabVolume). */
  volumeKey?: string
  /** The phone's hls.js hook (2026-09-06, #105), as on VideoView: when given,
   *  the element is rendered WITHOUT src (the decoded-source swap included,
   *  since the library owns `src`) and `attach` is called with it once it is
   *  mounted; its return detaches. */
  attach?: (el: HTMLMediaElement) => () => void
}): JSX.Element {
  const look = useMediaLook()
  const v = look.viz
  const [menu, setMenu] = useState<{ x: number; y: number; at: EventTarget } | null>(null)
  // See VolumeReadout: a timestamp, so every notch restarts one clock.
  const [volFlash, setVolFlash] = useState(0)
  const prefs = usePlayerPrefs()
  // Apple Lossless, WMA, AC-3 and friends arrive decoded; everything Chromium
  // can play is left exactly as it was.
  const { src, synthesising, failed: synthFailed } = useDecodedSource(path, url)
  const peaks = useWaveform(path, !background && (transportStyle === 'wave' || transportStyle === 'wavebold'))
  const transportBg = transportStyle !== 'edge' && transportStyle !== 'outline' && transportStyle !== 'island'
  const barFx = { palette: look.resolveTheme(v.barTheme).palette, glow: v.barGlow, cycle: v.barCycle, move: v.barMove }
  // A callback ref feeds both the controls hook (via the ref object) and the
  // visualizer (via state, so it re-renders once the element actually mounts).
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const [mediaEl, setMediaEl] = useState<HTMLAudioElement | null>(null)
  const setMedia = (el: HTMLAudioElement | null): void => {
    audioRef.current = el
    setMediaEl(el)
  }
  // Keyed on the element STATE rather than the ref: the callback ref above
  // is how this view learns the element exists, and an effect on the ref
  // alone would run before it does.
  useEffect(() => {
    if (!attach || !mediaEl) return
    return attach(mediaEl)
  }, [attach, mediaEl, url])

  // In fullscreen the transport auto-hides like a video player: it slides away
  // after a moment of no mouse movement and returns on the next move. Windowed, it
  // stays put.
  const [chromeOn, setChromeOn] = useState(true)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // The transport never slides away while the settings menu is open: a menu
  // that left the screen would still own the first Escape.
  const menuOpen = useRef(false)
  /** The transport's box: a click there is the transport's, not the stage's. */
  const transportRef = useRef<HTMLDivElement>(null)
  /** The press of this click closed the right-click menu: it pauses nothing. */
  const pressClosedMenu = useRef(false)
  /** How the press began: a finger, and whether the controls were up. */
  const tapDown = useRef({ type: 'mouse', chromeShown: true })
  const stageClick = (e: MouseEvent<HTMLDivElement>): boolean => {
    const t = e.target as Node
    return (
      !background &&
      !pressClosedMenu.current &&
      e.currentTarget.contains(t) &&
      !transportRef.current?.contains(t)
    )
  }
  const showChrome = useCallback(() => {
    setChromeOn(true)
    if (hideTimer.current) clearTimeout(hideTimer.current)
    if (fullscreen)
      hideTimer.current = setTimeout(() => {
        if (!menuOpen.current) setChromeOn(false)
      }, 2600)
  }, [fullscreen])

  const onMenuOpen = useCallback(
    (open: boolean) => {
      menuOpen.current = open
      showChrome() // opening pins it; closing restarts the hide clock
    },
    [showChrome]
  )

  useBackgroundPause(audioRef)

  // The row of the track ON SCREEN picked again (#139): see VideoView.
  useEffect(
    () =>
      whenIntended(url, () => {
        const el = audioRef.current
        if (startsOnIntent(el)) void el.play().catch(() => undefined)
      }),
    [url]
  )
  const c = useMediaControls(audioRef, {
    onFullscreen: onToggleFullscreen,
    onActivity: showChrome,
    errorMsg: `“${name}” can’t be played (unsupported codec or corrupt file).`,
    resumeKey: url,
    resumePath: path,
    keys: !background,
    arrowsAreVolume: !window.prism.capabilities.explorer,
    volumeKey,
    onVolume: () => setVolFlash(Date.now())
  })

  // Entering fullscreen arms the auto-hide; leaving it clears the timer. Chrome is
  // always shown windowed (see chromeVisible), so the effect never setStates there.
  useEffect(() => {
    if (hideTimer.current) clearTimeout(hideTimer.current)
    if (fullscreen) {
      hideTimer.current = setTimeout(() => {
        if (!menuOpen.current) setChromeOn(false)
      }, 2600)
    }
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current)
    }
  }, [fullscreen])
  const chromeVisible = !fullscreen || chromeOn

  /** The stage's menu; the rows and the reasons are in menus/viewers/audio. */
  const menuItems = (): MenuItem[] =>
    audioMenu({ path, rate: c.rate, setRate: (r) => c.setRate(r), onStep, canStep })

  return (
    <div
      className="relative h-full w-full overflow-hidden"
      onMouseMove={showChrome}
      onContextMenu={(e) => {
        if (background) return
        e.preventDefault()
        showChrome()
        setMenu({ x: e.clientX, y: e.clientY, at: e.currentTarget })
      }}
      // The wheel is the volume here too, and the only way past 100%: the
      // gesture should not change because the file has no picture.
      onWheel={(e) => {
        if (background) return
        c.bumpVol(e.deltaY < 0 ? 0.05 : -0.05)
        showChrome()
      }}
      // A CLICK PAUSES, A DOUBLE CLICK GOES FULLSCREEN (owner, 2026-11-28: "add
      // to mp3 files that if you double click it fullscreens it and single
      // click pauses it"), as on a film. Not on the transport, whose buttons
      // and bar are clicks of their own. Nor in the right-click menu (a portal:
      // its clicks bubble here through React but are outside this element), nor
      // the press that closed it.
      onPointerDownCapture={(e) => {
        pressClosedMenu.current = menu !== null
        tapDown.current = { type: e.pointerType, chromeShown: chromeVisible }
      }}
      onClick={(e) => {
        if (!stageClick(e)) return
        // A finger on hidden controls brings them back first (lib/tapChrome).
        if (tapVerb(tapDown.current.type, tapDown.current.chromeShown) === 'reveal') showChrome()
        else c.togglePlay()
      }}
      onDoubleClick={(e) => {
        if (!stageClick(e)) return
        onToggleFullscreen()
      }}
      style={{ cursor: chromeVisible ? undefined : 'none' }}
    >
      {!background && <VolumeReadout flash={volFlash} vol={c.vol} muted={c.muted} />}
      {menu && !background && (
        <ContextMenu x={menu.x} y={menu.y} at={menu.at} items={menuItems()} onClose={() => setMenu(null)} />
      )}
      {(synthesising || synthFailed) && (
        <StageNotice className="z-30 bg-[var(--p-bg)]/90" text={synthFailed ? SYNTH_FAILED : undefined} op="audio">
          <div className="max-w-[26rem] text-sm text-[var(--p-text-soft)]">
            {synthesising
              ? 'Synthesising this score. A MIDI file holds no sound of its own, so Prism is playing it through its instrument bank.'
              : SYNTH_FAILED}
          </div>
        </StageNotice>
      )}
      <audio
        ref={setMedia}
        // undefined, not "": an empty src resolves against the page and the
        // element reports an error before the rendering can arrive.
        src={attach ? undefined : src || undefined}
        crossOrigin="anonymous"
        // Play only what was ALREADY playing (2026-08-28, owner decision):
        // opening a file does not start it, and neither does restoring a
        // window full of tabs. A file whose player is being rebuilt mid-play
        // (a change of kind, a split view opening) carries on, and the
        // playlist records its own intent - see lib/playState.
        autoPlay={wasPlaying(url)}
        loop={prefs.loop}
        onEnded={() => prefs.autoplay && onAutoAdvance()}
        className="hidden"
        onLoadedMetadata={forceDuration}
        {...c.bind}
      />

      {c.error ? (
        <StageNotice className={`text-sm ${stageInk(fullscreen)}`} text={c.error} op="audio">{c.error}</StageNotice>
      ) : (
        <>
          {/* The visualizer fills the whole viewer, the same box the nav arrows
              centre in, so vertical position 50 lands exactly on the nav-button
              line at any window size. Height and position size and place the
              canvas itself, so no style code has to know about them. The
              transport (below) overlays the bottom edge. */}
          <div
            className="absolute left-1/2"
            style={{
              width: '100%',
              height: `${v.height}%`,
              top: `${v.pos}%`,
              transform: 'translate(-50%, -50%)'
            }}
          >
            <div className={`mx-auto h-full ${look.widthClass(v.width)}`}>
              <Visualizer
                // A hidden tab draws nothing: the analyser and its animation
                // frame are for a canvas somebody is looking at.
                media={background ? null : mediaEl}
                styleId={v.style}
                theme={look.resolveTheme(v.theme)}
                dropStyle={v.drop}
                previewBurst={v.preview}
                glow={v.glow}
                cycle={v.cycle}
                move={v.move}
              />
            </div>
          </div>

          {v.logo && (
            <div className="pointer-events-none absolute inset-x-0 top-[15%] flex justify-center">
              <Logo />
            </div>
          )}

          {/* transport overlays the bottom edge; its shape comes from the chosen
              style, its colour + effects from the progress-bar scheme. In
              fullscreen it slides out of view when the chrome hides. */}
          <div
            ref={transportRef}
            className={`absolute inset-x-0 bottom-0 z-10 transition-transform duration-300 ${
              transportBg ? 'bg-[var(--p-title)]' : ''
            } ${chromeVisible ? 'translate-y-0' : 'translate-y-full'}`}
          >
            <Transport
              c={c}
              style={transportStyle}
              peaks={peaks}
              bar={barFx}
              settings={<PlayerMenu c={c} autoplayHint="track" onOpenChange={onMenuOpen} />}
            />
          </div>
        </>
      )}
    </div>
  )
}
