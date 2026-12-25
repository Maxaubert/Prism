import { useEffect, useRef, useState, type RefObject } from 'react'
import { ghostRect, slotAt as slotFor, type Rect, type TabHover } from '@shared/tabTear'

/** The tab from another window, as this strip draws it. */
export interface IncomingTab {
  tabId: string
  label: string
  width: number
  slot: number
  /** Null while the gap closes after it left. */
  ghost: Rect | null
  lifted: boolean
}

/**
 * STEP 4: A TAB CARRIED IN ANOTHER WINDOW HOVERS OVER THIS STRIP (owner,
 * 2026-10-29: "a torn tab hovering over ANY Prism window's strip attaches
 * there LIVE"). The pointer is the other window's (its strip holds the
 * capture), so main says where it is, every move: this strip opens a gap at
 * the slot under the tab and draws the tab in it, sliding along, and tells
 * main the slot (the drop lands there). Null: it left again, or the carry
 * ended; the gap closes with the same slide. A drop (`tabs:merge`) puts the
 * tab in the gap (useTabTear), and the gap goes without a slide, since the
 * tab now fills it.
 */
export function useIncomingTabHover(stripRef: RefObject<HTMLDivElement | null>): IncomingTab | null {
  const [hover, setHover] = useState<IncomingTab | null>(null)
  /** The lanes as they were when the hover began (frozen, as for a carry). */
  const hoverLanes = useRef<{ mids: number[]; laneTop: number } | null>(null)
  const hoverSlot = useRef<number | null>(null)
  const hoverGone = useRef<number | null>(null)
  useEffect(() => {
    const clearSoon = (): void => {
      if (hoverGone.current !== null) window.clearTimeout(hoverGone.current)
      hoverGone.current = window.setTimeout(() => {
        hoverGone.current = null
        setHover(null)
      }, 200)
    }
    const offHover = window.prism.onTabHover((h: TabHover | null) => {
      const el = stripRef.current
      if (!h || !el) {
        hoverLanes.current = null
        hoverSlot.current = null
        // The gap closes with the slide; then nothing is left of it.
        setHover((v) => (v ? { ...v, slot: Number.MAX_SAFE_INTEGER, ghost: null } : v))
        clearSoon()
        return
      }
      if (hoverGone.current !== null) {
        window.clearTimeout(hoverGone.current)
        hoverGone.current = null
      }
      const sb = el.getBoundingClientRect()
      if (!hoverLanes.current) {
        const boxes = [...el.querySelectorAll('[data-tab]')].map((b) => b.getBoundingClientRect())
        hoverLanes.current = { mids: boxes.map((b) => b.left + b.width / 2), laneTop: boxes[0]?.top ?? sb.top }
      }
      const lanes = hoverLanes.current
      const rect = { left: sb.left, top: sb.top, right: sb.right, bottom: sb.bottom }
      const ghost = ghostRect(h.point, h.grab, h.size, rect, lanes.laneTop)
      const slot = slotFor(lanes.mids, ghost.left + h.size.width / 2)
      if (hoverSlot.current !== slot) {
        hoverSlot.current = slot
        window.prism.tabHoverSlot(h.tabId, slot)
      }
      setHover({
        tabId: h.tabId,
        label: h.label,
        width: h.size.width,
        slot,
        ghost,
        lifted: Math.abs(ghost.top - lanes.laneTop) > 0.5
      })
    })
    const offMerge = window.prism.onTabMerge(() => {
      if (hoverGone.current !== null) window.clearTimeout(hoverGone.current)
      hoverGone.current = null
      hoverLanes.current = null
      hoverSlot.current = null
      setHover(null)
    })
    return () => {
      offHover()
      offMerge()
      if (hoverGone.current !== null) window.clearTimeout(hoverGone.current)
    }
  }, [stripRef])
  return hover
}
