import { describe, expect, it } from 'vitest'
import { revealTab, tabNeedsReveal, wheelStep } from './tabScroll'

const view = { left: 0, right: 500 }
describe('the tab you are on is on screen', () => {
  it('stays put when it is already in view', () => {
    expect(revealTab({ tab: { left: 64, right: 128 }, view, scrollLeft: 40, max: 900, last: false })).toBe(40)
  })
  it('scrolls just enough, either way', () => {
    expect(revealTab({ tab: { left: 480, right: 544 }, view, scrollLeft: 40, max: 900, last: false })).toBe(84)
    expect(revealTab({ tab: { left: -30, right: 34 }, view, scrollLeft: 40, max: 900, last: false })).toBe(10)
  })
  it('the last tab brings the + after it into view', () => {
    expect(revealTab({ tab: { left: 480, right: 544 }, view, scrollLeft: 40, max: 120, last: true })).toBe(120)
  })
  it('a tab wider than the strip shows its start', () => {
    expect(revealTab({ tab: { left: 100, right: 700 }, view, scrollLeft: 0, max: 900, last: false })).toBe(100)
  })
})
describe('a plain wheel turns the strip sideways', () => {
  it('down is right, up is left, lines are 16px', () => {
    expect(wheelStep({ deltaX: 0, deltaY: 100, deltaMode: 0, ctrlKey: false })).toBe(100)
    expect(wheelStep({ deltaX: 0, deltaY: -3, deltaMode: 1, ctrlKey: false })).toBe(-48)
  })
  it('leaves a sideways wheel to the browser and Ctrl to the app', () => {
    expect(wheelStep({ deltaX: 80, deltaY: 3, deltaMode: 0, ctrlKey: false })).toBe(0)
    expect(wheelStep({ deltaX: 0, deltaY: 100, deltaMode: 0, ctrlKey: true })).toBe(0)
  })
})
it('the strip moves for a tab picked, added or resized, and stays put when another one closes', () => {
  const was = { activeId: 'a', count: 20, width: 'normal' }
  expect(tabNeedsReveal(was, { ...was, activeId: 'b' })).toBe(true)
  expect(tabNeedsReveal(was, { ...was, count: 21 })).toBe(true)
  expect(tabNeedsReveal(was, { ...was, width: 'wide' })).toBe(true)
  expect(tabNeedsReveal(was, { ...was, count: 19 })).toBe(false)
  expect(tabNeedsReveal(was, was)).toBe(false)
})
