import { useCallback, useEffect, useRef, useState } from 'react'
import { setPlayerPref, usePlayerPrefs } from '../lib/prefs/playerPrefs'
import { say } from '../lib/say'

// Sidecar subtitles for the video player. Main finds the tracks (same name
// beside the file, or in Subs/); this hook remembers whether subtitles are
// wanted at all (persisted, so a season marathon turns them on once), picks
// the first track of a new file automatically when they are, and turns the
// active track's text into a blob URL a <track> element can carry.

export interface SubTrackInfo {
  path: string
  label: string
}

export interface Subtitles {
  tracks: SubTrackInfo[]
  active: string | null
  /** Object URL of the active track's WebVTT, for <track src>. */
  vttUrl: string | null
  pick: (path: string | null) => void
  /** Point at a subtitle file by hand: added to this file's tracks and turned
   *  on. For the ones name-matching cannot find. */
  add: () => void
}

/** The track on for one film. `byHand`: the user picked it, just now. */
export interface ChosenTrack {
  path: string
  track: string | null
  byHand?: boolean
}

/**
 * What a track's text (null: it could not be read) means for the choice.
 * `chosen` is the choice as it is now, `asked` the one the text was read for.
 * A track that cannot be read is turned off, so the menu never ticks one that
 * shows nothing. It is not remembered as "off": nobody chose that, and a file
 * on a share can be back tomorrow. A pick is remembered once it shows.
 */
export function trackRead(
  chosen: ChosenTrack | null,
  asked: ChosenTrack,
  text: string | null
): { chosen: ChosenTrack | null; remember: boolean } {
  if (text !== null) return { chosen, remember: !!asked.byHand }
  return { chosen: chosen === asked ? { path: asked.path, track: null } : chosen, remember: false }
}

export const SUBS_UNREADABLE = 'Could not read that subtitle file'

export function useSubtitles(videoPath: string): Subtitles {
  const { subs } = usePlayerPrefs()
  // Everything here is keyed by path: the player is NOT remounted between
  // videos (the viewer is keyed by kind), so un-keyed state would carry one
  // file's subtitles onto the next while the lookup is still in flight.
  const [found, setFound] = useState<{ path: string; tracks: SubTrackInfo[] } | null>(null)
  const [chosen, setChosen] = useState<ChosenTrack | null>(null)
  const [vtt, setVtt] = useState<{ track: string; url: string } | null>(null)
  const urlRef = useRef<string | null>(null)

  const tracks = found?.path === videoPath ? found.tracks : []
  const current = chosen?.path === videoPath ? chosen : null
  const active = current?.track ?? null

  useEffect(() => {
    let alive = true
    // The tracks beside the file, and what the PC remembers for it (#124).
    // A remembered track that is still there wins; a remembered OFF is off;
    // no memory falls to the global rule, the first track when wanted.
    void Promise.all([window.prism.subsFor(videoPath), window.prism.memoryGet(videoPath).catch(() => null)]).then(
      ([t, m]) => {
        if (!alive) return
        setFound({ path: videoPath, tracks: t })
        const remembered = m?.subs
        const track =
          remembered === null
            ? null
            : remembered && t.some((x) => x.path === remembered)
              ? remembered
              : subs && t.length
                ? t[0].path
                : null
        setChosen({ path: videoPath, track })
      }
    )
    return () => {
      alive = false
    }
    // `subs` is deliberately not a dependency: it decides what a NEW file opens
    // with; flipping it mid-file is the pick() below, not a refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoPath])

  // `vtt` is keyed by track, and vttUrl below only hands it out while it still
  // matches `active`, so turning subtitles off needs no reset here.
  useEffect(() => {
    const track = current?.track
    if (!current || !track) return
    let alive = true
    void window.prism
      .readSubs(track)
      .catch(() => null)
      .then((text) => {
        if (!alive) return
        setChosen((c) => trackRead(c, current, text).chosen)
        if (trackRead(current, current, text).remember) window.prism.memorySet(current.path, { subs: track }) // for THIS film (#124)
        if (text === null) return say(SUBS_UNREADABLE, { op: 'subtitles', level: 'warn' })
        const url = URL.createObjectURL(new Blob([text], { type: 'text/vtt' }))
        setVtt({ track, url })
      })
    return () => {
      alive = false
    }
  }, [current])

  // One live object URL at a time; the previous one is released when replaced,
  // and the last on unmount.
  useEffect(() => {
    const prev = urlRef.current
    urlRef.current = vtt?.url ?? null
    if (prev && prev !== vtt?.url) URL.revokeObjectURL(prev)
  }, [vtt])
  useEffect(
    () => () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    },
    []
  )

  const pick = useCallback(
    (path: string | null) => {
      setChosen({ path: videoPath, track: path, byHand: true })
      setPlayerPref('subs', path !== null) // remembered for the next file
      // ...and for THIS one (#124): off at once, a track when its text is in.
      if (path === null) window.prism.memorySet(videoPath, { subs: null })
    },
    [videoPath]
  )

  /** The manual route: main's dialog picks the file (that IS the consent for
   *  reading it), and it joins this file's tracks, already chosen. */
  const add = useCallback(() => {
    void window.prism.pickSubtitle(videoPath).then((track) => {
      if (!track) return
      setFound((f) => {
        const list = f?.path === videoPath ? f.tracks : []
        // Picking the same file twice adds one row, not two.
        const merged = list.some((t) => t.path === track.path) ? list : [...list, track]
        return { path: videoPath, tracks: merged }
      })
      setChosen({ path: videoPath, track: track.path, byHand: true })
      setPlayerPref('subs', true)
    })
  }, [videoPath])

  return { tracks, active, vttUrl: vtt?.track === active ? vtt.url : null, pick, add }
}
