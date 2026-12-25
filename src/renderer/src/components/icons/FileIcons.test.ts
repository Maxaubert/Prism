import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { fileKind } from '@shared/fileKind'
import { KindIcon } from './FileIcons'

// The theme store has no server snapshot, and its scheme is not what is asked.
vi.mock('../../lib/theme', () => ({ useIconScheme: () => 'mono' }))

// Every file in a folder gets an icon, whatever its name: an extension that is
// also a property of every object ('constructor') once took the window down.
describe('KindIcon draws any name', () => {
  const draw = (name: string): string => {
    const ext = /\.[^.]*$/.exec(name)?.[0] ?? ''
    return renderToStaticMarkup(createElement(KindIcon, { kind: fileKind(ext, name), ext, name, color: '#fff' }))
  }
  it.each(['a.constructor', 'a.__proto__', 'a.toString', 'a.valueOf', 'constructor', '__proto__', 'a.txt'])('%s', (name) => {
    expect(draw(name)).toContain('<svg')
  })
  it('a text file with such a name too', () => {
    for (const [ext, name] of [['.constructor', 'a.constructor'], ['', 'constructor'], ['', '__proto__']])
      expect(renderToStaticMarkup(createElement(KindIcon, { kind: 'text', ext, name, color: '#fff' }))).toContain('<svg')
  })
})
