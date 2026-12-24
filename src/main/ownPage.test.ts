import { readFileSync } from 'fs'
import { resolve } from 'path'
import { pathToFileURL } from 'url'
import { describe, expect, it } from 'vitest'
import { isOwnPage, ownPageUrl } from './ownPage'

const PAGE = 'C:\\Users\\Åse Ny\\App #1 100%\\resources\\app.asar\\out\\renderer\\index.html'
const url = ownPageUrl(PAGE)

describe('the page a window may go to', () => {
  it('is its own, whatever the hash or the query', () => {
    expect(isOwnPage(url, PAGE)).toBe(true)
    expect(isOwnPage(`${url}#part`, PAGE)).toBe(true)
    expect(isOwnPage(`${url}?a=1#part`, PAGE)).toBe(true)
    expect(isOwnPage(url.replace('file:///C:', 'file:///c:'), PAGE)).toBe(true)
  })

  it('is loaded at the address it is known by, whatever its folder is called', () => {
    const src = readFileSync(resolve(__dirname, 'windowFactory.ts'), 'utf8')
    expect(src).toContain('win.loadURL(devUrl || ownPageUrl(indexPage))')
    expect(src).not.toContain('.loadFile(')
  })

  it('is no other file', () => {
    for (const other of [
      'C:\\Users\\Åse Ny\\App #1 100%\\resources\\app.asar\\out\\renderer\\phone.html',
      'C:\\Users\\Åse Ny\\Downloads\\index.html',
      `${PAGE}\\index.html`
    ])
      expect(isOwnPage(pathToFileURL(other).href, PAGE), other).toBe(false)
    expect(isOwnPage(`${url}/../phone.html`, PAGE)).toBe(false)
    expect(isOwnPage('file://server/share/index.html', PAGE)).toBe(false)
    // The same path on another machine.
    expect(isOwnPage(url.replace('file:///', 'file://server/'), PAGE)).toBe(false)
  })

  it('is nothing that is not a readable file address', () => {
    for (const bad of ['', 'nonsense', 'file:///C:/%zz', 'file:///C:/a%2Fb', 'https://example.com/index.html', 'about:blank'])
      expect(isOwnPage(bad, PAGE), bad).toBe(false)
  })

  it('is the dev server, and only that origin, while developing', () => {
    const dev = 'http://localhost:5173'
    expect(isOwnPage('http://localhost:5173/?t=1', PAGE, dev)).toBe(true)
    expect(isOwnPage('http://localhost:51730/', PAGE, dev)).toBe(false)
    expect(isOwnPage('http://localhost:5173/', PAGE)).toBe(false)
  })
})
