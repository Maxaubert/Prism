import { describe, expect, it } from 'vitest'
import { blindAnswer, type AudioAnswer } from './useSidecarAudio'

const tracks = [1, 2].map((index) => ({ index, codec: 'aac', channels: 2, url: `fsaudio://track/a?s=${index}` })) as AudioAnswer['tracks']
const probed: AudioAnswer = { path: 'a.mkv', state: 'off', url: null, videoCodec: 'h264', tracks }

describe('blindAnswer', () => {
  it('keeps the tracks and the codec the probe gave', () => {
    expect(blindAnswer(probed, 'a.mkv', 'fsaudio://x')).toEqual({ ...probed, state: 'on', url: 'fsaudio://x' })
    expect(blindAnswer(probed, 'a.mkv', null)).toEqual({ ...probed, state: 'unavailable' })
  })
  it('a late answer for the last film leaves this one alone', () => {
    expect(blindAnswer(probed, 'old.mkv', 'fsaudio://x')).toBe(probed)
  })
})
