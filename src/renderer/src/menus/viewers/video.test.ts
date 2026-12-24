import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AudioTrackOffer } from '@shared/types'
import type { MenuItem } from '../../components/ContextMenu'
import { videoMenu, type VideoMenuContext } from './video'
import { aliasWindow, capabilityHost, clearHost, fakeClipboard } from '../../testing/host'

const { frame, said } = vi.hoisted(() => ({ frame: vi.fn(), said: vi.fn() }))
vi.mock('../../lib/copyImage', () => ({ pngFromVideo: frame }))
vi.mock('../../lib/say', () => ({ say: said }))

aliasWindow()

/** The desktop (every capability) or the phone page (#106: none of them). */
const host = (desktop: boolean): void => void capabilityHost(desktop, { copyImageToClipboard: vi.fn() })
beforeEach(() => void fakeClipboard())
afterEach(clearHost)

const ctx = (over: Partial<VideoMenuContext> = {}): VideoMenuContext => ({
  path: 'C:\\films\\a.mkv',
  onStep: vi.fn(),
  canStep: () => true,
  fit: 'fit',
  pickFit: vi.fn(),
  rate: 1,
  setRate: vi.fn(),
  audioTracks: [],
  track: null,
  setTrack: vi.fn(),
  trackLabel: (_t, i) => `Track ${i + 1}`,
  subtitles: { tracks: [], active: null, pick: vi.fn(), add: vi.fn() },
  hasFrame: true,
  el: null,
  ...over
})
const labels = (items: MenuItem[]): string[] => items.map((i) => i.label)
const row = (items: MenuItem[], label: string): MenuItem => {
  const found = items.find((i) => i.label === label)
  if (!found) throw new Error(`no row "${label}"`)
  return found
}

describe('the film menu', () => {
  it('a film with one audio track, on the desktop', () => {
    host(true)
    const items = videoMenu(ctx())
    expect(labels(items)).toEqual([
      'Next video',
      'Previous video',
      'Picture',
      'Speed',
      'Subtitles',
      'Copy frame',
      'Copy path',
      'Show in File Explorer'
    ])
    expect(labels(row(items, 'Picture').children ?? [])).toEqual([
      'Fit to window',
      'Fill window',
      'Stretch',
      '16:9',
      '4:3'
    ])
    expect(labels(row(items, 'Speed').children ?? [])).toEqual([
      '0.5×',
      '0.75×',
      'Normal',
      '1.25×',
      '1.5×',
      '2×'
    ])
    expect(labels(row(items, 'Subtitles').children ?? [])).toEqual(['Off', 'Add subtitle file…'])
  })

  it('a film with a choice of audio tracks and found subtitles', () => {
    host(true)
    const items = videoMenu(
      ctx({
        audioTracks: [{ index: 1 } as AudioTrackOffer, { index: 2 } as AudioTrackOffer],
        subtitles: {
          tracks: [{ path: 'a.en.srt', label: 'English' }],
          active: 'a.en.srt',
          pick: vi.fn(),
          add: vi.fn()
        }
      })
    )
    expect(labels(items)).toEqual([
      'Next video',
      'Previous video',
      'Picture',
      'Speed',
      'Audio track',
      'Subtitles',
      'Copy frame',
      'Copy path',
      'Show in File Explorer'
    ])
    expect(labels(row(items, 'Audio track').children ?? [])).toEqual([
      'Default',
      'Track 1',
      'Track 2'
    ])
    expect(labels(row(items, 'Subtitles').children ?? [])).toEqual([
      'Off',
      'English',
      'Add subtitle file…'
    ])
  })

  it('greys Copy frame with no picture, and the step rows at the ends', () => {
    host(true)
    const items = videoMenu(ctx({ hasFrame: false, canStep: () => false }))
    expect(row(items, 'Copy frame').disabled).toBe(true)
    expect(row(items, 'Next video').disabled).toBe(true)
    expect(row(items, 'Previous video').disabled).toBe(true)
  })

  it('the phone page: no Copy frame, no Explorer, Copy path stays', () => {
    host(false)
    expect(labels(videoMenu(ctx()))).toEqual([
      'Next video',
      'Previous video',
      'Picture',
      'Speed',
      'Subtitles',
      'Copy path'
    ])
  })
})

describe('Copy frame', () => {
  const pick = async (png: () => Promise<ArrayBuffer | null>, put: () => Promise<boolean>): Promise<number> => {
    said.mockClear()
    frame.mockImplementation(png)
    capabilityHost(true, { copyImageToClipboard: vi.fn(put) })
    row(videoMenu(ctx()), 'Copy frame').onPick?.()
    await new Promise((done) => setTimeout(done, 0))
    return said.mock.calls.length
  }
  const png = async (): Promise<ArrayBuffer> => new ArrayBuffer(1)

  it('says nothing when the frame is on the clipboard', async () => {
    expect(await pick(png, async () => true)).toBe(0)
  })

  it('says so when it is not: no picture, a refusal, or an error', async () => {
    expect(await pick(async () => null, async () => true)).toBe(1)
    expect(await pick(png, async () => false)).toBe(1)
    expect(await pick(() => Promise.reject(new Error('no')), async () => true)).toBe(1)
    expect(said).toHaveBeenCalledWith('Could not copy that frame', { op: 'copy-frame', level: 'warn' })
  })
})
