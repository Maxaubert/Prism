import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// A small hooks runtime: enough of React to type a query, change the text
// under the bar and look at what is counted and painted, with no DOM.
let cells: unknown[] = []
let at = 0
let effects: Array<{ deps: unknown[]; fn: () => void }> = []
vi.mock('react', async (orig) => {
  const same = (a: unknown[], b: unknown[]): boolean => a.length === b.length && a.every((d, i) => Object.is(d, b[i]))
  return {
    ...(await orig<typeof import('react')>()),
    useState: (init: unknown): [unknown, (v: unknown) => void] => {
      const i = at++
      if (!(i in cells)) cells[i] = typeof init === 'function' ? (init as () => unknown)() : init
      return [cells[i], (v) => void (cells[i] = typeof v === 'function' ? (v as (o: unknown) => unknown)(cells[i]) : v)]
    },
    useRef: (init: unknown) => (cells[at++] ??= { current: init }),
    useMemo: (fn: () => unknown): unknown => (cells[at++] ??= fn()),
    // The newest function, called through one that never changes.
    useEffectEvent: (fn: () => void): (() => void) => {
      const cell = (cells[at++] ??= {}) as { fn: () => void }
      cell.fn = fn
      return () => cell.fn()
    },
    useEffect: (fn: () => void, deps: unknown[]): void => {
      const i = at++
      const old = cells[i] as unknown[] | undefined
      if (!old || !same(old, deps)) effects.push({ deps, fn })
      cells[i] = deps
    }
  }
})
const painted = new Map<string, { ranges: FakeRange[] }>()
class Highlight {
  ranges: FakeRange[]
  constructor(...ranges: FakeRange[]) {
    this.ranges = ranges
  }
}
const noWindows: unknown[] = []
vi.mock('../lib/ownWindow', async (orig) => ({
  ...(await orig<typeof import('../lib/ownWindow')>()),
  useViewerWindows: () => noWindows,
  listenOn: () => {},
  ownWindow: () => ({ CSS: { highlights: painted }, Highlight })
}))

import { DocFind } from './DocFind'

interface FakeRange {
  startContainer: { data: string; ownerDocument: unknown; parentElement: unknown }
  setStart: (node: FakeRange['startContainer']) => void
  setEnd: () => void
}

const scrolled = vi.fn()
let nodes: FakeRange['startContainer'][] = []
const setText = (...lines: string[]): void => {
  nodes = lines.map((data) => ({
    data,
    ownerDocument: root.ownerDocument,
    parentElement: { closest: () => null, offsetParent: {}, scrollIntoView: scrolled }
  }))
}
const root = {
  ownerDocument: {
    createTreeWalker: () => {
      let i = 0
      return { nextNode: () => nodes[i++] ?? null }
    },
    createRange: () => {
      const r: Partial<FakeRange> = { setStart: (n) => void (r.startContainer = n), setEnd: () => {} }
      return r
    }
  }
}
let textChanged: () => void = () => {}

interface Bar {
  count: number
  at: number
  onQuery: (q: string) => void
  onStep: (d: number) => void
}
const props = { scroller: { current: root as unknown as HTMLElement }, onClose: () => {} }
/** Render until nothing changes, running the effects that are due. */
function render(): Bar {
  for (let round = 0; round < 20; round++) {
    at = 0
    effects = []
    const el = DocFind(props) as unknown as { props: Bar }
    if (!effects.length) return el.props
    for (const e of effects) e.fn()
  }
  throw new Error('the bar never settled')
}

describe('the find bar while its document is re-read', () => {
  beforeEach(() => {
    cells = []
    painted.clear()
    scrolled.mockClear()
    vi.stubGlobal('NodeFilter', { SHOW_TEXT: 4 })
    vi.stubGlobal(
      'MutationObserver',
      class {
        constructor(fn: () => void) {
          textChanged = fn
        }
        observe(): void {}
        disconnect(): void {}
      }
    )
  })
  afterEach(() => vi.unstubAllGlobals())

  it('counts and paints the new text, and stays on its match without scrolling', () => {
    setText('a cat', 'a cat', 'a dog')
    render().onQuery('cat')
    expect(render()).toMatchObject({ count: 2, at: 0 })
    render().onStep(1)
    expect(render()).toMatchObject({ count: 2, at: 1 })
    expect(scrolled).toHaveBeenCalledTimes(2)

    setText('a cat', 'a cat', 'a cat')
    textChanged()
    expect(render()).toMatchObject({ count: 3, at: 1 })
    expect([...painted.values()].flatMap((h) => h.ranges.map((r) => r.startContainer))).toEqual(
      expect.arrayContaining(nodes)
    )
    expect(scrolled).toHaveBeenCalledTimes(2)

    // Stepping still brings its match into view.
    render().onStep(1)
    expect(render()).toMatchObject({ count: 3, at: 2 })
    expect(scrolled).toHaveBeenCalledTimes(3)

    setText('nothing here')
    textChanged()
    expect(render()).toMatchObject({ count: 0, at: -1 })
    expect(painted.size).toBe(0)
  })
})
