// The sweep rectangle (#257), pure. Shared by the Explorer's file list and the
// project tree. Both lists are VIRTUAL (only the rows in view exist), so a row
// is found by its index and the fixed row height, never by asking the page
// which elements the rectangle covers: a row scrolled out of view has no
// element, and it is still inside the rectangle.

/** The rectangle, in the list's own coordinates: y is measured from the top
 *  of row 0, so it does not move when the list scrolls. */
export interface Band {
  x0: number
  y0: number
  x1: number
  y1: number
}

/** How far the pointer must travel before a press becomes a sweep. Below it a
 *  press is a click and keeps everything a click does today. */
export const SWEEP_THRESHOLD = 4

export function bandBox(b: Band): { left: number; top: number; width: number; height: number } {
  return {
    left: Math.min(b.x0, b.x1),
    top: Math.min(b.y0, b.y1),
    width: Math.abs(b.x1 - b.x0),
    height: Math.abs(b.y1 - b.y0)
  }
}

/** The first and last row index the span top..bottom touches, or null when it
 *  touches none (all of it above row 0, or below the last row). A row counts
 *  as soon as the span overlaps it at all, as Explorer's does. */
export function rowsInBand(
  top: number,
  bottom: number,
  rowH: number,
  count: number
): { first: number; last: number } | null {
  if (!count || rowH <= 0) return null
  const lo = Math.min(top, bottom)
  const hi = Math.max(top, bottom)
  const end = count * rowH
  if (hi < 0 || lo >= end) return null
  const first = Math.max(0, Math.floor(lo / rowH))
  const last = Math.min(count - 1, Math.floor(Math.max(lo, hi - 0.001) / rowH))
  return first <= last ? { first, last } : null
}

/** The rectangle as edges, in the list's own coordinates (either way round). */
export interface SweepBox {
  left: number
  right: number
  top: number
  bottom: number
}

/** Where a list's rows are drawn across, and how tall each one is. Every row
 *  of one list shares the across part: the Explorer's rows are one grid, the
 *  tree's run the tree's whole width. */
export interface RowShape {
  left: number
  right: number
  height: number
}

/**
 * THE BOX MARKS ONLY WHAT IT TOUCHES (#326; owner, 2026-10-07: "only the ones
 * that are inside it, even if that's a px should get marked but this is not
 * inside at all"). The rows the rectangle overlaps ACROSS and DOWN, or null.
 * Until then only the vertical span was asked, so a box drawn in the empty
 * space right of the Explorer's last column marked every row at its height.
 * A row's across part is what is DRAWN as the row, never the scroll box's
 * width. One pixel of overlap counts: a box from the row's last pixel column
 * touches it, a box from the first column past it does not. The edges follow
 * `rowsInBand`'s rule, so a box with no width still marks where it stands.
 */
export function rowsInBox(
  box: SweepBox,
  row: RowShape,
  count: number
): { first: number; last: number } | null {
  const lo = Math.min(box.left, box.right)
  const hi = Math.max(box.left, box.right)
  if (lo >= row.right || Math.max(lo, hi - 0.001) < row.left) return null
  return rowsInBand(box.top, box.bottom, row.height, count)
}

/** The row nearest a point, clamped into first..last: the one the keyboard
 *  carries on from once the sweep ends. */
export function nearestRow(y: number, rowH: number, first: number, last: number): number {
  return Math.min(last, Math.max(first, Math.floor(y / rowH)))
}

/**
 * Pixels to scroll this frame while the pointer is near (or past) an edge of
 * the list: negative scrolls up. Nothing in the middle; inside the band of
 * `edge` pixels it ramps from 0 to `max`, and past the edge it is `max`, so
 * holding the pointer above the window keeps the list moving.
 */
export function edgeSpeed(y: number, top: number, bottom: number, edge = 36, max = 22): number {
  if (bottom - top <= 2 * edge) edge = Math.max(1, (bottom - top) / 4)
  if (y < top + edge) return -Math.round(max * Math.min(1, (top + edge - y) / edge))
  if (y > bottom - edge) return Math.round(max * Math.min(1, (y - (bottom - edge)) / edge))
  return 0
}

/** What the edge speeds are given for: a frame of a 60 Hz screen, in ms. */
const FRAME_MS = 1000 / 60
/** The longest step taken at once, so a stalled window does not leap. */
const FRAME_MAX_MS = 50

/**
 * Edge scrolling at one speed on every screen. Asked once per frame with the
 * speed (pixels per 60 Hz frame) and the frame's time, it answers the whole
 * pixels to move now: a 240 Hz screen moves a quarter as far, four times as
 * often. The part of a pixel left over waits for the next frame.
 */
export function createEdgeScroll(): (speed: number, now: number) => number {
  let last: number | null = null
  let rest = 0
  return (speed, now) => {
    const ms = last === null ? FRAME_MS : Math.min(FRAME_MAX_MS, Math.max(0, now - last))
    last = now
    if (!speed || Math.sign(speed) !== Math.sign(rest)) rest = 0
    const move = rest + (speed * ms) / FRAME_MS
    const whole = Math.trunc(move)
    rest = move - whole
    return whole
  }
}

/** A sweep's selection: what it covers now, plus what was marked before it
 *  when it was a Ctrl sweep. Shrinking the rectangle gives rows back, since
 *  the base is fixed when the sweep starts, not grown as it goes. */
/**
 * What a sweep starts from (owner, 2026-10-12: "I clicked to select one file
 * then I drag selected the ones over it and ... the first file is selected but
 * disconnected from the rest, they should all be connected"; asked, chose that
 * it joins). Ctrl keeps everything marked. A plain sweep keeps the ONE row the
 * user had just clicked, when that click was the whole selection AND the row
 * touches what the sweep covers (beside it or inside it, in `order`): one
 * block, and the verbs act on all of it. A clicked row far from the sweep is
 * dropped, as Windows does, since keeping it would be the disconnected look
 * the owner reported. Marks a sweep made are not a click, so a second plain
 * sweep still replaces them.
 */
export function sweepBase(
  add: boolean,
  items: ReadonlySet<string>,
  clicked: string | null,
  hits: readonly string[] = [],
  order: readonly string[] = []
): Set<string> {
  if (add) return new Set(items)
  if (!clicked || items.size > 1 || (items.size === 1 && !items.has(clicked))) return new Set()
  const at = order.indexOf(clicked)
  const touches = hits.some((h) => {
    const i = order.indexOf(h)
    return i >= 0 && at >= 0 && Math.abs(i - at) <= 1
  })
  return touches ? new Set([clicked]) : new Set()
}

export function sweepSelect(base: ReadonlySet<string>, hits: readonly string[]): Set<string> {
  const out = new Set(base)
  for (const h of hits) out.add(h)
  return out
}

/** Is a press at x on the row's own part? Everything from the row's left edge
 *  to the right edge of its last leading box (chevron, icon, name) is the
 *  row's: a press there clicks or drags the file. Only the space past the
 *  name sweeps. Testing each box on its own left the gaps between them, the
 *  padding and the indent as sweep ground, so a drag from a hair beside the
 *  icon drew a rectangle instead of carrying the file (review of #257). */
export function onRowOwnPart(x: number, rects: Iterable<{ right: number }>): boolean {
  let end = -Infinity
  for (const r of rects) end = Math.max(end, r.right)
  return x <= end
}

/** Two hit lists the same? Saves a render per pointer move that changed nothing. */
export function sameHits(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((p, i) => p === b[i])
}
