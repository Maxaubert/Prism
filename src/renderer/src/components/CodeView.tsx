import { useCallback, useEffect, useRef, useState, type JSX } from 'react'
import { Compartment, EditorState, Transaction, type Extension } from '@codemirror/state'
import {
  EditorView,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers
} from '@codemirror/view'
import { defaultKeymap, historyKeymap, indentWithTab } from '@codemirror/commands'
import {
  bracketMatching,
  codeFolding,
  foldGutter,
  foldKeymap,
  indentOnInput
} from '@codemirror/language'
import {
  gotoLine,
  openSearchPanel,
  search,
  searchKeymap,
  searchPanelOpen
} from '@codemirror/search'
import { ContextMenu, type MenuItem } from './ContextMenu'
import { LoadingState } from './LoadingState'
import { StageNotice } from './StageNotice'
import { codeMenu } from '../menus/viewers/code'
import { lintKeymap } from '@codemirror/lint'
import { formatBytes } from '../lib/format'
import { isProse, langFor } from '../lib/code/codeLang'
import { lintFor } from '../lib/code/codeLint'
import { prismCodeTheme } from '../lib/code/codeTheme'
import { setWrapPref, useWrapPref, wrapPref, wrapsFor, type WrapPref } from '../lib/code/codePrefs'
import { fileHistory, loadFile } from '../lib/code/fileHistory'
import { checkOpenFile, editorText } from '../lib/diskCheck'
import { touchesFile, type Stamp } from '../lib/fileReload'
import { inNavSurface, isFormField } from '../lib/focusGuards'
import { listenOn, ownDocument, useViewerWindows } from '../lib/ownWindow'
import { yieldsFindToExplorer } from '../lib/previewFind'
import { CARET_ABOVE, CARET_ABOVE_WIDE, CENTRED_PILL } from '../lib/pillLook'
import { landSave, saveTarget } from './codeSave'

const TOO_LARGE = 'This file is too large to open in the editor (over 64MB). Nothing has been changed on disk.'
const UNREADABLE = 'This file could not be read. Nothing has been changed on disk.'

// Text and code, shown and edited in the same surface. There is no "edit mode"
// here: a .py or a .txt has no rendered form to toggle away from, so the buffer
// simply is the file. Markdown is the one exception, and it arrives here only
// because the top bar's pencil sent it (with onClose, so it can leave again).
//
// Focus decides who owns the arrow keys. A file opens with the SCROLLER focused,
// not the text: no caret, and App's handler keeps paging the folder, exactly as
// it does for an image. Click into the text and the caret appears and the arrows
// become the editor's. Escape hands focus back to the scroller. Nothing is
// discarded by blurring - unsaved text survives until you save it or navigate
// away, and App's guardEdit asks before that happens.

const langComp = new Compartment()
const lintComp = new Compartment()
const chromeComp = new Compartment()
const wrapComp = new Compartment()
// Read-only while FOLLOWING a file: a log that is still being written is a
// view, not a buffer, and typing into one would be lost by the next chunk.
const roComp = new Compartment()

/** How much of a file too big for the editor is worth showing. 2MB of tail
 *  is thousands of lines, which is what anybody opening a 900MB log wants. */
const TAIL_BYTES = 2 * 1024 * 1024

/** Line numbers and folding, decided per file. Prose gets none.
 *
 *  Wrapping used to live here and does NOT any more (2026-08-31): it is a
 *  preference now, so it has a compartment of its own. Two extensions setting
 *  lineWrapping from two compartments would fight on every path change. */
function chromeFor(name: string): Extension {
  if (isProse(name)) return []
  return [
    lineNumbers(),
    highlightActiveLineGutter(),
    foldGutter(),
    codeFolding(),
    highlightActiveLine()
  ]
}

/** The wrapping extension for this file, under the current preference. */
function wrapFor(name: string, pref: WrapPref): Extension {
  return wrapsFor(pref, isProse(name)) ? EditorView.lineWrapping : []
}

/** The "changed on disk" answers already acted on, across every editor and
 *  remount: one Reload re-reads the file once, never again later. */
const takenAnswers = new WeakSet<object>()

export function CodeView({
  path,
  name,
  onClose,
  onSaved,
  onBuffer,
  getPending,
  onExternalChange,
  answer,
  fullscreen = false,
  readOnly = false
}: {
  path: string
  name: string
  /** Only for the markdown pencil, the one case where editing is a mode you
   *  can leave. Absent for code and text, which are always just themselves. */
  onClose?: () => void
  /** The file on disk now holds this buffer. */
  onSaved: () => void
  /** Hand the buffer up as it changes, or null once it matches disk. App owns
   *  it from there, so leaving this file no longer throws the text away. */
  onBuffer: (path: string, text: string | null) => void
  /** Unsaved text App is already holding for this file, if any: what you typed
   *  before wandering off to another one. Asked for rather than passed, so a
   *  keystroke does not have to travel back down through a re-render. */
  getPending: (path: string) => string | undefined
  /** Something outside Prism rewrote this file while it holds unsaved edits.
   *  App raises the question; the editor only reports that there is one. */
  onExternalChange?: (path: string) => void
  /** The user's answer to that question, once they have given one. A fresh
   *  object each time, so the effect that acts on it fires again for a file
   *  that changes twice. */
  answer?: { path: string; reload: boolean } | null
  /** A dialog in fullscreen is composited outside the fullscreen element and
   *  nobody sees it, so the question waits. A clean swap does not. */
  fullscreen?: boolean
  /** A reader, not an editor (#106, the phone): the document cannot be
   *  typed into, so nothing is ever dirty, no save is offered or bound, and
   *  the follow toggle is not shown. Following and the tail are the other
   *  read-only states and stay their own thing: they are per file, this is
   *  per host. */
  readOnly?: boolean
}): JSX.Element {
  const host = useRef<HTMLDivElement>(null)
  // Its own window too: the preview window draws it in another (`lib/ownWindow.ts`).
  const wins = useViewerWindows(host)
  const view = useRef<EditorView | null>(null)
  // The text as it was read, so "dirty" means "differs from disk" rather than
  // "was typed in". Keyed by path: a slow read must not land in another file.
  const saved = useRef<{ path: string; text: string } | null>(null)
  // The path the update listener attributes its text to. A ref, because that
  // listener is built once and outlives every file it shows; written in an
  // effect rather than during render.
  const pathRef = useRef(path)
  useEffect(() => {
    pathRef.current = path
  }, [path])
  /** The file as the filesystem last described it: what a watcher event is
   *  compared against. Prism's own save produces an event too (a muted
   *  directory is deferred, not dropped), so this is the only thing that
   *  tells someone else's write from our own. */
  const stamp = useRef<{ path: string; at: Stamp } | null>(null)
  /** True while App is holding the "this file changed" question for us, so a
   *  file rewritten every second raises exactly one. */
  const asking = useRef(false)
  /** Following a file that is still being written: appended bytes arrive from
   *  main and are pushed onto the end of the document. */
  const [following, setFollowing] = useState(false)
  /** Set when the file was too big to open whole and we are showing its tail
   *  instead. The editor is read-only for one of these BY CONSTRUCTION:
   *  `saved.current` stays null, so `save()` refuses and the update listener
   *  never reports a buffer that could be written back over the file. */
  const [tailed, setTailed] = useState<{ from: number; size: number } | null>(null)
  /** `tailed`, for the follow effect, which must not restart when it changes. */
  const tailedRef = useRef<{ from: number; size: number } | null>(null)
  const [dirty, setDirty] = useState(false)
  /** Why the last save failed, or null. Carried rather than a bare flag:
   *  a read-only file and a folder that has gone are different problems. */
  const [failed, setFailed] = useState<string | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; hasSel: boolean; at: EventTarget } | null>(null)
  const wrap = useWrapPref()
  /** Where the caret is, for the status pill. Only read while focused. */
  const [caret, setCaret] = useState({ line: 1, col: 1, sel: 0 })
  /** Why this file is not in the editor: too big to hand over as one string,
   *  or unreadable. Null when it opened normally. */
  const [unreadable, setUnreadable] = useState<'too-large' | 'unreadable' | null>(null)
  const [editing, setEditing] = useState(false)
  // Which file the editor is actually showing. Derived rather than a `ready`
  // flag, so paging never leaves a stale spinner (or a stale file) on screen.
  const [loadedPath, setLoadedPath] = useState<string | null>(null)
  const ready = loadedPath === path

  /** Report the buffer up, and keep the local flag the pill reads. */
  const report = useCallback(
    (text: string | null) => {
      setDirty((was) => (was === (text !== null) ? was : text !== null))
      onBuffer(pathRef.current, text)
    },
    [onBuffer]
  )

  // Build the editor once. Everything file-specific rides in a compartment, so
  // paging to the next file reconfigures rather than remounts: no flash, and the
  // scroll position resets deliberately rather than by accident.
  useEffect(() => {
    if (!host.current) return
    const v = new EditorView({
      parent: host.current,
      state: EditorState.create({
        extensions: [
          prismCodeTheme,
          chromeComp.of([]),
          roComp.of([]),
          wrapComp.of([]),
          langComp.of([]),
          lintComp.of([]),
          fileHistory(),
          drawSelection(),
          // Ctrl+D (selectNextOccurrence) has been bound by searchKeymap all
          // along and did nothing, because a second range needs this and the
          // native selection paints only one (hence drawSelection above).
          // Selecting a name and seeing its other eleven uses is a READING
          // feature as much as an editing one.
          EditorState.allowMultipleSelections.of(true),
          // No drop cursor, and no drag handling at all: a folder carried
          // across the window is not an edit, but CodeMirror treated every
          // dragover as a drop-target preview and walked the caret about
          // under the pointer. Declining it here (rather than swallowing the
          // event) leaves it free to bubble to App, which decides what a drop
          // on the viewer actually means.
          EditorView.domEventHandlers({ dragover: () => true, drop: () => true }),
          indentOnInput(),
          bracketMatching(),
          search({ top: false }),
          keymap.of([
            ...defaultKeymap,
            ...historyKeymap,
            ...searchKeymap,
            ...foldKeymap,
            ...lintKeymap,
            indentWithTab
          ]),
          EditorView.updateListener.of((u) => {
            if (u.focusChanged) setEditing(u.view.hasFocus)
            // The caret readout, BEFORE the docChanged early-return: moving
            // the caret changes neither the document nor the focus.
            if (u.selectionSet || u.docChanged || u.focusChanged) {
              const head = u.state.selection.main.head
              const line = u.state.doc.lineAt(head)
              const sel = u.state.selection.ranges.reduce((n, r) => n + (r.to - r.from), 0)
              setCaret({ line: line.number, col: head - line.from + 1, sel })
            }
            if (!u.docChanged) return
            const disk = saved.current
            // Mid-switch the editor still shows the previous file while
            // `pathRef` already names the next: typing there must not be
            // filed as the next file's buffer (2026-10-16).
            if (disk && disk.path !== pathRef.current) return
            const now = u.state.doc.toString()
            report(disk !== null && now !== disk.text ? now : null)
          })
        ]
      })
    })
    // Focusable and marked as a document, on the same terms as the pdf and the
    // markdown page: if the user does put focus here, the vertical keys scroll
    // it natively; if they don't, App keeps them for paging the folder.
    // CodeMirror's key handlers sit on the content, not here, so focus at this
    // level never puts a caret in the file.
    v.scrollDOM.tabIndex = -1
    v.scrollDOM.setAttribute('data-doc-scroller', '')
    view.current = v
    return () => {
      v.destroy()
      view.current = null
    }
  }, [report])

  // Load the file, and reconfigure the language, the linter and the gutters to
  // match it. Runs on every path change, since the view outlives the file.
  useEffect(() => {
    let alive = true
    const lang = langFor(name, path)
    void Promise.all([
      window.prism.readText(path),
      lang ? lang.load() : Promise.resolve<Extension>([]),
      window.prism.statFile(path)
    ]).then(([read, langExt, at]) => {
      const v = view.current
      if (!alive || !v) return
      // A file that could not be read is NOT an empty file: seeding the
      // editor with a placeholder and calling it the disk contents meant one
      // Ctrl+S wrote that placeholder over a 200MB log (2026-08-28). A
      // reason comes back now, and a file we never read cannot be saved.
      stamp.current =
        at && !at.isFolder ? { path, at: { mtimeMs: at.mtimeMs, size: at.size } } : null
      asking.current = false
      const failedRead = 'error' in read ? read.error : null
      const disk = 'text' in read ? editorText(read.text) : ''
      setUnreadable(failedRead)
      setTailed((tailedRef.current = null))
      setFollowing(false)
      saved.current = failedRead ? null : { path, text: disk }
      // Unsaved text App kept for this file wins over what is on disk: coming
      // back to a file you edited must show your edits, not undo them.
      const body = getPending(path) ?? disk
      loadFile(v, {
        changes: { from: 0, to: v.state.doc.length, insert: body },
        selection: { anchor: 0 },
        scrollIntoView: true,
        effects: [
          chromeComp.reconfigure(chromeFor(name)),
          wrapComp.reconfigure(wrapFor(name, wrapPref())),
          langComp.reconfigure(langExt),
          // Squiggles need a grammar to be wrong against. A stream lexer has
          // none, so those languages get colour and no claims about errors;
          // JSONC is the one lexed language with a checker of its own (#312).
          lintComp.reconfigure(lintFor(lang))
        ]
      })
      report(body === disk ? null : body)
      setFailed(null)
      setLoadedPath(path)
      // A fresh file is a document, not a cursor, and it takes no focus at
      // all: the arrows stay the folder's until the user clicks in.
      v.contentDOM.blur()

      // Too big to hand over as one string, which used to be an overlay
      // saying so and nothing else. The TAIL is the useful half of a 900MB
      // log, and it arrives read-only: `saved.current` stays null, so save()
      // refuses by its own guard and no buffer is ever reported.
      if (failedRead === 'too-large') {
        void window.prism.tailBytes(path, TAIL_BYTES).then((tail) => {
          if (!alive || !tail || pathRef.current !== path) return
          v.dispatch({
            changes: { from: 0, to: v.state.doc.length, insert: tail.text },
            annotations: [Transaction.addToHistory.of(false)]
          })
          setUnreadable(null)
          setTailed((tailedRef.current = { from: tail.from, size: tail.size }))
          // A file this size is one being written to. Follow it.
          setFollowing(true)
        })
      }
    })
    return () => {
      alive = false
    }
    // getPending is read once per file, deliberately: it seeds this editor
    // rather than tracking it. Re-running on every keystroke would fight the
    // buffer it is feeding.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, name, report])

  /**
   * Take what is on disk now, keeping everything about the view that is not
   * the text: no caret reset, no scroll, no reconfigure.
   *
   * Two details are the whole correctness of it. `saved.current` is set
   * BEFORE the dispatch, so the updateListener - which fires on it and
   * compares against `saved.current` - reports the file clean rather than
   * marking it dirty against text nobody typed. And the transaction is kept
   * OUT of the history: without that, Ctrl+Z walks back to the stale version
   * and the next Ctrl+S writes it over the other program's work, which is
   * exactly the corruption this feature exists to prevent.
   */
  const swapTo = useCallback(
    (p: string, fresh: string, at: Stamp | null) => {
      const v = view.current
      if (!v || pathRef.current !== p) return
      saved.current = { path: p, text: fresh }
      if (at) stamp.current = { path: p, at }
      asking.current = false
      v.dispatch({
        changes: { from: 0, to: v.state.doc.length, insert: fresh },
        annotations: [Transaction.addToHistory.of(false)]
      })
      report(null)
    },
    [report]
  )

  /**
   * Something happened in this file's folder. Did it happen to this file?
   *
   * The stat is the answer, not the event: Prism's own save produces a
   * `dir:changed` about a second later too (a muted directory is deferred,
   * not dropped), and reacting to the event alone would raise "the file
   * changed on disk" after every Ctrl+S.
   */
  const checkDisk = useCallback(
    async (force: boolean): Promise<void> => {
      const p = pathRef.current
      if (!p || !view.current) return
      const stat = async (): Promise<Stamp | null> => {
        const at = await window.prism.statFile(p)
        return at && !at.isFolder ? { mtimeMs: at.mtimeMs, size: at.size } : null
      }
      // Unreadable is null, and changes nothing: nulling `saved.current` would
      // disarm Ctrl+S on the user's own unsaved work.
      const read = async (): Promise<string | null> => {
        const r = await window.prism.readText(p)
        return 'text' in r ? editorText(r.text) : null
      }
      // `force` is the answer to the question, and also how a file comes BACK
      // from following: there is no `saved.current` then, and re-reading is
      // exactly what restores it.
      if (force) {
        const now = await stat()
        const text = await read()
        if (text !== null) swapTo(p, text, now)
        return
      }
      await checkOpenFile(
        {
          showing: () => !!view.current && pathRef.current === p && saved.current?.path === p,
          seen: () => (stamp.current?.path === p ? stamp.current.at : null),
          dirty: () => view.current?.state.doc.toString() !== saved.current?.text,
          asking: () => asking.current,
          stat,
          read,
          ask: (now) => {
            // Stamped now, so a file being rewritten in a loop asks once.
            if (now) stamp.current = { path: p, at: now }
            asking.current = true
            onExternalChange?.(p)
          },
          swap: (text, now) => swapTo(p, text, now)
        },
        fullscreen
      )
    },
    [fullscreen, onExternalChange, swapTo]
  )

  useEffect(
    () =>
      window.prism.onDirChanged((c) => {
        if (touchesFile(pathRef.current, c)) void checkDisk(false)
      }),
    [checkDisk]
  )

  // A question fullscreen held back is asked on the way out (2026-12-24): the
  // folder may never change again, and the next Ctrl+S would write over theirs.
  const wasFullscreen = useRef(fullscreen)
  useEffect(() => {
    if (wasFullscreen.current && !fullscreen) void checkDisk(false)
    wasFullscreen.current = fullscreen
  }, [fullscreen, checkDisk])

  // The user answered the question. Reload takes theirs; keeping mine just
  // lifts the guard, so the NEXT external write asks again.
  // Each answer is taken ONCE (audit 2026-11-18, #533): App keeps the last
  // one, and checkDisk changes with fullscreen, so a fullscreen toggle or a
  // remount re-ran an old Reload over edits made since.
  useEffect(() => {
    if (!answer || answer.path !== pathRef.current || takenAnswers.has(answer)) return
    takenAnswers.add(answer)
    asking.current = false
    if (answer.reload) void checkDisk(true)
  }, [answer, checkDisk])

  /**
   * Follow the file: new bytes are pushed onto the end of the document.
   *
   * Three things keep this from becoming a way to corrupt a file, and all
   * three are why following is READ-ONLY rather than a live buffer. The
   * update listener treats any document change as the user typing, and would
   * star the file and arm "Save all changes" on the way out; history() would
   * put every chunk on the undo stack, so Ctrl+Z would un-grow the log; and
   * the linter would re-parse the whole document per chunk. So a followed
   * file keeps no `saved.current` at all, which disarms save() by its
   * existing guard, and every appended transaction is kept out of history.
   */
  useEffect(() => {
    if (!following) return
    const p = pathRef.current
    // From the size we stamped at read time, so anything written between the
    // read and this call arrives rather than being silently skipped.
    // A file shown as its TAIL follows on from where that tail ended (review,
    // 2026-10-28): it has no stamp, and from 0 main was asked for the whole
    // file again as one appended chunk.
    const tail = tailedRef.current
    const from = tail ? tail.size : stamp.current?.path === p ? stamp.current.at.size : 0
    // No "what was on disk" while following: that ref is what save() checks,
    // so its absence is the read-only guarantee rather than a flag anyone has
    // to remember to test.
    saved.current = null
    void window.prism.startTail(p, from)
    const off = window.prism.onFileAppended((e) => {
      const v = view.current
      if (!v || e.path.toLowerCase() !== pathRef.current.toLowerCase()) return
      if (e.reset) {
        // The file got shorter: rotated, truncated, started again. Splicing
        // the new bytes on would show a document that never existed.
        v.dispatch({
          changes: { from: 0, to: v.state.doc.length, insert: '' },
          annotations: [Transaction.addToHistory.of(false)]
        })
        return
      }
      if (!e.text) return
      // Was the view at the bottom BEFORE the insert? Only then does it
      // follow: someone reading further up is not asking to be dragged along.
      const box = v.scrollDOM
      const atBottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 4
      v.dispatch({
        changes: { from: v.state.doc.length, insert: e.text },
        annotations: [Transaction.addToHistory.of(false)]
      })
      if (atBottom) v.dispatch({ effects: EditorView.scrollIntoView(v.state.doc.length) })
    })
    return () => {
      off()
      void window.prism.stopTail(p)
    }
  }, [following, path])

  /** Stopping puts the file back as a file: re-read, `saved.current` restored,
   *  editable again. Starting only sets the flag; the effect does the rest. */
  const toggleFollow = useCallback(() => {
    if (!following) {
      // The buffer goes with it: a followed file reports nothing, so a stale
      // entry would leave the tree starred with no way to clear it.
      report(null)
      setFollowing(true)
      return
    }
    setFollowing(false)
    void checkDisk(true)
  }, [following, checkDisk, report])

  // Read-only while following, and while showing a tail. Reconfigured rather
  // than rebuilt, like every other per-file thing here. A read-only HOST goes
  // one further and takes the contenteditable away: following keeps a caret
  // because the file may come back as a file, a reader never does.
  useEffect(() => {
    const v = view.current
    if (!v) return
    const ro = following || !!tailed || readOnly
    v.dispatch({
      effects: roComp.reconfigure(
        ro
          ? [EditorState.readOnly.of(true), ...(readOnly ? [EditorView.editable.of(false)] : [])]
          : []
      )
    })
  }, [following, tailed, readOnly])

  const save = useCallback(async (): Promise<boolean> => {
    const v = view.current
    // `saved.current` is null for a file that never loaded, and that is the
    // guard: nothing may be written over a file whose contents we never had.
    // A reader has nothing to write with either, whatever the bridge says.
    if (readOnly || !v) return false
    // And only the file the editor is SHOWING, to the path its text came
    // from (2026-10-16): mid-switch, Ctrl+S wrote the old file over the new
    // one (codeSave.ts).
    const target = saveTarget(path, loadedPath, saved.current)
    if (!target) return false
    const text = v.state.doc.toString()
    const r = await window.prism.writeText(target, text)
    if (!r.ok) {
      // The reason is worth carrying: "read-only" and "the folder is gone"
      // are different problems and the user can act on both.
      if (pathRef.current === target) setFailed(r.reason === 'gone' ? 'gone' : r.message || 'failed')
      return false
    }
    // Not over another file's disk text if the user moved on meanwhile.
    if (pathRef.current === target) saved.current = { path: target, text }
    // Re-stamp: our own write emits a `dir:changed` about a second later
    // (the mute defers it, it does not drop it), and without a fresh stamp
    // that event would read as somebody else having rewritten the file.
    const at = await window.prism.statFile(target)
    // Clean only if it still IS what was written, and only for the file that
    // was saved (2026-10-16): typing during a slow save stays dirty, and a
    // file switched to meanwhile keeps its own buffer.
    const landing = landSave(
      target,
      pathRef.current,
      text,
      () => view.current?.state.doc.toString() ?? text,
      () => getPending(target)
    )
    if (landing.here) {
      if (at && !at.isFolder)
        stamp.current = { path: target, at: { mtimeMs: at.mtimeMs, size: at.size } }
      report(landing.buffer)
      setFailed(null)
    } else if (landing.clear) onBuffer(target, null)
    onSaved()
    return true
  }, [path, loadedPath, report, onSaved, onBuffer, getPending, readOnly])

  // The wrap preference is live: changing it in Settings or the menu must
  // reach the editor that is already open, not just the next file.
  useEffect(() => {
    const v = view.current
    if (v) v.dispatch({ effects: wrapComp.reconfigure(wrapFor(name, wrap)) })
  }, [wrap, name])

  // Save and find work before the editor takes focus. Find yields to a focused
  // navigation surface, whose search belongs to the folder rather than this file.
  // Capture, so they land before CodeMirror's own keymap sees them.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const v = view.current
      if (!v) return
      if (host.current?.closest('[inert]')) return
      const target = e.target as HTMLElement | null
      // Some other field has the keyboard (the sidebar's search box, a dialog).
      // Its keys are its own; only the editor's own inputs come back to us.
      const ours = !!target && !!host.current?.contains(target)
      if (isFormField(target) && !ours) return
      if (e.ctrlKey && (e.key === 's' || e.key === 'S')) {
        // Not bound for a reader: the browser's own Ctrl+S (save the page)
        // is what the key means there, and it is left to it.
        if (readOnly) return
        e.preventDefault()
        e.stopPropagation()
        void save()
      } else if (e.ctrlKey && (e.key === 'f' || e.key === 'F')) {
        // The Explorer routes a find key pressed outside its preview
        // (lib/findRoute.ts, owner 2026-11-04).
        if (inNavSurface(target) || yieldsFindToExplorer(host.current, target)) return
        e.preventDefault()
        e.stopPropagation()
        v.focus()
        openSearchPanel(v)
      } else if (e.ctrlKey && (e.key === 'g' || e.key === 'G') && !searchPanelOpen(v.state)) {
        // "Which line is the stack trace pointing at" had no answer but
        // counting. Only while the find panel is SHUT: searchKeymap binds
        // Ctrl+G to find-next, and claiming it at the window would quietly
        // take that away from someone in the middle of a search. F3 is
        // find-next either way.
        e.preventDefault()
        e.stopPropagation()
        v.focus()
        gotoLine(v)
      } else if (e.key === 'Escape' && v.hasFocus) {
        // Back out to the folder's keys. The buffer keeps whatever was typed;
        // App asks about it if and when the user actually leaves the file.
        e.preventDefault()
        e.stopPropagation()
        v.contentDOM.blur()
      }
    }
    return listenOn(wins, 'keydown', onKey, true)
  }, [save, readOnly, wins])

  // The menu's verbs, as callbacks: a ref may not be read while rendering, and
  // menuItems() runs in the render pass that draws the menu.
  const pasteHere = useCallback((): void => {
    void navigator.clipboard.readText().then((text) => {
      const ed = view.current
      if (!ed || !text) return
      ed.dispatch(ed.state.replaceSelection(text))
      ed.focus()
    })
  }, [])
  const selectAll = useCallback((): void => {
    const ed = view.current
    if (!ed) return
    ed.dispatch({ selection: { anchor: 0, head: ed.state.doc.length } })
    ed.focus()
  }, [])
  const findHere = useCallback((): void => {
    const ed = view.current
    if (ed) openSearchPanel(ed)
  }, [])
  const gotoHere = useCallback((): void => {
    const ed = view.current
    if (!ed) return
    ed.focus()
    gotoLine(ed)
  }, [])

  /** The editor's menu; the rows and the reasons are in menus/viewers/code. */
  const menuItems = (hasSel: boolean): MenuItem[] =>
    codeMenu({
      path,
      readOnly,
      hasSel,
      wraps: wrapsFor(wrap, isProse(name)),
      setWrapPref,
      ready,
      dirty,
      tailed: !!tailed,
      following,
      pasteHere,
      clip: (verb) => void ownDocument(host.current).execCommand(verb),
      selectAll,
      findHere,
      gotoHere,
      toggleFollow,
      save
    })

  const saveShown = !readOnly && (dirty || !!onClose)
  return (
    <div
      // Only while the caret is actually in the file: App's Escape (close the
      // window) has to yield to the editor's, but only when there is one.
      data-owns-escape={editing ? '' : undefined}
      ref={host}
      onContextMenu={(e) => {
        e.preventDefault()
        // Whether anything is selected is read HERE, not while rendering: a
        // ref may not be touched during render, and the selection that
        // matters is the one at the moment of the right-click anyway.
        const v = view.current
        setMenu({
          x: e.clientX,
          y: e.clientY,
          hasSel: !!v && v.state.selection.ranges.some((r) => !r.empty),
          at: e.currentTarget
        })
      }}
      className="relative h-full w-full"
    >
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          at={menu.at}
          // The builder only hangs these handlers on its rows' onPick; nothing
          // is called while rendering, which is what this rule fears.
          // eslint-disable-next-line react-hooks/refs
          items={menuItems(menu.hasSel)}
          onClose={() => setMenu(null)}
        />
      )}
      {!ready && (
        <LoadingState className="absolute inset-0" />
      )}

      {/* Quiet until there is something to say: the pill appears when the buffer
          differs from disk, or when the pencil put us in a mode to leave. */}
      {tailed && (
        <div className={`pointer-events-none absolute left-1/2 top-3 z-10 -translate-x-1/2 ${CENTRED_PILL} rounded-full border border-[color:var(--p-divider)] bg-[var(--p-side-flat)]/95 px-3 py-1 text-[11.5px] text-[var(--p-dim)]`}>
          Showing the end of this file ({formatBytes(tailed.size)} in all), and following it. Read-only.
        </div>
      )}
      {!tailed && following && (
        <div className={`pointer-events-none absolute left-1/2 top-3 z-10 -translate-x-1/2 ${CENTRED_PILL} rounded-full border border-[color:var(--p-divider)] bg-[var(--p-side-flat)]/95 px-3 py-1 text-[11.5px] text-[var(--p-dim)]`}>
          Following this file. Read-only.
        </div>
      )}
      {unreadable && (
        <StageNotice className="pointer-events-none z-10 bg-[var(--p-bg)]/92" text={unreadable === 'too-large' ? TOO_LARGE : UNREADABLE} op="code">
          <div className="max-w-[26rem] text-sm text-[var(--p-text-soft)]">
            {unreadable === 'too-large'
              ? TOO_LARGE
              : UNREADABLE}
          </div>
        </StageNotice>
      )}
      {/* Where the caret is. Only while the editor has FOCUS, so a file you
          are reading from the sidebar stays chrome-free - the same rule that
          decides who owns the vertical keys. Bottom RIGHT, because the dirty
          and Done pill already owns the centre and two pills at one anchor
          would sit on top of each other. In a viewer too narrow for both side by
          side (audit #82: the Explorer's preview pane) the caret pill rises above the
          Save pill. The wrapper is the container the narrowness is measured on: zero
          tall, so it paints nothing and holds no layout. */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-0 @container">
      {editing && (
        <div className={`pointer-events-none absolute bottom-4 right-4 z-10 rounded-full border border-[color:var(--p-divider)] bg-[var(--p-side-flat)]/90 px-2.5 py-1 text-[11px] tabular-nums text-[var(--p-dim)] ${saveShown ? (failed ? CARET_ABOVE_WIDE : CARET_ABOVE) : ''}`}>
          Ln {caret.line}, Col {caret.col}
          {caret.sel > 0 && ` (${caret.sel} selected)`}
        </div>
      )}
      {saveShown && (
        <div className={`pointer-events-auto absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 ${CENTRED_PILL} items-center gap-1 rounded-full border border-[color:var(--p-divider)] bg-[var(--p-side-flat)] px-2 py-1 text-[var(--p-text)]`}>
          {failed && (
            <span className="px-2 text-[11.5px] text-[#d97b84]">
              {failed === 'gone'
                ? 'Couldn’t save: that folder is gone.'
                : failed === 'EACCES' || failed === 'EPERM'
                  ? 'Couldn’t save: the file is read-only.'
                  : failed === 'ENOSPC'
                    ? 'Couldn’t save: the disk is full.'
                    : 'Couldn’t save.'}
            </span>
          )}
          {onClose && (
            <button
              className="rounded-full px-3 py-1 text-[12px] font-semibold text-[var(--p-text-soft)] hover:bg-[var(--p-hover-hi)] hover:text-[var(--p-text)]"
              onClick={onClose}
              title="Stop editing"
            >
              Done
            </button>
          )}
          <button
            className={`rounded-full px-3 py-1 text-[12px] font-semibold ${
              dirty
                ? 'bg-[var(--p-accent)] text-[var(--p-on-accent)] hover:brightness-110'
                : 'text-[var(--p-dim)] hover:bg-[var(--p-hover-hi)]'
            }`}
            onClick={() => void save()}
            title="Save (Ctrl+S)"
          >
            Save
          </button>
        </div>
      )}
      </div>
    </div>
  )
}
