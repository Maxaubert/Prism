import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fakeWindow, mountHook } from '../lib/testHook'

beforeEach(() => localStorage.clear())
afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

/** A box that remembers what was painted on it. */
class Box {
  props = new Map<string, string>()
  style = {
    getPropertyValue: (k: string): string => this.props.get(k) ?? '',
    setProperty: (k: string, v: string): void => void this.props.set(k, v),
    removeProperty: (k: string): void => void this.props.delete(k)
  }
  classList = { contains: (): boolean => false }
  getAttribute = (): null => null
  hasAttribute = (): boolean => true
}

/** The Explorer 1400 px wide with a 700 px preview, both edges to drag. */
async function widths(preview = 700) {
  vi.stubGlobal('HTMLElement', Box)
  vi.stubGlobal('window', fakeWindow({}))
  localStorage.setItem('prism.explorer.widths', JSON.stringify({ places: 200, preview }))
  const { useExplorerWidths } = await import('./useExplorerWidths')
  const h = await mountHook(() => useExplorerWidths(true, true), null)
  const browser = new Box()
  const root = { querySelector: (q: string) => (q === '.folder-browser' ? browser : null) }
  ;(h.now().workspace as { current: unknown }).current = root
  const columns = (): number[] =>
    /^(\d+)px minmax\(0, 1fr\) (\d+)px$/.exec(browser.props.get('grid-template-columns') ?? '')!.slice(1).map(Number)
  return { h, columns }
}

describe('dragging the places edge', () => {
  it('takes the room from the preview while it moves, and the release changes nothing', async () => {
    const { h, columns } = await widths()
    for (const to of [300, 800, 900, 500]) {
      h.now().live('places', to)
      const [places, preview] = columns()
      expect(places, `${to}`).toBe(to)
      // The list keeps its own least width.
      expect(1400 - places - preview, `${to}`).toBeGreaterThanOrEqual(240)
      await act(async () => h.now().resize('places', to))
      expect(h.now().bounds.places.value).toBe(places)
      expect(h.now().bounds.preview.value).toBe(preview)
    }
  })
  it('gives the preview its own width back when the edge goes back', async () => {
    const { h, columns } = await widths()
    h.now().live('places', 800)
    h.now().live('places', 200)
    expect(columns()).toEqual([200, 700])
  })
})
