/**
 * Follow one press while it drags a zoomed picture. A mouse is followed by its
 * mouse events, as always. A finger or a pen sends none while it drags, so it
 * is followed by its own pointer events; `pointerId` names it, and a second
 * finger moves nothing. Both end on their release, and a touch the browser
 * takes over (a pinch) ends on its cancel.
 */
export interface PanPoint {
  clientX: number
  clientY: number
  pointerId?: number
}

export function followPan(
  w: Pick<Window, 'addEventListener' | 'removeEventListener'>,
  start: PanPoint,
  onMove: (dx: number, dy: number) => void,
  onEnd: () => void
): void {
  const touch = start.pointerId !== undefined
  const [moves, ends] = touch ? ['pointermove', ['pointerup', 'pointercancel']] : ['mousemove', ['mouseup']]
  const mine = (e: Event): boolean => !touch || (e as PointerEvent).pointerId === start.pointerId
  const move = (e: Event): void => {
    if (!mine(e)) return
    const at = e as MouseEvent
    onMove(at.clientX - start.clientX, at.clientY - start.clientY)
  }
  const end = (e: Event): void => {
    if (!mine(e)) return
    w.removeEventListener(moves, move)
    for (const type of ends) w.removeEventListener(type, end)
    onEnd()
  }
  w.addEventListener(moves, move)
  for (const type of ends) w.addEventListener(type, end)
}
