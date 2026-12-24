import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BrowseShortcut } from '@shared/browse'
import { act, fakeWindow, mountHook } from '../lib/testHook'
import { DRIVE_RECHECK_MS, mergePlaces, PLACES_GAP_MS, usePlaceLocations } from './usePlaceLocations'

const home: BrowseShortcut = { name: 'Home', path: 'C:\\me', group: 'quick', known: 'home' }
const docs: BrowseShortcut = { name: 'Documents', path: 'D:\\docs', group: 'quick', known: 'documents' }
const drive = (l: string): BrowseShortcut => ({ name: `${l}:`, path: `${l}:\\`, group: 'drive' })

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('mergePlaces', () => {
  it('keeps the same list while nothing changed', () => {
    const now = [home, drive('C')]
    expect(mergePlaces(now, [{ ...home }, drive('C')], new Set())).toEqual({ places: now, missed: new Set() })
    expect(mergePlaces(now, [{ ...home }, drive('C')], new Set()).places).toBe(now)
  })
  it('adds a new drive in its place, and keeps a folder that was slow to answer', () => {
    const { places } = mergePlaces([home, docs, drive('C'), drive('X')], [home, drive('C'), drive('E'), drive('X')], new Set())
    expect(places).toEqual([home, docs, drive('C'), drive('E'), drive('X')])
  })
  it('drops a drive only when a second look misses it too', () => {
    const now = [home, drive('C'), drive('E')]
    const first = mergePlaces(now, [home, drive('C')], new Set())
    expect(first.places).toBe(now)
    expect([...first.missed]).toEqual(['E:\\'])
    expect(mergePlaces(now, [home, drive('C')], first.missed).places).toEqual([home, drive('C')])
  })
})

describe('the drives in Places follow what is plugged in', () => {
  it('looks again when the window comes back and on a refresh, never twice at once', async () => {
    vi.useFakeTimers()
    let there = [home, drive('C')]
    const browseLocations = vi.fn(async () => there)
    const win = fakeWindow({ browseLocations })
    vi.stubGlobal('window', win)
    const focus = (): Promise<void> => act(async () => void win.dispatchEvent(new Event('focus')))
    const h = await mountHook<number, BrowseShortcut[]>((key) => usePlaceLocations(key), 0)
    expect(h.now()).toEqual(there)
    const first = h.now()
    there = [home, drive('C'), drive('E')]
    await focus()
    expect(browseLocations).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(PLACES_GAP_MS)
    await focus()
    expect(h.now()).toEqual(there)
    expect(h.now()).not.toBe(first)

    there = [home, drive('C')]
    await h.render(1)
    expect(h.now()).toHaveLength(3)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DRIVE_RECHECK_MS)
    })
    expect(h.now()).toEqual(there)
    await h.unmount()
    const calls = browseLocations.mock.calls.length
    vi.advanceTimersByTime(PLACES_GAP_MS)
    win.dispatchEvent(new Event('focus'))
    expect(browseLocations).toHaveBeenCalledTimes(calls)
  })
})
