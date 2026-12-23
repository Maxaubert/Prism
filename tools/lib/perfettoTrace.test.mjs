import { describe, expect, it } from 'vitest'
import { traceSlices } from './perfettoTrace.mjs'

/* A protobuf writer just big enough for a trace: [field, value] pairs, a
   number as a varint, a string or a nested list as bytes. */
const varint = (n) => {
  const out = []
  let v = BigInt(n)
  do {
    out.push(Number(v & 0x7fn) | (v > 0x7fn ? 0x80 : 0))
    v >>= 7n
  } while (v)
  return Buffer.from(out)
}
const msg = (pairs) =>
  Buffer.concat(
    pairs.map(([field, v]) => {
      if (typeof v === 'number') return Buffer.concat([varint(field << 3), varint(v)])
      const body = typeof v === 'string' ? Buffer.from(v) : msg(v)
      return Buffer.concat([varint((field << 3) | 2), varint(body.length), body])
    })
  )
const trace = (...packets) => msg(packets.map((p) => [1, p]))

/** A sequence's first packet: its state is new, its clock 64 counts microseconds from 1000. */
const start = (seq, track) => [
  [60, [[1, track], [4, [[5, `thread ${track}`]]]]],
  [10, seq],
  [13, 1],
  [6, [[1, [[1, 64], [2, 1000], [3, 1], [4, 1000]]]]],
  [59, [[58, 64], [11, [[11, track]]]]]
]
const names = [12, [[1, [[1, 1], [2, 'toplevel']]], [2, [[1, 1], [2, 'RunTask']]], [4, [[1, 1], [2, 'a.cc'], [3, 'Post']]]]]
const begin = (seq, us, ...more) => [[10, seq], [13, 2], [8, us], ...more, [11, [[9, 1], [3, 1], [10, 1], [5, [[1, 1]]]]]]
const end = (seq, us, ...more) => [[10, seq], [13, 2], [8, us], ...more, [11, [[9, 2]]]]

describe('traceSlices reads the traces Electron 45 writes', () => {
  it('a slice has its name, categories, length and where its task was posted from', () => {
    expect(traceSlices(trace(start(5, 9), begin(5, 10, names), end(5, 1_300_000)))).toEqual([
      { thread: 'thread 9', name: 'RunTask', cats: ['toplevel'], from: 'Post (a.cc)', ms: 1300 }
    ])
  })

  it('threads do not mix, and a track written by two of them pairs up in time order', () => {
    const slices = traceSlices(
      trace(start(5, 9), start(6, 9), start(7, 8), end(6, 500), begin(5, 100, names), begin(7, 50, names), end(7, 1050))
    )
    expect(slices.map((s) => s.ms)).toEqual([0.4, 1.05])
  })

  it('a task still running when the recording stopped runs to the end of the trace, and says so', () => {
    const slices = traceSlices(trace(start(5, 9), begin(5, 10, names), start(7, 8), begin(7, 1_000_000, names), end(7, 10)))
    expect(slices).toMatchObject([
      { thread: 'thread 8', ms: 0.01 },
      { thread: 'thread 9', ms: 1000, open: true }
    ])
  })

  it('what the ring buffer cut is left out, never guessed at', () => {
    // The start of the sequence is gone, or packets went missing part way.
    expect(traceSlices(trace(begin(5, 10, names), end(5, 9_000_000)))).toEqual([])
    expect(traceSlices(trace(start(5, 9), begin(5, 10, names), end(5, 9_000_000, [42, 1])))).toEqual([])
  })

  it('a file that is not a trace is an error', () => {
    expect(() => traceSlices(Buffer.from('{"traceEvents":[]}'))).toThrow()
  })
})
