import { EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { checkOpenFile, editorText, type OpenFile } from './diskCheck'
import type { Stamp } from './fileReload'

/** An editor on one file: `disk` is the file, `doc` what the editor shows. */
function editor(over: Partial<OpenFile> = {}) {
  const s = {
    disk: { text: 'theirs', at: { mtimeMs: 2, size: 6 } as Stamp },
    seen: { mtimeMs: 1, size: 4 } as Stamp | null,
    saved: 'mine',
    doc: 'mine',
    path: 'here',
    asked: 0,
    reads: 0,
    /** Something that happens while the file is being read. */
    during: (): void => {}
  }
  const file: OpenFile = {
    showing: () => s.path === 'here',
    seen: () => s.seen,
    dirty: () => s.doc !== s.saved,
    asking: () => s.asked > 0,
    stat: async () => s.disk.at,
    read: async () => {
      s.reads += 1
      const text = s.disk.text
      s.during()
      return text
    },
    ask: (now) => {
      s.asked += 1
      s.seen = now
    },
    swap: (text, now) => {
      s.doc = s.saved = text
      s.seen = now
    },
    ...over
  }
  return { s, file }
}

it('an untouched file reads as unedited, whatever its line endings', () => {
  for (const raw of ['a\r\nb\r\n', 'a\nb', 'a\rb', 'a\r\nb\nc\r'])
    expect(EditorState.create({ doc: raw }).doc.toString()).toBe(editorText(raw))
})

describe('a file that changed on disk', () => {
  it('is taken in silently when the editor is clean', async () => {
    const { s, file } = editor()
    await checkOpenFile(file, false)
    expect(s).toMatchObject({ doc: 'theirs', asked: 0, seen: { mtimeMs: 2 } })
  })

  it('is asked about, and not read, when the editor holds edits', async () => {
    const { s, file } = editor()
    s.doc = 'mine!'
    await checkOpenFile(file, false)
    expect(s).toMatchObject({ doc: 'mine!', asked: 1, reads: 0 })
  })

  it('never replaces what is typed while it is being read: it asks', async () => {
    const { s, file } = editor()
    s.during = () => (s.doc = 'mine, typed')
    await checkOpenFile(file, false)
    expect(s).toMatchObject({ doc: 'mine, typed', saved: 'mine', asked: 1 })
  })

  it('never brings the older text back over a save made while it was being read', async () => {
    const { s, file } = editor()
    s.during = () => {
      s.doc = s.saved = 'mine, saved'
      s.seen = { mtimeMs: 3, size: 11 }
    }
    await checkOpenFile(file, false)
    expect(s).toMatchObject({ doc: 'mine, saved', asked: 0, seen: { mtimeMs: 3 } })
  })

  it('does nothing to another file opened while it is being read', async () => {
    const { s, file } = editor()
    s.during = () => {
      s.path = 'elsewhere'
      s.doc = 'another file'
    }
    await checkOpenFile(file, false)
    expect(s).toMatchObject({ doc: 'another file', asked: 0 })
  })

  it('is left alone while it cannot be read', async () => {
    const { s, file } = editor({ read: async () => null })
    await checkOpenFile(file, false)
    expect(s).toMatchObject({ doc: 'mine', asked: 0, seen: { mtimeMs: 1 } })
  })

  it('waits for the way out of fullscreen to ask, and then does ask', async () => {
    const { s, file } = editor()
    s.doc = 'mine!'
    await checkOpenFile(file, true)
    expect(s.asked).toBe(0)
    // No new change on disk: only the check CodeView makes as fullscreen ends.
    await checkOpenFile(file, false)
    expect(s.asked).toBe(1)
    await checkOpenFile(file, false)
    expect(s.asked).toBe(1)
  })
})
