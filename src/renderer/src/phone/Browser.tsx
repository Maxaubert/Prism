import { useEffect, useLayoutEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react'
import type { SearchHit, ViewerFile } from '@shared/types'
import type { StepDir } from '../lib/slideshow'
import { extOf } from '@shared/path'
import { THIS_PC, answerFor, crumbs, emptyNote, fileFromHit, parentOf, samePath, scrollCrumbsToEnd, stepFile } from './browse'
import { NO_MATCHES } from '../lib/emptyText'
import { formatBytes } from '../lib/format'
import { narrowHits } from './narrow'
import { PhoneViewer } from './PhoneViewer'
import { Failed } from './Failed'
import { listFolder, searchHere, type FolderAnswer } from './prismShim'
import { placeUrl, readPlace } from './place'
import { ROW_CLASS } from './rows'
import { ScrollPlaces, listKey } from './scrollPlaces'
import { thumbUrl } from './api'
import { thumbClass } from './thumbClass'
import { readView, writeView, type PhoneView } from './view'
import { Places } from './Places'
import { Icon } from '../components/icons/Icon'
import { EntryIcon } from '../components/icons/EntryIcon'

/** The debounce the sidebar's own search box waits, so a phone typing at the
 *  same speed costs the PC the same number of walks. KEPT at 180ms rather
 *  than lowered (2026-09-08): what was slow was the blank list, not the walk
 *  - the rows narrow locally on the keystroke itself now, so the wait is
 *  confirmation rather than the first thing you see, and the PC pays for
 *  exactly the walks it paid for before. */
const DEBOUNCE_MS = 180

/** How long a superseded walk is left alone before asking again, and how many
 *  times. A walk is superseded when somebody else's search bumped the ticket
 *  (the PC's own sidebar, or a second phone), so its empty answer is not
 *  "nothing matches" and must not be drawn as one. Asking again is right;
 *  asking for ever is two clients cancelling each other, so it gives up and
 *  leaves the rows it has rather than emptying the screen. */
const RETRY_MS = 200
const RETRIES = 3

/**
 * One folder at a time, Explorer-shaped (2026-09-06, #104): folders first,
 * then the files Prism can show, tapped to open. The listing is the very
 * one the sidebar gets (`/api/dir` answers with `dir:list`'s output), so the
 * order is the tab's default and a file the PC hides is hidden here too.
 * The viewer takes the whole screen and pages the folder's files with its
 * own next/previous, the way Up/Down page the folder on the PC.
 *
 * ONE SCREEN (2026-09-07, #107): this is it. The explorer is always the
 * shell and a file always opens into `PhoneViewer`. What the phone does NOT
 * do is drive the PC (owner, 2026-09-08, after using it): a Watch / Remote
 * pair of modes was built, then reworked into a per-film "This phone / This
 * PC" target, and then removed root and branch. The phone plays what it
 * opens, and that is the whole shape of it.
 *
 * THE WHOLE PC, LIKE THE EXPLORER (2026-10-14, owner: "basically just on the
 * explorer, meaning youre not tied down to a specific project"). There is no
 * root: the crumbs start at This PC, which is the places page (`Places`), and
 * the hamburger opens the same places as a drawer. Where the phone is comes
 * from the PC (`here`) on a fresh visit and from the URL on a reload.
 *
 * AND IT SEARCHES (2026-09-07, owner ask). The magnifier opens a field over
 * the crumb row, and while it holds a query the results ARE the list: the
 * folder you are in, subfolders included, which is the only way to reach a file
 * more than a tap or two down on a phone that browses one level at a time.
 * The GRAMMAR IS THE DESKTOP'S - every word in any order, "a phrase", globs,
 * `ext:` and `-exclusions` - because the field calls `searchHere`, which the
 * server answers with the same `searchFiles` the desktop always used. It is
 * taught in one place (`shared/searchQuery`) and there is nothing here that
 * could teach it differently.
 */
export function Browser({
  here
}: {
  /** Where the PC says this phone left off; null is This PC. */
  here: string | null
}): JSX.Element {
  // WHERE THIS PHONE LEFT OFF (2026-09-08, owner: "when i refresh a page it
  // should reload me on that file"). Read ONCE, on mount: the URL is written
  // from this component's own state from here on, so reading it again would
  // be reading back what it had just said. A URL with no place in it is
  // where the PC says the phone was (`here`).
  const [start] = useState(() => readPlace(window.location.search, here))
  const [dir, setDir] = useState(start.dir)
  // Tagged with the folder it answers for, so walking into another folder
  // shows nothing (no loading text, #271) rather than the old rows, and an answer that arrives
  // late for a folder already left is ignored rather than shown.
  const [loaded, setLoaded] = useState<{ dir: string; answer: FolderAnswer } | null>(null)
  /** Bumped by Retry: the folder, or the search, is asked for again. */
  const [tries, setTries] = useState(0)
  const [open, setOpen] = useState<ViewerFile | null>(null)
  // The file the phone was TAPPED onto, as against the one a reload put back
  // (#139): a tap on a film plays it, a reload lands on it paused.
  const [picked, setPicked] = useState<string | null>(null)
  const pick = (f: ViewerFile): void => {
    setPicked(f.path)
    setOpen(f)
  }
  /** The file the URL named, until the folder holding it has listed. */
  const [want, setWant] = useState<string | null>(start.file)
  /** Whether the field is showing; the query is what decides what is listed. */
  const [searching, setSearching] = useState(false)
  const [view, setView] = useState<PhoneView>(() => readView())
  const pickView = (v: PhoneView): void => {
    setView(v)
    writeView(v)
  }
  /** Whether the places drawer is showing over the folder. */
  const [placesOpen, setPlacesOpen] = useState(false)
  const [query, setQuery] = useState('')
  // Keyed by the query it answers, exactly as the sidebar's panel keys its
  // own, so a slow walk never draws under a newer search.
  const [found, setFound] = useState<{ q: string; dir: string; hits: SearchHit[]; truncated: boolean } | null>(
    null
  )
  /** The query whose ask has FINISHED, which is not the same as the query
   *  that has an answer: a walk superseded past its retries finishes without
   *  one, and an indicator that never stops is a page that looks stuck. It is
   *  written only when an ask lands, so nothing here sets state while an
   *  effect runs. */
  const [settled, setSettled] = useState<string | null>(null)
  /** A search that was never answered, which is not "nothing matches". */
  const [searchFailed, setSearchFailed] = useState<{ q: string; dir: string; text: string } | null>(null)
  // Cleared on the way IN to a new query rather than in an effect (the shape
  // the players use for a new file): backspacing to a query that was answered
  // a moment ago starts a fresh walk, and comparing to the query alone would
  // call that walk finished before it had been made.
  const [askFor, setAskFor] = useState(query)
  if (askFor !== query) {
    setAskFor(query)
    setSettled(null)
  }

  useEffect(() => {
    // This PC is the places page, which reads its own answer.
    if (dir === THIS_PC) return
    let live = true
    void listFolder(dir).then((answer) => {
      if (live) setLoaded({ dir, answer })
    })
    return () => {
      live = false
    }
  }, [dir, tries])

  // The place, written as it changes (see ./place). A phone reloads for
  // reasons nobody chose - a background tab dropped, the Wi-Fi gone, the
  // screen locked - so where it comes back is worth a `replaceState` per tap.
  useEffect(() => {
    // Nothing is written while a restored file is still waiting for its folder
    // to list: for those few hundred milliseconds the URL would name the
    // folder, and a reload in that moment would lose the very file it is on
    // its way back to.
    if (want) return
    window.history.replaceState(null, '', placeUrl({ dir, file: open?.path ?? null }))
  }, [dir, open, want])

  // An emptied field leaves the last answer where it is rather than clearing
  // it: what is DRAWN is keyed by the query, so an old answer is already
  // invisible, and clearing it here would be a setState inside an effect for
  // no one's benefit. It is also what the next keystroke narrows from.
  useEffect(() => {
    if (!query) return
    let alive = true
    let asks = 0
    let t: ReturnType<typeof setTimeout>
    const ask = (): void => {
      // The folder you are in, and everything below it.
      void searchHere(dir, query).then((r) => {
        if (!alive) return
        if ('failed' in r) {
          setSearchFailed({ q: query, dir, text: r.failed })
          setSettled(query)
          return
        }
        setSearchFailed(null)
        // A SUPERSEDED walk is not an answer (2026-09-08): main stops a
        // cancelled walk where it stands and answers with no hits, which is
        // the same shape as "nothing matches" - and drawn as one it empties a
        // list that was right. Ask again instead, and past a few tries leave
        // the rows where they are rather than swapping them for a hole.
        if (r.superseded) {
          if (asks++ < RETRIES) {
            t = setTimeout(ask, RETRY_MS)
            return
          }
        } else {
          setFound({ q: query, dir, hits: r.hits, truncated: r.truncated })
        }
        setSettled(query)
      })
    }
    t = setTimeout(ask, DEBOUNCE_MS)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [dir, query, tries])

  // The crumb row shows the end of its trail, the folder you are in (audit #38):
  // on every folder, and when the row's width changes (a turn of the phone).
  const crumbNav = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    const nav = crumbNav.current
    if (!nav) return
    scrollCrumbsToEnd(nav)
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => scrollCrumbsToEnd(nav))
    ro.observe(nav)
    return () => ro.disconnect()
  }, [dir, open, searching])

  const folder = loaded?.dir === dir ? loaded.answer : null
  const listing = folder && 'listing' in folder ? folder.listing : null
  /** The PC refuses the folder: deleted, renamed, a drive pulled. */
  const gone = !!folder && 'gone' in folder
  /** The PC did not answer, which says nothing about the folder. */
  const failed = folder && 'failed' in folder ? folder.failed : null

  // THE FILE THE URL NAMED opens as soon as its folder has listed, and it is
  // resolved from that listing rather than from a route of its own: the
  // listing already carries the name, kind and size a viewer reads, and a file
  // that has been deleted or renamed is simply not in it - which IS the
  // fallback (the folder, showing) with no second way to fail. Done while
  // RENDERING, the shape the search's `askFor` uses: by the time an effect
  // ran, the folder would have had a frame of its own on screen first.
  // A folder that never answered keeps the file waiting for the Retry.
  if (want && folder && failed === null) {
    const f = listing?.files.find((x) => samePath(x.path, want)) ?? null
    setWant(null)
    if (f) setOpen(f)
  }

  // Keyed by the folder too (audit #48): a walk into another folder leaves
  // the old answer in state, and it must neither count as this folder's
  // answer nor be narrowed into its preview.
  const answer = answerFor(found, query, dir)
  const foundHere = found && samePath(found.dir, dir) ? found : null
  /** Whether a walk is still out for what the field holds. */
  const pending = !!query && settled !== query
  /**
   * The rows on screen: the PC's answer once it lands, and until then the
   * last answer NARROWED locally (see ./narrow). The list used to go blank
   * for the debounce plus a Wi-Fi round trip on every single keystroke, which
   * is what made a 73-357ms search feel slow (owner, 2026-09-08).
   */
  const rows = useMemo(
    () => (answer ? answer.hits : narrowHits(foundHere, query)),
    [answer, foundHere, query]
  )
  const failedSearch =
    searchFailed && searchFailed.q === query && samePath(searchFailed.dir, dir) ? searchFailed.text : null
  const retry = (): void => {
    setLoaded(null)
    setSearchFailed(null)
    setSettled(null)
    setTries((n) => n + 1)
  }

  // Each list draws where it was left (./scrollPlaces).
  const [scrolls] = useState(() => new ScrollPlaces())
  const listed = listKey(dir, query)
  const drawn = !open && (query ? rows !== null : listing !== null)
  useLayoutEffect(() => {
    if (drawn) document.body.scrollTop = scrolls.back(listed)
  }, [drawn, listed, scrolls])
  const leaveList = (): void => {
    if (drawn) scrolls.leave(listed, document.body.scrollTop)
  }
  const search = (q: string): void => {
    leaveList()
    if (q) scrolls.forget(listKey(dir, q))
    setQuery(q)
  }

  // What next/previous page while a file is open: the list it was opened
  // FROM. A hit lives anywhere under the folder, so paging the folder's own
  // files would step to something you were not looking at, and for a hit
  // from another folder it would step to nothing at all.
  const files = useMemo(
    () =>
      query ? (rows ?? []).filter((h) => !h.isFolder).map(fileFromHit) : (listing?.files ?? []),
    [query, rows, listing]
  )
  const step = (d: StepDir): void => {
    if (!open) return
    const next = d === 'first' ? files[0] : stepFile(files, open.path, d)
    if (next) pick(next)
  }

  // A markdown's link to a local file opens it if the folder HOLDING the
  // markdown lists it, and is otherwise ignored (#106): the phone browses one
  // level at a time and has no tree to walk to a file elsewhere. That folder
  // is the one on screen, except for a search hit from a subfolder, whose own
  // folder is asked for then (audit #330).
  const openLocal = (p: string): void => {
    const from = open
    const holder = from && parentOf(from.path)
    if (!holder) return
    const answer = listing && samePath(holder, dir) ? Promise.resolve({ listing }) : listFolder(holder)
    void answer.then((a) => {
      const hit = 'listing' in a ? a.listing.files.find((f) => samePath(f.path, p)) : undefined
      if (!hit) return
      setPicked(hit.path)
      // Only over the file the link was tapped in: it may be closed by now.
      setOpen((now) => (now?.path === from.path ? hit : now))
    })
  }

  /** To another folder: back UP to where its list was left, or INTO one, which
   *  starts at its top. */
  const goTo = (p: string, how: 'up' | 'into'): void => {
    leaveList()
    if (how === 'into') scrolls.forget(listKey(p, ''))
    setWant(null)
    setDir(p)
  }
  const openFromList = (f: ViewerFile): void => {
    leaveList()
    pick(f)
  }

  /** A folder, whether it came from the listing, a hit or a place: walking
   *  there is what the tap means, so the search and the drawer close and the
   *  folder is the view. */
  const walkTo = (p: string): void => {
    goTo(p, 'into')
    setQuery('')
    setSearching(false)
    setPlacesOpen(false)
  }

  if (open) {
    return (
      <PhoneViewer
        file={open}
        autoplay={picked === open.path}
        onClose={() => setOpen(null)}
        onStep={step}
        canStep={(d) => !!stepFile(files, open.path, d)}
        onOpenLocal={openLocal}
      />
    )
  }

  const up = parentOf(dir)
  const trail = crumbs(dir)
  const atPc = dir === THIS_PC
  return (
    <div
      className="flex min-h-dvh flex-col bg-[var(--p-bg)] text-[var(--p-text)]"
      data-phone-browser
    >
      <header className="sticky top-0 z-10 flex flex-col border-b border-[color:var(--p-line)] bg-[var(--p-bg)] pt-[env(safe-area-inset-top)]">
        <div className="flex items-center gap-1 px-2">
          {searching ? (
            <>
              <span
                className="grid h-[var(--phone-touch)] w-[var(--phone-touch)] shrink-0 place-items-center opacity-60"
                aria-hidden
              >
                <MagnifierIcon />
              </span>
              <input
                className="min-h-[var(--phone-touch)] min-w-0 flex-1 bg-transparent text-[17px] outline-none placeholder:opacity-50"
                // The phone's own keyboard is the thing to get right here: a
                // search field spells its return key "Search" and neither
                // corrects nor capitalises what is typed into it, because a
                // file name is not prose.
                type="search"
                inputMode="search"
                enterKeyHint="search"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                autoFocus
                aria-label="Search this folder"
                placeholder="Search"
                value={query}
                onChange={(e) => search(e.target.value)}
                data-phone-search
              />
              <button
                className="grid h-[var(--phone-touch)] w-[var(--phone-touch)] shrink-0 place-items-center rounded"
                // One X, two steps, which is how a phone's search field behaves
                // everywhere: it empties a field that holds something, and
                // closes an empty one, so clearing lands you back in the folder
                // you were in rather than taking the field away mid-thought.
                aria-label={query ? 'Clear search' : 'Close search'}
                onClick={() => (query ? search('') : setSearching(false))}
                data-phone-search-clear
              >
                <Icon name="close" size={22} weight="2.2" join={false} />
              </button>
            </>
          ) : (
            <>
              {/* THE WAY OUT OF THIS FOLDER ALTOGETHER (2026-09-09, owner;
                  the places since 2026-10-14). A hamburger is what a phone
                  means by "everything else is over here", it is present in
                  every directory, and it is absent while a file is open
                  because that screen is the file's. */}
              <button
                className="grid h-[var(--phone-touch)] w-[var(--phone-touch)] shrink-0 place-items-center rounded active:bg-[var(--p-hover)]"
                onClick={() => setPlacesOpen(true)}
                aria-haspopup="dialog"
                aria-expanded={placesOpen}
                aria-label="Places"
                data-phone-places-open
              >
                <HamburgerIcon />
              </button>
              {up !== null && (
                <button
                  className="grid h-[var(--phone-touch)] w-[var(--phone-touch)] shrink-0 place-items-center rounded active:bg-[var(--p-hover)]"
                  aria-label="Up"
                  onClick={() => goTo(up, 'up')}
                >
                  <Icon name="chevronLeft" size={22} weight="2.2" />
                </button>
              )}
              <nav
                ref={crumbNav}
                className="flex min-h-[var(--phone-touch)] min-w-0 flex-1 items-center gap-1 overflow-x-auto whitespace-nowrap text-[15px]"
                aria-label="Folder"
              >
                {trail.map((c, i) => {
                  const last = i === trail.length - 1
                  return (
                    <span key={c.path || 'pc'} className="flex shrink-0 items-center gap-1">
                      {/* A separator BETWEEN names, so there is none after the
                          last one (2026-09-08, owner). The desktop archive
                          panel keeps its trailing chevron on purpose
                          (2026-08-31) and is left exactly as it is: there the
                          row stands alone, while here it sits beside the Up
                          chevron, and a chevron pointing back next to a
                          chevron pointing on reads as a back and a forward
                          button - two controls, one of which does nothing. */}
                      {i > 0 && (
                        <span className="opacity-40" aria-hidden>
                          &rsaquo;
                        </span>
                      )}
                      <button
                        // The names ARE the way back up, so they are drawn as
                        // things to press: the accent on every folder above
                        // this one, and full contrast on the one you are in,
                        // where dimming them all read as a caption.
                        className={`rounded px-2 py-2 active:bg-[var(--p-hover)] ${
                          last ? 'font-semibold' : 'text-[var(--color-accent-hi)]'
                        }`}
                        aria-current={last ? 'location' : undefined}
                        data-phone-root={i === 0 ? '' : undefined}
                        data-phone-crumb
                        onClick={() => goTo(c.path, 'up')}
                      >
                        {c.name}
                      </button>
                    </span>
                  )
                })}
              </nav>
              {/* LIST OR GRID (#135, owner): a TOGGLE (#143, owner) - one
                  segmented pill, the active half filled in the accent - and
                  the choice remembered on this phone. A folder's; This PC is
                  a list of places, and searching it would be the whole PC. */}
              {!atPc && (
              <span
                className="my-auto flex h-9 shrink-0 items-stretch rounded-lg bg-[var(--p-hover)] p-0.5"
                role="group"
                aria-label="View"
                data-phone-view-toggle
              >
                {(['list', 'grid'] as const).map((v) => (
                  <button
                    key={v}
                    className={`grid w-10 place-items-center rounded-md ${
                      view === v ? 'bg-[var(--p-accent)] text-[var(--p-on-accent)]' : 'opacity-60'
                    }`}
                    aria-label={v === 'list' ? 'List' : 'Grid'}
                    aria-pressed={view === v}
                    data-phone-view={v}
                    onClick={() => pickView(v)}
                  >
                    {v === 'list' ? <ListIcon /> : <GridIcon />}
                  </button>
                ))}
              </span>
              )}
              {!atPc && (
                <button
                  className="grid h-[var(--phone-touch)] w-[var(--phone-touch)] shrink-0 place-items-center rounded"
                  aria-label="Search"
                  onClick={() => setSearching(true)}
                  data-phone-search-open
                >
                  <MagnifierIcon />
                </button>
              )}
            </>
          )}
          {/* A search is still running. It sits on the header's own bottom edge
            rather than in the list, because the list is showing rows - the
            last answer, narrowed - and a line that pushed them down would be
            the layout shift the narrowing exists to avoid. The keyframe is in
            phone.css and applied inline, so no selector here can go stale. */}
          {pending && (
            <span
              className="absolute inset-x-0 bottom-0 h-[2px] overflow-hidden"
              data-phone-searching
              aria-hidden
            >
              <span
                className="absolute inset-y-0 w-2/5 bg-[var(--color-accent-hi)]"
                style={{ animation: 'phone-searching 1.1s ease-in-out infinite' }}
              />
            </span>
          )}
        </div>
      </header>
      {placesOpen && (
        <Drawer title="Places" onClose={() => setPlacesOpen(false)}>
          <Places asPage={false} onPick={walkTo} />
        </Drawer>
      )}
      {atPc ? (
        <Places asPage onPick={walkTo} />
      ) : query && failedSearch ? (
        <Failed text={failedSearch} onRetry={retry} />
      ) : query ? (
        <Results
          hits={rows}
          // The count belongs to the ANSWER: "more than 200 matches" under a
          // locally narrowed list would be a number about a search that has
          // not happened yet.
          truncated={!!answer?.truncated}
          pending={pending}
          onOpen={(h) => (h.isFolder ? walkTo(h.path) : openFromList(fileFromHit(h)))}
        />
      ) : (
        <>
          {/* NEVER A DEAD END (2026-10-14): a folder that has gone - deleted,
              renamed, a drive pulled - says so and offers the way out. */}
          {gone && (
            <div className="flex flex-col gap-3 p-4" data-phone-error>
              <p className="text-red-400">This folder is not there any more.</p>
              <div className="flex gap-2">
                {up !== null && up !== THIS_PC && (
                  <button className="rounded border border-[color:var(--p-line)] px-4 py-2" onClick={() => walkTo(up)}>
                    Up
                  </button>
                )}
                <button
                  className="rounded border border-[color:var(--p-line)] px-4 py-2"
                  onClick={() => walkTo(THIS_PC)}
                  data-phone-gone-pc
                >
                  This PC
                </button>
              </div>
            </div>
          )}
          {failed && <Failed text={failed} onRetry={retry} />}
          {listing && emptyNote(listing) && (
            <p className="p-4 opacity-70" data-phone-empty>
              {emptyNote(listing)}
            </p>
          )}
          {listing && view === 'grid' && (
            <ul
              className="grid grid-cols-[repeat(auto-fill,minmax(110px,1fr))] gap-2 p-2 pb-[max(env(safe-area-inset-bottom),8px)]"
              role="list"
              data-phone-grid
            >
              {listing.folders.map((f) => (
                <li key={f.path}>
                  <button className={TILE_CLASS} onClick={() => goTo(f.path, 'into')} data-phone-folder>
                    <span className="grid aspect-square w-full place-items-center rounded-md bg-[var(--p-hover)]">
                      <EntryIcon kind="folder" size={40} />
                    </span>
                    <TileName name={f.name} />
                  </button>
                </li>
              ))}
              {listing.files.map((f) => (
                <li key={f.path}>
                  <button className={TILE_CLASS} onClick={() => openFromList(f)} data-phone-file data-kind={f.kind}>
                    <Tile file={f} />
                    <TileName name={f.name} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {listing && view === 'list' && (
            <ul className="flex flex-col pb-[env(safe-area-inset-bottom)]" role="list">
              {listing.folders.map((f) => (
                <li key={f.path}>
                  <button className={ROW_CLASS} onClick={() => goTo(f.path, 'into')} data-phone-folder>
                    <EntryIcon kind="folder" size={22} />
                    <span className="truncate">{f.name}</span>
                  </button>
                </li>
              ))}
              {listing.files.map((f) => (
                <li key={f.path}>
                  <button
                    className={ROW_CLASS}
                    onClick={() => openFromList(f)}
                    data-phone-file
                    data-kind={f.kind}
                  >
                    <EntryIcon kind={f.kind} ext={f.ext} name={f.name} size={22} />
                    <span className="min-w-0 flex-1 truncate">{f.name}</span>
                    {/* HOW BIG IT IS (2026-09-08, owner: a 126MB sample clip
                        opened in the belief it was the 8.9GB film, and the row
                        said nothing that would have told them apart). The
                        desktop's own formatter, so a size reads the same in
                        both places. A size of 0 is drawn as NOTHING rather
                        than as "0 B": it is also what a file that could not be
                        stat'ed carries, and a number nobody measured is worse
                        than no number. */}
                    {!!f.size && f.size > 0 && (
                      <span
                        className="shrink-0 text-[13px] tabular-nums opacity-60"
                        data-phone-size
                      >
                        {formatBytes(f.size)}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  )
}

/** What the sidebar's panel draws, phone-sized: the name, and under it the
 *  folder the file is in, which is the only thing telling two files of the
 *  same name apart. A hit that is a FOLDER walks there instead of opening.
 *
 *  The rows may be a PREVIEW while `pending` is set (the last answer, narrowed
 *  locally): they are drawn exactly the same, because they are the same rows
 *  and tapping one does the same thing. What says a search is running is the
 *  line on the header, not a different-looking list. */
function Results({
  hits,
  truncated,
  pending,
  onOpen
}: {
  hits: SearchHit[] | null
  truncated: boolean
  pending: boolean
  onOpen: (hit: SearchHit) => void
}): JSX.Element {
  // Nothing to preview and nothing answered: the first query of a session,
  // which is the only time the phone has no rows of its own to narrow.
  if (!hits) return <p className="p-4 opacity-70">Searching…</p>
  if (!hits.length) return <p className="p-4 opacity-70">{NO_MATCHES}</p>
  return (
    <ul className="flex flex-col pb-[env(safe-area-inset-bottom)]" role="list" aria-busy={pending}>
      {hits.map((h) => (
        <li key={h.path}>
          <button
            className={ROW_CLASS}
            onClick={() => onOpen(h)}
            data-phone-hit
            data-kind={h.isFolder ? 'folder' : h.kind}
          >
            {h.isFolder ? (
              <EntryIcon kind="folder" size={22} />
            ) : (
              <EntryIcon kind={h.kind} ext={extOf(h.name)} name={h.name} size={22} />
            )}
            <span className="min-w-0">
              <span className="block truncate">{h.name}</span>
              {h.dir && <span className="block truncate text-[13px] opacity-60">{h.dir}</span>}
            </span>
          </button>
        </li>
      ))}
      {truncated && (
        <li className="p-4 text-[13px] opacity-60">more than {hits.length} matches; keep typing</li>
      )}
    </ul>
  )
}

/**
 * A screen over the folder, which on a phone is what a menu is: a list read
 * with a thumb needs the width and the room, and a popover anchored to a
 * header button on a 390px screen is neither.
 */
/**
 * A SIDEBAR, not a page (2026-09-09, owner: "clicking it opens a sidebar with
 * tabs"). It comes in from the left, over the folder rather than instead of
 * it: the ground behind stays visible and dismisses the drawer when tapped,
 * which is how a phone says "that was a detour". Capped at 320px so it never
 * becomes a full-screen page on a tablet, where the folder beside it is the
 * whole point of a drawer.
 */
function Drawer({
  title,
  subtitle,
  onClose,
  children
}: {
  title: string
  /** One line under the title saying what the list IS (#145): the current
   *  tab is the ticked row, so repeating its path here said it twice. */
  subtitle?: string
  onClose: () => void
  children: ReactNode
}): JSX.Element {
  return (
    <div className="fixed inset-0 z-20 flex pl-[env(safe-area-inset-left)]" data-phone-drawer>
      {/* The ground. It dismisses, and it is what makes this read as a layer
          over the folder rather than a screen that replaced it. */}
      <button
        className="absolute inset-0 bg-black/55"
        style={{ animation: 'phone-scrim-in 160ms ease-out' }}
        aria-label="Close"
        onClick={onClose}
        data-phone-drawer-scrim
      />
      <div
        // The FLAT surface, not --p-bg: several styles are translucent, and a
        // drawer you can read the folder through is a smear rather than a
        // layer. It is the token the context menus use, for the same reason.
        // It comes in from its edge (#145): a layer that appears in place
        // reads as the screen changing, one that slides reads as a drawer.
        className="relative flex h-full w-[86%] max-w-[340px] flex-col rounded-r-2xl border-r border-[color:var(--p-line)] bg-[var(--p-side-flat)] pt-[env(safe-area-inset-top)] text-[var(--p-text)] shadow-[16px_0_48px_rgba(0,0,0,.55)]"
        style={{ animation: 'phone-drawer-in 200ms cubic-bezier(0.2, 0.8, 0.2, 1)' }}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-phone-sheet
      >
        <div className="flex items-center gap-1 px-2 pb-1 pt-2">
          <h2 className="min-w-0 flex-1 px-2">
            <span className="block truncate text-[19px] font-semibold tracking-[-0.01em]">{title}</span>
            {subtitle ? (
              <span className="block truncate text-[13px] font-normal text-[var(--p-text-soft)]">{subtitle}</span>
            ) : null}
          </h2>
          <button
            className="grid h-[var(--phone-touch)] w-[var(--phone-touch)] shrink-0 place-items-center rounded"
            aria-label="Close"
            onClick={onClose}
            data-phone-sheet-close
          >
            <Icon name="close" size={22} weight="2.2" join={false} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto pb-[max(env(safe-area-inset-bottom),12px)]">{children}</div>
      </div>
    </div>
  )
}

/** A tile: the picture where there is one, the kind's chip where there is
 *  not. Asked for lazily, so a folder of three hundred photos asks only for
 *  the tiles on screen, and a file main could not thumbnail falls back to
 *  the chip through the image's own error. */
const TILE_CLASS = 'flex w-full flex-col gap-1.5 rounded-lg p-1 active:bg-[var(--p-hover)]'

/** THE NAME IS A CAPTION UNDER THE TILE, CENTRED (#143, owner; inside the
 *  box was tried and retracted the same day). Two lines at most. */
function TileName({ name }: { name: string }): JSX.Element {
  return (
    <span className="line-clamp-2 break-words text-center text-[13px] leading-tight" data-phone-tile-name>
      {name}
    </span>
  )
}

function Tile({ file }: { file: ViewerFile }): JSX.Element {
  const [failed, setFailed] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const pictured = (file.kind === 'image' || file.kind === 'video') && !failed
  return (
    <span className="relative grid aspect-square w-full place-items-center overflow-hidden rounded-md bg-[var(--p-hover)]">
      {pictured ? (
        <img
          src={thumbUrl(file.path)}
          alt=""
          loading="lazy"
          decoding="async"
          className={thumbClass(file.path, loaded)}
          data-phone-thumb
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
        />
      ) : (
        <EntryIcon kind={file.kind} ext={file.ext} name={file.name} size={40} ground="var(--p-hover)" />
      )}
      {file.kind === 'video' && (
        <span className="absolute bottom-1 right-1 rounded bg-black/60 px-1 text-[10px] text-white" aria-hidden>
          &#9654;
        </span>
      )}
    </span>
  )
}

function ListIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width={22} height={22} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden>
      <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />
    </svg>
  )
}

function GridIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width={22} height={22} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinejoin="round" aria-hidden>
      <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />
    </svg>
  )
}


/** Three lines. Every phone means the same thing by them, which is the point:
 *  it needs no label to be understood, and the drawer behind it is titled. */
function HamburgerIcon(): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      width={22}
      height={22}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      aria-hidden
    >
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  )
}



function MagnifierIcon(): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      width={22}
      height={22}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="M15.5 15.5L21 21" />
    </svg>
  )
}
