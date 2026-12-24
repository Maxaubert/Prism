import { useCallback, useLayoutEffect, useRef, type Dispatch, type SetStateAction } from 'react'
import type { Tab, TabState } from '../lib/tabs/tabs'
import type { ReleaseFiles } from '../lib/binAway'
import { captureMoveViews, releaseMoveViews, restoreMoveViews } from '../lib/moveViews'
import { isInside } from '@shared/path'
import { rememberPaused, rememberTime, sessionTime, wasPaused } from '../lib/playState'

/**
 * LET GO OF A FILE BEFORE IT GOES (2026-09-03, owner: "still getting the
 * block when trying to delete a movie I'm watching"). A film that is
 * playing - in this tab or any other, since the deck keeps their players
 * mounted - holds an open handle through the media stream, and the
 * Recycle Bin refuses a file with a handle open. So every tab showing the
 * file steps off it FIRST, which unmounts its element, and the bin is
 * asked after a beat and with retries, because Chromium closes the stream
 * on its own clock rather than on ours. A file that then stays on disk is
 * shown again where it was, with its place, through `putBack`.
 */
export function useHeldFiles(
  tabs: Tab[],
  setTabState: Dispatch<SetStateAction<TabState>>
): ReleaseFiles {
  // Whether a tab has it is read from the committed tabs: a state updater
  // can run after this returns, which left `held` false (audit #76).
  const latest = useRef(tabs)
  useLayoutEffect(() => {
    latest.current = tabs
  }, [tabs])
  return useCallback(
    (paths) => {
      const held = captureMoveViews(latest.current, paths).map((view) => {
        const path = view.tab.files[view.tab.index].path
        const url = window.prism.mediaUrl(path)
        return { view, path, url, t: sessionTime(url), paused: wasPaused(url) }
      })
      if (held.length) {
        const views = held.map((h) => h.view)
        setTabState((s) => ({ ...s, tabs: releaseMoveViews(s.tabs, views) }))
      }
      return {
        held: held.length > 0,
        putBack: (stayed) => {
          const back = held.filter((h) => stayed.some((p) => isInside(p, h.path, { orEqual: true })))
          if (!back.length) return
          for (const h of back) {
            if (h.t > 0) rememberTime(h.url, h.t)
            rememberPaused(h.url, h.paused)
          }
          const views = back.map((h) => h.view)
          setTabState((s) => ({ ...s, tabs: restoreMoveViews(s.tabs, views, []) }))
        }
      }
    },
    [setTabState]
  )
}
