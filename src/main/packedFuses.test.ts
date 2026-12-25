import { readFileSync } from 'fs'
import { resolve } from 'path'
import { describe, expect, it } from 'vitest'

/**
 * THE PACKED APP'S FUSES (electron-builder.yml): Prism.exe is Prism and nothing
 * else. electron-builder sets them after `afterPack`, so tools/check-packed.mjs
 * cannot read them; look at a packed one with
 * `npx @electron/fuses read --app dist/win-unpacked/Prism.exe`.
 */
describe('the packed app', () => {
  it('ships with its fuses set', () => {
    const yml = readFileSync(resolve(__dirname, '../../electron-builder.yml'), 'utf8').replace(/\r/g, '')
    const block = /^electronFuses:\n((?: {2}.*\n)+)/m.exec(yml)?.[1] ?? ''
    const fuses = Object.fromEntries([...block.matchAll(/^ {2}(\w+): (true|false)$/gm)].map((m) => [m[1], m[2] === 'true']))
    expect(fuses).toEqual({
      runAsNode: false,
      enableNodeOptionsEnvironmentVariable: false,
      enableNodeCliInspectArguments: false,
      enableEmbeddedAsarIntegrityValidation: true,
      onlyLoadAppFromAsar: true
    })
    // The integrity value itself is made by the build unless told not to.
    expect(yml).not.toMatch(/disableAsarIntegrity|^asar: false/m)
  })
})
