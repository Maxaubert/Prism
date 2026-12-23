import { randomBytes } from 'crypto'

/**
 * PRISM PASTES ITS OWN COPY (#484; owner, 2026-11-06: "i had some issues
 * copying from zip to the main folder outside first i got the that didnt
 * work, then it worked").
 *
 * A copy in Prism reaches the Windows clipboard through a PowerShell, and
 * now and then that write sits until its 10 s timeout (3 of the 11 copies in
 * the owner's log, 2026-10-17 to 11-06). Paste used to wait for it and then
 * READ the clipboard back through a second PowerShell: after a timeout the
 * clipboard held no files, so both of the owner's pastes said "There are no
 * files on the clipboard" and landed nothing.
 *
 * Main keeps its own record of the newest copy (paths, cut or copy) from the
 * moment the request arrives, and a paste in Prism answers from it when:
 *   - the clipboard holds that copy (Prism's token, `PRISM_COPY_FORMAT`, is
 *     in the data object the write puts there): no PowerShell read at all;
 *   - or the write is still running or failed, and the clipboard has not
 *     changed since the copy began (nobody else copied anything meanwhile).
 * Only a clipboard that changed OUTSIDE Prism is read from Windows. "Changed"
 * is the cheap view Electron gives main without a process: the format list,
 * the token, the file names and the text. A picture replaced by another
 * picture is not seen; that paste uses Prism's copy, its newest one.
 *
 * Electron 44 made every clipboard read a promise (2026-12-23). So `begin`
 * still records the copy at once and starts its look at the clipboard in the
 * same turn, and the write waits for that look (`before`, clipCopy.ts): it
 * can never see Prism's own write as what was there first.
 */

/** The custom format the write adds, holding the copy's id. */
export const PRISM_COPY_FORMAT = 'Prism.FileCopy'

/** The name Electron's clipboard gives a Windows format that has no MIME type. */
const RAW = 'electron application/osclipboard'
export const rawFormat = (name: string): string => `${RAW};format="${name}"`

/** The part of Electron's `clipboard` this reads (patched by the e2e fake). */
export interface ClipView {
  read(): Promise<{ types: string[]; getType(type: string): Promise<unknown> }[]>
  readText(): Promise<string>
}

export type WriteState = 'pending' | 'ok' | 'failed'

export interface OwnCopy {
  id: string
  paths: string[]
  cut: boolean
  at: number
  state: WriteState
  reason?: string
  /** The clipboard as it was when the copy began. Never rejects; the write
   *  must wait for it. */
  before: Promise<string>
  /** A cut already pasted (moved): nothing is left to move. */
  used?: boolean
}

export type PasteSource =
  | {
      from: 'prism'
      paths: string[]
      cut: boolean
      why: 'clipboard-holds-it' | 'write-pending' | 'write-failed' | 'cut-already-pasted'
      copy: string
    }
  | { from: 'windows'; why: 'no-prism-copy' | 'changed-outside' }

type ClipItem = Awaited<ReturnType<ClipView['read']>>[number]

/** One type's payload as text, '' when the clipboard does not hold it. */
const textOf = async (item: ClipItem | undefined, type: string): Promise<string> =>
  item?.types.includes(type) ? await ((await item.getType(type)) as Blob).text() : ''

const tokenOf = async (view: ClipView): Promise<string> => {
  try {
    return (await textOf((await view.read())[0], rawFormat(PRISM_COPY_FORMAT))).replace(/\0+$/, '')
  } catch {
    return ''
  }
}

/** What the clipboard looks like, cheaply, for "did it change?", and Prism's
 *  token on it. A read that fails is '?', the same each time, so a busy
 *  clipboard is "unchanged". The token is read LAST, afresh: a write of
 *  Prism's that lands between these reads is then seen by its token, not
 *  taken for a change made outside Prism. */
async function look(view: ClipView): Promise<{ signature: string; token: string }> {
  const part = async (fn: () => Promise<string>): Promise<string> => {
    try {
      return await fn()
    } catch {
      return '?'
    }
  }
  const brief = (t: string): string => `${t.length}:${t.slice(0, 256)}:${t.slice(-256)}`
  const seen = [
    // Not the raw Windows formats: OLE's own come and go with the app that copied.
    await part(async () => ((await view.read())[0]?.types ?? []).filter((t) => !t.startsWith(RAW)).join(',')),
    await part(async () => brief(await textOf((await view.read())[0], 'text/uri-list'))),
    await part(async () => brief(await view.readText()))
  ]
  const token = await tokenOf(view)
  return { signature: [...seen, token].join('|'), token }
}

export function createOwnClipboard(
  view: () => ClipView,
  now: () => number = Date.now,
  newId: () => string = () => randomBytes(8).toString('hex')
): {
  begin(paths: string[], cut: boolean): OwnCopy
  settle(id: string, ok: boolean, reason?: string): void
  used(id: string): void
  /** A cut stopped partway: only these are left to move. */
  left(id: string, paths: string[]): void
  source(): Promise<PasteSource>
  latest(): OwnCopy | null
  unchanged(): Promise<boolean>
} {
  let latest: OwnCopy | null = null
  // Every token Prism wrote this session (the last few): an OLDER copy's
  // stuck write that lands after a newer copy began is Prism's own doing,
  // not a copy made outside Prism (review, 2026-11-06).
  const issued: string[] = []
  /** Has the clipboard stayed as it was when the newest copy began, but for
   *  Prism's own older writes landing late? */
  const unchangedSince = async (c: OwnCopy, v: { signature: string; token: string }): Promise<boolean> =>
    v.signature === (await c.before) || (v.token !== '' && v.token !== c.id && issued.includes(v.token))
  return {
    begin(paths, cut) {
      latest = { id: newId(), paths: [...paths], cut, at: now(), state: 'pending', before: look(view()).then((v) => v.signature) }
      issued.push(latest.id)
      if (issued.length > 32) issued.splice(0, issued.length - 32)
      return latest
    },
    settle(id, ok, reason) {
      if (!latest || latest.id !== id) return
      latest = { ...latest, state: ok ? 'ok' : 'failed', ...(ok || !reason ? {} : { reason }) }
    },
    used(id) {
      if (latest?.id === id && latest.cut) latest = { ...latest, used: true }
    },
    left(id, paths) {
      if (latest?.id === id && latest.cut) latest = { ...latest, paths: [...paths] }
    },
    async source() {
      // The copy that was newest when the paste was asked for: one made while
      // the clipboard is read here is for the next paste.
      const asked = latest
      if (!asked) return { from: 'windows', why: 'no-prism-copy' }
      const v = await look(view())
      const ours = v.token === asked.id
      if (ours || (asked.state !== 'ok' && (await unchangedSince(asked, v)))) {
        // Its paths as they are now: a paste of the same cut may have ended.
        const c = latest?.id === asked.id ? latest : asked
        if (c.used) return { from: 'prism', paths: [], cut: true, why: 'cut-already-pasted', copy: c.id }
        const why = ours ? 'clipboard-holds-it' : asked.state === 'failed' ? 'write-failed' : 'write-pending'
        return { from: 'prism', paths: [...c.paths], cut: c.cut, why, copy: c.id }
      }
      return { from: 'windows', why: 'changed-outside' }
    },
    latest: () => latest,
    unchanged: async () => {
      const c = latest
      return !!c && unchangedSince(c, await look(view()))
    }
  }
}
