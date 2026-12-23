import { describe, expect, it } from 'vitest'
import { createOwnClipboard, PRISM_COPY_FORMAT, rawFormat, type ClipView } from './ownClipboard'

/** A clipboard as Electron's main sees it: types and their payloads, text. */
function fakeView(): ClipView & { set(types: string[], text?: string, payloads?: Record<string, string>): void } {
  let types: string[] = ['text/plain']
  let text = 'what the owner copied in a browser'
  let payloads: Record<string, string> = {}
  return {
    set(f, t = '', b = {}) {
      types = [...f, ...Object.keys(b).filter((k) => !f.includes(k))]
      text = t
      payloads = b
    },
    read: async () => [
      {
        types,
        getType: async (type) => {
          if (!types.includes(type)) throw new Error(`The type '${type}' was not found in the ClipboardItem`)
          return new Blob([payloads[type] ?? ''])
        }
      }
    ],
    readText: async () => text
  }
}

/** What Prism's write puts on the clipboard once it lands: the files and its token. */
const landed = (view: ReturnType<typeof fakeView>, token: string, text = ''): void =>
  view.set(['text/uri-list'], text, { [rawFormat(PRISM_COPY_FORMAT)]: token + '\0\0' })

/** Prism's look at the clipboard as a copy began, taken. */
const looked = (own: ReturnType<typeof createOwnClipboard>): Promise<unknown> | undefined => own.latest()?.before

describe('Prism pastes its own copy (#484)', () => {
  it('nothing copied in Prism: the Windows clipboard is read', async () => {
    const own = createOwnClipboard(() => fakeView())
    expect(await own.source()).toMatchObject({ from: 'windows', why: 'no-prism-copy' })
  })

  it('a copy whose Windows write has not finished: paste uses the record, not the clipboard', async () => {
    const view = fakeView()
    const own = createOwnClipboard(() => view)
    own.begin(['C:\\zip-member\\a.txt'], false)
    expect(await own.source()).toEqual({
      from: 'prism',
      paths: ['C:\\zip-member\\a.txt'],
      cut: false,
      why: 'write-pending',
      copy: expect.any(String)
    })
  })

  it('a write that TIMED OUT (the owner, 2026-11-06 18:12): paste still has the files', async () => {
    const view = fakeView()
    const own = createOwnClipboard(() => view)
    const c = own.begin(['C:\\zip-member\\a.txt'], true)
    own.settle(c.id, false, 'timeout')
    expect(await own.source()).toMatchObject({ from: 'prism', paths: ['C:\\zip-member\\a.txt'], cut: true, why: 'write-failed' })
    expect(own.latest()).toMatchObject({ state: 'failed', reason: 'timeout' })
  })

  it('a write that landed: the clipboard holds Prism\u2019s token, so the record answers (no PowerShell read)', async () => {
    const view = fakeView()
    const own = createOwnClipboard(() => view)
    const c = own.begin(['C:\\a.txt', 'C:\\b.txt'], false)
    await looked(own)
    landed(view, c.id)
    own.settle(c.id, true)
    expect(await own.source()).toMatchObject({ from: 'prism', why: 'clipboard-holds-it', paths: ['C:\\a.txt', 'C:\\b.txt'] })
  })

  it('the clipboard changed OUTSIDE Prism after the copy: Windows wins', async () => {
    const view = fakeView()
    const own = createOwnClipboard(() => view)
    const c = own.begin(['C:\\a.txt'], false)
    await looked(own)
    own.settle(c.id, false, 'timeout')
    view.set(['text/plain'], 'copied in another app afterwards')
    expect(await own.source()).toMatchObject({ from: 'windows', why: 'changed-outside' })
  })

  it('after a landed write, another app copying replaces it: Windows wins', async () => {
    const view = fakeView()
    const own = createOwnClipboard(() => view)
    const c = own.begin(['C:\\a.txt'], false)
    await looked(own)
    landed(view, c.id)
    own.settle(c.id, true)
    view.set(['text/uri-list'], '', {})
    expect(await own.source()).toMatchObject({ from: 'windows', why: 'changed-outside' })
  })

  it('an OLDER Prism copy still on the clipboard while the newest write hangs: the newest record answers', async () => {
    const view = fakeView()
    const own = createOwnClipboard(() => view)
    const first = own.begin(['C:\\old.txt'], false)
    await looked(own)
    landed(view, first.id)
    own.settle(first.id, true)
    own.begin(['C:\\new.txt'], false)
    expect(await own.source()).toMatchObject({ from: 'prism', paths: ['C:\\new.txt'], why: 'write-pending' })
  })

  it('a settle for a superseded copy changes nothing', async () => {
    const view = fakeView()
    const own = createOwnClipboard(() => view)
    const first = own.begin(['C:\\old.txt'], false)
    const second = own.begin(['C:\\new.txt'], false)
    own.settle(first.id, true)
    expect(own.latest()).toMatchObject({ id: second.id, state: 'pending' })
  })

  it('a cut pasted from the record is used up: the next paste has nothing to move', async () => {
    const view = fakeView()
    const own = createOwnClipboard(() => view)
    const c = own.begin(['C:\\a.txt'], true)
    await looked(own)
    landed(view, c.id)
    own.settle(c.id, true)
    own.used(c.id)
    expect(await own.source()).toMatchObject({ from: 'prism', paths: [], why: 'cut-already-pasted' })
  })

  it('a clipboard that will not answer counts as unchanged, never as a crash', async () => {
    const own = createOwnClipboard(() => ({
      read: () => Promise.reject(new Error('busy')),
      readText: () => Promise.reject(new Error('busy'))
    }))
    own.begin(['C:\\a.txt'], false)
    expect(await own.source()).toMatchObject({ from: 'prism', why: 'write-pending' })
  })
  it('an OLDER Prism copy landing late (its stuck write ended after a newer copy began) is not "changed outside": the newest copy pastes (review, 2026-11-06)', async () => {
    const view = fakeView()
    const own = createOwnClipboard(() => view)
    const a = own.begin(['C:\\old.txt'], false)
    own.begin(['C:\\new.txt'], false)
    await looked(own)
    landed(view, a.id)
    expect(await own.source()).toMatchObject({ from: 'prism', paths: ['C:\\new.txt'], why: 'write-pending' })
    expect(await own.unchanged()).toBe(true)
  })

  it('a clipboard changed outside Prism after the copy began is not unchanged', async () => {
    const view = fakeView()
    const own = createOwnClipboard(() => view)
    own.begin(['C:\\a.txt'], false)
    await looked(own)
    view.set(['text/plain'], 'copied in a browser since')
    expect(await own.unchanged()).toBe(false)
  })

  it('files replaced by other files outside Prism are a change (the same types, other paths)', async () => {
    const view = fakeView()
    const own = createOwnClipboard(() => view)
    view.set(['text/uri-list'], '', { 'text/uri-list': 'file:///C:/first.txt' })
    const c = own.begin(['C:\\a.txt'], false)
    await looked(own)
    own.settle(c.id, false, 'timeout')
    expect(await own.unchanged()).toBe(true)
    view.set(['text/uri-list'], '', { 'text/uri-list': 'file:///C:/second.txt' })
    expect(await own.source()).toMatchObject({ from: 'windows', why: 'changed-outside' })
  })

  it('a copy is on record at once, before the clipboard has answered (Electron 44 reads are promises)', async () => {
    const view = fakeView()
    let answer = (): void => {}
    const slow = new Promise<void>((r) => (answer = r))
    const own = createOwnClipboard(() => ({ ...view, read: () => slow.then(view.read) }))
    own.begin(['C:\\a.txt'], false)
    expect(own.latest()).toMatchObject({ paths: ['C:\\a.txt'], state: 'pending' })
    const pasted = own.source()
    answer()
    expect(await pasted).toMatchObject({ from: 'prism', paths: ['C:\\a.txt'], why: 'write-pending' })
  })

  it("a write of Prism's landing while a paste reads the clipboard is not a change made outside", async () => {
    const view = fakeView()
    let id = ''
    // The write lands after the types and the files were read, before the text.
    const own = createOwnClipboard(() => ({
      read: view.read,
      readText: () => {
        if (id) landed(view, id)
        return view.readText()
      }
    }))
    const c = own.begin(['C:\\a.txt'], false)
    await looked(own)
    id = c.id
    expect(await own.source()).toMatchObject({ from: 'prism', why: 'clipboard-holds-it' })
  })

  it('a copy made while a paste reads the clipboard is for the next paste', async () => {
    const view = fakeView()
    const own = createOwnClipboard(() => view)
    own.begin(['C:\\first.txt'], false)
    const pasted = own.source()
    own.begin(['C:\\second.txt'], false)
    expect(await pasted).toMatchObject({ from: 'prism', paths: ['C:\\first.txt'] })
    expect(await own.source()).toMatchObject({ from: 'prism', paths: ['C:\\second.txt'] })
  })
})
