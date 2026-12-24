import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The hook on a one-component React: a state cell and an effect that re-runs,
// cleanup first, when its dependencies change. There is no DOM in these tests.
const host = vi.hoisted(() => {
  let state: unknown
  let deps: unknown[] | null = null
  let undo: (() => void) | undefined
  let queued: (() => void) | null = null
  return {
    useState: (first: unknown) => {
      if (state === undefined) state = first
      return [state, (v: unknown) => (state = v)]
    },
    useEffect: (run: () => (() => void) | undefined, next: unknown[]) => {
      if (deps && next.every((d, i) => d === deps?.[i])) return
      deps = next
      queued = () => {
        undo?.()
        undo = run()
      }
    },
    commit: () => {
      queued?.()
      queued = null
    }
  }
})
vi.mock('react', () => ({ useState: host.useState, useEffect: host.useEffect }))
import { SLOW_HINT_MS, usePendingHint } from './usePendingHint'

const useShown = (key: string | null): string => {
  const pending = usePendingHint(key)
  host.commit()
  return pending
}
/** One render of the list. */
const show = useShown
beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('a folder that has not answered', () => {
  it('gets its own 300 ms every time it is waited for, the same one again too', () => {
    expect(show('share')).toBe('quiet')
    vi.advanceTimersByTime(SLOW_HINT_MS)
    expect(show('share')).toBe('slow')
    // It failed, and is clicked again.
    expect(show(null)).toBe('none')
    expect(show('share')).toBe('quiet')
    vi.advanceTimersByTime(SLOW_HINT_MS)
    expect(show('share')).toBe('slow')
  })
})
