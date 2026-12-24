import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type ReactNode,
  type PointerEvent as ReactPointerEvent
} from 'react'
import { formatTime } from '../lib/format'
import { seeksOnPress } from '../lib/scrubPress'
import { MAX_VOL, type MediaControls } from '../hooks/useMediaControls'
import { IconMute, IconPause, IconPlay, IconVol } from './icons/transport'
import type { TransportStyle } from '../lib/transport'
import { paletteAt } from '../lib/viz/core'
import { ownWindow } from '../lib/ownWindow'
import { tipLeft } from '../lib/scrubTip'
import { followPan } from '../lib/panDrag'
import { useDismiss } from '../hooks/useDismiss'

// The transport bar shared by every player. One of ten shapes (chosen in
// Settings) draws the same set of controls — a scrub bar with hover-time and
// draggable thumb, play/pause, a hover-expand volume slider, the time readout
// and the player-settings cog (`settings`, where the speed button used to be:
// speed lives inside that menu now). `extra` slots a view-specific control on
// the right (the video player passes its fullscreen button). `peaks` feeds the
// waveform shapes.
//
// The played progress fill is coloured by its own scheme + effects (`bar`), the
// same colour system as the visualizer but picked independently; the controls use
// --color-accent-hi.

// THE PARTS ARE NAMED SO THE PHONE CAN SIZE THEM (2026-09-08, #107).
// `data-scrub`, `data-scrub-track`, `data-scrub-thumb`, `data-time` and
// `data-transport-row` are inert here: nothing in the app reads them and no
// size in this file changed. They exist because the phone page needs a
// thumb-sized transport and the desktop must keep the one it has, so the
// sizing lives in `phone/phone.css` under the phone's own stage marker. A
// stylesheet has to name what it is scaling, and naming it by Tailwind class
// would break the next time a class here is edited for a reason that has
// nothing to do with the phone.

/** The progress bar's colour scheme + effect toggles (picked in Settings). */
export interface BarFx {
  palette: string[]
  glow: boolean
  cycle: boolean
  move: boolean
}

type ScrubLook =
  | { kind: 'line'; h: number; glow?: boolean; top?: boolean; ballAbove?: boolean }
  | { kind: 'wave'; bold?: boolean }
  | { kind: 'seg' }

/** The seek surface: owns the drag/seek + hover-time, renders line / waveform /
 *  segments. Placed differently by each style, but always the same behaviour. */
function Scrubber({
  c,
  look,
  peaks,
  bar,
  className = ''
}: {
  c: MediaControls
  look: ScrubLook
  peaks: number[]
  bar: BarFx
  className?: string
}): JSX.Element {
  const barRef = useRef<HTMLDivElement>(null)
  const [hoverX, setHoverX] = useState<number | null>(null)
  const { cur, dur, buffered } = c
  const pct = dur > 0 ? (cur / dur) * 100 : 0
  const bufPct = dur > 0 ? (buffered / dur) * 100 : 0

  // Colour the played fill by the scheme + effects. Move scrolls a cyclic
  // gradient; cycle rotates the hue (a CSS filter animation); glow adds bloom.
  const grad = bar.palette.length > 1 ? `linear-gradient(90deg, ${(bar.move ? [...bar.palette, bar.palette[0]] : bar.palette).join(', ')})` : bar.palette[0]
  const glowColor = bar.palette[bar.palette.length - 1]
  const lineAnim = [bar.cycle && 'bar-hue 9s linear infinite', bar.move && 'bar-slide 6s linear infinite'].filter(Boolean).join(', ') || undefined
  const groupAnim = bar.cycle ? 'bar-hue 9s linear infinite' : undefined
  const barAt = (frac: number): string => paletteAt(bar.palette, frac)

  const frac = (clientX: number): number => {
    const el = barRef.current
    if (!el) return 0
    const r = el.getBoundingClientRect()
    return Math.max(0, Math.min(1, (clientX - r.left) / r.width))
  }
  const onDown = (e: ReactPointerEvent): void => {
    if (!seeksOnPress(e.button)) return
    e.currentTarget.setPointerCapture(e.pointerId)
    c.seekTo(frac(e.clientX) * dur)
    // The bar's own window: the preview window's drag never reaches this page's.
    // It follows this pointer alone and also ends when the browser takes the
    // touch away, or the next touch anywhere would go on seeking.
    const from = e.clientX
    followPan(ownWindow(e.currentTarget), e.nativeEvent, (dx) => c.seekTo(frac(from + dx) * dur), () => {})
  }

  const tooltip =
    hoverX != null && dur > 0 ? (
      <div
        className="pointer-events-none absolute bottom-full mb-1.5 -translate-x-1/2 rounded bg-black/85 px-1.5 py-0.5 text-[11px] tabular-nums text-[var(--p-on-dark)]"
        style={{ left: tipLeft(hoverX) }}
      >
        {formatTime(hoverX * dur)}
      </div>
    ) : null

  return (
    <div
      ref={barRef}
      data-scrub
      // touch-none: a finger on the bar seeks, the browser does not pan with it.
      className={`group/bar relative cursor-pointer touch-none ${className}`}
      onPointerDown={onDown}
      // A finger hovers nothing, and leaves no "gone" behind to hide the time.
      onPointerMove={(e) => e.pointerType !== 'touch' && setHoverX(frac(e.clientX))}
      onPointerLeave={() => setHoverX(null)}
    >
      {look.kind === 'line' && (
        <>
          <div
            data-scrub-track
            className="absolute inset-x-0 rounded-full bg-[var(--bar-line)] transition-[height]"
            style={look.top ? { top: 0, height: look.h } : { top: '50%', height: look.h, transform: 'translateY(-50%)' }}
          >
            <div className="absolute inset-y-0 left-0 rounded-full bg-[var(--bar-line)]" style={{ width: `${bufPct}%` }} />
            <div
              className="absolute inset-y-0 left-0 rounded-full"
              style={{
                width: `${pct}%`,
                background: grad,
                backgroundSize: bar.move ? '200% 100%' : undefined,
                boxShadow: bar.glow || look.glow ? `0 0 9px ${glowColor}` : undefined,
                animation: lineAnim
              }}
            />
          </div>
          <div
            data-scrub-thumb
            className={`absolute h-3 w-3 -translate-x-1/2 rounded-full bg-white opacity-0 shadow transition-opacity group-hover/bar:opacity-100 ${
              look.ballAbove ? '' : '-translate-y-1/2'
            }`}
            // ballAbove rests the ball ON the line instead of centring across
            // it: a line pinned to the window's bottom edge would otherwise
            // sink half the ball below the frame, clipped when maximised.
            style={
              look.ballAbove
                ? { left: `${pct}%`, bottom: 0 }
                : { left: `${pct}%`, top: look.top ? look.h / 2 : '50%' }
            }
          />
        </>
      )}

      {look.kind === 'wave' && (
        <div className="flex h-full items-center gap-[2px]" style={{ animation: groupAnim }}>
          {(peaks.length ? peaks : FALLBACK_WAVE).map((p, i, arr) => {
            const played = (i / arr.length) * 100 <= pct
            const col = played ? barAt(i / arr.length) : restInk(20)
            return (
              <div
                key={i}
                className="flex-1 rounded-[1px]"
                style={{
                  height: `${(look.bold ? 22 : 16) * p + (look.bold ? 8 : 5)}px`,
                  background: col,
                  boxShadow: played && bar.glow ? `0 0 4px ${col}` : undefined
                }}
              />
            )
          })}
        </div>
      )}

      {look.kind === 'seg' && (
        <div className="flex h-full items-center gap-[3px]" style={{ animation: groupAnim }}>
          {SEG.map((_, i) => {
            const lit = (i / SEG.length) * 100 <= pct
            const col = lit ? barAt(i / SEG.length) : restInk(14)
            return (
              <div
                key={i}
                className="h-1.5 flex-1 rounded-[2px]"
                style={{ background: col, boxShadow: lit && bar.glow ? `0 0 4px ${col}` : undefined }}
              />
            )
          })}
        </div>
      )}

      {tooltip}
    </div>
  )
}

/** A waveform bar or segment not played yet: the controls' own ink, faint. */
const restInk = (pct: number): string => `color-mix(in srgb, var(--bar-ink) ${pct}%, transparent)`

const SEG = Array.from({ length: 48 })
// Shown by the waveform styles until the real peaks finish decoding.
const FALLBACK_WAVE = Array.from({ length: 120 }, (_, i) => 0.35 + 0.5 * Math.abs(Math.sin(i * 0.5) * Math.cos(i * 0.17)))

/* ---------- reusable control bits ---------- */

function PlayBtn({ c, square }: { c: MediaControls; square?: boolean }): JSX.Element {
  const glyph = c.playing ? IconPause : IconPlay
  if (square)
    return (
      <button
        className="grid h-11 w-11 place-items-center rounded-xl bg-[var(--color-accent-hi)] text-[var(--p-on-accent)] hover:brightness-110"
        onClick={c.togglePlay}
        title="Play/Pause (Space)"
      >
        {glyph}
      </button>
    )
  return (
    <button className="grid place-items-center hover:text-[var(--color-accent-hi)]" onClick={c.togglePlay} title="Play/Pause (Space)">
      {glyph}
    </button>
  )
}

/**
 * Volume: a column that rises from the button (owner, 2026-08-27), where the
 * old slider grew sideways and pushed the time readout about.
 *
 * It runs to 200%, VLC-style, and says so: past 100% the loudness is a gain
 * node rather than the element's own volume (lib/audio), and a number that can
 * exceed 100 has to be readable or it is just a longer slider. The readout
 * doubles as the way back to 100%.
 */
/** How long the column stays after the pointer leaves it (2026-08-28). The
 *  gesture is a small target at the top of a thin popup, and a micro-movement
 *  off its edge on the way to the thumb should not close what you are aiming
 *  at. Long enough to forgive a wobble, short enough that it never feels
 *  stuck. */
const VOL_GRACE = 500

function VolHover({ c, bare }: { c: MediaControls; bare?: boolean }): JSX.Element {
  const pct = Math.round((c.muted ? 0 : c.vol) * 100)
  // Open/close is JS rather than :hover because CSS cannot forgive anything:
  // the moment the pointer crosses the edge the popup is gone, mid-drag
  // included.
  const [open, setOpen] = useState(false)
  // A FINGER HAS NO HOVER: its tap on the button opens the column, which then
  // stays until a tap somewhere else. The mute is the next tap on the button.
  const [tapped, setTapped] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const touch = useRef(false)
  const shut = (): void => {
    setOpen(false)
    setTapped(false)
  }
  useDismiss(tapped, box, shut)
  const closer = useRef<number | null>(null)
  const dragging = useRef(false)
  const inside = useRef(false)
  const hold = (): void => {
    if (closer.current !== null) window.clearTimeout(closer.current)
    closer.current = null
  }
  const leave = (): void => {
    hold()
    // Dragging the thumb takes the pointer wherever it likes; the column stays
    // until the button is let go, and the window-level pointerup below closes
    // it then if the pointer has wandered off.
    if (dragging.current) return
    closer.current = window.setTimeout(() => {
      closer.current = null
      shut()
    }, VOL_GRACE)
  }
  useEffect(() => () => hold(), [])
  return (
    <div
      ref={box}
      className="group/vol relative flex items-center"
      onPointerEnter={(e) => {
        if (e.pointerType === 'touch') return
        inside.current = true
        hold()
        setOpen(true)
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === 'touch') return
        inside.current = false
        leave()
      }}
    >
      <button
        className="grid place-items-center hover:text-[var(--color-accent-hi)]"
        onPointerDown={(e) => {
          touch.current = e.pointerType === 'touch'
        }}
        onClick={() => {
          const opens = touch.current && !open
          touch.current = false // a key's click has no press before it
          if (!opens) return c.toggleMute()
          setOpen(true)
          setTapped(true)
        }}
        title={`Mute (M) - now ${pct}%`}
      >
        {c.muted || c.vol === 0 ? IconMute : IconVol}
      </button>
      {/* Anchored to the button, hidden until hovered, and TOUCHING it: the gap
          is padding INSIDE this box (pb-2), not a margin below it, so crossing
          from the icon to the column never leaves the hover area. A margin put
          dead space in the way and the column closed on the way to it. */}
      {open && (
      <div
        className={`absolute bottom-full left-1/2 z-30 flex -translate-x-1/2 flex-col items-center gap-1.5 px-1.5 pb-2 pt-2 ${
          bare
            ? // The band behind the controls is off, so the column brings no
              // slab of its own: it sits on the film and carries a shadow, the
              // same bargain the transport itself makes at low opacity.
              '[filter:drop-shadow(0_1px_3px_rgba(0,0,0,.85))]'
            : 'rounded-full border border-[color:var(--p-divider)] bg-[var(--p-side-flat)] shadow-[0_8px_20px_rgba(0,0,0,.45)]'
        }`}
      >
        <span
          className={`cursor-pointer select-none text-[10px] tabular-nums ${
            pct > 100 ? 'text-[var(--color-accent-hi)]' : bare ? 'text-[var(--p-on-dark-dim)]' : 'text-[var(--p-dim)]'
          }`}
          onClick={() => c.setVol(1)}
          title="Back to 100%"
        >
          {pct}
        </span>
        {/* The column runs the whole way to 200%, like the wheel over the
            picture: two ways to the same place, neither of them a special
            mode. */}
        <input
          type="range"
          min={0}
          max={MAX_VOL}
          step={0.01}
          value={c.muted ? 0 : c.vol}
          onChange={(e) => {
            c.setVol(Number(e.target.value))
            if (c.muted) c.toggleMute()
          }}
          aria-label="Volume"
          onPointerDown={(e) => {
            dragging.current = true
            const finger = e.pointerType === 'touch'
            const w = ownWindow(e.currentTarget)
            const up = (): void => {
              dragging.current = false
              w.removeEventListener('pointerup', up)
              w.removeEventListener('pointercancel', up)
              // Let go somewhere else entirely: the column then goes on the
              // same grace period a plain hover gets. `inside` is the wrapper's
              // own enter/leave, which is cheaper and more honest than asking
              // the document what is hovered.
              // A finger is never inside, and its column stays.
              if (!finger && !inside.current) leave()
            }
            w.addEventListener('pointerup', up)
            w.addEventListener('pointercancel', up)
          }}
          // The standard vertical range: bottom is quiet, top is loud. A
          // quarter taller than it was (owner pick, 2026-08-28): 200% on a
          // short column made every step a lunge.
          style={{ writingMode: 'vertical-lr', direction: 'rtl', width: '14px', height: '105px' }}
          className="cursor-pointer accent-[var(--color-accent-hi)]"
        />
      </div>
      )}
    </div>
  )
}

function Time({ c, big }: { c: MediaControls; big?: boolean }): JSX.Element {
  return (
    <span data-time className={`tabular-nums ${big ? 'text-[15px] font-semibold' : 'text-[13px]'} text-[var(--bar-ink)]`}>
      {formatTime(c.cur)} <span className="text-[var(--bar-ink)]/40">/ {formatTime(c.dur)}</span>
    </span>
  )
}

/* ---------- the transport, composed per style ---------- */

/** Three shapes bring a dark shade of their own, on every theme. */
const ON_DARK: ReadonlySet<TransportStyle> = new Set(['edge', 'outline', 'island'])

interface TransportProps {
  c: MediaControls
  style: TransportStyle
  peaks: number[]
  bar: BarFx
  /** No band behind the controls (the background slider is at 0), so the
   *  volume column must not bring one of its own. */
  bare?: boolean
  /** The band is too faint to be a ground: the controls sit on the film. */
  onFilm?: boolean
  /** The player-settings cog (speed, loop, autoplay, subtitles). */
  settings?: ReactNode
  extra?: ReactNode
}

/**
 * The bar in the ink of what is under it: the theme's own on its band, the
 * light one on a dark shade or on the film. Two names of the transport's own
 * (`--bar-ink`, `--bar-line`) and never `--p-text` itself, which the cog's
 * menu and the volume column would inherit onto their own panels.
 */
export function Transport(props: TransportProps): JSX.Element {
  const dark = props.onFilm || ON_DARK.has(props.style)
  const ink = {
    '--bar-ink': dark ? 'var(--p-on-dark)' : 'var(--p-text)',
    '--bar-line': dark ? 'var(--p-on-dark-line)' : 'var(--p-divider)'
  } as CSSProperties
  return (
    <div className="contents" style={ink}>
      <TransportShape {...props} />
    </div>
  )
}

function TransportShape({ c, style, peaks, bar, bare, settings, extra }: TransportProps): JSX.Element {
  // The standard control row shared by most styles.
  const stdRow = (
    <div data-transport-row className="flex items-center gap-3 text-[var(--bar-ink)]">
      <PlayBtn c={c} />
      <VolHover c={c} bare={bare} />
      <Time c={c} />
      <div className="flex-1" />
      {settings}
      {extra}
    </div>
  )
  const boldRow = (
    <div data-transport-row className="flex items-center gap-4 text-[var(--bar-ink)]">
      <PlayBtn c={c} square />
      <Time c={c} big />
      <div className="flex-1" />
      <VolHover c={c} bare={bare} />
      {settings}
      {extra}
    </div>
  )

  switch (style) {
    case 'edge':
      return (
        <div className="pointer-events-auto w-full bg-gradient-to-t from-black/80 to-transparent px-4 pb-0 pt-10">
          <div className="mb-3 px-0">{stdRow}</div>
          <Scrubber c={c} look={{ kind: 'line', h: 2, glow: true, ballAbove: true }} peaks={peaks} bar={bar} className="h-[2px]" />
        </div>
      )

    case 'pill':
      return (
        <div className="pointer-events-auto w-full px-4 pb-2.5 pt-2.5">
          <Scrubber c={c} look={{ kind: 'line', h: 8, top: true }} peaks={peaks} bar={bar} className="mb-3 h-3" />
          {stdRow}
        </div>
      )

    case 'inline':
      return (
        <div
          data-transport-row
          className="pointer-events-auto flex w-full items-center gap-3 px-4 py-2.5 text-[var(--bar-ink)]"
        >
          <PlayBtn c={c} />
          <span data-time className="tabular-nums text-[12.5px] text-[var(--bar-ink)]">{formatTime(c.cur)}</span>
          <Scrubber c={c} look={{ kind: 'line', h: 4 }} peaks={peaks} bar={bar} className="h-3.5 flex-1" />
          <span data-time className="tabular-nums text-[12.5px] text-[var(--bar-ink)]/50">{formatTime(c.dur)}</span>
          <VolHover c={c} bare={bare} />
          {settings}
          {extra}
        </div>
      )

    case 'island':
      return (
        <div className="pointer-events-none flex w-full justify-center pb-4">
          <div
            data-transport-row
            className="pointer-events-auto flex items-center gap-3.5 rounded-full border border-[color:var(--bar-line)] bg-[#14161e]/75 px-4 py-2.5 text-[var(--bar-ink)] shadow-[0_12px_34px_rgba(0,0,0,.5)] backdrop-blur-md"
          >
            <PlayBtn c={c} />
            <Scrubber c={c} look={{ kind: 'line', h: 4 }} peaks={peaks} bar={bar} className="h-3 w-40" />
            <Time c={c} />
            {settings}
            {extra}
          </div>
        </div>
      )

    case 'wave':
      return (
        <div className="pointer-events-auto w-full px-4 pb-2.5 pt-1.5">
          <Scrubber c={c} look={{ kind: 'wave' }} peaks={peaks} bar={bar} className="mb-1.5 h-[38px]" />
          {stdRow}
        </div>
      )

    case 'outline':
      return (
        <div className="pointer-events-auto w-full bg-gradient-to-t from-[#0d0f14]/90 to-transparent px-4 pb-3.5 pt-8">
          <Scrubber c={c} look={{ kind: 'line', h: 2, glow: true }} peaks={peaks} bar={bar} className="mb-3 h-[2px]" />
          {stdRow}
        </div>
      )

    case 'bold':
      return (
        <div className="pointer-events-auto w-full px-0 pb-0 pt-0">
          <Scrubber c={c} look={{ kind: 'line', h: 5, top: true }} peaks={peaks} bar={bar} className="h-[5px]" />
          <div className="px-4 pb-3.5 pt-3">{boldRow}</div>
        </div>
      )

    case 'segments':
      return (
        <div className="pointer-events-auto w-full px-4 pb-2.5 pt-2.5">
          <Scrubber c={c} look={{ kind: 'seg' }} peaks={peaks} bar={bar} className="mb-2.5 h-1.5" />
          {stdRow}
        </div>
      )

    case 'wavebold':
      return (
        <div className="pointer-events-auto w-full px-0 pt-1.5">
          {/* The side padding is on a wrapper, not the scrubber (audit #70): the seek maps the pointer over the
              scrubber's whole box, which the bars and the played colour (its content box) must match. */}
          <div className="px-4">
            <Scrubber c={c} look={{ kind: 'wave', bold: true }} peaks={peaks} bar={bar} className="h-[50px]" />
          </div>
          <div className="px-4 pb-3.5 pt-0.5">{boldRow}</div>
        </div>
      )

    case 'slim':
    default:
      return (
        <div className="pointer-events-auto w-full">
          <Scrubber c={c} look={{ kind: 'line', h: 3, top: true }} peaks={peaks} bar={bar} className="h-2.5" />
          <div
            data-transport-row
            className="flex items-center gap-3 px-4 pb-2.5 pt-1.5 text-[var(--bar-ink)]"
          >
            <PlayBtn c={c} />
            <VolHover c={c} bare={bare} />
            <Time c={c} />
            <div className="flex-1" />
            {settings}
            {extra}
          </div>
        </div>
      )
  }
}
