import { useCallback, useEffect, useRef, useState, type RefObject, type SyntheticEvent } from 'react'
import { rememberPaused, rememberTime, sessionTime, wasQuietPause } from '../lib/playState'
import { mayApplyResume, positionToSave, resumeAt, RESUME_SAVE_STEP } from '../lib/resumePoint'
import { applyVolume, idleIfSilent, wakeAudioContext } from '../lib/audio'
import { setTabRate, setTabVolume, tabRate, tabVolume } from '../lib/tabs/tabVolume'
import { forgetPlayer, reportPlaying } from '../lib/awake'
import { readStored } from '../lib/storage'
import { playerLeavesKey, tabMovesFocus } from '../lib/mediaKeys'
import { isFullscreenKey } from '../lib/fullscreenKey'
import { listenOn, useViewerWindows } from '../lib/ownWindow'

// The shared brain of both players. Owns playback state, exposes controls, and
// binds the media element's events + the keyboard. Video and audio use the same
// hook so their behaviour (and the Transport bar on top of it) is identical; a
// player is then just this hook + a Transport + its own stage (frame / visualiser).

export const RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]

// Resume-position: long media reopens where you left off; short clips (music
// videos, songs) always restart so you hear them whole. The rules are
// `lib/resumePoint`'s; the place itself is kept ONCE, on the PC, by FILE
// PATH (#118, `window.prism.positionGet/Set`), so the phone and the window
// open a film at the same minute. It used to be this renderer's own
// localStorage keyed by the media URL, which on the phone changed with every
// job and token - so the phone never saw the PC's place, nor its own.
// The old key is still READ, once, so nobody loses their place at upgrade.
const RESUME_PREFIX = 'prism.resume.'
// A stored place is applied only while the element is still at the start, and
// only to the file asked about (lib/resumePoint.ts mayApplyResume).
const SESSION_END_PAD = 0.5 // a file that ran to its end restarts, however short it is

// Player identities for the keep-awake count. A counter, not the path: the
// same file can be mounted twice (a split view), and both are playing.
let awakeSeq = 0

export interface MediaBindings {
  onPlay: () => void
  onPause: () => void
  onTimeUpdate: (e: SyntheticEvent<HTMLMediaElement>) => void
  onDurationChange: (e: SyntheticEvent<HTMLMediaElement>) => void
  onProgress: (e: SyntheticEvent<HTMLMediaElement>) => void
  onError: () => void
  onLoadStart: () => void
}

export interface MediaControls {
  playing: boolean
  cur: number
  dur: number
  buffered: number
  vol: number
  muted: boolean
  rate: number
  error: string | null
  setVol: (v: number) => void
  toggleMute: () => void
  setRate: (r: number) => void
  stepRate: (dir: number) => void
  togglePlay: () => void
  seekTo: (t: number) => void
  seekBy: (d: number) => void
  bumpVol: (d: number) => void
  /** Spread onto the <video>/<audio> element. */
  bind: MediaBindings
}

interface Options {
  /** 'f' key + the fullscreen button; omit for players with no fullscreen. */
  onFullscreen?: () => void
  /** Called on play/pause so a view can react (e.g. video auto-hides its chrome). */
  onPlayChange?: (playing: boolean) => void
  /** Called on any keyboard transport action (e.g. to re-show video chrome). */
  onActivity?: () => void
  /** Volume or mute just changed, by any route - the wheel, the keys, the
   *  slider. The video's on-screen volume readout listens for this rather than
   *  watching the value, so nothing has to set state inside an effect. */
  onVolume?: () => void
  errorMsg?: string
  /** Changes when the player tries the film another way (the live route after
   *  a refused direct start): the last attempt's error is not this one's. */
  errorAttempt?: string
  /** Whose volume this is: the tab, for this session (see lib/tabs/tabVolume). The
   *  same level follows you across the files you open in that tab, and a new
   *  tab starts at 100%. Omit and the player simply starts at 100%. */
  volumeKey?: string
  /** Silence the ELEMENT without changing what the transport says (the video's
   *  own default track, while a picked one plays through the sidecar). Two
   *  writers of `el.muted` fought before this: one wheel notch un-muted the
   *  picture and you heard both tracks at once (2026-08-28). */
  forceMute?: boolean
  /** False for a player that is mounted but not on screen (another tab is in
   *  front): it keeps playing, but the keyboard belongs to what you can see. */
  keys?: boolean
  /** Up and Down are this player's volume: the phone's. On the PC they walk
   *  the folder, for a film and a track alike (#492). */
  arrowsAreVolume?: boolean
  /** The file's real frame rate, when it is known. Frame stepping without it
   *  is a guess: 1/30 on 24fps film moves 1.25 frames and lands between two.
   *  Omit for audio, and for a file whose rate the probe could not say. */
  fps?: number | null
  /** Stable per-file key (the media url) for the SESSION marks (paused or
   *  not, and where, while you look away). Both players pass it. */
  resumeKey?: string
  /** The file's PATH, for the place kept across sessions and across hosts
   *  (#118): media longer than ten minutes reopens where it was left, which
   *  is why a 5-second clip never is and a film is. Omit to disable. */
  resumePath?: string
}

/** Volume runs to 200%, as VLC's does; past 100% it is a gain (see lib/audio).
 *  VLC's own default ceiling is 125%, but its slider goes to 200 and so does
 *  this one - the point of the feature is the quiet film. */
export const MAX_VOL = 2
const clampVol = (v: number): number => Math.max(0, Math.min(MAX_VOL, v))

export function useMediaControls(ref: RefObject<HTMLMediaElement | null>, opts: Options = {}): MediaControls {
  const {
    resumePath,
    onFullscreen,
    onPlayChange,
    onActivity,
    onVolume,
    errorMsg,
    errorAttempt,
    resumeKey,
    keys = true,
    arrowsAreVolume = true,
    volumeKey = '',
    forceMute = false,
    fps = null
  } = opts
  // The player's own window as well as this page's: in the preview window
  // its keys arrive there (`lib/ownWindow.ts`, 2026-11-08).
  const wins = useViewerWindows(ref)
  // Resume-position bookkeeping. This hook is remounted per file (the viewer is
  // keyed by path), so these refs start fresh for each media element.
  const resumedRef = useRef(false)
  const lastSavedRef = useRef(0)
  // One identity per mounted player, because up to four are mounted at once
  // (the media deck) and the screen stays awake while ANY of them is playing.
  // State rather than a ref: a ref may not be read while rendering.
  const [awakeKey] = useState(() => `player-${++awakeSeq}`)
  const [playing, setPlaying] = useState(false)
  const [cur, setCur] = useState(0)
  const [dur, setDur] = useState(0)
  const [buffered, setBuffered] = useState(0)
  const [vol, setVolState] = useState(() => clampVol(tabVolume(volumeKey).vol))
  const [muted, setMuted] = useState(() => tabVolume(volumeKey).muted)
  const [rate, setRate] = useState(() => tabRate(volumeKey))
  const [error, setError] = useState<string | null>(null)
  // An attempt's error goes with it, in the same render that changed the route.
  const [attemptSeen, setAttemptSeen] = useState(errorAttempt)
  if (attemptSeen !== errorAttempt) {
    setAttemptSeen(errorAttempt)
    setError(null)
  }

  // Mirror volume/mute/rate onto the element; remember volume across sessions.
  // Past 100% the element cannot help - its volume stops at 1 - so applyVolume
  // hands the rest to a gain node.
  useEffect(() => {
    const m = ref.current
    if (m) applyVolume(m, vol, muted || forceMute)
    // Handed to the tab, not to disk: it survives moving between files in this
    // tab and dies with the session.
    setTabVolume(volumeKey, { vol, muted })
  }, [vol, muted, forceMute, ref, volumeKey])
  useEffect(() => {
    if (ref.current) ref.current.playbackRate = rate
    setTabRate(volumeKey, rate)
  }, [rate, ref, volumeKey])

  // A player that has gone away is not playing. Without this a tab closed
  // mid-film would hold the screen awake for the rest of the session, and
  // there is no event on the way out that says "paused".
  useEffect(() => () => forgetPlayer(awakeKey), [awakeKey])
  // Nor is it holding the audio device (#17): a player unmounted mid-song
  // fires no pause we can hear, so the context is let go here as well. By
  // now its element has left the page, so only the players still on it count.
  useEffect(() => () => idleIfSilent(), [])

  /**
   * A NEW FILE is a new file (2026-08-28).
   *
   * The viewer is keyed by KIND, not by path, so arrowing through a folder
   * never remounts this hook - which meant three things quietly outlived the
   * file they belonged to: `resumedRef` stayed true, so only the FIRST long
   * video in a tab ever resumed; `error` stayed set, so one unplayable file
   * left its overlay across every file after it; and the element's own
   * playbackRate went back to 1 with the new src while `rate` still said 1.5,
   * so the cog read 1.50x over a film playing at normal speed.
   *
   * Done while RENDERING rather than in an effect: by the time an effect runs
   * the new file has already had a frame with the old file's error on top of
   * it. The element half is an effect, because it is a DOM write.
   */
  const [fileKey, setFileKey] = useState(resumeKey)
  if (fileKey !== resumeKey) {
    setFileKey(resumeKey)
    setError(null)
    setCur(0)
    setBuffered(0)
    // A film's length is its own (2026-11-08): the owner's next film read
    // 0:02, the length of the one before, for as long as it had none.
    setDur(0)
  }
  useEffect(() => {
    // The bookkeeping refs are the other half of the same reset. Refs cannot
    // be touched while rendering, so they are settled here - before the new
    // element has loaded anything, which is what they are read against.
    resumedRef.current = false
    lastSavedRef.current = 0
    const m = ref.current
    if (!m) return
    // The speed you chose is a preference about watching, not about one file,
    // so it is re-applied rather than reset - the element itself came back at
    // 1x with the new src.
    m.playbackRate = rate
    m.defaultPlaybackRate = rate
    applyVolume(m, vol, muted || forceMute)
    // Deliberately only on a change of FILE: rate/vol/muted have their own
    // effects, and this one re-applies whatever they are at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumeKey, ref])

  const setVol = useCallback(
    (v: number) => {
      setVolState(clampVol(v))
      onVolume?.()
    },
    [onVolume]
  )
  const bumpVol = useCallback(
    (d: number) => {
      setVolState((x) => +clampVol(x + d).toFixed(2))
      onVolume?.()
    },
    [onVolume]
  )
  const toggleMute = useCallback(() => {
    setMuted((x) => !x)
    onVolume?.()
  }, [onVolume])
  const stepRate = useCallback(
    (dir: number) =>
      setRate((r) => {
        // From the NEAREST preset: the menu's slider sets rates between the
        // presets, and stepping from those must not snap to an end of the list.
        const nearest = RATES.reduce((a, b, i) => (Math.abs(b - r) < Math.abs(RATES[a] - r) ? i : a), 0)
        return RATES[Math.max(0, Math.min(RATES.length - 1, nearest + dir))] ?? r
      }),
    []
  )

  const togglePlay = useCallback(() => {
    const m = ref.current
    if (!m) return
    // Not unhandled: pressing play on a film the next one replaces, or that
    // a pause beats to it, rejects, which is the element's normal answer.
    if (m.paused) void m.play().catch(() => undefined)
    else m.pause()
  }, [ref])
  const seekTo = useCallback(
    (t: number) => {
      const m = ref.current
      if (!m || !Number.isFinite(m.duration)) return
      m.currentTime = Math.max(0, Math.min(m.duration, t))
      setCur(m.currentTime)
    },
    [ref]
  )
  const seekBy = useCallback((d: number) => seekTo((ref.current?.currentTime ?? 0) + d), [seekTo, ref])

  /**
   * One frame forwards or backwards, on a paused picture.
   *
   * `fps` comes from ffprobe (avg_frame_rate). Without it this stepped a flat
   * 1/30s whatever the file was, so on 24fps film every step moved 1.25
   * frames and landed between two of them, and on 60fps it moved two. And it
   * never paused, so a step during playback was invisible.
   */
  const stepFrame = useCallback(
    (dir: number) => {
      const m = ref.current
      if (!m) return
      if (!m.paused) m.pause()
      const frame = fps && fps > 0 ? 1 / fps : 1 / 30
      seekTo(m.currentTime + dir * frame)
    },
    [ref, fps, seekTo]
  )

  // Keyboard transport. The app-level handler (capture phase) owns ←/→ while the
  // user is paging through a folder and calls preventDefault; here we honour that
  // by yielding any key it already claimed. Otherwise the player owns ←/→ (seek)
  // and the rest of the standard media shortcuts.
  // Whether the focus was last moved by Tab or by a press (`lib/mediaKeys`).
  // `:focus-visible` cannot say: it turns true with the first key after a click.
  const tabbed = useRef(false)
  useEffect(() => {
    const undo = [
      listenOn(wins, 'keydown', (e: KeyboardEvent) => { if (tabMovesFocus(e)) tabbed.current = true }, true),
      listenOn(wins, 'pointerdown', () => { tabbed.current = false }, true)
    ]
    return () => undo.forEach((u) => u())
  }, [wins])
  useEffect(() => {
    if (!keys) return
    const onKey = (e: KeyboardEvent): void => {
      // A field's, a dialog's, a chord, or one the app claimed (folder paging).
      if (playerLeavesKey(e, tabbed.current)) return
      const act = (): void => onActivity?.()
      switch (e.key) {
        case ' ':
        case 'k': e.preventDefault(); togglePlay(); act(); break
        case 'ArrowRight': seekBy(5); act(); break
        case 'ArrowLeft': seekBy(-5); act(); break
        case 'l': seekBy(10); act(); break
        case 'j': seekBy(-10); act(); break
        case 'ArrowUp': if (arrowsAreVolume) { e.preventDefault(); bumpVol(0.05); act() } break
        case 'ArrowDown': if (arrowsAreVolume) { e.preventDefault(); bumpVol(-0.05); act() } break
        case 'm': toggleMute(); act(); break
        // The BARE F only: Ctrl+F is find (owner, 2026-11-04, `fullscreenKey.ts`).
        case 'f': if (isFullscreenKey(e)) onFullscreen?.(); break
        // Frame step. PAUSES first, because stepping a playing video is a
        // request to look at one frame and the next timeupdate would take it
        // away again - every player does this. The step is the file's own
        // frame time when the probe knew it, and 1/30 only as a last resort.
        case '.': e.preventDefault(); stepFrame(1); act(); break
        case ',': e.preventDefault(); stepFrame(-1); act(); break
        case '>': stepRate(1); break
        case '<': stepRate(-1); break
        case 'Home': seekTo(0); break
        case 'End': seekTo(ref.current?.duration ?? 0); break
        default:
          if (/^[0-9]$/.test(e.key)) seekTo((Number(e.key) / 10) * (ref.current?.duration ?? 0))
      }
    }
    return listenOn(wins, 'keydown', onKey)
  }, [togglePlay, seekBy, bumpVol, toggleMute, stepRate, seekTo, stepFrame, onFullscreen, onActivity, ref, keys, wins, arrowsAreVolume])

  const bind: MediaBindings = {
    onPlay: () => {
      // A boosted element plays THROUGH the shared context, so it has to be
      // awake before the sound can arrive (2026-08-28).
      wakeAudioContext()
      setPlaying(true)
      // Two hours of film is two hours of no input, which is exactly what the
      // screen lock waits for.
      reportPlaying(awakeKey, true)
      // Remembered for the session, so opening Settings (or any other tab) and
      // coming back does not restart a film you had deliberately paused: a tab
      // renders only while it is in front, so the player comes back as a fresh
      // element that would autoplay.
      if (resumeKey) rememberPaused(resumeKey, false)
      onPlayChange?.(true)
    },
    onPause: () => {
      setPlaying(false)
      reportPlaying(awakeKey, false)
      // Nothing left playing anywhere in the window: let the audio thread and
      // its device clock go. Any route back in wakes it first.
      idleIfSilent()
      // Yours, unless the film reached its end or the app paused it (#491).
      if (resumeKey) {
        const m = ref.current
        rememberPaused(resumeKey, true, !(m?.ended || wasQuietPause(m)))
      }
      onPlayChange?.(false)
    },
    onTimeUpdate: (e) => {
      const m = e.currentTarget
      setCur(m.currentTime)
      // Persist position for long media, throttled; clear it near the end so the
      // file restarts next time instead of resuming at ~100%.
      // NOT BEFORE THE ELEMENT KNOWS THE FILE (2026-10-14): the element is
      // reused across files, and loading a new src resets it to 0 with a
      // timeupdate, under the NEW file's key, before durationchange has
      // resumed it. That 0 overwrote the place being carried over, and a film
      // moved while playing (the `drag` e2e), or one arrowed back to,
      // sometimes started again from the beginning.
      if (m.readyState < HTMLMediaElement.HAVE_METADATA) return
      if (resumeKey) rememberTime(resumeKey, m.currentTime)
      if (resumePath && Math.abs(m.currentTime - lastSavedRef.current) >= RESUME_SAVE_STEP) {
        lastSavedRef.current = m.currentTime
        const save = positionToSave(m.currentTime, m.duration)
        if (save !== undefined) window.prism.positionSet(resumePath, save)
      }
    },
    onDurationChange: (e) => {
      const m = e.currentTarget
      setDur(m.duration)
      // Once we know the duration, seek back to where this file was (once).
      // Two sources, and the session one wins: it is exact, it covers files of
      // any length, and it is what "I only switched tabs for a second" means.
      // The stored position is the older, cross-session rule, films only.
      if (!resumedRef.current && (resumeKey || resumePath) && Number.isFinite(m.duration)) {
        resumedRef.current = true
        const here = resumeKey ? sessionTime(resumeKey) : 0
        if (here > 0 && here < m.duration - SESSION_END_PAD) {
          m.currentTime = here
          setCur(here)
          return
        }
        if (!resumePath) return
        // The stored place is asked of the PC (its own store over IPC, the
        // phone's over the wire) and applied when it comes back, unless the
        // element has moved on by then. The old localStorage key is the
        // fallback, read once and written through so it need not be again.
        const duration = m.duration
        const askedSrc = m.currentSrc
        const legacy = resumeKey ? Number(readStored(RESUME_PREFIX + resumeKey)) : 0
        void window.prism
          .positionGet(resumePath)
          .catch(() => null)
          .then((stored) => {
            let place = stored
            if (place === null && legacy > 0) {
              place = legacy
              window.prism.positionSet(resumePath, legacy)
              try {
                if (resumeKey) localStorage.removeItem(RESUME_PREFIX + resumeKey)
              } catch {
                /* a blocked store: the PC's own store has the place now */
              }
            }
            const at = resumeAt(place, duration)
            if (!mayApplyResume(at, m.currentTime, askedSrc, m.currentSrc)) return
            m.currentTime = at
            setCur(at)
          })
      }
    },
    onProgress: (e) => {
      const m = e.currentTarget
      if (m.buffered.length) setBuffered(m.buffered.end(m.buffered.length - 1))
    },
    // A new source is a new attempt: the element only fires loadstart when it
    // begins loading something, which is exactly when the last failure stops
    // being true. Without this, a file that arrives unplayable and is then
    // CONVERTED plays on under a permanent "can't be played" panel, because
    // the resume key (the original url) never changed (2026-08-28).
    onLoadStart: () => {
      setError(null)
      // A fresh source starts at 0 (a live film whose job the shut preview
      // stopped): it goes back to its place like any other arrival.
      resumedRef.current = false
    },
    onError: () => setError(errorMsg ?? 'This file can’t be played.')
  }

  const controls: MediaControls = {
    playing, cur, dur, buffered, vol, muted, rate, error,
    setVol, toggleMute, setRate, stepRate, togglePlay, seekTo, seekBy, bumpVol, bind
  }

  return controls
}
