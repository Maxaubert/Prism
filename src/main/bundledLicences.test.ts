import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'

// The licence texts that ship beside the bundled programs (2026-12-24). Windows
// file names ignore case, so ffmpeg's LICENSE.txt and 7-Zip's License.txt were
// one file in resources/bin and the second replaced the first.
const root = join(__dirname, '..', '..')
// A checkout may end its lines in CRLF, as the GitHub runner's does.
const read = (p: string): string => readFileSync(join(root, p), 'utf8').replace(/\r\n/g, '\n')
const builder = read('electron-builder.yml')
const notices = read('THIRD-PARTY-NOTICES.md')

describe('bundled licences', () => {
  it('ship ffmpeg and 7-Zip each under its own name', () => {
    expect(builder).toContain('from: vendor/ffmpeg/LICENSE.txt\n    to: bin/LICENSE-ffmpeg.txt')
    expect(builder).toContain('from: vendor/7zip/License.txt\n    to: bin/LICENSE-7zip.txt')
    expect(builder).toContain("- '!LICENSE.txt'")
    expect(builder).toContain("- '!License.txt'")
  })

  it('ship the texts of the libraries built into them', () => {
    expect(builder).toContain('from: build/licences\n    to: bin')
    for (const name of ['LICENSES-ffmpeg-libraries.txt', 'LICENSES-sndfile.txt']) {
      expect(existsSync(join(root, 'build', 'licences', name))).toBe(true)
      expect(notices).toContain(`resources/bin/${name}`)
    }
  })

  it('name the ffmpeg build that is pinned', () => {
    const tag = /const TAG = '([^']+)'/.exec(read('tools/fetch-ffmpeg.mjs'))?.[1]
    expect(tag).toBeTruthy()
    expect(read('build/licences/LICENSES-ffmpeg-libraries.txt')).toContain(tag)
    expect(read('tools/gather-licences.mjs')).toContain(tag)
    expect(notices).toContain(tag)
  })

  it('are the paths the notices and the README name', () => {
    const shipped = new Set([
      'LICENSE-ffmpeg.txt',
      'LICENSE-7zip.txt',
      'LICENSE-fluidsynth.txt',
      'LICENSE-soundfont.md',
      'LICENSES-ffmpeg-libraries.txt',
      'LICENSES-sndfile.txt'
    ])
    for (const text of [notices, read('README.md')])
      for (const [, name] of text.matchAll(/resources\/bin\/(LICEN[^`\s]+|License[^`\s]+)`/g)) expect(shipped).toContain(name)
  })

  // The build drops plain comments, and hls.js keeps these two notices in one.
  it('carry the notices of the parts inside hls.js', () => {
    expect(notices).toContain('Copyright (c) 2015-2016, DASH Industry Forum.')
    expect(notices).toContain('Copyright 2013 vtt.js Contributors')
  })
})
