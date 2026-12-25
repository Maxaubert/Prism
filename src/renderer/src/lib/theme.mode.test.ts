import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { contrast } from './colour'
import type { Style } from './theme'

// A THEME IS DARK OR LIGHT BY ITS GROUND. The Primary row can turn a dark theme
// white: the inks laid over the ground (hover, edges, the lifted accent) then
// have to be a light theme's.
beforeEach(() => {
  vi.resetModules()
  localStorage.clear()
})
afterEach(() => localStorage.clear())

describe('a ground edited across to the other side', () => {
  it('Aurora on white wears a light theme\'s inks, and keeps them as a saved copy', async () => {
    const theme = await import('./theme')
    theme.setStyle('aurora')
    theme.setPrimary('#ffffff')
    theme.setOverride('text', '#111111')
    const s = theme.currentStyle()
    expect(s.mode).toBe('light')
    expect(contrast(theme.derive(s)['--p-accent-hi'], '#ffffff')).toBeGreaterThanOrEqual(3)
    expect(theme.variablesFor(s)['--p-hover']).toMatch(/^rgba\(0, ?0, ?0/)
    theme.savePreset()
    expect(theme.currentStyle().mode).toBe('light')
  })
  it('a light theme on black wears a dark theme\'s', async () => {
    const theme = await import('./theme')
    const light = theme.allStyles().find((s) => s.mode === 'light')!
    theme.setStyle(light.id)
    theme.setPrimary('#000000')
    expect(theme.currentStyle().mode).toBe('dark')
  })
  it('a ground both inks read on keeps the theme\'s own side', async () => {
    const theme = await import('./theme')
    theme.setStyle('aurora')
    theme.setPrimary('#808080')
    expect(theme.currentStyle().mode).toBe('dark')
  })
  it('a hue edit across never writes a glass level of its own', async () => {
    const theme = await import('./theme')
    const base = theme.allStyles().find((s) => s.mode === 'dark' && s.material === 'acrylic')!
    theme.setStyle(base.id)
    const alpha = theme.primaryValue(theme.currentStyle()).slice(7)
    theme.setPrimary('#ffffff' + alpha)
    expect(theme.currentStyle().mode).toBe('light')
    expect(theme.primaryValue(theme.currentStyle()).slice(7)).toBe(alpha)
    theme.setPrimary('#fffff0' + alpha)
    expect(theme.overridesNow().acrylic).toBeUndefined()
  })
  it('no shipped theme changes side, and a copy saved on the wrong one is read right', async () => {
    const theme = await import('./theme')
    expect(theme.cleanPresets(theme.allStyles()).map((s) => [s.id, s.mode])).toEqual(
      theme.allStyles().map((s) => [s.id, s.mode])
    )
    const aurora = theme.allStyles().find((s) => s.id === 'aurora')!
    const saved: Style = { ...aurora, id: 'custom-1', custom: true, bg: '#ffffff', text: '#111111' }
    expect(theme.cleanPresets([saved])[0].mode).toBe('light')
  })
})
