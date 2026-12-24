import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// "Extract here" hands main a folder to write to. At a drive root that is
// "D:\", which `folderOf` answers and `parentDir` ("D:") does not. The two
// callers are hooks with no harness of their own, so their source is read.
describe('Extract here', () => {
  it.each(['archive/useArchiveVerbs.ts', 'browse/useArchiveActions.tsx'])('%s names its folder with folderOf', (file) => {
    const src = readFileSync(join(__dirname, '../components', file), 'utf8')
    expect(src).toContain('folderOf(')
    expect(src).not.toMatch(/\bparentDir\b/)
  })
})
