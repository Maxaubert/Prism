import { describe, expect, it, vi } from 'vitest'
import { followPan } from './panDrag'

const send = (w: EventTarget, type: string, clientX: number, clientY: number, pointerId?: number): void =>
  void w.dispatchEvent(Object.assign(new Event(type), { clientX, clientY, pointerId }))

function press(pointerId?: number): { w: EventTarget; moves: number[][]; end: ReturnType<typeof vi.fn> } {
  const w = new EventTarget()
  const moves: number[][] = []
  const end = vi.fn()
  followPan(w as Window, { clientX: 100, clientY: 100, pointerId }, (dx, dy) => moves.push([dx, dy]), () => end())
  return { w, moves, end }
}

describe('dragging a zoomed picture', () => {
  it('follows the mouse until it is let go', () => {
    const { w, moves, end } = press()
    send(w, 'mousemove', 110, 95)
    send(w, 'mouseup', 110, 95)
    send(w, 'mousemove', 200, 200)
    expect(moves).toEqual([[10, -5]])
    expect(end).toHaveBeenCalledTimes(1)
  })

  it('follows a finger, which sends no mouse moves, and only that finger', () => {
    const { w, moves, end } = press(7)
    send(w, 'pointermove', 130, 100, 7)
    send(w, 'pointermove', 400, 400, 8)
    send(w, 'pointerup', 400, 400, 8)
    expect(end).not.toHaveBeenCalled()
    send(w, 'pointerup', 130, 100, 7)
    send(w, 'pointermove', 140, 100, 7)
    expect(moves).toEqual([[30, 0]])
    expect(end).toHaveBeenCalledTimes(1)
  })

  it('ends when the browser takes the touch over', () => {
    const { w, moves, end } = press(7)
    send(w, 'pointercancel', 0, 0, 7)
    send(w, 'pointermove', 130, 100, 7)
    expect(moves).toEqual([])
    expect(end).toHaveBeenCalledTimes(1)
  })
})
