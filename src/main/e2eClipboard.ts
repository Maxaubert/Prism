/**
 * THE E2E NEVER TOUCHES THE REAL CLIPBOARD (#356, 2026-10-14). The suite runs
 * while the owner works, and its copies (Copy path, a file copied with
 * Ctrl+C, a picture) used to land on the Windows clipboard: a screenshot the
 * owner took mid-run pasted as three fixture paths, and an image on the
 * clipboard was never put back. Under `--e2e` every clipboard the app has is
 * this one, in memory:
 *   - Electron's `clipboard` in main, patched in place, so the app, the
 *     terminal core and the harness (`app.evaluate(({ clipboard }) => ...)`)
 *     all read and write the same fake;
 *   - the file drop list (`fileClipboard.ts`), which is otherwise PowerShell;
 *   - the page's `navigator.clipboard`, which reaches this over
 *     `CALL.e2eClipboard` (see `renderer/src/lib/e2eClipboard.ts`).
 * Like the real one, a write REPLACES what was there. It has the methods
 * Electron 44 left (all promises but `clear`) and no others; `realClipboard`
 * in the e2e holds Prism's use of them against the real thing.
 */
import { pathToFileURL } from 'url'
import { rawFormat } from './ownClipboard'

export interface FakeClip {
  text: string
  files: { paths: string[]; cut: boolean } | null
  /** Everything else, by the type a reader asks for (a picture, Prism's token). */
  data: Map<string, Blob>
}

const clip: FakeClip = { text: '', files: null, data: new Map() }

function reset(): void {
  clip.text = ''
  clip.files = null
  clip.data.clear()
}

/** What the fake holds, for the file half (`fileClipboard.ts`). */
export function fakeFiles(): FakeClip['files'] {
  return clip.files
}

/** A file copy: the paths (and, for "Copy address", the path as text), and
 *  Prism's own token under its format, as the real write puts it (#484). */
export function fakeCopyFiles(paths: string[], cut: boolean, text?: string, token?: { format: string; id: string }): void {
  reset()
  clip.files = { paths: [...paths], cut }
  if (text) clip.text = text
  if (token) clip.data.set(rawFormat(token.format), new Blob([token.id]))
}

export function fakeText(): string {
  return clip.text
}

export function fakeWriteText(text: string): void {
  reset()
  clip.text = text
}

/** The types a reader sees, in the names Electron reports. */
export function fakeFormats(): string[] {
  const out: string[] = []
  if (clip.text) out.push('text/plain')
  if (clip.files) out.push('text/uri-list')
  out.push(...clip.data.keys())
  return out
}

interface ClipItem {
  readonly types: string[]
  getType(type: string): Promise<unknown>
}

/** What `clipboard.read()` answers: one item, read when asked, like the real one. */
const readItem = (): ClipItem => {
  const types = fakeFormats()
  return {
    types,
    getType: async (type) => {
      if (!types.includes(type)) throw new Error(`The type '${type}' was not found in the ClipboardItem`)
      if (type === 'text/plain') return new Blob([clip.text], { type })
      if (type === 'text/uri-list')
        return new Blob([(clip.files?.paths ?? []).map((p) => pathToFileURL(p).href).join('\r\n')], { type })
      return clip.data.get(type) ?? new Blob([])
    }
  }
}

/** Patch Electron's clipboard object in place. */
export function installFakeClipboard(target: Record<string, unknown>): void {
  const fns: Record<string, (...a: never[]) => unknown> = {
    readText: async () => clip.text,
    writeText: async (t: string) => fakeWriteText(String(t ?? '')),
    read: async () => [readItem()],
    write: async (items: ClipItem[]) => {
      const all = await Promise.all(
        items.flatMap((item) => item.types.map(async (type) => [type, (await item.getType(type)) as Blob] as const))
      )
      reset()
      for (const [type, blob] of all) {
        if (type === 'text/plain') clip.text = await blob.text()
        else clip.data.set(type, blob)
      }
    },
    has: async (type: string) => fakeFormats().includes(type),
    clear: () => reset()
  }
  for (const [name, fn] of Object.entries(fns)) {
    try {
      Object.defineProperty(target, name, { value: fn, configurable: true, writable: true })
    } catch {
      target[name] = fn
    }
  }
}

/** Tests only. */
export function resetFakeClipboard(): void {
  reset()
}

/** Under --e2e only: the page's clipboard calls, answered
 *  from the fake (`ipcMain.handle(CALL.e2eClipboard, answerE2eClipboard)`). */
export function answerE2eClipboard(_e: unknown, verb: unknown, value: unknown): string | undefined {
  if (verb === 'readText') return fakeText()
  if (verb === 'writeText') return void fakeWriteText(String(value ?? ''))
  return undefined
}
