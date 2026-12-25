import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { beforeEach, describe, expect, it } from 'vitest'
import { landingDir, unwrapSingleFolder } from './extractLanding'

// Where an extraction lands (audit #143, 2026-12-24), on real folders: until
// it left ipc/archive.ts only the e2e could reach it.

let parent: string
beforeEach(() => {
  parent = mkdtempSync(join(tmpdir(), 'prism-landing-'))
})

/** `name`, `name (2)` ... `name (last)`, all taken. */
function take(name: string, last: number): void {
  mkdirSync(join(parent, name))
  for (let n = 2; n <= last; n += 1) mkdirSync(join(parent, `${name} (${n})`))
}

describe('the landing folder', () => {
  it('is named after the archive, without its extension, and is not made yet', async () => {
    expect(await landingDir('C:\\x\\Photos 2026.v2.zip', parent)).toBe(join(parent, 'Photos 2026.v2'))
    expect(readdirSync(parent)).toEqual([])
  })

  it('has a name even when the archive is only an extension', async () => {
    expect(await landingDir('C:\\x\\.zip', parent)).toBe(join(parent, 'extracted'))
  })

  it('steps past a name that is taken, by a folder or by a file', async () => {
    mkdirSync(join(parent, 'a'))
    expect(await landingDir('C:\\x\\a.zip', parent)).toBe(join(parent, 'a (2)'))
    writeFileSync(join(parent, 'a (2)'), 'a file')
    expect(await landingDir('C:\\x\\a.zip', parent)).toBe(join(parent, 'a (3)'))
  })

  it('stops at 99: the last free name is used, and past it the answer is a taken one', async () => {
    take('a', 98)
    expect(await landingDir('C:\\x\\a.zip', parent)).toBe(join(parent, 'a (99)'))
    mkdirSync(join(parent, 'a (99)'))
    // Taken, so whoever asked has to look before using it (extractAll does).
    expect(await landingDir('C:\\x\\a.zip', parent)).toBe(join(parent, 'a (99)'))
  })
})

describe('the one-folder rule', () => {
  let wrapper: string
  beforeEach(() => {
    wrapper = join(parent, 'wrapper')
    mkdirSync(wrapper)
  })

  it('hands a single folder up to the parent and removes the wrapper', async () => {
    mkdirSync(join(wrapper, 'Album', 'cd1'), { recursive: true })
    writeFileSync(join(wrapper, 'Album', 'cd1', 'one.txt'), 'one')
    expect(await unwrapSingleFolder(wrapper, parent)).toBe(join(parent, 'Album'))
    expect(readdirSync(parent)).toEqual(['Album'])
    expect(readFileSync(join(parent, 'Album', 'cd1', 'one.txt'), 'utf8')).toBe('one')
  })

  it('never merges into a folder that has the name: it lands as "name (2)"', async () => {
    mkdirSync(join(parent, 'Album'))
    writeFileSync(join(parent, 'Album', 'mine.txt'), 'mine')
    mkdirSync(join(wrapper, 'Album'))
    writeFileSync(join(wrapper, 'Album', 'new.txt'), 'new')
    expect(await unwrapSingleFolder(wrapper, parent)).toBe(join(parent, 'Album (2)'))
    expect(readdirSync(join(parent, 'Album'))).toEqual(['mine.txt'])
    expect(readdirSync(join(parent, 'Album (2)'))).toEqual(['new.txt'])
  })

  it('keeps a wrapper with several items as it is', async () => {
    mkdirSync(join(wrapper, 'Album'))
    writeFileSync(join(wrapper, 'readme.txt'), 'hi')
    expect(await unwrapSingleFolder(wrapper, parent)).toBe(wrapper)
    expect(readdirSync(wrapper).sort()).toEqual(['Album', 'readme.txt'])
  })

  it('keeps a wrapper with one file, or with nothing', async () => {
    expect(await unwrapSingleFolder(wrapper, parent)).toBe(wrapper)
    writeFileSync(join(wrapper, 'only.txt'), 'hi')
    expect(await unwrapSingleFolder(wrapper, parent)).toBe(wrapper)
    expect(readdirSync(wrapper)).toEqual(['only.txt'])
  })

  it('answers the wrapper when it cannot be read', async () => {
    const gone = join(parent, 'gone')
    expect(await unwrapSingleFolder(gone, parent)).toBe(gone)
  })
})
