import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'

// The search service's script, run for real against a Program Files of this
// test's own (ProgramW6432), with -NoElevation: it never prompts, and without
// administrator rights it stops before it changes anything. No service exists
// for these paths, so an elevated run (CI) removes the test's folder alone.

const SCRIPT = resolve(__dirname, '../../build/indexer/service.ps1')
const powershell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32\\WindowsPowerShell\\v1.0\\powershell.exe')

let root = ''
const run = (action: string): { ok: boolean; said: string } => {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^programw6432$/i.test(k)))
  const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT]
  try {
    const said = execFileSync(
      powershell,
      [...args, '-Action', action, '-InstallDirectory', join(root, 'app'), '-NoElevation'],
      { windowsHide: true, encoding: 'utf8', stdio: 'pipe', env: { ...env, ProgramW6432: join(root, 'programs') } }
    )
    return { ok: true, said }
  } catch (e) {
    return { ok: false, said: String((e as { stderr?: string }).stderr).replace(/\s+/g, ' ') }
  }
}

interface Plan {
  directory: string
  executable: string
  instance: string
  installDirectory: string
}
const plan = (): Plan => {
  const p = JSON.parse(run('Plan').said) as Plan
  // The safety of every test below: the script looks nowhere but here.
  expect(p.directory.startsWith(join(root, 'programs'))).toBe(true)
  return p
}

/** Past every ownership check: gone, or stopped for want of rights alone. */
const letThrough = (p: Plan): void => {
  const r = run('Uninstall')
  if (r.ok) expect(existsSync(p.directory)).toBe(false)
  else expect(r.said).toContain('Administrator rights are required')
}

describe.skipIf(process.platform !== 'win32')('removing the search service', () => {
  beforeEach(() => {
    root = realpathSync.native(mkdtempSync(join(tmpdir(), 'prism-service-')))
    mkdirSync(join(root, 'app'))
  })

  it('goes on when a setup stopped half way left no ownership record', () => {
    const p = plan()
    mkdirSync(p.directory, { recursive: true })
    letThrough(p)
  }, 60_000)

  it('goes on when the record cannot be read, or the engine is missing or changed', () => {
    const p = plan()
    mkdirSync(p.directory, { recursive: true })
    writeFileSync(join(p.directory, 'owner.json'), '{ "inst')
    letThrough(p)
    mkdirSync(p.directory, { recursive: true })
    writeFileSync(join(p.directory, 'owner.json'), JSON.stringify(p))
    letThrough(p)
    mkdirSync(p.directory, { recursive: true })
    writeFileSync(join(p.directory, 'owner.json'), JSON.stringify(p))
    writeFileSync(p.executable, 'not the pinned engine')
    letThrough(p)
  }, 60_000)

  it('still refuses a folder another installation owns, and a setup over a broken one', () => {
    const p = plan()
    mkdirSync(p.directory, { recursive: true })
    expect(run('Install').said).toContain('ownership marker is missing')
    writeFileSync(join(p.directory, 'owner.json'), JSON.stringify({ ...p, installDirectory: 'c:\\other' }))
    const r = run('Uninstall')
    expect(r.ok).toBe(false)
    expect(r.said).toContain('does not match this installation')
    expect(existsSync(p.directory)).toBe(true)
  }, 60_000)
})
