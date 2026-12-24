import { describe, expect, it, vi } from 'vitest'
import { redoEntry, undoEntry, type UndoOps } from './undoApply'
import type { RestoreOutcome } from '@shared/ipcTypes'

// Main's modules import it, and the real package downloads its program when a
// machine has none (the GitHub runner), inside the test's own time.
vi.mock('electron', () => ({}))

// The inverse table, driven with fakes: what each undo and redo asks for, in
// what order, and the entry it hands back corrected.
function fakeOps(over: Partial<UndoOps['prism']> = {}): UndoOps & { calls: string[] } {
  const calls: string[] = []
  const log =
    (name: string, answer: unknown) =>
    async (...args: unknown[]): Promise<never> => {
      calls.push(`${name} ${JSON.stringify(args)}`)
      return answer as never
    }
  return {
    calls,
    move: vi.fn(async (paths: string[], dest: string) => {
      calls.push(`move ${JSON.stringify([paths, dest])}`)
      return paths.map((p) => ({ from: p, to: `${dest}\\${p.split('\\').pop()} (2)` }))
    }),
    rename: vi.fn(async (path: string, name: string) => {
      calls.push(`rename ${JSON.stringify([path, name])}`)
      return `C:\\d\\${name}`
    }),
    refresh: vi.fn(() => void calls.push('refresh')),
    fail: vi.fn((m: string) => void calls.push(`fail ${m}`)),
    prism: {
      restoreFromBin: log('restore', true),
      swapFromBin: log('swap', true),
      trashFile: log('trash', true),
      binIfEmpty: log('binIfEmpty', 'binned'),
      archiveDelete: log('archiveDelete', true),
      duplicateFile: log('duplicate', 'C:\\d\\a - Copy.txt'),
      newFolder: log('newFolder', 'C:\\d\\New folder'),
      archiveAdd: log('archiveAdd', { added: [{ src: 'C:\\d\\a.txt', entry: 'a (2).txt' }] }),
      ...over
    } as UndoOps['prism']
  }
}

describe('undoEntry', () => {
  it('moves each item back beside its old place, then restores what it replaced', async () => {
    const ops = fakeOps()
    const back = await undoEntry(
      {
        kind: 'move',
        items: [{ from: 'C:\\a\\x.txt', to: 'C:\\b\\x.txt' }],
        replaced: ['C:\\b\\old']
      },
      ops
    )
    expect(ops.calls).toEqual([
      'move [["C:\\\\b\\\\x.txt"],"C:\\\\a"]',
      'restore [["C:\\\\b\\\\old"]]',
      'refresh'
    ])
    // corrected to where it really landed, and nothing left to restore
    expect(back).toEqual({
      kind: 'move',
      items: [{ from: 'C:\\a\\x.txt (2)', to: 'C:\\b\\x.txt' }],
      replaced: undefined
    })
  })

  it('names a drive root with its separator: a bare "D:" is another folder to Windows', async () => {
    const ops = fakeOps()
    await undoEntry({ kind: 'move', items: [{ from: 'D:\\x.txt', to: 'C:\\b\\x.txt' }] }, ops)
    await redoEntry({ kind: 'move', items: [{ from: 'C:\\b\\x.txt', to: 'D:\\x.txt' }] }, ops)
    await redoEntry({ kind: 'mkdir', path: 'D:\\New folder' }, ops)
    expect(ops.calls.filter((c) => /^(move|newFolder)/.test(c))).toEqual([
      'move [["C:\\\\b\\\\x.txt"],"D:\\\\"]',
      'move [["C:\\\\b\\\\x.txt"],"D:\\\\"]',
      'newFolder ["D:\\\\","New folder"]'
    ])
  })

  it('renames back and keeps the name it got', async () => {
    const ops = fakeOps()
    const back = await undoEntry({ kind: 'rename', from: 'C:\\d\\a.txt', to: 'C:\\d\\b.txt' }, ops)
    expect(ops.rename).toHaveBeenCalledWith('C:\\d\\b.txt', 'a.txt')
    expect(back).toEqual({
      kind: 'rename',
      from: 'C:\\d\\a.txt',
      to: 'C:\\d\\b.txt',
      replaced: undefined
    })
  })

  it('says so when Windows will not give binned files back', async () => {
    const ops = fakeOps({ restoreFromBin: async () => false })
    await undoEntry({ kind: 'trash', paths: ['C:\\d\\a.txt'] }, ops)
    expect(ops.fail).toHaveBeenCalledWith(
      'Windows would not give those back. They may have been emptied from the Recycle Bin.'
    )
  })

  it('leaves a new folder that has something in it', async () => {
    const ops = fakeOps({ binIfEmpty: async () => 'not-empty' as const })
    await undoEntry({ kind: 'mkdir', path: 'C:\\d\\New folder' }, ops)
    expect(ops.fail).toHaveBeenCalledWith(
      'That folder has something in it now, so it was left where it is.'
    )
  })

  it('takes members out of a zip and counts the ones that stuck', async () => {
    const ops = fakeOps({ archiveDelete: async (_zip: string, e: string) => e !== 'b' })
    await undoEntry(
      {
        kind: 'archive-in',
        zip: 'C:\\z.zip',
        dest: '',
        items: [
          { src: 'C:\\a', entry: 'a', binned: true },
          { src: 'C:\\b', entry: 'b', binned: true }
        ]
      },
      ops
    )
    expect(ops.fail).toHaveBeenCalledWith('1 of 2 could not be taken back out of the archive.')
  })
})

describe('redoEntry', () => {
  it('asks the source for another copy and remembers the new one', async () => {
    const ops = fakeOps()
    const again = await redoEntry({ kind: 'duplicate', source: 'C:\\d\\a.txt', path: 'old' }, ops)
    expect(again).toEqual({
      kind: 'duplicate',
      source: 'C:\\d\\a.txt',
      path: 'C:\\d\\a - Copy.txt'
    })
  })

  it('makes the folder again under the name it gets', async () => {
    const ops = fakeOps()
    const again = await redoEntry({ kind: 'mkdir', path: 'C:\\d\\Stuff' }, ops)
    expect(ops.calls[0]).toBe('newFolder ["C:\\\\d","Stuff"]')
    expect(again).toEqual({ kind: 'mkdir', path: 'C:\\d\\New folder' })
  })

  it('bins only the originals that landed in the zip', async () => {
    const ops = fakeOps()
    const again = await redoEntry(
      {
        kind: 'archive-in',
        zip: 'C:\\z.zip',
        dest: '',
        items: [
          { src: 'C:\\d\\a.txt', entry: 'a.txt', binned: true },
          { src: 'C:\\d\\b.txt', entry: 'b.txt', binned: true }
        ]
      },
      ops
    )
    expect(ops.calls.filter((c) => c.startsWith('trash'))).toEqual(['trash ["C:\\\\d\\\\a.txt"]'])
    expect(again).toMatchObject({
      items: [{ src: 'C:\\d\\a.txt', entry: 'a (2).txt', binned: true }]
    })
  })

  it('a refused archive write moves nothing', async () => {
    const ops = fakeOps({ archiveAdd: async () => 'failed' as const })
    expect(
      await redoEntry(
        { kind: 'archive-in', zip: 'z', dest: '', items: [{ src: 'a', entry: 'a', binned: true }] },
        ops
      )
    ).toBeUndefined()
    expect(ops.fail).toHaveBeenCalledWith(
      'That archive could not be written, so nothing was moved into it.'
    )
  })
})

describe('what an undo or redo puts back is marked (#101)', () => {
  const landing = (): UndoOps & { calls: string[]; landed: string[][] } => {
    const ops = fakeOps() as UndoOps & { calls: string[]; landed: string[][] }
    ops.landed = []
    ops.land = (paths) => void ops.landed.push([...paths])
    return ops
  }
  it('an undone move marks where each item came back to', async () => {
    const ops = landing()
    await undoEntry({ kind: 'move', items: [{ from: 'C:\\a\\x.txt', to: 'C:\\b\\x.txt' }] }, ops)
    expect(ops.landed).toEqual([['C:\\a\\x.txt (2)']])
  })
  it('an undone rename and an undone delete mark what came back', async () => {
    const ops = landing()
    await undoEntry({ kind: 'rename', from: 'C:\\d\\old.txt', to: 'C:\\d\\new.txt' }, ops)
    await undoEntry({ kind: 'trash', paths: ['C:\\d\\gone.txt'] }, ops)
    expect(ops.landed).toEqual([['C:\\d\\old.txt'], ['C:\\d\\gone.txt']])
  })
  it('a redone move, duplicate and new folder mark what they made', async () => {
    const ops = landing()
    await redoEntry({ kind: 'move', items: [{ from: 'C:\\a\\x.txt', to: 'C:\\b\\x.txt' }] }, ops)
    await redoEntry({ kind: 'duplicate', source: 'C:\\d\\a.txt', path: 'C:\\d\\a - Copy.txt' }, ops)
    await redoEntry({ kind: 'mkdir', path: 'C:\\d\\New folder' }, ops)
    expect(ops.landed).toEqual([['C:\\b\\x.txt (2)'], ['C:\\d\\a - Copy.txt'], ['C:\\d\\New folder']])
  })
  // A failed item never came back, so marking its old path would make the
  // list wait the whole LAND_MARK_MS for a row that is not coming.
  it('an undo or redo of a move marks only the items that really moved', async () => {
    const ops = landing()
    ops.move = vi.fn(async (paths: string[], dest: string) =>
      paths[0].includes('stuck')
        ? []
        : paths.map((p) => ({ from: p, to: `${dest}\\${p.split('\\').pop()}` }))
    )
    const items = [
      { from: 'C:\\a\\x.txt', to: 'C:\\b\\x.txt' },
      { from: 'C:\\a\\stuck.txt', to: 'C:\\b\\stuck.txt' }
    ]
    const back = await undoEntry({ kind: 'move', items }, ops)
    await redoEntry({ kind: 'move', items }, ops)
    expect(ops.landed).toEqual([['C:\\a\\x.txt'], ['C:\\b\\x.txt']])
    // The entry still names the stuck item where it is, as before.
    expect(back && back.kind === 'move' ? back.items : null).toEqual(items)
  })
})

// RESTORE FROM THE BIN VIEW (Recycle Bin, D18): the mirror of `trash`. Undo
// puts what was restored back in the bin; redo restores it again.
describe('unbin', () => {
  const entry = { kind: 'unbin' as const, paths: ['C:\\d\\a.txt', 'C:\\d\\b.txt'] }
  const outcome = (over: Partial<RestoreOutcome> = {}): RestoreOutcome => ({
    ok: true,
    restored: entry.paths,
    left: [],
    cancelled: false,
    ...over
  })

  it('undo sends each restored path back to the bin, in order', async () => {
    const ops = fakeOps()
    await undoEntry(entry, ops)
    expect(ops.calls).toEqual([
      'trash ["C:\\\\d\\\\a.txt"]',
      'trash ["C:\\\\d\\\\b.txt"]',
      'refresh'
    ])
    expect(ops.fail).not.toHaveBeenCalled()
  })

  it('undo says so when an item could not go back to the bin, and counts the ones that did', async () => {
    const ops = fakeOps({ trashFile: async (p: string) => !p.endsWith('b.txt') })
    await undoEntry(entry, ops)
    expect(ops.fail).toHaveBeenCalledWith('1 of 2 could not be moved back to the Recycle Bin.')
  })

  it('Cancel partway: what went back waits in the redo, the rest stays to undo', async () => {
    const stop = new AbortController()
    const ops = fakeOps({
      trashFile: async () => {
        stop.abort()
        return true
      }
    })
    ops.signal = stop.signal
    const stopped = vi.fn()
    ops.stopped = stopped
    await undoEntry(entry, ops)
    expect(stopped).toHaveBeenCalledWith(
      { kind: 'unbin', paths: ['C:\\d\\a.txt'] },
      { kind: 'unbin', paths: ['C:\\d\\b.txt'] }
    )
  })

  it('redo restores the same paths as a job and marks where they land', async () => {
    const ops = fakeOps()
    const landed: string[][] = []
    ops.land = (p) => void landed.push([...p])
    const asked: string[][] = []
    ops.restoreJob = async (paths) => {
      asked.push(paths)
      return outcome()
    }
    await redoEntry(entry, ops)
    expect(asked).toEqual([entry.paths])
    expect(landed).toEqual([entry.paths])
    expect(ops.fail).not.toHaveBeenCalled()
  })

  it('redo says the existing emptied text when Windows would not give them back', async () => {
    const ops = fakeOps()
    ops.restoreJob = async () => outcome({ ok: false, restored: [], left: entry.paths })
    await redoEntry(entry, ops)
    expect(ops.fail).toHaveBeenCalledWith(
      'Windows would not give those back. They may have been emptied from the Recycle Bin.'
    )
  })

  it('redo cut short by Cancel reports what came back and what did not', async () => {
    const ops = fakeOps()
    ops.restoreJob = async () =>
      outcome({ ok: false, restored: [entry.paths[0]], left: [entry.paths[1]], cancelled: true })
    const stopped = vi.fn()
    ops.stopped = stopped
    await redoEntry(entry, ops)
    expect(stopped).toHaveBeenCalledWith(
      { kind: 'unbin', paths: [entry.paths[0]] },
      { kind: 'unbin', paths: [entry.paths[1]] }
    )
  })

  it('redo without a job asks the plain restore', async () => {
    const ops = fakeOps()
    await redoEntry(entry, ops)
    expect(ops.calls[0]).toBe('restore [["C:\\\\d\\\\a.txt","C:\\\\d\\\\b.txt"]]')
  })
})

// A MOVE INSIDE A ZIP IS UNDOABLE (#70 D8; owner approved the spec "as
// recommended", 2026-11-01): undo moves each member back to its old folder
// under its old name, grouped by folder; redo moves them again.
describe('archive-move', () => {
  type Moved = Array<{ from: string; to: string }>
  const zipOps = (
    answer: (entries: string[], dest: string, names?: string[]) => unknown
  ): UndoOps & { calls: string[]; landed: string[][] } => {
    const ops = fakeOps({
      archiveMoveMembers: async (
        zip: string,
        entries: string[],
        dest: string,
        keepBoth?: boolean,
        names?: string[]
      ) => {
        ops.calls.push(`zipMove ${JSON.stringify([zip, entries, dest, keepBoth, names])}`)
        return answer(entries, dest, names) as never
      }
    }) as UndoOps & { calls: string[]; landed: string[][] }
    ops.landed = []
    ops.land = (paths) => void ops.landed.push([...paths])
    return ops
  }
  const moveBack = (
    entries: string[],
    dest: string,
    names?: string[]
  ): { moved: Moved; clashes: string[] } => ({
    moved: entries.map((e, i) => ({
      from: e,
      to: `${dest ? dest + '/' : ''}${names?.[i] ?? e.split('/').pop()}`
    })),
    clashes: []
  })

  it('undo puts each member back in its old folder under its old name, one call per folder', async () => {
    const ops = zipOps(moveBack)
    const back = await undoEntry(
      {
        kind: 'archive-move',
        zip: 'C:\\z.zip',
        base: 'C:\\z.zip',
        items: [
          { from: 'a.txt', to: 'docs/a (2).txt' },
          { from: 'img', to: 'docs/img' },
          { from: 'x/b.txt', to: 'docs/b.txt' }
        ]
      },
      ops
    )
    expect(ops.calls.filter((c) => c.startsWith('zipMove'))).toEqual([
      'zipMove ["C:\\\\z.zip",["docs/a (2).txt","docs/img"],"",true,["a.txt","img"]]',
      'zipMove ["C:\\\\z.zip",["docs/b.txt"],"x",true,["b.txt"]]'
    ])
    expect(ops.calls).toContain('refresh')
    expect(back).toMatchObject({
      items: [
        { from: 'a.txt', to: 'docs/a (2).txt' },
        { from: 'img', to: 'docs/img' },
        { from: 'x/b.txt', to: 'docs/b.txt' }
      ]
    })
    // What came back is marked where the Explorer shows it (#101).
    expect(ops.landed).toEqual([['C:\\z.zip\\a.txt', 'C:\\z.zip\\img', 'C:\\z.zip\\x\\b.txt']])
  })

  it('redo moves them again, under the names they had', async () => {
    const ops = zipOps(moveBack)
    const again = await redoEntry(
      {
        kind: 'archive-move',
        zip: 'C:\\z.zip',
        base: 'C:\\z.zip',
        items: [{ from: 'a.txt', to: 'docs/a (2).txt' }]
      },
      ops
    )
    expect(ops.calls[0]).toBe('zipMove ["C:\\\\z.zip",["a.txt"],"docs",true,["a (2).txt"]]')
    expect(again).toMatchObject({ items: [{ from: 'a.txt', to: 'docs/a (2).txt' }] })
    expect(ops.landed).toEqual([['C:\\z.zip\\docs\\a (2).txt']])
  })

  it('a member that is gone stays named where it was, and the undo says so', async () => {
    const ops = zipOps((entries, dest, names) =>
      moveBack(
        entries.filter((e) => e !== 'docs/gone.txt'),
        dest,
        names?.filter((n) => n !== 'gone.txt')
      )
    )
    const back = await undoEntry(
      {
        kind: 'archive-move',
        zip: 'C:\\z.zip',
        items: [
          { from: 'a.txt', to: 'docs/a.txt' },
          { from: 'gone.txt', to: 'docs/gone.txt' }
        ]
      },
      ops
    )
    expect(back).toMatchObject({
      items: [
        { from: 'a.txt', to: 'docs/a.txt' },
        { from: 'gone.txt', to: 'docs/gone.txt' }
      ]
    })
    expect(ops.fail).toHaveBeenCalledWith('1 of 2 could not be moved back inside the archive.')
  })

  it('an archive that refuses the write moves nothing and says so', async () => {
    const ops = zipOps(() => 'failed')
    await undoEntry(
      { kind: 'archive-move', zip: 'C:\\z.zip', items: [{ from: 'a.txt', to: 'docs/a.txt' }] },
      ops
    )
    expect(ops.fail).toHaveBeenCalledWith('1 of 1 could not be moved back inside the archive.')
    const redo = zipOps(() => 'encrypted')
    await redoEntry(
      { kind: 'archive-move', zip: 'C:\\z.zip', items: [{ from: 'a.txt', to: 'docs/a.txt' }] },
      redo
    )
    expect(redo.fail).toHaveBeenCalledWith('1 of 1 could not be moved again inside the archive.')
  })

  // THE REAL ZIP, WITH FOLDER ENTRIES (#70 review, 2026-11-01): Windows and
  // 7-Zip write one per folder (`docs/img/`). The worker's own move answers
  // here, so an empty folder left behind would show as "img (2)".
  it('a folder moved out of its folder in a zip with folder entries comes back under its own name', async () => {
    const { default: AdmZip } = await import('adm-zip')
    const { mkdtempSync } = await import('fs')
    const { tmpdir } = await import('os')
    const { join } = await import('path')
    const { moveMembers } = await import('../../../main/zipOps')
    const zip = new AdmZip()
    zip.addFile('docs/', Buffer.alloc(0))
    zip.addFile('docs/img/', Buffer.alloc(0))
    zip.addFile('docs/img/logo.png', Buffer.from([0x89, 0x50]))
    const file = join(mkdtempSync(join(tmpdir(), 'prism-undo-zip-')), 'w.zip')
    zip.writeZip(file)
    const ops = fakeOps({
      archiveMoveMembers: async (z: string, entries: string[], dest: string, keepBoth?: boolean, names?: string[]) =>
        moveMembers(z, entries, dest, keepBoth, names) as never
    })
    // The drag: img out to the zip's root.
    const r = await moveMembers(file, ['docs/img'], '')
    expect(r).toEqual({ moved: [{ from: 'docs/img', to: 'img' }], clashes: [] })
    const back = await undoEntry({ kind: 'archive-move', zip: file, items: [{ from: 'docs/img', to: 'img' }] }, ops)
    expect(back).toMatchObject({ items: [{ from: 'docs/img', to: 'img' }] })
    expect(ops.fail).not.toHaveBeenCalled()
    expect(
      new AdmZip(file)
        .getEntries()
        .map((e) => e.entryName)
        .sort()
    ).toEqual(['docs/', 'docs/img/', 'docs/img/logo.png'])
  })
})

describe('a step the bin or Windows refuses is said (audit #35)', () => {
  it('a redone delete keeps only what the bin took, and says what it left', async () => {
    const ops = fakeOps({ trashFile: async (p: string) => p !== 'C:\\d\\locked.docx' })
    const again = await redoEntry({ kind: 'trash', paths: ['C:\\d\\a.txt', 'C:\\d\\locked.docx'] }, ops)
    expect(again).toEqual({ kind: 'trash', paths: ['C:\\d\\a.txt'] })
    expect(ops.fail).toHaveBeenCalledWith(expect.stringContaining('1 of 2'))
  })
  it('a redone delete the bin took whole says nothing', async () => {
    const ops = fakeOps()
    expect(await redoEntry({ kind: 'trash', paths: ['C:\\d\\a.txt'] }, ops)).toBeUndefined()
    expect(ops.fail).not.toHaveBeenCalled()
  })
  it('an undone move or rename says when the replaced file would not come back', async () => {
    const ops = fakeOps({ restoreFromBin: async () => false })
    await undoEntry(
      { kind: 'move', items: [{ from: 'C:\\a\\x.txt', to: 'C:\\b\\x.txt' }], replaced: ['C:\\a\\x.txt'] },
      ops
    )
    expect(ops.fail).toHaveBeenCalledTimes(1)
    const ops2 = fakeOps({ restoreFromBin: async () => false })
    await undoEntry({ kind: 'rename', from: 'C:\\d\\a.txt', to: 'C:\\d\\b.txt', replaced: 'C:\\d\\b.txt' }, ops2)
    expect(ops2.fail).toHaveBeenCalledTimes(1)
  })
})

// A delete inside a zip is for good, so a member leaves it only when its
// original is on disk.
describe('undo of a move into a zip', () => {
  const entry = {
    kind: 'archive-in' as const,
    zip: 'C:\\z.zip',
    dest: '',
    items: [
      { src: 'C:\\d\\a.txt', entry: 'a.txt', binned: true },
      { src: 'C:\\d\\b.txt', entry: 'b.txt', binned: true }
    ]
  }
  const deletes = (ops: { calls: string[] }): string[] => ops.calls.filter((c) => c.startsWith('archiveDelete'))

  it('puts the originals back before it takes the members out', async () => {
    const ops = fakeOps()
    expect(await undoEntry(entry, ops)).toBeUndefined()
    expect(ops.calls.map((c) => c.split(' ')[0])).toEqual(['restore', 'archiveDelete', 'archiveDelete', 'refresh'])
    expect(ops.fail).not.toHaveBeenCalled()
  })

  it('an emptied bin leaves every member in the zip, and says so', async () => {
    const ops = fakeOps({ restoreFromBin: async () => false })
    await undoEntry(entry, ops)
    expect(deletes(ops)).toEqual([])
    expect(ops.fail).toHaveBeenCalledWith(
      '2 of 2 could not be put back from the Recycle Bin, so they are still in the archive.'
    )
  })

  it('takes out only the members whose original came back', async () => {
    const ops = fakeOps()
    ops.restoreJob = async () => ({ ok: false, restored: ['C:\\d\\b.txt'], left: ['C:\\d\\a.txt'], cancelled: false })
    const back = await undoEntry(entry, ops)
    expect(deletes(ops)).toEqual(['archiveDelete ["C:\\\\z.zip","b.txt","C:\\\\d\\\\b.txt"]'])
    expect(back).toEqual({ ...entry, items: [entry.items[1]] })
    expect(ops.fail).toHaveBeenCalledWith(expect.stringContaining('1 of 2 could not be put back'))
  })

  it('an original that never left is not asked of the bin', async () => {
    const ops = fakeOps()
    await undoEntry({ ...entry, items: [entry.items[0], { ...entry.items[1], binned: false }] }, ops)
    expect(ops.calls[0]).toBe('restore [["C:\\\\d\\\\a.txt"]]')
    expect(deletes(ops)).toHaveLength(2)
  })

  it('redo remembers which originals the bin took, and says what stayed', async () => {
    const ops = fakeOps({
      archiveAdd: async () => ({ added: entry.items.map(({ src, entry: e }) => ({ src, entry: e })), clashes: [], failed: [] }),
      trashFile: async (p: string) => p.endsWith('a.txt')
    })
    const again = await redoEntry(entry, ops)
    expect(again).toEqual({ ...entry, items: [entry.items[0], { ...entry.items[1], binned: false }] })
    expect(ops.fail).toHaveBeenCalledWith(expect.stringContaining('the original could not be moved to the Recycle Bin'))
  })

  it('a redo that adds nothing keeps the entry and says so', async () => {
    const ops = fakeOps({ archiveAdd: async () => ({ added: [], clashes: [], failed: ['C:\\d\\a.txt', 'C:\\d\\b.txt'] }) })
    expect(await redoEntry(entry, ops)).toBeUndefined()
    expect(ops.fail).toHaveBeenCalledWith('2 of 2 could not be added to the archive again.')
  })
})

describe('undo of a Restore that replaced a file', () => {
  const entry = { kind: 'unbin' as const, paths: ['C:\\d\\a.txt', 'C:\\d\\b.txt'], replaced: ['C:\\d\\a.txt'] }

  it('swaps the replaced ones and bins the rest; redo swaps and restores', async () => {
    const ops = fakeOps()
    expect(await undoEntry(entry, ops)).toBeUndefined()
    expect(ops.calls).toEqual(['swap ["C:\\\\d\\\\a.txt"]', 'trash ["C:\\\\d\\\\b.txt"]', 'refresh'])
    ops.calls.length = 0
    expect(await redoEntry(entry, ops)).toBeUndefined()
    expect(ops.calls).toEqual(['swap ["C:\\\\d\\\\a.txt"]', 'restore [["C:\\\\d\\\\b.txt"]]', 'refresh'])
  })

  it('says so when the replaced file is no longer in the bin', async () => {
    const ops = fakeOps({ swapFromBin: async () => false })
    expect(await undoEntry(entry, ops)).toEqual({ kind: 'unbin', paths: ['C:\\d\\b.txt'] })
    expect(ops.fail).toHaveBeenCalledWith(
      '1 of 2 could not be swapped back with the file it replaced, so it was left as it is.'
    )
  })

  it('Cancel keeps each part\u2019s own replaced file', async () => {
    const stop = new AbortController()
    const ops = fakeOps({ swapFromBin: async () => (stop.abort(), true) })
    ops.signal = stop.signal
    const stopped = vi.fn()
    ops.stopped = stopped
    await undoEntry(entry, ops)
    const parts = [
      { kind: 'unbin', paths: ['C:\\d\\a.txt'], replaced: ['C:\\d\\a.txt'] },
      { kind: 'unbin', paths: ['C:\\d\\b.txt'] }
    ]
    expect(stopped).toHaveBeenLastCalledWith(...parts)
    await redoEntry(entry, ops)
    expect(stopped).toHaveBeenLastCalledWith(null, entry)
  })

  // REAL FILES in a fake bin: both were binned from the same path, so asking
  // the bin for "that path" would give back the one just sent away.
  it('undo brings the replaced file back, and redo the restored one', async () => {
    const { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } = await import('fs')
    const { tmpdir } = await import('os')
    const { join } = await import('path')
    const { restoreItems } = await import('../../../main/binOps')
    const { swapFromBin } = await import('../../../main/binRestore')
    const { trashInto } = await import('../../../main/binTrash')
    const root = mkdtempSync(join(tmpdir(), 'prism-undo-bin-'))
    const bin = join(root, 'bin')
    const dir = join(root, 'd')
    mkdirSync(bin)
    mkdirSync(dir)
    const file = join(dir, 'a.txt')
    // The bin's clock is in milliseconds.
    const trash = async (p: string): Promise<void> => {
      await new Promise((r) => setTimeout(r, 5))
      await trashInto([bin], p)
    }
    writeFileSync(file, 'binned')
    await trash(file)
    writeFileSync(file, 'replaced')
    const r = await restoreItems(
      { dirs: async () => [bin], granted: () => true, trash },
      readdirSync(bin).filter((n) => n.startsWith('$R')).map((n) => join(bin, n)),
      'replace'
    )
    expect(readFileSync(file, 'utf8')).toBe('binned')
    const ops = fakeOps({ swapFromBin: (p: string) => swapFromBin(p, trash, [bin]) })
    const step = { kind: 'unbin' as const, paths: r.restored, replaced: r.replaced }
    await undoEntry(step, ops)
    expect(readFileSync(file, 'utf8')).toBe('replaced')
    await redoEntry(step, ops)
    expect(readFileSync(file, 'utf8')).toBe('binned')
    await undoEntry(step, ops)
    expect(readFileSync(file, 'utf8')).toBe('replaced')
    expect(ops.fail).not.toHaveBeenCalled()
  })
})
