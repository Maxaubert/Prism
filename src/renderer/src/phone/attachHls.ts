import { loadAgain } from '../lib/hlsRetry'
import { diag } from './diag'
import { watchReturn } from './returning'

/** hls.js on the element, for `attach`: the library is fetched on first use
 *  and torn down with the element. If the player left before the import
 *  landed, nothing is attached. Should the library decline a device whose
 *  MSE said yes, the element gets the playlist as its own src: a player
 *  that may work over one that certainly has nothing. */
export function attachHlsJs(playlist: string, startAt: number | null = null): (el: HTMLMediaElement) => () => void {
  return (el) => {
    let hls: { destroy(): void } | null = null
    let dead = false
    let unwatch: (() => void) | null = null
    void import('hls.js/light').then(({ default: Hls }) => {
      if (dead) return
      if (!Hls.isSupported()) {
        el.src = playlist
        return
      }
      // `startPosition` is where a SWAPPED stream begins (#120, an audio
      // pick): hls.js seeks there itself once the playlist is parsed, where
      // a seek made from outside before that was overridden by its own
      // start-at-zero (measured in the e2e: the pick landed at 0.5s).
      const h = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        ...(startAt !== null && startAt > 0 ? { startPosition: startAt } : {})
      })
      // hls.js owns the source, so the element's own error event never
      // fires for a stream that dies: without this the page went silent. A
      // network failure is retried (a job the PC restarts after a pause
      // answers within a second or two), a media failure gets the one
      // recovery the library offers, and anything past that reaches the
      // player as the element's own error, which is the overlay it already
      // draws for a file it cannot play.
      let networkRetries = 0
      let mediaRetries = 0
      diag(`hls.js ${Hls.version} attached`)
      // A fragment that lands after a retry means the network is back: the
      // retry budget starts over. It used to count for the whole film, so
      // four blips across two hours made the fifth fatal, which is a player
      // that "just stops" (owner, 2026-09-12).
      h.on(Hls.Events.FRAG_BUFFERED, () => {
        networkRetries = 0
      })
      h.on(Hls.Events.ERROR, (_e, data) => {
        // Every error, fatal or not, to the phone log: a buffer-full, a
        // stall, a nudge over a hole, each says what hls.js was fighting.
        diag(
          `hls ${data.fatal ? 'FATAL ' : ''}${data.type} ${data.details}${data.reason ? ` (${data.reason})` : ''}${data.error?.message ? ` ${data.error.message}` : ''}`
        )
        if (!data.fatal) return
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && networkRetries < 4) {
          networkRetries += 1
          window.setTimeout(() => !dead && loadAgain(h, playlist), 500 * networkRetries)
          return
        }
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRetries < 2) {
          mediaRetries += 1
          h.recoverMediaError()
          return
        }
        h.destroy()
        hls = null
        el.dispatchEvent(new Event('error'))
      })
      h.loadSource(playlist)
      h.attachMedia(el)
      hls = h
      // Coming back after a long absence to a player that is the worse for
      // it (#118, `returning.ts`): what a refresh did, without losing the
      // place. `recoverMediaError` is hls.js's own detach-and-reattach.
      unwatch = watchReturn(
        el,
        (t, wasPlaying) => {
          h.recoverMediaError()
          h.startLoad(t)
          if (wasPlaying) void el.play().catch(() => undefined)
        },
        diag
      )
    })
    return () => {
      dead = true
      unwatch?.()
      hls?.destroy()
    }
  }
}
