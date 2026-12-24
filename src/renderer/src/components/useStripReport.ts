import { useCallback, useEffect, useRef, type RefObject } from 'react'
import type { StripReport } from '@shared/tabTear'
import { revealTab, tabNeedsReveal } from '../lib/tabs/tabScroll'
import type { TabWidth } from '../lib/tabs/tabWidthPrefs'

/**
 * WHERE THIS STRIP IS, FOR MAIN (step 4): every window reports its strip
 * and the + button's right edge, so a tab carried in another window can be
 * hit-tested against it. Sent only when it changed, never while a tab is
 * carried here or hovers here (the + slides then), and null once the strip
 * is gone (fullscreen, no tabs).
 *
 * Bringing the active tab into view lives here too: a resize reveals and then
 * reports, and the reveal's effect runs between the report's own, so apart
 * they would run in another order (audit #150, 2026-12-24).
 */
export function useStripReport({
  stripRef,
  plusRef,
  stripBusy,
  activeId,
  count,
  width
}: {
  stripRef: RefObject<HTMLDivElement | null>
  plusRef: RefObject<HTMLButtonElement | null>
  /** A tab is carried here or hovers here. */
  stripBusy: boolean
  activeId: string | null
  /** How many tabs are open. */
  count: number
  width: TabWidth
}): { reportStrip: () => void; stripBusyRef: RefObject<boolean> } {
  const stripSent = useRef('')
  const observed = useRef<Element | null>(null)
  const reportStrip = useCallback((): void => {
    const el = stripRef.current
    let report: StripReport | null = null
    if (el) {
      const sb = el.getBoundingClientRect()
      report = {
        strip: { left: sb.left, top: sb.top, right: sb.right, bottom: sb.bottom },
        plusRight: plusRef.current?.getBoundingClientRect().right ?? sb.right
      }
    }
    const key = JSON.stringify(report)
    if (key === stripSent.current) return
    stripSent.current = key
    window.prism.tabStrip(report)
  }, [stripRef, plusRef])
  const stripBusyRef = useRef(stripBusy)
  useEffect(() => {
    stripBusyRef.current = stripBusy
    if (!stripBusy) reportStrip()
  })
  // THE TAB YOU ARE ON IS ON SCREEN: the strip scrolls with its bar hidden, so a
  // tab opened or stepped to past the edge was picked and never seen. Not while
  // a tab is carried, which counts on the tabs standing still.
  const reveal = useCallback((): void => {
    const el = stripRef.current
    const tab = el?.querySelector<HTMLElement>('[data-tab][data-active]')
    if (!el || !tab || stripBusyRef.current) return
    const max = el.scrollWidth - el.clientWidth
    if (max <= 0) return
    const last = tab.nextElementSibling === plusRef.current
    el.scrollLeft = revealTab({ tab: tab.getBoundingClientRect(), view: el.getBoundingClientRect(), scrollLeft: el.scrollLeft, max, last })
  }, [stripRef, plusRef])
  const shownFor = useRef({ activeId, count: 0, width, owed: false })
  useEffect(() => {
    const was = shownFor.current
    // Not when a tab behind it closed, or a file dragged past: the strip stays
    // where the wheel put it, under the X of the next tab to close.
    const owed = was.owed || tabNeedsReveal(was, { activeId, count, width })
    // A carry that brought the change is waited out.
    shownFor.current = { activeId, count, width, owed: owed && stripBusy }
    if (owed && !stripBusy) reveal()
  }, [reveal, activeId, count, width, stripBusy])
  const resizes = useRef<ResizeObserver | null>(null)
  useEffect(() => {
    const on = (): void => {
      reveal()
      if (!stripBusyRef.current) reportStrip()
    }
    resizes.current = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(on)
    window.addEventListener('resize', on)
    return () => {
      resizes.current?.disconnect()
      resizes.current = null
      observed.current = null
      window.removeEventListener('resize', on)
      stripSent.current = ''
      window.prism.tabStrip(null)
    }
  }, [reportStrip, reveal])
  useEffect(() => {
    const el = stripRef.current
    if (el === observed.current) return
    if (observed.current) resizes.current?.unobserve(observed.current)
    observed.current = el
    if (el) resizes.current?.observe(el)
  })
  return { reportStrip, stripBusyRef }
}
