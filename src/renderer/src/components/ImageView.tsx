import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type JSX,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type WheelEvent
} from 'react'
import { IconFull } from './icons/transport'
import { loadImage, type LoadedImage } from '../lib/imageLoader'
import { clampPan, panBounds } from '../lib/imagePan'
import { turnRight, upright } from '../lib/imageTurn'
import { followPan } from '../lib/panDrag'
import { chromeClass, useAutoHideChrome, type ChromeActivityClock } from '../lib/autoHideChrome'
import { ContextMenu, type MenuItem } from './ContextMenu'
import { LoadingState } from './LoadingState'
import { imageMenu } from '../menus/viewers/image'
import { encodeCopy, pngFromBlob } from '../lib/copyImage'
import { saveCopyNote } from '../lib/saveCopyNote'
import { say } from '../lib/say'
import type { CopyFormat } from '@shared/imageCopy'
import { loadSlideSeconds, slideshowTick, stopsSlideshow, type SlideSeconds, type StepDir } from '../lib/slideshow'
import { isTypingTarget } from '../lib/focusGuards'
import { isFullscreenKey } from '../lib/fullscreenKey'
import { stageInk } from '../lib/stageInk'
import { photoInfoKeyToggles } from '../lib/photoInfoKey'
import { photoInfoPref } from '../lib/photoInfoPref'
import { PhotoInfoCard } from './image/PhotoInfoCard'
import { clamp } from '../lib/clamp'
import { fileDragProps } from '../lib/drag/fileDrag'
import { imageStillLoading } from '../lib/imageLoading'
import { isHugeImage, readyImage, type ReadyImage } from '../lib/imageReady'
import { ownResizeObserver } from '../lib/ownResizeObserver'
import { listenOn, ownWindow, useViewerWindows } from '../lib/ownWindow'
import { CENTRED_PILL } from '../lib/pillLook'

// Pictures past 40 MP are decoded off-thread to a display-sized bitmap and
// shown on a canvas: the reasons and the numbers are in lib/imageReady.
// The smallest the longest on-screen edge may go when zooming out: below this
// a picture is a speck, not a picture. See `zoomFloor`.
const MIN_EDGE = 64


// The image viewer: fit-to-window by default, wheel zoom toward the cursor, drag
// to pan, rotate, reset, and fullscreen. Remounted per file by the app (key=path),
// so zoom/pan/rotation reset on navigation with no extra bookkeeping.

const MAX_ZOOM = 40

export function ImageView({
  url,
  path,
  dragPath,
  name,
  onToggleFullscreen,
  onStep,
  canStep,
  status,
  chromeActivity,
  fullscreen = false,
  infoCard = false
}: {
  url: string
  /** The file on disk. The menu's verbs act on this, not on the fsmedia url. */
  path?: string
  /** The file a press at fit drags (#103, D6): out of the window to Windows,
   *  or onto a folder inside it. Absent for an archive member. */
  dragPath?: string
  name: string
  /** Absent where there is no fullscreen to go to (the preview window, a
   *  member's preview): the bar then has no button for it. */
  onToggleFullscreen?: () => void
  /** The slideshow's step: the same route the arrows take, so it moves through
   *  the folder in whatever order the sort menu decided. */
  onStep?: (dir: StepDir) => void
  /** Whether there IS one that way, which is how the slideshow knows to wrap
   *  by walking back to the start rather than stopping at the end. */
  canStep?: (dir: 1 | -1) => boolean
  /** Something to show in the control bar, between the zoom group and the
   *  rotate/fullscreen group: the comic's page counter. ONE BAR rather than two
   *  (owner, 2026-09-02) - a second pill stacked above this one was twice the
   *  chrome for one line of text. */
  status?: ReactNode
  chromeActivity?: ChromeActivityClock
  /** Fullscreen paints the stage black and shows no checkerboard: the same
   *  rule the film follows, for the same reason. */
  fullscreen?: boolean
  /** The I key's photo info card (#78) is offered: the desktop's full view
   *  and preview pane. Not the phone (out of scope), and never without a
   *  `path`, since main reads the photo from its file. */
  infoCard?: boolean
}): JSX.Element {
  const stageRef = useRef<HTMLDivElement>(null)
  // Its own window and the Explorer's: the preview window draws it in another
  // (`lib/ownWindow.ts`).
  const wins = useViewerWindows(stageRef)
  const [menu, setMenu] = useState<{ x: number; y: number; at: EventTarget } | null>(null)
  // Pinned while the pointer is on the bar, or while the right-click menu is
  // open - an invisible menu would keep eating clicks and the first Escape.
  const { shown: chromeShown, leaving: chromeLeaving } = useAutoHideChrome(
    stageRef,
    useCallback(
      () => !!menu || !!stageRef.current?.querySelector('[data-viewer-chrome]:hover'),
      [menu]
    ),
    undefined,
    // The arrows are navigation - a comic page turn, a step through the folder -
    // and doing the thing you came to do should not summon the controls. Every
    // other key still does, because +, -, 0, 1 and R all change what the bar is
    // showing.
    useCallback((e: KeyboardEvent) => !e.key.startsWith('Arrow'), []),
    chromeActivity
  )
  /**
   * What the ELEMENT says it is, when the header parser could not say.
   *
   * `probeDimensions` reads PNG, GIF, JPEG and WebP headers and answers 0x0
   * for everything else - which is SVG, AVIF, BMP and ICO, precisely the
   * formats most likely to carry transparency. With 0 for a width, `fitScale`
   * is 0, so anything sized from it collapses: the checkerboard behind the
   * picture, the pan bounds, and the zoom readout (which was falling back to
   * a bare `zoom`). The element knows, once it has loaded.
   */
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null)
  /** The photo info card (#78): on or off for every photo, remembered across
   *  launches (D5). Offered only where a file can be read for it. */
  const infoOn = photoInfoPref.use()
  const infoPath = infoCard ? path : undefined
  const togglePhotoInfo = useCallback(() => photoInfoPref.set(!photoInfoPref.get()), [])
  const [slideshow, setSlideshow] = useState(false)
  const [slideSecs, setSlideSecs] = useState<SlideSeconds>(() => loadSlideSeconds())
  const [zoom, setZoom] = useState(1)
  const [tx, setTx] = useState(0)
  const [ty, setTy] = useState(0)
  const [rot, setRot] = useState(0)
  const [panning, setPanning] = useState(false)
  const [failed, setFailed] = useState(false)
  const [loaded, setLoaded] = useState(false)
  /** The picture on screen, already decoded when it got here (#28): a new
   *  object per swap, so the canvas repaints even when the same file comes
   *  back. */
  const [shown, setShown] = useState<ReadyImage | null>(null)
  const img = shown?.img ?? null
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const huge = !!img && isHugeImage(img)
  /** The huge picture whose bitmap is on the canvas: until it is THIS one,
   *  the spinner shows (review, 2026-10-16, lib/imageLoading). */
  const [paintedHuge, setPaintedHuge] = useState<LoadedImage | null>(null)
  const loading = imageStillLoading(loaded, huge, img, paintedHuge)
  /** The url whose picture `img` is. While it is not the url asked for, the
   *  next picture is still on its way and the old one is only standing in
   *  (owner, 2026-10-28: a HEIC opened over another picture "just takes some
   *  time then it switches ... which makes it seem like the image can't be
   *  viewed"): the spinner shows over it and it dims, both after a moment, so
   *  arrowing through quick pictures shows neither. */
  const [shownUrl, setShownUrl] = useState<string | null>(null)
  const switching = !!img && shownUrl !== url && !failed
  /** The same two, for the load effect to read without re-running on them. */
  const onScreen = useRef<{ url: string; img: LoadedImage } | null>(null)

  /* How big the stage is, measured rather than assumed (2026-08-28).
   *
   * `zoom` is a multiple of the FIT, not of the picture: at zoom 1 a 6000px
   * photo in a 1200px window is showing at a fifth of its size. Two things
   * need the real numbers - the readout, which used to say "100%" over that
   * fifth, and rotation, which turned a landscape photo on its side and let
   * the stage crop it, because nothing re-fitted it. */
  const [stage, setStage] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const ro = ownResizeObserver(el, ([entry]) => {
      const { width, height } = entry.contentRect
      setStage((p) => (p.w === width && p.h === height ? p : { w: width, h: height }))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  /** What object-contain is already doing: the picture's on-screen scale at
   *  zoom 1. Zero while the size of either is unknown. */
  /** The source size: the header when it could be parsed, else the element. */
  const src =
    img?.width && img?.height
      ? { width: img.width, height: img.height }
      : natural
        ? { width: natural.w, height: natural.h }
        : null
  const fitScale =
    src && stage.w && stage.h ? Math.min(stage.w / src.width, stage.h / src.height) : 0
  /** Turned on its side, the fitted picture is as wide as it was tall. This is
   *  what makes it fit again rather than run off the top and bottom. */
  const rotFit =
    rot % 180 === 90 && fitScale && src
      ? Math.min(stage.w / (src.height * fitScale), stage.h / (src.width * fitScale))
      : 1
  const shownScale = fitScale * rotFit * zoom
  /** The zoom that would show this picture at its true size. */
  /**
   * The floor zoom (2026-08-28).
   *
   * 1 means "fit", and for a picture SMALLER than the window the fit is
   * already an enlargement - so its true size sits below 1. The floor is
   * therefore actual size or fit, whichever is smaller, and never below:
   * without it, "actual size" on a small picture left the zoom outside the
   * range every button clamps to, where zooming OUT made the picture bigger.
   */
  const trueZoom = fitScale ? 1 / (fitScale * rotFit) : 1
  /** Zooming OUT stops while the picture is still a picture (2026-09-03).
   *  The floor used to be fit or actual size, whichever was smaller - and on
   *  a tiny image actual size IS nothing: a 1x1 PNG could be wheeled down to
   *  a single screen pixel and kept going, which the owner met as "you can
   *  zoom it out infinitely". The floor now refuses to let the longest edge
   *  drop under 64 screen pixels, still capped at fit so a big photo keeps
   *  its old floor exactly. Actual size on something smaller than 64px lands
   *  at 64px too - a clamped landing beats a state the buttons cannot leave
   *  (the 2026-08-28 rule). */
  const minEdgeZoom =
    src && fitScale ? MIN_EDGE / (Math.max(src.width, src.height) * fitScale * rotFit) : 0
  const zoomFloor = Math.min(1, Math.max(trueZoom, minEdgeZoom))

  const oneToOne = (): void => {
    if (!fitScale) return
    // Clamped like every other zoom path: a picture SMALLER than the window is
    // already being scaled up by the fit, so its true size is below 1 - and an
    // unclamped 0.4 there made "actual size" a state the buttons could not
    // leave, where zooming out made the picture bigger (2026-08-28).
    setZoom(clamp(trueZoom, zoomFloor, MAX_ZOOM))
    setTx(0)
    setTy(0)
  }

  /* The picture on screen stays there until the next one is ready.
   *
   * This component is no longer remounted per file, so `img` still holds the
   * previous picture while the new one decodes - which is the point: swapping
   * only when the replacement exists means arrowing through a folder never
   * shows an empty window. Everything that IS per-file (zoom, pan, rotation,
   * the failure flag) is reset here, since a remount is no longer doing it.
   *
   * "Ready" means DRAWABLE, not fetched (#28): crossing between an ordinary
   * picture and a huge one swaps the <img> for the canvas or back, and the
   * new element sat blank for the whole decode. `readyImage` decodes first,
   * off-screen, so the swap lands on a picture. */
  useEffect(() => {
    let alive = true
    // Both of these settle asynchronously, with the load: setting them straight
    // away would render twice for no reason, and `failed` in particular must not
    // clear before there is anything to replace what failed.
    //
    // `loaded` is never reset. It drives the fade-in, so clearing it would fade
    // the picture already on screen down to nothing while the next one decodes:
    // the same black flash, arrived at from the other direction. It starts false
    // on first mount, which is the only time a fade is wanted.
    // Stepping past this picture gives up its read (perf review, 2026-10-28):
    // holding an arrow through big photos no longer fetches every one in full.
    const stop = new AbortController()
    const next = async (): Promise<ReadyImage | 'same' | null> => {
      const r = await loadImage(url, stop.signal)
      if (!alive) return null
      // Back to the picture still on screen before the next one was ready
      // (A, B, back to A): it is already drawn, so it is not decoded again,
      // which for a huge one was seconds and up to ~1.5 GB (review,
      // 2026-10-31). Only the next picture's failure is cleared.
      const cur = onScreen.current
      if (cur && cur.url === url && cur.img === r) return 'same'
      return readyImage(r, stop.signal)
    }
    next()
      .then((ready) => {
        if (!ready) return
        if (ready === 'same') {
          if (alive) setFailed(false)
          return
        }
        if (!alive) {
          ready.bitmap?.close()
          return
        }
        onScreen.current = { url, img: ready.img }
        setFailed(false)
        setShown(ready)
        setNatural(ready.natural)
        setShownUrl(url)
        setZoom(1)
        setTx(0)
        setTy(0)
        setRot(upright)
      })
      .catch(() => {
        if (!alive) return
        // The failure takes the picture off the stage, and a huge one's bitmap
        // went with its canvas: coming back to it decodes it again.
        onScreen.current = null
        setFailed(true)
      })
    return () => {
      alive = false
      stop.abort()
    }
  }, [url])

  // Very large images: their bitmap was decoded off the main thread, downscaled,
  // before the swap (lib/imageReady). It goes onto the canvas in the same commit
  // that mounts it, ahead of the paint, so the canvas is never seen empty.
  useLayoutEffect(() => {
    const bmp = shown?.bitmap
    if (!bmp) return
    const c = canvasRef.current
    // A bitmap already handed over (StrictMode runs this twice) is detached
    // and reads 0 wide; transferring it again would throw.
    if (c && bmp.width) {
      c.width = bmp.width
      c.height = bmp.height
      // bitmaprenderer hands the bitmap over without copying it.
      const ctx = c.getContext('bitmaprenderer')
      if (ctx) {
        ctx.transferFromImageBitmap(bmp)
      } else {
        c.getContext('2d')?.drawImage(bmp, 0, 0)
        bmp.close()
      }
      setLoaded(true)
      setPaintedHuge(shown.img)
    }
    // Closing a transferred bitmap is a no-op; an unpainted one is freed.
    return () => bmp.close()
  }, [shown])

  const reset = useCallback(() => {
    setZoom(1)
    setTx(0)
    setTy(0)
  }, [])

  /** An explicit zoom is an ABSOLUTE size, not a multiple of fit
   *  (2026-09-03). `zoom` is stored fit-relative, so when the stage grew -
   *  entering fullscreen, opening the sidebar - the picture silently grew
   *  with it and the pill jumped ("100% became 3000%"). When the fit changes
   *  under a zoomed picture, the zoom is rescaled so what is on screen stays
   *  the size it was. Fit itself (zoom 1) still re-fits, which is what fit
   *  means. */
  const fitRef = useRef(0)
  useEffect(() => {
    const f = fitScale * rotFit
    const prev = fitRef.current
    fitRef.current = f
    if (!prev || !f || prev === f) return
    setZoom((z) => (z === 1 ? z : clamp((z * prev) / f, Math.min(1, zoomFloor), MAX_ZOOM)))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- zoomFloor derives from fitScale/rotFit
  }, [fitScale, rotFit])

  const cursorFromCentre = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = stageRef.current?.getBoundingClientRect()
    if (!r) return [0, 0]
    return [e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2]
  }

  const zoomAt = useCallback(
    (e: { clientX: number; clientY: number }, next: number) => {
      const ns = clamp(next, zoomFloor, MAX_ZOOM)
      if (ns === 1) {
        reset()
        return
      }
      const [cx, cy] = cursorFromCentre(e)
      // Clamped against the NEW scale: zooming out towards a corner used to
      // leave the picture parked off stage.
      const b = src && fitScale ? panBounds(src, stage, fitScale * rotFit * ns, rot) : null
      setZoom((z) => {
        const k = ns / z
        setTx((x) => {
          const nx = cx - k * (cx - x)
          return b ? clampPan(nx, 0, b)[0] : nx
        })
        setTy((y) => {
          const ny = cy - k * (cy - y)
          return b ? clampPan(0, ny, b)[1] : ny
        })
        return ns
      })
    },
    [reset, img, stage, fitScale, rotFit, rot]
  )

  const zoomCentered = useCallback(
    (factor: number) => {
      const r = stageRef.current?.getBoundingClientRect()
      const center = r ? { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 } : { clientX: 0, clientY: 0 }
      zoomAt(center, zoom * factor)
    },
    [zoomAt, zoom]
  )

  const onWheel = (e: WheelEvent): void => {
    zoomAt(e, zoom * (e.deltaY < 0 ? 1.18 : 1 / 1.18))
  }

  /** `pointerId`: a finger or a pen, which sends no mouse moves while it drags. */
  const startPan = (e: MouseEvent, pointerId?: number): void => {
    if (zoom <= 1) return
    e.preventDefault()
    setPanning(true)
    // Read once: the zoom cannot change mid-drag, and the picture may only
    // travel until its edge reaches the middle of the stage.
    const b = src && fitScale ? panBounds(src, stage, shownScale, rot) : null
    // The picture's own window: in the preview window a drag never reaches
    // this page's.
    followPan(
      ownWindow(e.currentTarget),
      { clientX: e.clientX, clientY: e.clientY, pointerId },
      (dx, dy) => {
        const [x, y] = b ? clampPan(tx + dx, ty + dy, b) : [tx + dx, ty + dy]
        setTx(x)
        setTy(y)
      },
      () => setPanning(false)
    )
  }
  const onImgDown = (e: MouseEvent): void => startPan(e)
  const onImgPointerDown = (e: ReactPointerEvent): void => {
    if (e.pointerType !== 'mouse' && e.isPrimary) startPan(e, e.pointerId)
  }

  /** The picture on the clipboard, and a word when it could not go. A canvas
   *  has a backing-store limit, so a big enough panorama gives back no bytes
   *  at all - and a verb that silently does nothing is worse than one that
   *  says so. */
  /**
   * The slideshow's clock.
   *
   * It steps forward and, at the end of the folder, walks back to the start.
   * The WRAP lives here rather than in `go` on purpose: a slideshow that
   * stops after the last picture has ended rather than looped, while the
   * arrow keys must still stop at the edge, because someone arrowing is
   * looking for a file.
   */
  useEffect(() => {
    if (!slideshow || !onStep || !canStep) return
    const id = window.setInterval(() => slideshowTick(canStep, onStep), slideSecs * 1000)
    return () => window.clearInterval(id)
  }, [slideshow, slideSecs, onStep, canStep])

  // Anything deliberate ends it. A picture that keeps changing itself under
  // someone who has started browsing is the whole failure mode.
  useEffect(() => {
    if (!slideshow) return
    const onKey = (e: KeyboardEvent): void => {
      if (stopsSlideshow(e.key)) setSlideshow(false)
    }
    const onPointer = (): void => setSlideshow(false)
    const unKey = listenOn(wins, 'keydown', onKey, true)
    const unPointer = listenOn(wins, 'pointerdown', onPointer, true)
    return () => {
      unKey()
      unPointer()
    }
  }, [slideshow, wins])

  const saveCopy = useCallback(
    async (format: CopyFormat): Promise<void> => {
      // WebP, AVIF and JPEG XL are made in main from a lossless PNG (#474).
      try {
        const bytes = await encodeCopy(img?.blob ?? null, format === 'jpeg' ? 'jpeg' : 'png')
        if (!bytes) {
          say('That image is too large to save a copy of', { op: 'save-copy', level: 'warn' })
          return
        }
        // #78 (owner, 2026-11-01): the dialog opens in the photo's folder, the
        // note names what was saved, and a failure says so. A cancel is silent.
        const r = await window.prism.saveImageCopy(bytes, name, format, path)
        const note = saveCopyNote(r)
        if (note) say(note, { op: 'save-copy', level: 'saved' in r ? 'info' : 'warn' })
      } catch {
        say('Could not save the copy', { op: 'save-copy', level: 'warn' })
      }
    },
    [img, name, path]
  )

  const copyImage = useCallback(async (): Promise<void> => {
    try {
      const png = await pngFromBlob(img?.blob ?? null)
      const ok = !!png && (await window.prism.copyImageToClipboard(png))
      if (ok) say('Image copied', { op: 'copy-image', level: 'info' })
      else say('That image is too large to copy', { op: 'copy-image', level: 'warn' })
    } catch {
      say('Could not copy that image', { op: 'copy-image', level: 'warn' })
    }
  }, [img])

  // Image-specific keys (arrows stay with the app for folder nav).
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      // Never while typing. The sidebar's search box sits in the same window
      // as the picture, so 'r' rotated it mid-word and '0' reset the zoom
      // under someone searching for "r0ma" (2026-08-28).
      const el = e.target as HTMLElement | null
      if (e.defaultPrevented) return
      if (isTypingTarget(el)) return
      // A picture warm in ANOTHER tab is mounted behind an inert wrapper and
      // still hears this window listener. It answered the keys of whatever
      // was in front: Ctrl+F over a PDF preview put the window fullscreen
      // (owner, 2026-11-04). Not on screen, not its keys.
      if (stageRef.current?.closest('[inert]')) return
      switch (e.key) {
        case '+':
        case '=': zoomCentered(1.18); break
        case '-':
        case '_': zoomCentered(1 / 1.18); break
        case '0': reset(); break
        case '1': oneToOne(); break
        case 'r':
        case 'R': setRot(turnRight); break
        // The BARE F only: Ctrl+F is find (owner, 2026-11-04, `fullscreenKey.ts`).
        case 'f':
        case 'F': if (isFullscreenKey(e)) onToggleFullscreen?.(); break
        // The photo info card (#78): only the front viewer, never a chord,
        // a repeat or over a menu or dialog (`photoInfoKey.ts`). With the
        // Explorer list focused it arrives only when the list's type-to-jump
        // did not take the letter (the owner's rule for every letter: "taken
        // only on a match, else the letter reaches the viewer"), as R and F do.
        case 'i':
        case 'I':
          if (photoInfoKeyToggles(e, { offered: !!infoPath, target: el, stage: stageRef.current })) togglePhotoInfo()
          break
        // Project viewers retain pixel copy. Focused file rows and Explorer's
        // own file-copy shortcut keep their clipboard operation.
        case 'c':
        case 'C':
          if (
            e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey &&
            (el === el?.ownerDocument?.body || (el !== null && stageRef.current?.contains(el))) &&
            !el?.closest('[role="menu"],[role="dialog"],.cm-editor') &&
            !ownWindow(el).getSelection()?.toString()
          ) {
            e.preventDefault()
            void copyImage()
          }
          break
      }
    }
    return listenOn(wins, 'keydown', onKey)
    // oneToOne closes over the measured scale, which changes with the window.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoomCentered, reset, onToggleFullscreen, fitScale, rotFit, copyImage, infoPath, togglePhotoInfo, wins])

  const cursor = zoom > 1 ? (panning ? 'grabbing' : 'grab') : 'default'

  /** The picture's menu; the rows and the reasons are in menus/viewers/image. */
  const menuItems = (): MenuItem[] =>
    imageMenu({
      path,
      hasImage: !!img,
      canSlideshow: !!(onStep && canStep),
      slideshow,
      slideSecs,
      photoInfo: infoOn,
      togglePhotoInfo: infoPath ? togglePhotoInfo : undefined,
      rotate: () => setRot(turnRight),
      copyImage,
      saveCopy,
      setSlideshow,
      setSlideSecs
    })

  return (
    <div
      ref={stageRef}
      onWheel={onWheel}
      onContextMenu={(e) => {
        e.preventDefault()
        setMenu({ x: e.clientX, y: e.clientY, at: e.currentTarget })
      }}
      className="group relative flex h-full w-full items-center justify-center overflow-hidden"
    >
      {menu && <ContextMenu x={menu.x} y={menu.y} at={menu.at} items={menuItems()} onClose={() => setMenu(null)} />}
      {/* A multi-page TIFF shows its first page and used to say nothing about
          the rest. ffmpeg cannot reach page 2, so this is honest about what
          it is: a note, not a picker. Scans and faxes arrive this way. */}
      {infoPath && infoOn && (
        <PhotoInfoCard
          path={infoPath}
          // The picture's own size once it is THIS picture's; while the next
          // one decodes, the card takes the size from the file's metadata.
          px={src && !switching && shownUrl === url ? { w: src.width, h: src.height } : null}
        />
      )}
      {!!img?.pages && img.pages > 1 && (
        <div
          className={`pointer-events-none absolute left-1/2 top-3 z-20 -translate-x-1/2 ${CENTRED_PILL} rounded-full bg-black/55 px-2.5 py-1 text-[11px] text-white/85`}
          title={`This file holds ${img.pages} pages. Prism shows the first.`}
        >
          Page 1 of {img.pages}
        </div>
      )}
      {failed ? (
        <div className={`grid place-items-center p-8 text-center text-sm ${stageInk(fullscreen)}`}>
          This image can’t be displayed (unsupported format or corrupt file).
        </div>
      ) : (
        <>
          {/* Buffering spinner. Mounted for the whole load; the `delayed-loader`
              class keeps it invisible for the first ~260ms (CSS, so it survives a
              main-thread stall from a huge decode) and fades it in after that. */}
          {(loading || switching) && (
            // Keyed by the file, so each new wait starts its own delay.
            <LoadingState key={url} className="pointer-events-none absolute inset-0 z-[1]" />
          )}
          {/* Fit the stage in both directions (same reason as the video): max-w/max-h
              cap at intrinsic size, which left images smaller than the window sitting
              tiny in the middle of the screen. Zoom still scales up from this fit. */}
          {/* ONE transformed layer holds the picture AND its checkerboard
              ground (2026-09-03). They used to be siblings, each carrying an
              identical transform with an identical .12s transition - and two
              compositor layers do NOT stay in step: under a wheel-zoom burst
              the main thread lags, one layer wears the new transform while
              the other still wears the old, and the checker pokes out past
              the picture's edge for a frame. Through a translucent pixel
              every mismatch is a brightness jump - filmed by the owner on a
              1x1 half-alpha PNG as "the image flickers heavily". Layers that
              must agree have to BE one layer: the wrapper is sized to the
              picture (fitScale times the source) and carries the checker as
              its background, the picture simply fills it. No checker in
              fullscreen: the 2026-08-28 rule is that a fullscreen stage is
              black whatever the theme says, and a checkerboard is exactly
              the app leaking into the picture. */}
          {img && (
            <div
              // The e2e finds the picture's own layer by this (imageHugeSwap).
              data-image-layer
              onMouseDown={onImgDown}
              onPointerDown={onImgPointerDown}
              // AT FIT A PRESS DRAGS THE PICTURE (#103, D6; owner, 2026-10-31);
              // zoomed in, it pans as it always did (onImgDown stops the drag).
              {...fileDragProps(zoom <= 1 ? dragPath : undefined)}
              // Fit <-> ACTUAL SIZE, not fit <-> double fit (2026-09-03): on a
              // tiny image 2x fit is thousands of times actual - the owner
              // double-clicked a near-1px view and landed at 200,000%. Actual
              // size is the classic viewer toggle and is already clamped sane.
              onDoubleClick={(e) =>
                zoomAt(e, Math.abs(zoom - 1) < 0.01 ? clamp(trueZoom, zoomFloor, MAX_ZOOM) : 1)
              }
              className={`absolute left-1/2 top-1/2 ${fullscreen ? '' : 'p-checker'}`}
              style={{
                width: src && fitScale ? src.width * fitScale : stage.w,
                height: src && fitScale ? src.height * fitScale : stage.h,
                transform: `translate(-50%, -50%) translate(${tx}px, ${ty}px) scale(${zoom * rotFit}) rotate(${rot}deg)`,
                cursor,
                // Zoomed, one finger pans the picture, not the page; two still pinch.
                touchAction: zoom > 1 ? 'pinch-zoom' : undefined,
                // The stand-in dims only once the wait is long enough to see.
                opacity: loaded ? (switching ? 0.35 : 1) : 0,
                transition: panning
                  ? 'none'
                  : `transform .12s ease-out, opacity .2s ease-out ${switching ? '.25s' : '0s'}`
              }}
            >
              {huge ? (
                <canvas ref={canvasRef} className="h-full w-full object-contain" />
              ) : (
                <img
                  src={img.objectUrl}
                  alt={name}
                  draggable={false}
                  // Decoded ahead (lib/imageReady), so drawing it in this
                  // commit costs nothing and leaves no blank frame; below
                  // 40 MP either way. Async only when that decode refused.
                  decoding={shown?.decoded ? 'sync' : 'async'}
                  onLoad={(e) => {
                    setLoaded(true)
                    const el = e.currentTarget
                    if (el.naturalWidth && el.naturalHeight) {
                      setNatural({ w: el.naturalWidth, h: el.naturalHeight })
                    }
                  }}
                  onError={() => setFailed(true)}
                  className="h-full w-full object-contain"
                />
              )}
            </div>
          )}
        </>
      )}

      {/* THE CONTROL CLUSTER HIDES ITSELF (2026-09-02), windowed and in
          fullscreen alike. It used to be `opacity-0 group-hover:opacity-100`,
          which is a CSS hover on the stage: fine windowed, and exactly the
          pattern that failed for the video transport in fullscreen, where a
          layer taken to zero opacity is composited once and never repainted.
          So it MOUNTS AND UNMOUNTS on a clock, through the transport's own
          rule - see `useAutoHideChrome`, which carries the reasoning.
          `data-viewer-chrome` is how the clock asks whether the pointer is on
          it: reaching for a button and pausing your hand must not make the
          button disappear, and asking the DOM cannot be a flag that failed to
          clear. */}
      {!failed && chromeShown && (
        <div
          data-viewer-chrome
          // THE WHOLE PILL TAKES THE POINTER, not just its buttons. It was
          // `pointer-events-none` with each button opting back in, which meant
          // the gaps, the dividers and the page counter could not be hovered -
          // so `[data-viewer-chrome]:hover`, which is what pins the bar open,
          // did not match when the cursor sat on the counter in the middle of
          // it. Reaching for a control and pausing your hand has to hold it up
          // wherever on the bar the hand stopped.
          className={`pointer-events-auto absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 ${CENTRED_PILL} items-center gap-1 rounded-full bg-[var(--p-title)]/90 px-2 py-1 text-[var(--p-text)] backdrop-blur ${chromeClass(chromeLeaving)}`}
        >
          <button className="pointer-events-auto grid h-8 w-8 place-items-center rounded-full text-lg hover:bg-[var(--p-hover-hi)]" onClick={() => zoomCentered(1 / 1.18)} title="Zoom out (-)">−</button>
          <button className="pointer-events-auto min-w-[3.2rem] rounded-full px-2 text-[12px] font-semibold tabular-nums hover:bg-[var(--p-hover-hi)]" onClick={reset} title="Reset (0)">
            {Math.round((shownScale || zoom) * 100)}%
          </button>
          <button className="pointer-events-auto grid h-8 w-8 place-items-center rounded-full text-lg hover:bg-[var(--p-hover-hi)]" onClick={() => zoomCentered(1.18)} title="Zoom in (+)">+</button>
          <button
            className="pointer-events-auto rounded-full px-2 text-[11px] font-semibold tabular-nums hover:bg-[var(--p-hover-hi)]"
            onClick={oneToOne}
            title="Actual size (1)"
          >
            1:1
          </button>
          {status != null && (
            <>
              <div className="mx-1 h-5 w-px bg-[var(--p-divider)]" />
              <span className="px-1 text-[11.5px] tabular-nums text-[var(--p-dim)]">{status}</span>
            </>
          )}
          <div className="mx-1 h-5 w-px bg-[var(--p-divider)]" />
          <button className="pointer-events-auto grid h-8 w-8 place-items-center rounded-full hover:bg-[var(--p-hover-hi)]" onClick={() => setRot(turnRight)} title="Rotate (R)">
            <svg viewBox="0 0 24 24" width={17} height={17} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M21 12a9 9 0 1 1-3-6.7" />
              <path d="M21 3v5h-5" />
            </svg>
          </button>
          {onToggleFullscreen && (
            <button className="pointer-events-auto grid h-8 w-8 place-items-center rounded-full hover:bg-[var(--p-hover-hi)]" onClick={onToggleFullscreen} title="Fullscreen (F)">
              {IconFull}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
