import { reloadAction, stampChanged, type Stamp } from './fileReload'

/**
 * A file's text as the editor gives it back: one \n per line, whatever the file
 * has. Compared raw, every CRLF file looked edited, so a change on disk was a
 * question where nothing was typed. Main puts the endings back on a save.
 */
export const editorText = (text: string): string => text.replace(/\r\n?/g, '\n')

/** What the check needs from the editor that shows the file. Every one is asked
 *  again after a wait, since the editor lives on meanwhile. */
export interface OpenFile {
  /** Is the editor still on this file, with its text loaded? */
  showing: () => boolean
  /** The file as it was last seen, and whether the editor differs from that. */
  seen: () => Stamp | null
  dirty: () => boolean
  /** A question about this file is already up. */
  asking: () => boolean
  stat: () => Promise<Stamp | null>
  /** Null when it cannot be read just now. */
  read: () => Promise<string | null>
  ask: (now: Stamp | null) => void
  swap: (text: string, now: Stamp | null) => void
}

/**
 * Has the open file changed on disk, and what follows (out of CodeView,
 * 2026-12-24). The decision is made TWICE for a swap: a read takes time, and
 * what was typed during it used to be replaced and called clean. An editor that
 * became dirty while the file was read asks instead.
 */
export async function checkOpenFile(file: OpenFile, fullscreen: boolean): Promise<void> {
  if (!file.showing()) return
  const now = await file.stat()
  const act = (): 'ignore' | 'swap' | 'ask' =>
    file.showing()
      ? reloadAction({
          changed: stampChanged(file.seen(), now),
          dirty: file.dirty(),
          asking: file.asking(),
          fullscreen
        })
      : 'ignore'
  const before = file.seen()
  let next = act()
  if (next === 'swap') {
    const text = await file.read()
    // Unreadable mid-write (a rename-into-place, a git checkout): leave
    // everything alone, the user's own text above all.
    if (text === null) return
    // Saved, or taken in by another check, while this read ran: what was read
    // may be the older text. The folder's next event looks again.
    if (stampChanged(before, file.seen())) return
    next = act()
    if (next === 'swap') file.swap(text, now)
  }
  if (next === 'ask') file.ask(now)
}
