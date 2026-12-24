import { describe, expect, it } from 'vitest'
import { bandRanges, frameStep, type AudioFrame, type VizOpts } from './core'
import { VIZ_STYLES } from './styles'

// The visualizer looks the same on any screen and any output device (audit 2026-12-24).

interface Call {
  op: string
  args: number[]
}

/** A 2D context that keeps the numbers it was asked to draw. */
function recorder(): { ctx: CanvasRenderingContext2D; calls: Call[] } {
  const calls: Call[] = []
  const gradient = { addColorStop: () => {} }
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (own, op: string) =>
      op in own
        ? own[op]
        : (...args: unknown[]) => {
            calls.push({ op, args: args.filter((a): a is number => typeof a === 'number') })
            return op.startsWith('create') ? gradient : undefined
          },
    set: (own, op: string, value) => {
      own[op] = value
      return true
    }
  })
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls }
}

const opts: VizOpts = { accent: '#4d9dff', palette: ['#2f6fed', '#4d9dff'], sensitivity: 1, dpr: 1 }

const frame = (over: Partial<AudioFrame>): AudioFrame => ({
  freq: new Uint8Array(1024),
  time: new Uint8Array(2048).fill(128),
  bass: 0, mid: 0, treble: 0, level: 0.3, beat: 0, drop: 0,
  t: 0, step: 1, playing: true, sampleRate: 44100,
  ...over
})

/** A sound around `hz` as the analyser reports it at a given output rate. */
function tone(hz: number, sampleRate: number): Uint8Array {
  const freq = new Uint8Array(1024)
  const bin = (f: number): number => Math.round((f / (sampleRate / 2)) * 1024)
  freq.fill(250, bin(hz * 0.9), bin(hz * 1.1))
  return freq
}

/** 0.4 s of loud sound, then 0.2 s of silence, drawn at `hz`. The last frame's numbers. */
function lastFrame(style: (typeof VIZ_STYLES)[number], hz: number): number[] {
  const { ctx, calls } = recorder()
  const draw = style.create(600, 400)
  const loud = new Uint8Array(1024).map((_, i) => 220 - Math.floor(i / 8))
  const frames = Math.round(0.6 * hz)
  for (let i = 1; i <= frames; i++) {
    calls.length = 0
    const on = i <= Math.round(0.4 * hz)
    draw(ctx, 600, 400, frame({ freq: on ? loud : new Uint8Array(1024), level: on ? 0.3 : 0, t: (i * 1000) / hz, step: frameStep(1000 / hz) }), opts)
  }
  return calls.flatMap((c) => c.args)
}

describe('the refresh rate', () => {
  for (const style of VIZ_STYLES)
    it(`${style.id} moves as far in the same time at 60 and 240 Hz`, () => {
      const slow = lastFrame(style, 60)
      const fast = lastFrame(style, 240)
      expect(fast.length).toBe(slow.length)
      const off = Math.max(...slow.map((n, i) => Math.abs(n - fast[i])))
      expect(off).toBeLessThan(8) // px, of a 600 by 400 canvas: under two frames of the fastest fall
    })

  it('the ring of a drop lasts as long at 60, 144 and 240 Hz', () => {
    const halo = VIZ_STYLES.find((s) => s.id === 'ripples')!
    const life = (hz: number): number => {
      const { ctx, calls } = recorder()
      const draw = halo.create(600, 400)
      let last = 0
      for (let i = 0; i < 2 * hz; i++) {
        calls.length = 0
        draw(ctx, 600, 400, frame({ drop: i === 0 ? 1 : 0, t: (i * 1000) / hz, step: frameStep(1000 / hz) }), opts)
        // The halo's own radius is 100: only the travelling ring is wider.
        if (calls.some((c) => c.op === 'arc' && c.args[2] > 100.5)) last = i / hz
      }
      return last
    }
    expect(life(60)).toBeGreaterThan(0.7)
    expect(Math.abs(life(144) - life(60))).toBeLessThan(0.05)
    expect(Math.abs(life(240) - life(60))).toBeLessThan(0.05)
  })

  it('a stall counts as a few frames, not as all of them', () => {
    expect(frameStep(1000 / 60)).toBeCloseTo(1)
    expect(frameStep(5000)).toBe(6)
  })
})

describe('the output rate', () => {
  it('a band covers the same pitch at 44.1, 48 and 192 kHz', () => {
    for (const rate of [44100, 48000, 192000]) {
      const [from, to] = bandRanges(30, 30, 12000, rate)[29]
      const hz = (bin: number): number => (bin * rate) / 2 / 1024
      expect(hz(from)).toBeGreaterThan(9500)
      expect(hz(to)).toBeLessThan(12300)
    }
  })

  /** Which ray, bar or point of the picture a 5 kHz tone moves most. */
  const loudest = (style: (typeof VIZ_STYLES)[number], sampleRate: number): number => {
    const run = (freq: Uint8Array): number[] => {
      const { ctx, calls } = recorder()
      const draw = style.create(600, 400)
      for (let i = 1; i <= 30; i++) {
        calls.length = 0
        draw(ctx, 600, 400, frame({ freq, sampleRate, t: 500 }), opts)
      }
      return calls.filter((c) => ['lineTo', 'quadraticCurveTo', 'roundRect'].includes(c.op)).map((c) => Math.hypot(...c.args.slice(0, 4)))
    }
    const quiet = run(new Uint8Array(1024))
    const moved = run(tone(5000, sampleRate)).map((n, i) => Math.abs(n - quiet[i]))
    expect(Math.max(...moved)).toBeGreaterThan(1)
    return moved.indexOf(Math.max(...moved)) / moved.length
  }

  for (const id of ['ripples', 'liquid', 'chrome-bars'])
    it(`${id} shows a tone in the same place at 44.1, 96 and 192 kHz`, () => {
      const style = VIZ_STYLES.find((s) => s.id === id)!
      const at = loudest(style, 44100)
      for (const rate of [96000, 192000]) expect(Math.abs(loudest(style, rate) - at)).toBeLessThan(0.05)
    })
})
