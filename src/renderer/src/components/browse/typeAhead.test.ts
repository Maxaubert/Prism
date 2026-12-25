import type { KeyboardEvent } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { BrowseEntry } from './types'
import { useBrowseKeys, type KeysIn } from './useBrowseKeys'

// TYPE TO JUMP: typing a name moves the pick to it, whatever keys that takes.
// The key table calls no React hook, so it runs here over a plain list.
function list(names: string[]): { type: (keys: Array<string | [string, { shiftKey: boolean }]>) => void; picked: () => string | undefined } {
  vi.stubGlobal('requestAnimationFrame', () => 0)
  const entries = names.map((name) => ({ name, path: `C:\\x\\${name}` })) as unknown as BrowseEntry[]
  const onSelect = vi.fn()
  const node = { querySelector: () => null, focus: () => {}, scrollTop: 0 }
  // eslint-disable-next-line react-hooks/rules-of-hooks -- no hook inside: a table of handlers
  const { onKeyDown } = useBrowseKeys({
    props: { entries, onSelect, selectedPath: null },
    scrollerRef: { current: node },
    count: entries.length,
    layout: null,
    cols: 1,
    rowHeight: 26,
    height: 500,
    scale: 1,
    lead: 0,
    logicalTop: 0,
    rowAt: (i: number) => entries[i],
    divided: null,
    selectedIndex: -1,
    cursor: null,
    setCursor: () => {},
    cursorIndex: -1,
    cursorDropped: { current: false },
    indexOfPath: () => -1,
    scrollToRow: () => {},
    pendingFocus: { current: null },
    selectionPosition: { current: { path: '', index: -1 } },
    typed: { current: { text: '', at: -10_000 } },
    zoomTo: { current: () => {} }
  } as unknown as KeysIn)
  return {
    type: (keys) => {
      for (const k of keys) {
        const [key, mods] = typeof k === 'string' ? [k, {}] : k
        onKeyDown({
          key,
          code: '',
          target: node,
          currentTarget: node,
          preventDefault: () => {},
          stopPropagation: () => {},
          shiftKey: false,
          ctrlKey: false,
          altKey: false,
          metaKey: false,
          ...mods
        } as unknown as KeyboardEvent<HTMLDivElement>)
      }
    },
    picked: () => (onSelect.mock.lastCall?.[0] as string | undefined)?.replace('C:\\x\\', '')
  }
}
const shift = (key: string): [string, { shiftKey: boolean }] => [key, { shiftKey: true }]

describe('type to jump', () => {
  it('takes the characters typed with Shift: my_file, not my1', () => {
    const l = list(['my1.txt', 'my_file.txt'])
    l.type(['m', 'y'])
    expect(l.picked()).toBe('my1.txt')
    l.type([shift('_'), 'f'])
    expect(l.picked()).toBe('my_file.txt')
  })
  it('a capital and a bracket', () => {
    const l = list(['alpha', 'Beta', 'Beta (2)'])
    l.type([shift('B'), 'e', 't', 'a'])
    expect(l.picked()).toBe('Beta')
    const c = list(['a', '(old) a'])
    c.type([shift('(')])
    expect(c.picked()).toBe('(old) a')
  })
  it('the Shift key itself and Shift+Space type nothing', () => {
    const l = list([' x', 'shift'])
    l.type([shift('Shift'), shift(' ')])
    expect(l.picked()).toBeUndefined()
  })
})
