import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TabHover } from '@shared/tabTear'
import { act, fakeWindow, mountHook } from '../lib/testHook'
import { useIncomingTabHover, type IncomingTab } from './useIncomingTabHover'

// A strip of two 100 px tabs, 32 px high, 600 px wide.
const box = (left: number, width: number): Partial<DOMRect> => ({ left, top: 40, width, right: left + width, bottom: 72 })

function bench(tabLefts: number[] = [0, 100]) {
  let lefts = tabLefts
  let hear: (h: TabHover | null) => void = () => {}
  let merge: () => void = () => {}
  const offHover = vi.fn()
  const offMerge = vi.fn()
  const tabHoverSlot = vi.fn()
  vi.stubGlobal(
    'window',
    fakeWindow({
      onTabHover: (cb: typeof hear) => ((hear = cb), offHover),
      onTabMerge: (cb: typeof merge) => ((merge = cb), offMerge),
      tabHoverSlot
    })
  )
  const el = {
    getBoundingClientRect: () => box(0, 600),
    querySelectorAll: () => lefts.map((l) => ({ getBoundingClientRect: () => box(l, 100) }))
  }
  const ref = { current: el as unknown as HTMLDivElement | null }
  return {
    ref,
    offHover,
    offMerge,
    tabHoverSlot,
    slideTabs: (to: number[]) => (lefts = to),
    mount: () => mountHook<number, IncomingTab | null>(() => useIncomingTabHover(ref), 0),
    /** The other window's pointer at x, y, holding the tab by its middle. */
    at: (x: number, y = 56) =>
      act(async () =>
        hear({ tabId: 't9', label: 'Films', point: { x, y }, grab: { x: 50, y: 16 }, size: { width: 100, height: 32 } })
      ),
    leave: () => act(async () => hear(null)),
    drop: () => act(async () => merge()),
    wait: (ms: number) => act(async () => void vi.advanceTimersByTime(ms))
  }
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('a tab from another window over this strip', () => {
  it('is drawn in the row, and main hears its slot only when that changes', async () => {
    const b = bench()
    const h = await b.mount()
    expect(h.now()).toBeNull()
    await b.at(60)
    expect(h.now()).toEqual({
      tabId: 't9',
      label: 'Films',
      width: 100,
      slot: 1,
      ghost: { left: 10, top: 40, right: 110, bottom: 72 },
      lifted: false
    })
    await b.at(70)
    expect(b.tabHoverSlot.mock.calls).toEqual([['t9', 1]])
    await b.at(300)
    expect(b.tabHoverSlot.mock.calls).toEqual([['t9', 1], ['t9', 2]])
    // Pulled 20 px under the strip: it follows at 0.4 and reads as lifted.
    await b.at(300, 92)
    expect(h.now()?.ghost?.top).toBe(48)
    expect(h.now()?.lifted).toBe(true)
    await h.unmount()
  })

  it('counts on the tabs where they stood when it came, not where they slid to', async () => {
    const b = bench()
    const h = await b.mount()
    await b.at(60)
    b.slideTabs([0, 200])
    await b.at(160)
    expect(h.now()?.slot).toBe(2)
    // It left and came back: the tabs are measured again.
    await b.leave()
    await b.at(160)
    expect(h.now()?.slot).toBe(1)
    await h.unmount()
  })

  it('leaves with the slide: the gap closes first, and 200 ms later nothing is left', async () => {
    const b = bench()
    const h = await b.mount()
    await b.at(60)
    await b.leave()
    expect(h.now()).toMatchObject({ tabId: 't9', slot: Number.MAX_SAFE_INTEGER, ghost: null })
    await b.wait(199)
    expect(h.now()).not.toBeNull()
    await b.wait(1)
    expect(h.now()).toBeNull()
    await h.unmount()
  })

  it('back inside those 200 ms it stays, and main hears its slot again', async () => {
    const b = bench()
    const h = await b.mount()
    await b.at(60)
    await b.leave()
    await b.wait(100)
    await b.at(60)
    await b.wait(1000)
    expect(h.now()?.slot).toBe(1)
    expect(b.tabHoverSlot).toHaveBeenCalledTimes(2)
    await h.unmount()
  })

  it('a drop ends it at once, without the slide', async () => {
    const b = bench()
    const h = await b.mount()
    await b.at(60)
    await b.drop()
    expect(h.now()).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
    await h.unmount()
  })

  it('with no strip on screen it draws nothing and tells main nothing', async () => {
    const b = bench()
    b.ref.current = null
    const h = await b.mount()
    await b.at(60)
    expect(h.now()).toBeNull()
    expect(b.tabHoverSlot).not.toHaveBeenCalled()
    await h.unmount()
  })

  it('stops listening once, when the strip goes, and leaves no timer', async () => {
    const b = bench()
    const h = await b.mount()
    await h.render(1)
    await b.at(60)
    await b.leave()
    expect(b.offHover).not.toHaveBeenCalled()
    const before = vi.getTimerCount()
    await h.unmount()
    expect(b.offHover).toHaveBeenCalledTimes(1)
    expect(b.offMerge).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBeLessThan(before)
  })
})
