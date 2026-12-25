import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * The icon scripts write two files that are checked in: the installer's
 * association lines (`gen_assoc.py`) and `iconPaths.ts` (`svg.py`). Running
 * one again must give back the file that is there, or the next run silently
 * drops whatever was added by hand.
 */
const text = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n')
const nsh = text('build/installer/assoc.nsh')
const paths = text('src/renderer/src/lib/iconPaths.ts')
const extmap = text('tools/icons/extmap.py')
const exportsOf = (src) => [...src.matchAll(/^export (?:const|type) (\w+)/gm)].map((m) => m[1])

/** The scripts need Python with Pillow; a machine without it runs the text checks only. */
const python = (args) => spawnSync('python', ['-B', ...args], { encoding: 'utf8', windowsHide: true, maxBuffer: 1 << 26 })
const canDraw = python(['-c', 'import PIL']).status === 0

describe('the icon scripts know every file type', () => {
  it('extmap.py reads every extension set fileKind.ts has', () => {
    const sets = [...text('src/shared/fileKind.ts').matchAll(/^const (\w+) = new Set\(\[\s*(?:\/\/.*\s*|\.\.\.\w+,\s*)*'\./gm)].map((m) => m[1])
    expect(sets).toContain('TEXT')
    const groups = /GROUPS = \{([\s\S]*?)\n\}/.exec(extmap)[1]
    for (const s of sets) expect(groups, s).toContain(`"${s}":`)
  })

  it('an extension that borrows another icon in the installer is listed in ICON_AS', () => {
    const listed = Object.fromEntries(
      [.../ICON_AS = \{(.*?)\}/.exec(extmap)[1].matchAll(/"(\w+)": "(\w+)"/g)].map((m) => [m[1], m[2]])
    )
    const icon = new Map([...nsh.matchAll(/PRISM_PROGID "([^"]+)" "[^"]*" "([^"]+)"/g)].map((m) => [m[1], m[2]]))
    const borrowed = {}
    for (const [, ext, id] of nsh.matchAll(/PRISM_EXT "([^"]+)" "([^"]+)"/g)) if (icon.get(id) !== ext) borrowed[ext] = icon.get(id)
    expect(listed).toEqual(borrowed)
  })

  it('svg.py writes every export iconPaths.ts has', () => {
    const svg = text('tools/icons/svg.py')
    for (const name of exportsOf(paths)) expect(svg, name).toMatch(new RegExp(`export (const|type) ${name}\\b`))
  })
})

describe.skipIf(!canDraw)('running an icon script again changes nothing', () => {
  it('gen_assoc.py gives back assoc.nsh', () => {
    const r = python(['tools/icons/gen_assoc.py', '--stdout'])
    expect(r.stderr).toBe('')
    expect(r.stdout.replace(/\r\n/g, '\n') === nsh).toBe(true)
  }, 30_000)

  it('svg.py gives back the same exports', () => {
    const r = python(['tools/icons/svg.py', '--stdout'])
    expect(r.stderr).toBe('')
    expect(exportsOf(r.stdout)).toEqual(exportsOf(paths))
  }, 30_000)
})
