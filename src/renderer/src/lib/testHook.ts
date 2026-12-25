import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'

/**
 * TESTS ONLY: run a hook WITH its effects, without a browser. The unit tests
 * have no DOM, and `renderToStaticMarkup` runs no effect. A component that
 * draws nothing needs only a container React can hold on to, so this is one.
 * `window` must exist (stub it with an EventTarget) before the first call.
 */
export async function mountHook<P, R>(
  hook: (props: P) => R,
  props: P
): Promise<{ now: () => R; render: (props: P) => Promise<void>; unmount: () => Promise<void> }> {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  const doc = { nodeType: 9, addEventListener: () => {}, removeEventListener: () => {}, activeElement: null }
  const container = {
    nodeType: 1,
    tagName: 'DIV',
    nodeName: 'DIV',
    namespaceURI: 'http://www.w3.org/1999/xhtml',
    ownerDocument: doc,
    textContent: '',
    addEventListener: () => {},
    removeEventListener: () => {}
  }
  const root = createRoot(container as unknown as Element)
  let result!: R
  function Probe(p: { value: P }): null {
    result = hook(p.value)
    return null
  }
  const render = (value: P): Promise<void> => act(async () => root.render(createElement(Probe, { value })))
  await render(props)
  return { now: () => result, render, unmount: () => act(async () => root.unmount()) }
}

/** A `window` that hears events and carries the bridge a hook asks. */
export function fakeWindow(prism: Record<string, unknown>): EventTarget & { prism: Record<string, unknown> } {
  return Object.assign(new EventTarget(), {
    prism,
    innerWidth: 1400,
    // React asks these of any window it commits in.
    HTMLIFrameElement: class {},
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval
  })
}

export { act }
