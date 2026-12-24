import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { DriveBody } from './DriveRow'
import { GridTile } from './GridTile'

// What stays readable and reachable in a narrow Explorer. Layout no unit test
// can see (measured in a browser when it was made), so these hold the rules.
const css = (f: string): string => readFileSync(join(__dirname, f), 'utf8').replace(/\r\n/g, '\n')
const rule = (sheet: string, selector: string): string => {
  const at = sheet.indexOf(`\n${selector} {`)
  return at < 0 ? '' : sheet.slice(at, sheet.indexOf('}', at))
}

describe('a drive keeps its letter', () => {
  it.each(['tiles', 'ring', 'gauge'] as const)('%s: the letter is a part of its own, after the label', (look) => {
    const html = renderToStaticMarkup(createElement(DriveBody, { path: 'C:\\', info: undefined, look }))
    expect(html).toContain('<span class="browse-drive-label">Local Disk</span><span class="browse-drive-letter"> (C:)</span>')
  })
  it('which never shrinks', () => {
    expect(rule(css('drive-rows.css'), '.browse-place.browse-drive .browse-drive-letter')).toContain('flex: none')
  })
})

describe('the strip of a zip and of the bin', () => {
  const sheet = css('place-strip.css')
  it('grows a line rather than push its buttons past the edge', () => {
    const strip = rule(sheet, '.browse-place-strip')
    expect(strip).toContain('flex-wrap: wrap')
    expect(strip).toContain('min-height: 40px')
    expect(strip).not.toMatch(/\n {2}height:/)
    const verbs = rule(sheet, '.browse-place-strip-verbs')
    expect(verbs).toContain('flex-wrap: wrap')
    expect(verbs).not.toContain('flex-shrink: 0')
  })
})

describe('the slow-folder bar', () => {
  it('stands after the header, at no height worked out from the rows', () => {
    const bar = rule(css('browse.css'), '.browse-progress')
    expect(bar).toContain('position: relative')
    expect(bar).toContain('margin: -1px 0')
    expect(bar).not.toContain('--browse-row-h')
  })
})

describe('a grid tile', () => {
  it('asks its clamped box, not the words in it, whether the name is cut', () => {
    const el = GridTile({
      name: 'x.txt', path: 'x', index: 0, rect: { x: 0, y: 0, w: 90, h: 120 }, media: null, selected: false,
      primary: false, cursor: false, cut: false, landing: undefined, posInSet: 1, setSize: 1, handlers: {}
    })
    const kids = (el.props as { children: Array<{ props?: { className?: string; onMouseEnter?: unknown } } | null> }).children
    const box = kids.find((k) => k?.props?.className === 'browse-tile-name')
    expect(box?.props?.onMouseEnter).toBeTypeOf('function')
  })
})
