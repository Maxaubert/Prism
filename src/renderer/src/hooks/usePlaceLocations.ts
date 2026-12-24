import { useEffect, useRef, useState } from 'react'
import type { BrowseShortcut } from '@shared/browse'

/** The window's focus asks again at most this often: each look probes every
 *  drive letter, and a drive that hangs holds a thread for its probe. */
export const PLACES_GAP_MS = 5000
/** How long after a drive first went missing it is looked for once more. */
export const DRIVE_RECHECK_MS = 5000

const same = (a: BrowseShortcut, b: BrowseShortcut): boolean =>
  a.path === b.path && a.name === b.name && a.group === b.group && a.known === b.known

/**
 * The places after another look. The user's own folders are kept once seen (a
 * drive slow to wake is no reason to lose Documents). A drive goes only when
 * two looks in a row miss it, since main gives each one 1.5 s and a sleeping
 * share needs longer. The same list is handed back when nothing changed.
 */
export function mergePlaces(
  now: BrowseShortcut[],
  found: readonly BrowseShortcut[],
  missedBefore: ReadonlySet<string>
): { places: BrowseShortcut[]; missed: Set<string> } {
  const has = (list: readonly BrowseShortcut[], p: BrowseShortcut): boolean => list.some((x) => x.path === p.path)
  const quick = now.filter((p) => p.group === 'quick')
  for (const p of found) if (p.group === 'quick' && !has(quick, p)) quick.push(p)
  const drives = found.filter((p) => p.group === 'drive')
  const missed = new Set<string>()
  for (const p of now) {
    if (p.group !== 'drive' || has(drives, p)) continue
    missed.add(p.path)
    if (!missedBefore.has(p.path)) drives.push(p)
  }
  const places = [...quick, ...drives.sort((a, b) => (a.path < b.path ? -1 : 1))]
  return {
    places: places.length === now.length && places.every((p, i) => same(p, now[i])) ? now : places,
    missed
  }
}

/** The user's folders and the drives, looked for again when the window comes
 *  back to the front and on a refresh, so a drive plugged in shows up. */
export function usePlaceLocations(refreshKey: number): BrowseShortcut[] {
  const [places, setPlaces] = useState<BrowseShortcut[]>([])
  const look = useRef<() => void>(() => {})
  useEffect(() => {
    let live = true
    let asking = false
    let askedAt = 0
    let now: BrowseShortcut[] = []
    let missed: ReadonlySet<string> = new Set()
    let timer: ReturnType<typeof setTimeout> | undefined
    const ask = (): void => {
      if (asking) return
      asking = true
      askedAt = Date.now()
      clearTimeout(timer)
      void window.prism
        .browseLocations()
        .then((found) => {
          if (!live) return
          const before = missed
          const next = mergePlaces(now, found, before)
          now = next.places
          missed = next.missed
          setPlaces(now)
          if ([...missed].some((path) => !before.has(path))) timer = setTimeout(ask, DRIVE_RECHECK_MS)
        })
        .catch(() => {})
        .finally(() => {
          asking = false
        })
    }
    const onFocus = (): void => {
      if (Date.now() - askedAt >= PLACES_GAP_MS) ask()
    }
    look.current = ask
    ask()
    window.addEventListener('focus', onFocus)
    return () => {
      live = false
      clearTimeout(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [])
  const seenKey = useRef(refreshKey)
  useEffect(() => {
    if (seenKey.current === refreshKey) return
    seenKey.current = refreshKey
    look.current()
  }, [refreshKey])
  return places
}
