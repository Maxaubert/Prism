import { describe, expect, it } from 'vitest'
import { playerLeavesKey, tabMovesFocus } from './mediaKeys'

// The player listens on the whole window (audit 2026-12-24): what is somebody else's stays theirs.

const press = (
  key: string,
  over: Partial<KeyboardEvent> = {},
  at: { tag?: string; button?: boolean; open?: string } = {}
): KeyboardEvent =>
  ({
    key, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, defaultPrevented: false,
    target: {
      tagName: at.tag ?? 'DIV',
      closest: (s: string) => (at.button && s.split(',').includes('button') ? {} : null),
      ownerDocument: { querySelector: (s: string) => (at.open && s.split(',').includes(at.open) ? {} : null) }
    },
    ...over
  }) as unknown as KeyboardEvent

describe('the keys the player leaves alone', () => {
  it('takes its own keys, Shift included', () => {
    for (const key of [' ', 'k', 'm', '0', 'ArrowLeft', '.']) expect(playerLeavesKey(press(key), false), key).toBe(false)
    expect(playerLeavesKey(press('>', { shiftKey: true }), false)).toBe(false)
  })

  it('leaves a chord: Ctrl+0 is not the start of the film', () => {
    for (const mod of ['ctrlKey', 'altKey', 'metaKey'])
      for (const key of ['0', 'k', 'j', 'm', 'ArrowLeft']) expect(playerLeavesKey(press(key, { [mod]: true }), false)).toBe(true)
  })

  it('leaves everything while a dialog or a menu is up, focused or not', () => {
    for (const open of ['[aria-modal="true"]', '[role="menu"]'])
      for (const key of [' ', 'k', '5']) expect(playerLeavesKey(press(key, {}, { open }), false)).toBe(true)
  })

  it('leaves Space to a button the keyboard reached, not to one that was clicked', () => {
    expect(playerLeavesKey(press(' ', {}, { button: true }), true)).toBe(true)
    expect(playerLeavesKey(press(' ', {}, { button: true }), false)).toBe(false)
    expect(playerLeavesKey(press('k', {}, { button: true }), true)).toBe(false)
    expect(playerLeavesKey(press(' '), true)).toBe(false)
  })

  it('counts Tab and Shift+Tab as reaching a button, not Ctrl+Tab, which steps the tabs', () => {
    expect(tabMovesFocus(press('Tab'))).toBe(true)
    expect(tabMovesFocus(press('Tab', { shiftKey: true }))).toBe(true)
    expect(tabMovesFocus(press('Tab', { ctrlKey: true }))).toBe(false)
    expect(tabMovesFocus(press('k'))).toBe(false)
  })

  it('leaves a text field and a key the app claimed', () => {
    expect(playerLeavesKey(press('k', {}, { tag: 'INPUT' }), false)).toBe(true)
    expect(playerLeavesKey(press('k', { defaultPrevented: true }), false)).toBe(true)
  })
})
