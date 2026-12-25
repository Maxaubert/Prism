import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * A ratchet for the e2e (audit #55, 2026-12-24): run.mjs was one file of 31,263
 * lines. A scenario goes in tools/e2e/scenarios/<area>.mjs, a helper that more
 * than one area uses in tools/e2e/harness.mjs, and run.mjs keeps the order. An
 * area that reaches the limit is split into two.
 */
const RUN_MAX = 1000
const AREA_MAX = 4000
const HARNESS_LINES = 1246
const HARNESS_SLACK = 150

const E2E = join(import.meta.dirname, '..', 'e2e')
const read = (file) => readFileSync(join(E2E, file), 'utf8')
const AREAS = readdirSync(join(E2E, 'scenarios')).map((file) => `scenarios/${file}`)

function lineCount(file) {
  const text = read(file)
  return text.split('\n').length - (text.endsWith('\n') ? 1 : 0)
}

describe('the e2e files', () => {
  it(`run.mjs stays under ${RUN_MAX} lines`, () => {
    expect(lineCount('run.mjs')).toBeLessThan(RUN_MAX)
  })

  it(`harness.mjs stays within ${HARNESS_SLACK} lines of ${HARNESS_LINES}`, () => {
    expect(lineCount('harness.mjs')).toBeLessThanOrEqual(HARNESS_LINES + HARNESS_SLACK)
  })

  it.each(AREAS)(`%s stays within ${AREA_MAX} lines`, (file) => {
    expect(lineCount(file)).toBeLessThanOrEqual(AREA_MAX)
  })

  // In one file, lint named a scenario nobody ran (an unused function). An
  // export is never unused, so this keeps that check.
  it('run.mjs runs every scenario exactly once', () => {
    const written = AREAS.flatMap((file) =>
      [...read(file).matchAll(/^(?:export )?(?:async )?function (\w+Scenario)\(/gm)].map((m) => m[1])
    )
    const ran = [...read('run.mjs').matchAll(/^\s*await run\((\w+)/gm)].map((m) => m[1])
    expect(written.length).toBeGreaterThan(0)
    expect(ran.toSorted()).toEqual(written.toSorted())
  })
})
