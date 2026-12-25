import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type JSX,
  type PointerEvent as ReactPointerEvent
} from 'react'
import { ImageView } from './ImageView'
import { baseName } from '@shared/path'
import { openDocAt, rememberDocPos, saveDocPos } from '../lib/docPosition'
import { preloadImage } from '../lib/imageLoader'
import { createChromeActivityClock } from '../lib/autoHideChrome'
import { isTypingTarget } from '../lib/focusGuards'
import { listenOn, ownDocument, useViewerWindows } from '../lib/ownWindow'

/**
 * A comic book (2026-08-31).
 *
 * A .cbz or .cbr is an archive of pictures, and Prism already shows pictures
 * well - so this is not a new viewer, it is a PAGE LIST wrapped around the
 * one that exists. Zoom, pan, rotate, fullscreen and the image menu all come
 * for free and behave exactly as they do on a jpeg in a folder.
 *
 * Left and Right turn the page (owner decision), which is the one place in
 * Prism where those keys do not page the folder. Ctrl+Left and Ctrl+Right
 * keep the folder, so the next comic is still one keystroke away. On a
 * touch screen a tap on the left or right third of the page turns it too
 * (#106, the phone). The
 * position is remembered the way a PDF's is: a book you put down opens where
 * you left it.
 *
 * Main unpacks the container ONCE into a cache directory and hands back
 * ordinary file paths; nothing about the archive reaches the renderer, and no
 * page is ever unzipped here.
 */
export function ComicView({
  path,
  name,
  onToggleFullscreen,
  fullscreen = false
}: {
  path: string
  name: string
  onToggleFullscreen?: () => void
  fullscreen?: boolean
}): JSX.Element {
  // Its own window as well as the Explorer's (the preview window, `lib/ownWindow.ts`).
  const box = useRef<HTMLDivElement>(null)
  const wins = useViewerWindows(box)
  const [chromeActivity] = useState(createChromeActivityClock)
  const [state, setState] = useState<
    | { for: string; pages: string[] }
    | { for: string; error: 'password' | 'failed' | 'empty' }
    | null
  >(null)
  const [page, setPage] = useState(0)
  const [restoredFor, setRestoredFor] = useState<string | null>(null)

  const loaded = state?.for === path ? state : null
  const pages = loaded && 'pages' in loaded ? loaded.pages : null
  const total = pages?.length ?? 0

  // Both of these are done while RENDERING, the way the viewer resets
  // everything else per file: an effect runs a frame too late, so the new
  // comic gets one frame wearing the old one's page number.
  const [shownFor, setShownFor] = useState(path)
  if (shownFor !== path) {
    setShownFor(path)
    setPage(0)
    setRestoredFor(null)
  } else if (total && restoredFor !== path) {
    // Open where you put it down, once the pages are known and once per book.
    setRestoredFor(path)
    const want = openDocAt(path)
    if (want > 1) setPage(Math.min(Math.round(want) - 1, total - 1))
  }

  useEffect(() => {
    let alive = true
    void window.prism.comicOpen(path).then((r) => {
      if (!alive) return
      setState('pages' in r ? { for: path, pages: r.pages } : { for: path, error: r.error })
    })
    return () => {
      alive = false
    }
  }, [path])

  const go = useCallback(
    (delta: number) => {
      setPage((p) => Math.min(Math.max(0, p + delta), Math.max(0, total - 1)))
    },
    [total]
  )

  // Remember the page. Same rule as the pdf: the session position always, the
  // stored one only when the number actually changes.
  useEffect(() => {
    if (!total) return
    rememberDocPos(path, page + 1)
    saveDocPos(path, page + 1, total, true)
  }, [page, total, path])

  // The neighbours, so a page turn is instant. Both directions: a comic is
  // read forward, but going back a page must not stall either.
  // A page left behind gives up its read (perf review, 2026-10-28); the one
  // turned to is taken over by the viewer in the same commit.
  useEffect(() => {
    if (!pages) return
    const stop = new AbortController()
    for (const d of [1, -1]) {
      const at = pages[page + d]
      if (at) preloadImage(window.prism.mediaUrl(at), stop.signal)
    }
    return () => stop.abort()
  }, [pages, page])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      // The focus in the window the key was pressed in (the preview window's own).
      const el = ownDocument(e.target).activeElement as HTMLElement | null
      // The search box, a rename and the shell keep their own arrows.
      if (isTypingTarget(el)) return
      if (el?.closest('[role="separator"]')) return
      // Ctrl+arrow is the FOLDER's, deliberately: it is how you reach the
      // next book. App handles that one; this only claims the plain arrows,
      // and App yields them by finding data-owns-arrows in the DOM.
      // No Ctrl guard any more: it existed to yield Ctrl+arrow to App's folder
      // paging, and App does not handle Left/Right at all now. The folder is
      // paged with Up and Down, which is how you reach the next book.
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      if (!total) return
      e.preventDefault()
      e.stopPropagation()
      go(e.key === 'ArrowRight' ? 1 : -1)
    }
    return listenOn(wins, 'keydown', onKey, true)
  }, [go, total, wins])

  /**
   * A TAP on the outer thirds turns the page (2026-09-07, #106, the phone).
   * TOUCH pointers only: a mouse click on the left third of a comic turning
   * the page would be a change to the desktop nobody asked for, where the
   * keys and the wheel already do it. A tap is a touch that ends within a
   * few pixels of where it began with no second finger meanwhile - a drag
   * pans, a pinch zooms, and both go to ImageView untouched. The middle
   * third is left to the picture (its double-tap toggles actual size).
   */
  const tap = useRef<{ id: number; x: number; y: number; alone: boolean } | null>(null)
  const onTapDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (e.pointerType !== 'touch') return
    if (tap.current) {
      // A second finger: whatever this is, it is not a tap.
      tap.current.alone = false
      return
    }
    tap.current = { id: e.pointerId, x: e.clientX, y: e.clientY, alone: true }
  }
  const onTapEnd = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (tap.current?.id === e.pointerId) tap.current = null
  }
  const onTapUp = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const t = tap.current
    if (!t || t.id !== e.pointerId) return
    tap.current = null
    if (!t.alone || Math.hypot(e.clientX - t.x, e.clientY - t.y) > 12) return
    const box = e.currentTarget.getBoundingClientRect()
    const third = (e.clientX - box.left) / Math.max(1, box.width)
    if (third < 1 / 3) go(-1)
    else if (third > 2 / 3) go(1)
  }

  if (loaded && 'error' in loaded) {
    return (
      <div className="grid h-full place-items-center px-8 text-center">
        <div className="max-w-[26rem] text-sm text-[var(--p-dim)]">
          {loaded.error === 'password'
            ? 'This comic is password-protected, and Prism has no password for it.'
            : loaded.error === 'empty'
              ? 'There are no pages in this comic.'
              : 'This comic could not be opened.'}
        </div>
      </div>
    )
  }

  if (!pages) {
    return (
      <div className="grid h-full place-items-center text-sm text-[var(--p-dim)]">Opening…</div>
    )
  }

  const at = Math.min(page, total - 1)
  const pageName = pages[at] !== undefined ? baseName(pages[at]) : name

  return (
    <div
      ref={box}
      data-owns-arrows
      className="relative h-full w-full"
      onPointerDown={onTapDown}
      onPointerUp={onTapUp}
      onPointerCancel={onTapEnd}
    >
      <ImageView
        // Keyed by page, so each one mounts fresh: zoom and rotation belong to
        // the page you are looking at, exactly as they do in a folder.
        key={pages[at]}
        url={window.prism.mediaUrl(pages[at])}
        name={pageName}
        onToggleFullscreen={onToggleFullscreen}
        fullscreen={fullscreen}
        chromeActivity={chromeActivity}
        status={total > 1 ? `Page ${at + 1} of ${total}` : undefined}
      />
    </div>
  )
}
