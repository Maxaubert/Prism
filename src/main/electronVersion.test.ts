import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'

// Audit #25 (2026-11-21): the shipped Chromium and Node are the Electron in
// the lock file. It stays on one major at a time: a new one changes APIs, so it
// gets its own pass (44 and 45: docs/features.md, 2026-12-23).

const root = join(__dirname, '..', '..')
const parts = (v: string): number[] => v.replace(/^[^\d]*/, '').split('.').map(Number)

describe('electron', () => {
  it('is locked at 45.8.2 or newer, still on major 45', () => {
    const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')) as {
      packages: Record<string, { version: string }>
    }
    const [major, minor, patch] = parts(lock.packages['node_modules/electron'].version)
    expect(major).toBe(45)
    expect(minor > 8 || (minor === 8 && patch >= 2)).toBe(true)
  })
  it('asks for it in package.json', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
      devDependencies: Record<string, string>
    }
    const [major, minor, patch] = parts(pkg.devDependencies.electron)
    expect(major).toBe(45)
    expect(minor > 8 || (minor === 8 && patch >= 2)).toBe(true)
  })
})