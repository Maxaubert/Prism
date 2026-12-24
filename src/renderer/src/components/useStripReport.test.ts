import { afterEach, describe, expect, it, vi } from 'vitest'
import type { StripReport } from '@shared/tabTear'
import { act, fakeWindow, mountHook } from '../lib/testHook'
import { useStripReport } from './useStripReport'

type Args = Parameters<typeof useStripReport>[0]
type Change = Partial<Pick<Args, 'stripRef' | 'stripBusy' | 'activeId' | 'count' | 'width'>>

/** A 200 px wide strip of 100 px tabs, then a 28 px +. Places follow the scroll, as on screen. */
function bench(first: { count: number; active: number }) {
  /** What happened, in order: a report's +, or the scroll it was brought to. */
  const log: string[] = []
  const sent: Array<StripReport | null> = []
  const win = fakeWindow({
    tabStrip: (r: StripReport | null) => {
      sent.push(r)
      log.push(r ? `report ${r.plusRight}` : 'report none')
    }
  })
  vi.stubGlobal('window', win)
  const watched = new Set<unknown>()
  let resized: () => void = () => {}
  let ended = 0
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: () => void) {
        resized = cb
      }
      observe = (e: unknown): void => void watched.add(e)
      unobserve = (e: unknown): void => void watched.delete(e)
      disconnect = (): void => {
        ended++
        watched.clear()
      }
    }
  )
  const strip = { count: first.count, active: first.active, view: 200, scroll: 0 }
  const rect = (left: number, width: number): Partial<DOMRect> => ({ left, top: 40, width, right: left + width, bottom: 72 })
  const plus = { getBoundingClientRect: () => rect(strip.count * 100 - strip.scroll, 28) }
  const makeStrip = (): HTMLDivElement =>
    ({
      getBoundingClientRect: () => rect(0, strip.view),
      get scrollWidth() {
        return strip.count * 100 + 28
      },
      get clientWidth() {
        return strip.view
      },
      get scrollLeft() {
        return strip.scroll
      },
      set scrollLeft(to: number) {
        strip.scroll = to
        log.push(`scroll ${to}`)
      },
      querySelector: () => ({
        getBoundingClientRect: () => rect(strip.active * 100 - strip.scroll, 100),
        nextElementSibling: strip.active === strip.count - 1 ? plus : {}
      })
    }) as unknown as HTMLDivElement
  const stripRef: { current: HTMLDivElement | null } = { current: makeStrip() }
  const plusRef = { current: plus as unknown as HTMLButtonElement }
  let args: Args = { stripRef, plusRef, stripBusy: false, activeId: `t${first.active}`, count: first.count, width: 'fixed' }
  let hook: Awaited<ReturnType<typeof mountHook<Args, ReturnType<typeof useStripReport>>>>
  return {
    log,
    sent,
    strip,
    stripRef,
    watched,
    makeStrip,
    ended: () => ended,
    now: () => hook.now(),
    mount: async () => void (hook = await mountHook(useStripReport, args)),
    render: (change: Change = {}) => hook.render((args = { ...args, ...change })),
    unmount: () => hook.unmount(),
    resize: () => act(async () => resized()),
    windowResize: () => act(async () => void win.dispatchEvent(new Event('resize')))
  }
}

afterEach(() => vi.unstubAllGlobals())

describe('telling main where the strip is', () => {
  it('sends the strip and the right edge of the +, and only when it changed', async () => {
    const b = bench({ count: 1, active: 0 })
    await b.mount()
    expect(b.sent).toEqual([{ strip: { left: 0, top: 40, right: 200, bottom: 72 }, plusRight: 128 }])
    await b.render()
    await b.resize()
    expect(b.sent).toHaveLength(1)
    b.strip.view = 180
    await b.resize()
    b.strip.view = 170
    await b.windowResize()
    expect(b.sent.map((r) => r?.strip.right)).toEqual([200, 180, 170])
    await b.unmount()
  })

  it('says nothing while a tab is carried or hovers here, and catches up after', async () => {
    const b = bench({ count: 1, active: 0 })
    await b.mount()
    await b.render({ stripBusy: true })
    expect(b.now().stripBusyRef.current).toBe(true)
    b.strip.view = 180
    await b.render()
    await b.resize()
    expect(b.sent).toHaveLength(1)
    await b.render({ stripBusy: false })
    expect(b.sent.map((r) => r?.strip.right)).toEqual([200, 180])
    await b.unmount()
  })

  it('says there is no strip once it goes, and stops listening', async () => {
    const b = bench({ count: 1, active: 0 })
    await b.mount()
    await b.unmount()
    expect(b.sent.at(-1)).toBeNull()
    expect(b.sent).toHaveLength(2)
    expect(b.ended()).toBe(1)
    b.strip.view = 180
    await b.windowResize()
    expect(b.sent).toHaveLength(2)
  })

  it('watches the strip on screen: gone with the last tab, and the new one after it', async () => {
    const b = bench({ count: 1, active: 0 })
    await b.mount()
    expect([...b.watched]).toEqual([b.stripRef.current])
    b.stripRef.current = null
    await b.render({ activeId: null, count: 0 })
    expect(b.watched.size).toBe(0)
    expect(b.sent.at(-1)).toBeNull()
    b.stripRef.current = b.makeStrip()
    await b.render({ activeId: 't0', count: 1 })
    expect([...b.watched]).toEqual([b.stripRef.current])
    expect(b.sent).toHaveLength(3)
    await b.unmount()
  })

  it('set up again on the same strip, it reports and watches from scratch', async () => {
    const b = bench({ count: 1, active: 0 })
    await b.mount()
    // Another ref to the same strip runs the listeners' cleanup and setup, as a dev reload does.
    await b.render({ stripRef: { current: b.stripRef.current } })
    expect(b.ended()).toBe(1)
    expect(b.sent.map((r) => r?.strip.right ?? null)).toEqual([200, null, 200])
    expect([...b.watched]).toEqual([b.stripRef.current])
    await b.unmount()
  })
})

describe('the active tab in view, and its order with the report', () => {
  it('a render reports first and scrolls after; the scroll event reports the new place', async () => {
    const b = bench({ count: 4, active: 3 })
    await b.mount()
    expect(b.log).toEqual(['report 428', 'scroll 228'])
    b.now().reportStrip()
    expect(b.log).toEqual(['report 428', 'scroll 228', 'report 200'])
    await b.unmount()
  })

  it('a resize scrolls first, so its report has the + where it ended up', async () => {
    const b = bench({ count: 4, active: 3 })
    await b.mount()
    b.log.length = 0
    b.strip.view = 150
    await b.resize()
    expect(b.log).toEqual(['scroll 278', 'report 150'])
    await b.unmount()
  })

  it('a tab that closed behind it moves nothing; another tab picked does', async () => {
    const b = bench({ count: 5, active: 0 })
    await b.mount()
    b.strip.scroll = 150
    b.log.length = 0
    b.strip.count = 4
    await b.render({ count: 4 })
    expect(b.log.filter((l) => l.startsWith('scroll'))).toEqual([])
    b.strip.active = 1
    await b.render({ activeId: 't1' })
    expect(b.strip.scroll).toBe(100)
    await b.unmount()
  })

  it('a tab picked during a carry is brought into view when the carry ends', async () => {
    const b = bench({ count: 4, active: 0 })
    await b.mount()
    await b.render({ stripBusy: true })
    b.log.length = 0
    b.strip.active = 3
    await b.render({ activeId: 't3' })
    await b.resize()
    expect(b.log).toEqual([])
    await b.render({ stripBusy: false })
    expect(b.log).toEqual(['scroll 228'])
    await b.unmount()
  })
})
