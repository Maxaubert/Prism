// READS A CHROMIUM TRACE (Perfetto protobuf). Electron 45's contentTracing
// writes only this format (it was JSON before), so the e2e needs a reader to
// check that a lag's trace holds the task that blocked main. Only what that
// takes: the slices, each with its thread, name, categories, length and where
// its task was posted from. To look at a trace by eye, open it in
// https://ui.perfetto.dev.
//
// Field numbers: perfetto's protos/perfetto/trace/trace_packet.proto,
// track_event/track_event.proto and track_descriptor.proto, interned_data/interned_data.proto,
// clock_snapshot.proto and trace_packet_defaults.proto.

/** A message's fields as { number: [values] }: a varint or fixed64 is a
 *  BigInt, a fixed32 a number, a string or message its bytes. */
function fields(buf) {
  const out = {}
  let at = 0
  const varint = () => {
    let v = 0n
    for (let shift = 0n; ; shift += 7n) {
      if (at >= buf.length) throw new Error('truncated protobuf')
      const b = buf[at++]
      v |= BigInt(b & 0x7f) << shift
      if (b < 0x80) return BigInt.asUintN(64, v)
    }
  }
  while (at < buf.length) {
    const key = Number(varint())
    let v
    if ((key & 7) === 0) v = varint()
    else {
      const n = (key & 7) === 1 ? 8 : (key & 7) === 5 ? 4 : (key & 7) === 2 ? Number(varint()) : -1
      if (n < 0 || at + n > buf.length) throw new Error('not a protobuf trace')
      const bytes = buf.subarray(at, at + n)
      at += n
      v = (key & 7) === 1 ? bytes.readBigUInt64LE() : (key & 7) === 5 ? bytes.readUInt32LE() : bytes
    }
    ;(out[key >> 3] ??= []).push(v)
  }
  return out
}

const one = (msg, n) => msg[n]?.[msg[n].length - 1]
const text = (bytes) => bytes?.toString('utf8')

const CLEARED = 1
const NEEDS_STATE = 2

/** Every slice: `{ thread, name, cats, ms, from }`, in the order they end. One
 *  still running when the recording stopped runs to the trace's end and says
 *  `open: true`, as Perfetto's own page draws it: a lag is dumped the moment it
 *  is seen, which can be inside the very task that made it. */
export function traceSlices(buf) {
  const events = []
  const threads = new Map() // track -> its thread's name
  // Names, clocks and defaults are per packet sequence (one per thread's writer).
  const seqs = new Map()
  const fresh = () => ({ cats: new Map(), names: new Map(), places: new Map(), clocks: new Map(), clock: 0, track: 0n, last: 0n })
  for (const raw of fields(buf)[1] ?? []) {
    const p = fields(raw)
    const id = Number(one(p, 10) ?? 0n)
    const flags = Number(one(p, 13) ?? 0n)
    // The ring buffer drops old packets, and with them the names and the clock
    // later ones count on: nothing of that sequence is read until it says
    // them again. A guess there could look like a very long task.
    if (one(p, 42) && seqs.has(id)) {
      // Nor is what was running then known to have ended.
      const { last, track } = seqs.get(id)
      events.push({ ns: last, type: 'cut', track: `${track}` })
      seqs.delete(id)
    }
    if (p[60]) {
      const d = fields(one(p, 60))
      const name = d[4] && text(one(fields(one(d, 4)), 5))
      if (name) threads.set(`${one(d, 1)}`, name)
    }
    if (flags & CLEARED || one(p, 41)) seqs.set(id, fresh())
    if (flags & NEEDS_STATE && !seqs.has(id)) continue
    const seq = seqs.get(id) ?? fresh()
    if (p[59]) {
      const d = fields(one(p, 59))
      if (d[58]) seq.clock = Number(one(d, 58))
      if (d[11]) seq.track = one(fields(one(d, 11)), 11) ?? 0n
    }
    if (p[6])
      for (const c of fields(one(p, 6))[1] ?? []) {
        const k = fields(c)
        seq.clocks.set(Number(one(k, 1)), {
          at: one(k, 2) ?? 0n,
          unit: one(k, 4) || 1n,
          incremental: !!one(k, 3)
        })
      }
    if (p[12]) {
      const names = fields(one(p, 12))
      for (const [n, map] of [[1, seq.cats], [2, seq.names]])
        for (const e of names[n] ?? []) {
          const f = fields(e)
          map.set(one(f, 1), text(one(f, 2)))
        }
      for (const e of names[4] ?? []) {
        const f = fields(e)
        seq.places.set(one(f, 1), `${text(one(f, 3)) ?? ''} (${text(one(f, 2)) ?? ''})`)
      }
    }
    if (!p[11]) continue
    // The time in ns. A sequence's own clock may count in its own unit, from
    // the packet before.
    const clockId = Number(one(p, 58) ?? BigInt(seq.clock))
    const clock = seq.clocks.get(clockId)
    let ns = (one(p, 8) ?? 0n) * (clock?.unit ?? 1n)
    if (clock?.incremental) {
      clock.sum = (clock.sum ?? clock.at * clock.unit) + ns
      ns = clock.sum
    }
    seq.last = ns
    const e = fields(one(p, 11))
    const task = e[5] ? fields(one(e, 5)) : null
    events.push({
      ns,
      type: Number(one(e, 9) ?? 0n),
      track: `${one(e, 11) ?? seq.track}`,
      name: text(one(e, 23)) ?? seq.names.get(one(e, 10)) ?? '',
      cats: [...(e[22] ?? []).map(text), ...(e[3] ?? []).map((i) => seq.cats.get(i) ?? '')],
      from: (task && seq.places.get(one(task, 1))) ?? ''
    })
  }
  // The file holds one thread's packets after another's; begin and end pair up in time.
  events.sort((a, b) => (a.ns < b.ns ? -1 : a.ns > b.ns ? 1 : 0))
  const slices = []
  const open = new Map()
  const close = ({ ns, ...s }, at, more) => slices.push({ ...s, ms: Number(at - ns) / 1e6, ...more })
  for (const { ns, type, track, name, cats, from } of events) {
    if (!open.has(track)) open.set(track, [])
    const stack = open.get(track)
    if (type === 1) stack.push({ ns, thread: threads.get(track) ?? '', name, cats, from })
    else if (type === 2 && stack.length) close(stack.pop(), ns)
    else if (type === 'cut') stack.length = 0
  }
  for (const stack of open.values()) for (const s of stack.reverse()) close(s, events.at(-1).ns, { open: true })
  return slices
}
