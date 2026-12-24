import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * A ratchet for the tab strip (audit #150): TabStrip.tsx must not grow back.
 * It keeps the drawing and the gesture that carries and tears off a tab. A tab
 * from another window lives in useIncomingTabHover.ts, telling main where the
 * strip is (and the scroll to the active tab) in useStripReport.ts. New strip
 * code goes in a file of its own. When TabStrip.tsx shrinks, lower LINES to
 * the new count.
 */
const LINES = 931
const SLACK = 50

/** The two hooks the split made, so they cannot become the next big files. */
const MOVED: Array<[file: string, lines: number]> = [
  ['useIncomingTabHover.ts', 90],
  ['useStripReport.ts', 103]
]

function lineCount(file: string): number {
  const text = readFileSync(join(__dirname, file), 'utf8')
  return text.split('\n').length - (text.endsWith('\n') ? 1 : 0)
}

describe('TabStrip.tsx size', () => {
  it(`stays within ${SLACK} lines of ${LINES}`, () => {
    expect(lineCount('TabStrip.tsx')).toBeLessThanOrEqual(LINES + SLACK)
  })

  it.each(MOVED)('%s stays within %i lines plus the slack', (file, lines) => {
    expect(lineCount(file)).toBeLessThanOrEqual(lines + SLACK)
  })
})
