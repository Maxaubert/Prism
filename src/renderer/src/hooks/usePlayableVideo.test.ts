import { describe, expect, it, vi, type Mock } from 'vitest'
import { conversionAsk } from './usePlayableVideo'

const bridge = (answer: Promise<string>): { convertVideo: () => Promise<string>; cancelConvert: Mock<(path: string) => void> } => ({
  convertVideo: () => answer,
  cancelConvert: vi.fn<(path: string) => void>()
})

describe('conversionAsk: only a viewer that is waiting cancels', () => {
  it('leaving before the probe answered cancels nothing', () => {
    const b = bridge(Promise.resolve('x'))
    conversionAsk(b, 'a.wmv').leave()
    expect(b.cancelConvert).not.toHaveBeenCalled()
  })
  it('leaving while the conversion runs cancels it, once', () => {
    const b = bridge(new Promise(() => {}))
    const c = conversionAsk(b, 'a.wmv')
    void c.ask()
    c.leave()
    c.leave()
    expect(b.cancelConvert).toHaveBeenCalledExactlyOnceWith('a.wmv')
  })
  it('leaving after the answer cancels nothing', async () => {
    const b = bridge(Promise.resolve('x'))
    const c = conversionAsk(b, 'a.wmv')
    await c.ask()
    c.leave()
    expect(b.cancelConvert).not.toHaveBeenCalled()
  })
})
