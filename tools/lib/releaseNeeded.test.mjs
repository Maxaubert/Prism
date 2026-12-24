import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { releaseNeeded } from './releaseNeeded.mjs'
import { ROOT } from './repo.mjs'

// Audit #94 and #227 (2026-12-24): a push to main without a version bump (a
// dependency merge, mostly) ended the release run red, five times in a row.

const exe = 'Prism-Setup-x64-1.2.3.exe'
const view = (o) => ({ code: 0, stderr: '', stdout: JSON.stringify(o) })
const whole = { isDraft: false, assets: [{ name: exe }, { name: `${exe}.sig` }] }

describe('releaseNeeded', () => {
  it('releases a version GitHub does not know', () => {
    expect(releaseNeeded('1.2.3', { code: 1, stdout: '', stderr: 'release not found\n' })).toBe(true)
  })
  it('releases nothing for a version that is out', () => {
    expect(releaseNeeded('1.2.3', view(whole))).toBe(false)
  })
  it('releases over a draft a cancelled run left', () => {
    expect(releaseNeeded('1.2.3', view({ isDraft: true, assets: [] }))).toBe(true)
  })
  it('fails for a published release without its installer or signature', () => {
    expect(() => releaseNeeded('1.2.3', view({ isDraft: false, assets: [{ name: exe }] }))).toThrow(
      `${exe}.sig`
    )
  })
  it('fails when GitHub could not be asked, never guessing', () => {
    expect(() => releaseNeeded('1.2.3', { code: 1, stdout: '', stderr: 'HTTP 502' })).toThrow('HTTP 502')
    expect(() => releaseNeeded('1.2.3', { code: 4, stdout: '', stderr: '' })).toThrow()
  })
})

describe('release.yml', () => {
  const yml = readFileSync(join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8').replace(/\r\n/g, '\n')
  it('asks before it builds, and the release job waits for the answer', () => {
    expect(yml).toContain('run: node tools/release-needed.mjs')
    expect(yml).toMatch(/\n {2}release:\n {4}needs: version\n {4}if: needs\.version\.outputs\.needed == 'true'\n/)
  })
  it('does not start for a push of docs alone', () => {
    const ignored = /paths-ignore:\n((?: {6}- .*\n)+)/.exec(yml)?.[1] ?? ''
    expect(ignored).toContain("- '**/*.md'")
    expect(ignored).toContain("- 'docs/**'")
    expect(ignored).toContain('- LICENSE')
  })
})
