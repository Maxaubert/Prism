import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let events: EventTarget
beforeEach(() => {
  vi.resetModules()
  localStorage.clear()
  events = new EventTarget()
  vi.stubGlobal('window', events)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.resetModules()
})

function changed(key: string | null): void {
  events.dispatchEvent(Object.assign(new Event('storage'), { key, storageArea: localStorage }))
}

describe('visualizer settings changed in another Prism window', () => {
  it('every setting is taken over, and none is written back', async () => {
    const viz = await import('./vizStore')
    const remote = { ...viz.vizState().presets[0], id: 'remote', name: 'Remote' }
    const want = {
      style: 'needles', theme: 'neon', height: 44, pos: 61, width: 'wide', logo: true, drop: 3,
      glow: true, cycle: true, move: true,
      barTheme: 'gold', barGlow: true, barCycle: true, barMove: true,
      presets: [remote]
    }
    // Every field there is, so a new one cannot be left out here.
    expect(Object.keys(want).sort()).toEqual(Object.keys(viz.vizState()).sort())
    for (const [name, value] of Object.entries(want)) {
      const key = `prism.viz.${name}`
      const stored = typeof value === 'boolean' ? '1' : typeof value === 'object' ? JSON.stringify(value) : String(value)
      localStorage.setItem(key, stored)
      const writes = vi.spyOn(localStorage, 'setItem')
      changed(key)
      expect(writes).not.toHaveBeenCalled()
      writes.mockRestore()
      expect(viz.vizState()[name as keyof typeof want], name).toEqual(value)
    }
  })

  it('a cleared store is the defaults again', async () => {
    const viz = await import('./vizStore')
    viz.setGlow(true)
    localStorage.clear()
    changed(null)
    expect(viz.vizState().glow).toBe(false)
  })

  it('a key of somebody else is not listened to', async () => {
    const viz = await import('./vizStore')
    const before = viz.vizState()
    changed('prism.style')
    expect(viz.vizState()).toBe(before)
  })
})
