/**
 * Ask again after a network failure hls.js gave up on. `startLoad` carries on
 * with a playlist it HAS; when the playlist itself never arrived there are no
 * levels, `startLoad` asks for nothing and no further error comes, so the film
 * stayed black for good. The playlist is asked for again then.
 */
export function loadAgain(
  h: { levels: readonly unknown[]; startLoad: () => void; loadSource: (url: string) => void },
  playlist: string
): void {
  if (h.levels.length) h.startLoad()
  else h.loadSource(playlist)
}
