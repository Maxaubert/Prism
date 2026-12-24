/**
 * The slideshow.
 *
 * Deliberately a VERB OVER THE FOLDER YOU ARE ALREADY IN, not a playlist
 * (2026-08-31). Prism is a viewer, not a library: there is nothing to curate,
 * nothing to save, and nothing that survives the session. It steps the same
 * files the arrows step, in the same order the sort menu decided, and it
 * stops the moment you touch anything.
 *
 * Pure, so the rules can be tested without a timer or a DOM.
 */
import { createPref } from './prefs/createPref'

/** Seconds a picture stays up. The middle one is the default. */
export const SLIDE_SECONDS = [2, 3, 5, 10, 20] as const
export type SlideSeconds = (typeof SLIDE_SECONDS)[number]

export const DEFAULT_SECONDS: SlideSeconds = 5

const secondsPref = createPref<SlideSeconds>({
  key: 'prism.slideshow.seconds',
  read: 'always',
  parse: (raw) => {
    const n = Number(raw)
    return (SLIDE_SECONDS as readonly number[]).includes(n) ? (n as SlideSeconds) : DEFAULT_SECONDS
  },
  fallback: DEFAULT_SECONDS
})

export const loadSlideSeconds = secondsPref.get
export const saveSlideSeconds = secondsPref.set

/** A step the slideshow can ask for: one picture either way, or the first of the folder. */
export type StepDir = 1 | -1 | 'first'

/**
 * One tick of the slideshow clock: forward, or back to the first picture at the end.
 * The wrap is ONE step to the first, never a loop of back steps: a step only queues
 * a state change, so canStep cannot change inside a synchronous loop (audit #6).
 */
export function slideshowTick(canStep: (dir: 1 | -1) => boolean, onStep: (dir: StepDir) => void): void {
  onStep(canStep(1) ? 1 : 'first')
}

/**
 * Should this keypress stop the slideshow?
 *
 * Anything the user does deliberately ends it, because a slideshow that
 * carries on advancing under someone who has started browsing is a picture
 * changing itself while they read. Escape and Space are the explicit way out;
 * everything else that means "I am driving now" counts too.
 */
export function stopsSlideshow(key: string): boolean {
  return (
    key === 'Escape' ||
    key === ' ' ||
    key === 'ArrowLeft' ||
    key === 'ArrowRight' ||
    key === 'ArrowUp' ||
    key === 'ArrowDown' ||
    key === 'Home' ||
    key === 'End' ||
    key === 'PageUp' ||
    key === 'PageDown'
  )
}
