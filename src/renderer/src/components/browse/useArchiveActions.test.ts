import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ArchiveMeta } from '@shared/types'
import { useArchiveActions, type ArchiveActionDeps } from './useArchiveActions'

// The password question's store has no server snapshot, and none is asked here.
vi.mock('../../lib/archiveQuestion', () => ({ useArchiveQuestionUp: () => false, askArchivePassword: vi.fn() }))

afterEach(() => vi.unstubAllGlobals())

function actions(): ReturnType<typeof useArchiveActions> {
  const noop = (): void => {}
  const deps = { navigate: noop, openNewTab: noop, openMember: noop, refresh: noop, noteUndo: noop, outside: {} }
  let result!: ReturnType<typeof useArchiveActions>
  function Probe(): null {
    result = useArchiveActions(deps as unknown as ArchiveActionDeps)
    return null
  }
  renderToStaticMarkup(createElement(Probe))
  return result
}

describe('the empty space of a folder inside a zip', () => {
  it.each([
    ['Extract here', 'C:\\d', false],
    ['Extract to...', null, false],
    ['Extract here', 'C:\\d', true]
  ])('%s takes everything the list shows (%s, nested %s)', async (label, dest, nested) => {
    const archiveExtractTo = vi.fn(async () => ({ ok: true, paths: [] }))
    const archiveExtractMembersTo = vi.fn(async () => ({ ok: true, paths: [] }))
    vi.stubGlobal('window', { prism: { archiveExtractTo, archiveExtractMembersTo } })
    const meta = {
      container: 'C:\\d\\z.zip',
      outer: 'C:\\d\\z.zip',
      base: 'C:\\d\\z.zip',
      inner: 'docs',
      nested,
      readOnly: false,
      display: 'z.zip'
    } as unknown as ArchiveMeta
    const rows = ['C:\\d\\z.zip\\docs\\sub', 'C:\\d\\z.zip\\docs\\a.txt']
    const menu = actions().menu({ entry: null, rows }, meta, 'C:\\d\\z.zip\\docs') ?? []
    const row = menu.find((m) => m.label?.toString().replace('\u2026', '...').startsWith(label))
    row?.onPick?.()
    await new Promise((r) => setTimeout(r, 0))
    const call = [...archiveExtractTo.mock.calls, ...archiveExtractMembersTo.mock.calls] as unknown[][]
    expect(call).toHaveLength(1)
    expect(call[0]).toContainEqual(['docs/sub', 'docs/a.txt'])
    if (dest) expect(call[0]).toContain(dest)
  })
})
