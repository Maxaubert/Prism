import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it } from 'vitest'
import { TRANSPORT_STYLES } from '../lib/transport'
import type { MediaControls } from '../hooks/useMediaControls'
import { Transport } from './Transport'

// The seek maps the pointer over the scrubber's whole box (audit #70), so the scrubber has no padding of its own.
describe('the scrubber has no padding of its own', () => {
  it('no Scrubber is given a px- class', () => {
    const src = readFileSync(join(__dirname, 'Transport.tsx'), 'utf8')
    const uses = src.match(/<Scrubber [^>]*>/g) ?? []
    expect(uses.length).toBeGreaterThan(5)
    for (const u of uses) expect(u).not.toMatch(/className="[^"]*\bp[xlr]-/)
  })
})

// The controls read on what is under them (audit 2026-12-24): a light theme's ink is near black, and three
// shapes, and a film with no band, are dark whatever the theme.
describe('the ink of the transport', () => {
  beforeAll(() => {
    Object.defineProperty(globalThis, 'window', { value: globalThis, configurable: true })
  })
  const c = { cur: 5, dur: 60, buffered: 0, vol: 1, muted: false, playing: false } as unknown as MediaControls
  const bar = { palette: ['#2f6fed'], glow: false, cycle: false, move: false }
  const draw = (style: (typeof TRANSPORT_STYLES)[number]['id'], onFilm = false): string =>
    renderToStaticMarkup(createElement(Transport, { c, style, peaks: [], bar, onFilm }))

  for (const { id } of TRANSPORT_STYLES)
    it(`${id} is the theme's on its band and the light one on a dark ground`, () => {
      const dark = ['edge', 'outline', 'island'].includes(id)
      expect(draw(id)).toContain(`--bar-ink:var(${dark ? '--p-on-dark' : '--p-text'})`)
      expect(draw(id, true)).toContain('--bar-ink:var(--p-on-dark)')
      // Nothing keeps an ink of its own: no fixed colour, and not the theme's by name.
      expect(draw(id)).not.toMatch(/text-\[#|text-\[var\(--p-text\)\]|rgba\(255/)
    })

  it('the light ink is only for a light theme; a dark one keeps its own', () => {
    const css = readFileSync(join(__dirname, '..', 'index.css'), 'utf8')
    expect(css).toMatch(/:root \{\s*--p-on-dark: var\(--p-text\)/)
    expect(css).toMatch(/:root\[data-mode='light'\] \{\s*--p-on-dark: #f4f5f8/)
  })
})

describe('the scrubber under a finger', () => {
  it('is not panned by the browser', () => {
    const src = readFileSync(join(__dirname, 'Transport.tsx'), 'utf8')
    expect(src).toMatch(/group\/bar relative cursor-pointer touch-none/)
  })
})
