import { clipboard, ClipboardItem } from 'electron'
import { createClipWriter } from './clipWriter'
import { copyWindowsFiles } from './fileClipboard'
import { createOwnClipboard } from './ownClipboard'

/**
 * The app's one record of Prism's newest copy and its one Windows clipboard
 * writer (#484). Electron's `clipboard` is read for "did it change outside
 * Prism?" (no process; under --e2e it is the in-memory fake).
 */
export const ownClip = createOwnClipboard(() => clipboard)

export interface ClipRequest {
  paths: string[]
  cut: boolean
  text?: string
  token: string
  /** Prism's look at the clipboard as it was (`OwnCopy.before`): the write
   *  waits for it, or the look could see the write. */
  before: Promise<unknown>
}

export const clipWriter = createClipWriter<ClipRequest>(
  async (r, signal) => {
    await r.before
    if (signal.aborted) return { ok: false, reason: 'superseded', via: 'none' }
    return copyWindowsFiles(r.paths, r.cut, r.text, r.token, signal)
  },
  // A source that is gone will not be back for a second try.
  {
    retryable: (reason) => reason !== 'Source no longer exists' && reason !== 'No files to copy',
    // Retry only while this is still Prism's newest copy and nothing was
    // copied outside Prism since it began: a retry 10 s on would otherwise
    // overwrite what the user copied in another app meanwhile.
    retryIf: async (r) => ownClip.latest()?.id === r.token && (await ownClip.unchanged())
  }
)

/** "Copy image" and "Copy frame": the pixels of a PNG the page encoded (and
 *  the preload checked). In main since Electron 44: only main has the
 *  clipboard now. */
export async function copyPicture(png: unknown): Promise<boolean> {
  if (!(png instanceof ArrayBuffer)) return false
  try {
    await clipboard.write([new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) })])
    return true
  } catch {
    return false
  }
}
