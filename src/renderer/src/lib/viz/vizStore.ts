import { useSyncExternalStore } from 'react'
import {
  ACCENT_THEME_ID,
  THEMES,
  DEFAULT_STYLE_ID,
  DEFAULT_THEME_ID,
  DEFAULT_DROP_STYLE
} from './styles'

// A tiny reactive store for the visualizer + transport-colour settings, so the
// players (AudioView, VideoView) and the app Settings window are two views over
// ONE source of truth. Everything persists to localStorage under the same keys the
// app has always used, so existing saved looks carry over.

export interface Preset {
  id: string
  name: string
  style: string
  height: number
  pos: number
  width: string
  logo: boolean
  /** Colour theme; older presets without it fall back to the default. */
  theme?: string
}

const K = {
  style: 'prism.viz.style',
  theme: 'prism.viz.theme',
  width: 'prism.viz.width',
  logo: 'prism.viz.logo',
  height: 'prism.viz.height',
  pos: 'prism.viz.pos',
  drop: 'prism.viz.drop',
  glow: 'prism.viz.glow',
  cycle: 'prism.viz.cycle',
  move: 'prism.viz.move',
  barTheme: 'prism.viz.barTheme',
  barGlow: 'prism.viz.barGlow',
  barCycle: 'prism.viz.barCycle',
  barMove: 'prism.viz.barMove',
  presets: 'prism.viz.presets',
  presetsSeed: 'prism.viz.presetsSeed'
} as const

// Bump when DEFAULT_PRESETS changes and the new set should replace what users
// (and this dev box) already have stored. End users only ever seed once.
const PRESETS_SEED = 10

// With the visualizer filling the whole viewer, pos 50 is genuinely the nav-line
// centre, so mirrored/centred styles all sit at 50. The two grounded styles sit
// low on purpose (bars rise from the transport). Halo is trimmed a little so the
// ring clears the transport overlay at the bottom.
// Order groups related shapes side by side: the outline/solid pair of square bars,
// then the outline/solid pair of capsule (Round) bars, then the mirrored family,
// then needles, then the two grids.
const DEFAULT_PRESETS: Preset[] = [
  { id: 'halo', name: 'Halo', style: 'ripples', height: 88, pos: 50, width: 'full', logo: false, theme: 'brand' },
  { id: 'flow', name: 'Flow', style: 'liquid', height: 95, pos: 50, width: 'full', logo: false },
  { id: 'outline', name: 'Outline', style: 'outline-bars', height: 53, pos: 73, width: 'full', logo: false },
  { id: 'bars', name: 'Bars', style: 'solid-bars', height: 53, pos: 73, width: 'full', logo: false },
  { id: 'barscircle', name: 'Round', style: 'outline-round', height: 56, pos: 72, width: 'full', logo: false },
  { id: 'barscirclefull', name: 'Round Solid', style: 'solid-round', height: 56, pos: 72, width: 'full', logo: false },
  { id: 'frame', name: 'Frame', style: 'mirror-outline', height: 44, pos: 50, width: 'full', logo: false },
  { id: 'mirrorbars', name: 'Mirror Bars', style: 'chrome-bars', height: 51, pos: 50, width: 'full', logo: false },
  { id: 'caps', name: 'Caps', style: 'mirror-caps', height: 41, pos: 50, width: 'full', logo: false },
  { id: 'linebars', name: 'Line Bars', style: 'needles', height: 44, pos: 50, width: 'full', logo: false },
  { id: 'wall', name: 'Wall', style: 'clean-wall', height: 56, pos: 72, width: 'full', logo: false },
  { id: 'wall2', name: 'Wall 2', style: 'segments', height: 56, pos: 72, width: 'full', logo: false }
]

// Width presets for the stage; some styles read better spanning the glass, others
// want to sit in a band.
export const WIDTHS: Record<string, string> = {
  full: 'w-full',
  wide: 'w-full max-w-5xl',
  compact: 'w-full max-w-2xl'
}

// The progress bar picks from the SAME colour schemes as the visualizer, with its
// own selection and its own effect toggles (independent of the visualizer's).
export const DEFAULT_BAR_THEME = ACCENT_THEME_ID

export interface VizState {
  style: string
  theme: string
  height: number
  pos: number
  width: string
  logo: boolean
  drop: number
  /** Colour effects for the visualizer, applied on top of its scheme (all combine). */
  glow: boolean
  cycle: boolean
  move: boolean
  /** The progress bar's own scheme + effects, independent of the visualizer. */
  barTheme: string
  barGlow: boolean
  barCycle: boolean
  barMove: boolean
  presets: Preset[]
}

function num(key: string, fallback: number): number {
  const v = Number(localStorage.getItem(key))
  return Number.isFinite(v) && v > 0 ? v : fallback
}

function loadPresets(seed = true): Preset[] {
  // A newer seed replaces whatever is stored, so an updated shipped set actually
  // reaches people who already have an older one saved.
  if (seed && Number(localStorage.getItem(K.presetsSeed)) !== PRESETS_SEED) {
    localStorage.setItem(K.presets, JSON.stringify(DEFAULT_PRESETS))
    localStorage.setItem(K.presetsSeed, String(PRESETS_SEED))
    return DEFAULT_PRESETS
  }
  try {
    const raw = localStorage.getItem(K.presets)
    if (!raw) return DEFAULT_PRESETS
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed) && parsed.every((p) => p && p.id && p.name && p.style)) return parsed
  } catch {
    /* corrupt or hand-edited; fall back to the shipped set */
  }
  return DEFAULT_PRESETS
}

/** Every setting as localStorage holds it now. `seed` writes the shipped presets
 *  when a newer set is due, so only the first read asks for it. */
function readState(seed: boolean): VizState {
  return {
    style: localStorage.getItem(K.style) || DEFAULT_STYLE_ID,
    theme: localStorage.getItem(K.theme) || DEFAULT_THEME_ID,
    height: num(K.height, 88),
    pos: num(K.pos, 50),
    width: localStorage.getItem(K.width) || 'full',
    logo: localStorage.getItem(K.logo) === '1',
    drop: num(K.drop, DEFAULT_DROP_STYLE),
    glow: localStorage.getItem(K.glow) === '1',
    cycle: localStorage.getItem(K.cycle) === '1',
    move: localStorage.getItem(K.move) === '1',
    barTheme: localStorage.getItem(K.barTheme) || DEFAULT_BAR_THEME,
    barGlow: localStorage.getItem(K.barGlow) === '1',
    barCycle: localStorage.getItem(K.barCycle) === '1',
    barMove: localStorage.getItem(K.barMove) === '1',
    presets: loadPresets(seed)
  }
}

let state: VizState = readState(true)

const listeners = new Set<() => void>()
function apply(p: Partial<VizState>): void {
  state = { ...state, ...p }
  listeners.forEach((l) => l())
}

// A change made in another window: that window's settings are in localStorage
// already, so all of them are read again. Receiving never writes back.
const KEYS: ReadonlySet<string> = new Set(Object.values(K))
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.storageArea !== localStorage) return
    if (event.key === null || KEYS.has(event.key)) apply(readState(false))
  })
}

/** The schemes a picker offers. The accent-following one is left out: it is not
 *  a colour of its own, and offering it as an *accent* would be circular. The
 *  visualizer's own picker puts it back, resolved. */
export function visibleThemes(): typeof THEMES {
  return THEMES.filter((t) => t.id !== ACCENT_THEME_ID)
}

/**
 * Picking a shape brings its framing with it, unless the framing was chosen by
 * hand.
 *
 * Every shipped look is a preset carrying a height and a position, and they are
 * not interchangeable: Halo wants 88 and the middle, Caps wants 41 and the
 * middle, and the grounded shapes want 56 low down because their bars rise from
 * the transport. Changing only the shape left the last one's numbers behind, so
 * Halo would render at less than half the size it is designed for and a wall of
 * bars would float in the centre of the window.
 *
 * The exception matters as much as the rule: if the current height and position
 * are not a shipped look's, they were set deliberately, and a style change must
 * not throw them away.
 */
export const setStyle = (id: string): void => {
  const shipped = (styleId: string): Preset | undefined =>
    DEFAULT_PRESETS.find((p) => p.style === styleId)
  const from = shipped(state.style)
  const to = shipped(id)
  const untouched =
    from !== undefined &&
    state.height === from.height &&
    state.pos === from.pos &&
    state.width === from.width

  localStorage.setItem(K.style, id)
  if (to && untouched) {
    localStorage.setItem(K.height, String(to.height))
    localStorage.setItem(K.pos, String(to.pos))
    localStorage.setItem(K.width, to.width)
    apply({ style: id, height: to.height, pos: to.pos, width: to.width })
    return
  }
  apply({ style: id })
}
export const setTheme = (id: string): void => {
  localStorage.setItem(K.theme, id)
  apply({ theme: id })
}
export const setGlow = (b: boolean): void => {
  localStorage.setItem(K.glow, b ? '1' : '0')
  apply({ glow: b })
}
export const setCycle = (b: boolean): void => {
  localStorage.setItem(K.cycle, b ? '1' : '0')
  apply({ cycle: b })
}
export const setMove = (b: boolean): void => {
  localStorage.setItem(K.move, b ? '1' : '0')
  apply({ move: b })
}
export const setBarTheme = (id: string): void => {
  localStorage.setItem(K.barTheme, id)
  apply({ barTheme: id })
}
export const setBarGlow = (b: boolean): void => {
  localStorage.setItem(K.barGlow, b ? '1' : '0')
  apply({ barGlow: b })
}
export const setBarCycle = (b: boolean): void => {
  localStorage.setItem(K.barCycle, b ? '1' : '0')
  apply({ barCycle: b })
}
export const setBarMove = (b: boolean): void => {
  localStorage.setItem(K.barMove, b ? '1' : '0')
  apply({ barMove: b })
}

export function applyPreset(p: Preset): void {
  localStorage.setItem(K.style, p.style)
  localStorage.setItem(K.theme, p.theme ?? DEFAULT_THEME_ID)
  localStorage.setItem(K.height, String(p.height))
  localStorage.setItem(K.pos, String(p.pos))
  localStorage.setItem(K.width, p.width)
  localStorage.setItem(K.logo, p.logo ? '1' : '0')
  apply({
    style: p.style,
    theme: p.theme ?? DEFAULT_THEME_ID,
    height: p.height,
    pos: p.pos,
    width: p.width,
    logo: p.logo
  })
}

/** The current settings, for callers that are not components. */
export const vizState = (): VizState => state

export function useViz(): VizState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state
  )
}
