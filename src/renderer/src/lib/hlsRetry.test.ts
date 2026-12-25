import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { aliasWindow } from '../testing/host'
import { attachLive } from './liveHls'
import { attachHlsJs } from '../phone/attachHls'

aliasWindow()

type Handler = (e: string, data: Record<string, unknown>) => void
/** hls.js as the two players use it: what it was asked for, and its events. */
const fake = vi.hoisted(() => {
  const made: FakeHls[] = []
  class FakeHls {
    static isSupported = (): boolean => true
    static version = 'fake'
    static Events = { FRAG_BUFFERED: 'frag', ERROR: 'error' }
    static ErrorTypes = { NETWORK_ERROR: 'networkError', MEDIA_ERROR: 'mediaError' }
    levels: unknown[] = []
    on = vi.fn((e: string, fn: Handler) => void this.handlers.set(e, fn))
    handlers = new Map<string, Handler>()
    loadSource = vi.fn()
    startLoad = vi.fn()
    attachMedia = vi.fn()
    recoverMediaError = vi.fn()
    destroy = vi.fn()
    constructor() {
      made.push(this)
    }
    fail(details: string): void {
      this.handlers.get('error')?.('error', { fatal: true, type: 'networkError', details })
    }
  }
  return { made, FakeHls }
})
vi.mock('hls.js/light', () => ({ default: fake.FakeHls }))
vi.mock('./filmDiag', () => ({ filmLine: vi.fn() }))
vi.mock('../phone/diag', () => ({ diag: vi.fn() }))
vi.mock('../phone/returning', () => ({ watchReturn: () => () => undefined }))

const LIST = '/hls/0123456789abcdef/index.m3u8'

describe.each([
  ['the phone', attachHlsJs],
  ['the live route', attachLive]
])('a stream that lost the network on %s', (_name, attach) => {
  beforeEach(() => {
    vi.useFakeTimers()
    fake.made.length = 0
  })
  afterEach(() => vi.useRealTimers())

  async function mount(): Promise<{ h: InstanceType<typeof fake.FakeHls>; el: { dispatchEvent: ReturnType<typeof vi.fn> } }> {
    const el = { dispatchEvent: vi.fn(), readyState: 0 }
    attach(LIST)(el as unknown as HTMLMediaElement)
    await vi.waitFor(() => expect(fake.made[0]?.attachMedia).toHaveBeenCalled())
    return { h: fake.made[0], el }
  }

  it('asks for the playlist again when it never arrived, then gives up with an error', async () => {
    const { h, el } = await mount()
    expect(h.loadSource).toHaveBeenCalledTimes(1)
    for (let i = 1; i <= 4; i++) {
      h.fail('manifestLoadError')
      vi.advanceTimersByTime(2000)
      expect(h.loadSource).toHaveBeenCalledTimes(1 + i)
      expect(h.loadSource).toHaveBeenLastCalledWith(LIST)
    }
    expect(h.startLoad).not.toHaveBeenCalled()
    h.fail('manifestLoadTimeOut')
    expect(h.destroy).toHaveBeenCalled()
    expect(el.dispatchEvent).toHaveBeenCalledTimes(1)
  })

  it('carries on with the playlist it has when a piece failed', async () => {
    const { h } = await mount()
    h.levels = [{}]
    h.fail('fragLoadError')
    vi.advanceTimersByTime(2000)
    expect(h.startLoad).toHaveBeenCalledTimes(1)
    expect(h.loadSource).toHaveBeenCalledTimes(1)
  })
})
