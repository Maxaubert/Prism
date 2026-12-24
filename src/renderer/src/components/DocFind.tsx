import { useEffect, useEffectEvent, useMemo, useRef, useState, type JSX, type RefObject } from 'react'
import { keepMatch, matchRanges, stepMatch } from '../lib/findInText'
import { slotPool } from '../lib/highlightSlots'
import { FindBar } from './FindBar'
import { listenOn, ownWindow, useViewerWindows, type OwnWindow } from '../lib/ownWindow'

/**
 * Ctrl+F for the documents that had none: markdown, docx, odt, pptx, xlsx,
 * rtf, epub (2026-08-30).
 *
 * Highlighting goes through the CSS Custom Highlight API rather than by
 * wrapping matches in <mark>, and that is not a stylistic preference: the
 * office and ebook viewers render HTML that main SANITISED before handing it
 * over, and the markdown view is React's. Injecting elements into either
 * would fight the renderer that owns those nodes and would have to be undone
 * exactly. A Highlight paints ranges and touches nothing.
 *
 * The bar itself is FindBar (components/FindBar.tsx), shared with the PDF viewer,
 * so the two do not read as two different applications.
 */

/**
 * Highlight names are per INSTANCE (2026-08-30).
 *
 * `CSS.highlights` is one registry for the whole document, so two find bars -
 * split view mounts up to four viewers - wrote to the same two names and each
 * repaint wiped the other's ranges. The stylesheet matches the prefix, so a
 * new instance needs no new CSS.
 */
const slots = slotPool()

/** A window's highlight registry, absent where the API is not. */
function registry(w: OwnWindow): Map<string, unknown> | undefined {
  return (w.CSS as unknown as { highlights?: Map<string, unknown> } | undefined)?.highlights
}


interface TextBit {
  node: Text
  start: number
}

/** Every text node under `root`, with where each begins in the flat text. */
function collect(root: HTMLElement): { text: string; bits: TextBit[] } {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const bits: TextBit[] = []
  let text = ''
  let n = walker.nextNode()
  while (n) {
    const t = n as Text
    // Skip what is not really content: a script's body is not page text, and
    // the find bar's own input must never find itself.
    const parent = t.parentElement
    if (parent && !parent.closest('[data-find-bar]') && parent.offsetParent !== null) {
      bits.push({ node: t, start: text.length })
      text += t.data
    }
    n = walker.nextNode()
  }
  return { text, bits }
}

/** Turn a flat offset range back into a DOM Range across text nodes. */
function toRange(bits: TextBit[], start: number, end: number): Range | null {
  let a: { node: Text; offset: number } | null = null
  let b: { node: Text; offset: number } | null = null
  for (const bit of bits) {
    const bitEnd = bit.start + bit.node.data.length
    if (!a && start >= bit.start && start < bitEnd) a = { node: bit.node, offset: start - bit.start }
    if (end > bit.start && end <= bitEnd) {
      b = { node: bit.node, offset: end - bit.start }
      break
    }
  }
  if (!a || !b) return null
  const r = a.node.ownerDocument.createRange()
  r.setStart(a.node, a.offset)
  r.setEnd(b.node, b.offset)
  return r
}

export function DocFind({
  scroller,
  onClose
}: {
  /** The element whose text is searched, and which is scrolled to a hit. */
  scroller: RefObject<HTMLElement | null>
  onClose: () => void
}): JSX.Element {
  const [slot] = useState(slots.claim)
  // Memoised: a new object each render re-ran the paint effect, and its scroll, on every render (audit #44).
  const hl = useMemo(
    () => ({ all: `prism-find-${slot}`, current: `prism-find-current-${slot}` }),
    [slot]
  )
  const [query, setQuery] = useState('')
  const [at, setAt] = useState(-1)
  // State rather than a ref: the paint effect has to re-run when they change,
  // and a ref written from a handler would not tell it to.
  const [ranges, setRanges] = useState<Range[]>([])
  const count = ranges.length
  // The windows it painted in, for the clean-up, and the ones it listens on
  // (the preview window draws the document in its own, `lib/ownWindow.ts`).
  const [painted] = useState(() => new Set<OwnWindow>())
  const wins = useViewerWindows(scroller)

  /**
   * Escape closes it from anywhere (2026-08-30).
   *
   * The bar carries `data-owns-escape`, which is App's signal to yield the
   * key - so while it is up, an Escape that this component does not handle is
   * an Escape that does NOTHING. Handling it only inside the input meant that
   * clicking into the document to read a hit left Escape dead: the bar would
   * not close, the document would not blur and fullscreen would not exit.
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onClose()
    }
    return listenOn(wins, 'keydown', onKey, true)
  }, [onClose, wins])

  /** The next repaint follows a change of the TEXT, and must not scroll. */
  const still = useRef(false)

  /** Walk the text once per query; stepping then costs nothing. Not memoized:
   *  it is called from event handlers, and the DOM ranges it builds are
   *  not values the compiler can reason about. */
  function run(q: string, land: (count: number) => number): void {
    const root = scroller.current
    if (!root || !q) {
      setRanges([])
      setAt(-1)
      return
    }
    const { text, bits } = collect(root)
    const rs: Range[] = []
    for (const m of matchRanges(text, q)) {
      const r = toRange(bits, m.start, m.end)
      if (r) rs.push(r)
    }
    setRanges(rs)
    setAt(land(rs.length))
  }

  // The ranges point into the document's own nodes. A markdown file that is
  // re-read under the open bar gets new ones, and the count and the highlights
  // were then the old text's until the query was typed again.
  const onTextChanged = useEffectEvent(() => {
    if (!query) return
    still.current = true
    run(query, (count) => keepMatch(count, at))
  })
  useEffect(() => {
    const root = scroller.current
    if (!root) return
    const seen = new MutationObserver(() => onTextChanged())
    seen.observe(root, { childList: true, characterData: true, subtree: true })
    return () => seen.disconnect()
  }, [scroller])

  // Repaint whenever the query or the current match changes. Two highlights:
  // every hit in one colour, the one you are on in the accent, so stepping is
  // visible without scrolling being the only feedback.
  useEffect(() => {
    const stay = still.current
    still.current = false
    // A registry per document: the one the document being searched is in.
    const own = ownWindow(scroller.current)
    const highlights = registry(own)
    const Ctor = (own as unknown as { Highlight?: new (...r: Range[]) => Highlight }).Highlight
    if (!highlights || !Ctor) return
    painted.add(own)
    const rs = ranges
    highlights.delete(hl.all)
    highlights.delete(hl.current)
    if (!rs.length) return
    const others = rs.filter((_, i) => i !== at)
    if (others.length) highlights.set(hl.all, new Ctor(...others))
    if (at >= 0 && rs[at]) {
      highlights.set(hl.current, new Ctor(rs[at]))
      if (stay) return
      // block: 'center' rather than 'nearest': a hit that lands one line under
      // the top edge of the window is a hit you have to hunt for.
      const el = rs[at].startContainer.parentElement
      el?.scrollIntoView({ block: 'center', behavior: 'auto' })
    }
  }, [at, ranges, hl, scroller, painted])

  // Everything the highlight owns goes when the bar does, slot included.
  useEffect(() => {
    return () => {
      slots.release(slot)
      for (const w of painted) {
        registry(w)?.delete(hl.all)
        registry(w)?.delete(hl.current)
      }
    }
    // hl is derived from slot, which never changes for this instance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slot])

  const step = (delta: number): void => setAt((i) => stepMatch(ranges.length, i, delta))

  return (
    <FindBar
      query={query}
      onQuery={(q) => {
        setQuery(q)
        run(q, (count) => (count ? 0 : -1))
      }}
      count={count}
      at={at}
      onStep={step}
      onClose={onClose}
    />
  )
}
