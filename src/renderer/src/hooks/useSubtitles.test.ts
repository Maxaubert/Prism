import { describe, expect, it } from 'vitest'
import { trackRead, type ChosenTrack } from './useSubtitles'

const film = 'C:\\film.mkv'

describe('trackRead: a track that shows nothing is never left ticked', () => {
  it('an unreadable track is turned off, and the pick is not remembered', () => {
    const asked: ChosenTrack = { path: film, track: 'C:\\big.srt', byHand: true }
    expect(trackRead(asked, asked, null)).toEqual({ chosen: { path: film, track: null }, remember: false })
  })
  it('a choice made meanwhile stands', () => {
    const asked: ChosenTrack = { path: film, track: 'C:\\big.srt' }
    const now: ChosenTrack = { path: film, track: 'C:\\good.srt', byHand: true }
    expect(trackRead(now, asked, null).chosen).toBe(now)
  })
  it('a pick is remembered once its text is in, an automatic one is not', () => {
    const picked: ChosenTrack = { path: film, track: 'C:\\good.srt', byHand: true }
    expect(trackRead(picked, picked, 'WEBVTT')).toEqual({ chosen: picked, remember: true })
    const auto: ChosenTrack = { path: film, track: 'C:\\good.srt' }
    expect(trackRead(auto, auto, 'WEBVTT').remember).toBe(false)
  })
})
