import { readFileSync, readdirSync } from 'fs'
import { join, resolve } from 'path'
import { describe, expect, it } from 'vitest'

/**
 * THE PRELOAD RUNS IN THE SANDBOX (windowFactory.ts, `sandbox: true`). It has
 * no Node there: no modules, no `Buffer`, and of `electron` only the parts
 * below (measured, Electron 45). A name that is missing throws only when it is
 * reached, so it is held here.
 */
const ROOT = resolve(__dirname, '../..')
const DIRS = ['src/preload', 'packages/term-core/preload']
const ELECTRON = ['contextBridge', 'crashReporter', 'ipcRenderer', 'nativeImage', 'sharedTexture', 'webFrame', 'webUtils']

const files = DIRS.flatMap((d) =>
  readdirSync(join(ROOT, d))
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.endsWith('.d.ts'))
    .map((f) => join(d, f))
)
const code = (f: string): string =>
  readFileSync(join(ROOT, f), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')

describe('the preload keeps to what the sandbox has', () => {
  it('and the window and its preview window both ask for it', () => {
    for (const f of ['src/main/windowFactory.ts', 'src/main/previewWindow.ts'])
      expect(code(f).match(/\bsandbox: \w+/g), f).toEqual(['sandbox: true'])
  })

  it('has files to check', () => expect(files.length).toBeGreaterThan(1))

  it.each(files)('%s', (f) => {
    const src = code(f)
    expect(src.match(/\b(Buffer|setImmediate|__dirname|__filename|require)\b/g) ?? []).toEqual([])
    const imports = [...src.matchAll(/^import (type )?([^;]*?) from '([^']+)'/gm)].filter((m) => !m[1])
    for (const [, , names, from] of imports) {
      if (from === 'electron')
        for (const n of names.replace(/[{}]/g, '').split(',').map((x) => x.trim()).filter((x) => x && !x.startsWith('type ')))
          expect(ELECTRON, `electron's ${n}`).toContain(n)
      // Everything else is bundled in: Prism's own shared code only.
      else expect(from).toMatch(/^(@shared\/|\.\.?\/|prism-term-core\/)/)
    }
  })
})
