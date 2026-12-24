import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { powershellExe } from './systemBin'
import { handoffCommand } from './update'

vi.mock('electron', () => ({ app: { getVersion: () => '0.7.0', isPackaged: false } }))

describe('the hand-off to the installer', () => {
  it('installs, starts the new build, then removes the download and nothing else', () => {
    // Both kinds of quote PowerShell reads as one, and a wildcard.
    const base = mkdtempSync(join(tmpdir(), "o'b\u2019r [x] "))
    const dir = join(base, 'prism-update-abc')
    const beside = join(base, 'prism-update-abd')
    for (const d of [dir, beside]) mkdirSync(d)
    const file = join(dir, 'Prism-Setup.exe')
    writeFileSync(file, 'x')
    // The real PowerShell with Start-Process stubbed: nothing is started.
    const stub = 'function Start-Process { param([switch]$Wait, $FilePath, $ArgumentList) [Console]::Out.WriteLine("$Wait|$(Test-Path -LiteralPath $FilePath)|$ArgumentList") }; '
    const said = execFileSync(
      powershellExe(),
      ['-NoProfile', '-NonInteractive', '-Command', stub + handoffCommand(file, dir, process.execPath)],
      { windowsHide: true, encoding: 'utf8' }
    )
    expect(said.trim().split(/\r?\n/)).toEqual(['True|True|/S', 'False|True|'])
    expect(existsSync(dir)).toBe(false)
    expect(existsSync(beside)).toBe(true)
  }, 30_000)
})
