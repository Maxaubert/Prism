import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * A ratchet (audit #143, 2026-12-24), like `../indexSize.test.ts`: ipc/archive.ts
 * holds the archive handlers, their path checks and their dialogs. Where an
 * extraction lands is `extractLanding.ts`, what it writes and takes back is
 * `extractService.ts`. When a file shrinks again, lower its count.
 */
const SLACK = 50
const FILES: Array<[file: string, lines: number]> = [
  ['archive.ts', 573],
  [join('..', 'extractService.ts'), 329]
]

function lineCount(file: string): number {
  const text = readFileSync(join(__dirname, file), 'utf8')
  return text.split('\n').length - (text.endsWith('\n') ? 1 : 0)
}

describe('src/main/ipc/archive.ts size', () => {
  it.each(FILES)('%s stays within %i lines plus the slack', (file, lines) => {
    expect(lineCount(file)).toBeLessThanOrEqual(lines + SLACK)
  })
})
