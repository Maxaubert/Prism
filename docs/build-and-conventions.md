# Build, test, release and conventions

The full build, test, release and conventions notes, moved verbatim from `CLAUDE.md` on
2026-10-09. `CLAUDE.md` keeps a condensed version of every rule; this file keeps the history and
the reasons behind them (what broke, what was measured).

## Build, test, release

- **What the package holds** (2026-12-24, installer 290 MB to 204 MB, installed 745 MB to 522 MB):
  `app.asar` takes `out/`, `package.json` and the modules `dependencies` reach, nothing else, and
  `tools/check-packed.mjs` fails the build on any other entry or on a missing licence in `resources/bin`.
  Page scripts are minified with function names kept, so the diagnostics log still names them. Only the
  `en-US` and `nb` Chromium packs ship. In another language a page's default formats fall back to English,
  and main tells it which locale to sort names in (`src/main/sortLocale.ts`) when Windows' formats and its
  language list agree on one.
- **After a re-pin of ffmpeg or FluidSynth**, update the list in `tools/gather-licences.mjs` and run it: it
  gathers the licence texts of the libraries built into them into `build/licences/`, which ships.
- **A re-pin of ffmpeg must stay free of GPL-only code** (2026-12-24). Read BtbN's `scripts.d` at the new tag
  as text: every library enabled for `win64 lgpl-shared`, what it pulls in, and its licence. Then look for GPL
  names in the DLLs (`fftw`); `x264` and `rubberband` may show only as `--disable-` in the build's own
  configure line. A library with two licences is fine under the other one. A new demuxer or decoder is placed
  in `src/main/ffmpegInput.ts` by hand.

**The root wall covers `fsmedia://` too** (2026-08-28): media is served only from a root, from
an archive member main extracted on request, or from something main made itself (a converted
copy, a synthesised MIDI wav), each registered as it is handed over. The `fsaudio://` sibling
was walled from the start; this one was not, which was an accident of the two handlers being
written a month apart. One softening, because the wall broke something real: a MARKDOWN
DOCUMENT GRANTS ITS OWN PICTURES (`src/main/docImages.ts`). A doc in `docs/` pointing at
`../assets/logo.png` names a file outside the folder Prism opened in, and the wall refused it -
measured, and a regression against the markdown viewer's own relative-path resolver. Main reads
the document it is about to hand over and allows exactly the image files it names, so a page
still cannot ask for a path the document does not mention. The app's OWN asset tree is servable too, and that is not
optional: pdf.js fetches its cmaps, standard fonts, wasm and icc profiles over
`fsmedia://` because `fetch` refuses file: URLs in a packaged build, so walling
them off broke every PDF that does not embed its fonts - and only in the
PACKAGED app, since dev serves the same data over the vite server. Native
dialogs are parented to the window in the same pass - unparented, Windows makes them modeless and a fullscreen picker never
shows at all - and `file:text` is capped (64MB) and awaited, so a read error is caught rather
than escaping as a rejected invoke. It answers with a REASON, never null: the
editor used to seed itself with "(could not read file)" and record that as the
disk contents, so one Ctrl+S wrote the placeholder over a 200MB log. A file
Prism could not read is now shown as unreadable and cannot be saved at all.

**Standing step, every time a new file type is supported:** ask whether this change adds an
extension. If it does, it goes in `src/shared/fileKind.ts` AND
`build/installer/assoc.nsh`, or Windows will never offer Prism for it - Prism will open the
file happily and be missing from its "Open with", which is exactly what happened to 96
extensions when the code viewer landed. `src/shared/fileAssoc.test.ts` enforces the parity and
names the extensions to add, so the answer to "did I remember?" is `npm test`, not a re-read.
It reads BOTH halves of the .nsh since 2026-08-28: the install macro was tested and the
uninstall one was not, so it fell 96 extensions behind and uninstalling left dead "Open with"
entries pointing at a ProgID that no longer existed.
Bare names (`Dockerfile`, `Makefile`) and dotfiles cannot be registered: Windows associates on
extension and they have none.

**A TEST RUN LEAVES NOTHING IN %TEMP%** (2026-09-28): `vitest.global.ts` points the run's TEMP at
one folder and removes it after (94 folders a run leaked before; 40,809 had built up, and with Temp
open in the tree they were the 47,816-row stall of #235). A new test may mkdtemp freely.

**A UNIT TEST WAITS ON EVENTS, NEVER ON A SLEEP** (2026-11-01, release unit flakes): wait for the
write (`idle()`), the line, the condition (`vi.waitFor`, bounded), or fake the clock; a fixed sleep
that "should be enough" is what failed most release runs on the first try. A test that starts a real
PowerShell goes in `PROCESS_TESTS` (`vitest.config.ts`), which run last, one file at a time
(`src/main/processTests.test.ts` holds it). The
record and each cause: `docs/features.md`, "Unit tests wait on events".

**THE E2E NEVER TOUCHES THE OWNER'S CLIPBOARD** (#356, 2026-10-14): a screenshot taken during a
run pasted as fixture paths. Under `--e2e` every clipboard the app has is one in memory
(`src/main/e2eClipboard.ts`): Electron's `clipboard` in main is patched in place (so the
harness's `app.evaluate(({ clipboard }) => ...)` share it), the file drop
list skips PowerShell, and the page's `navigator.clipboard` reaches it over `e2e:clipboard`
(`renderer/src/lib/e2eClipboard.ts`). A scenario reads the app's clipboard
and never puts the owner's back. Not covered: a NATIVE copy (`document.execCommand('copy')`, the
code viewer's Copy row), which no scenario presses; one that does must stub it first. The
`hotkeys` scenario reads the real clipboard (read-only) and fails if fixture paths reached it.
The one scenario that calls the REAL clipboard is `realClipboard` (2026-12-23): it runs Prism's clipboard
modules on a window station of their own (`tools/e2e/PrivateStation.cs`), which has its own clipboard.

**THE E2E STAYS HEADLESS** (owner, 2026-10-03, after a windowed suite flashed the screen and
was deleted): whatever is added to the e2e keeps its nature, parked offscreen and never taking the focus.

**WHERE E2E CODE GOES** (audit #55, 2026-12-24): a scenario in `tools/e2e/scenarios/<area>.mjs`, exported,
plus its `await run(...)` line in `tools/e2e/run.mjs`, which holds the order, the filter and the summary.
A helper that more than one area uses goes in `tools/e2e/harness.mjs`, next to the shared state; another
module changes that state through `setExtraEnv`, `setExtraArgs` and `addFailure`. An area file never
imports another. `tools/lib/e2eSize.test.mjs` holds the sizes and that every scenario is run.

**AND ON ITS OWN DESKTOP** (owner, 2026-10-28: "going forward can you do your e2e or testing
headless. the current way is constantly stealing focus and distracting whatever im currently
doing"). Offscreen and unfocusable was not enough: helpers and windows the suite starts could still
come to the front. `tools/e2e/hidden.mjs` (what every `npm run e2e*` script calls) creates a second
desktop in the same window station (`tools/e2e/HiddenDesktop.cs`, compiled by PowerShell's
`Add-Type`) and starts the run there; every process it starts inherits that desktop, which can never
hold the owner's foreground. Chromium renders and screenshots there as usual (measured 2026-10-28).
The run's output goes to `.e2e/hidden-run.log`, which the wrapper follows to the terminal, and its
exit code is the run's. Under `CI`, or with `PRISM_E2E_DESKTOP=same`, it runs directly.

`npm run dev` / `npm test` for the inner loop; `npm run e2e` drives the built app through
Playwright and runs OFFSCREEN (`tools/e2e/harness.mjs` `park()`: opacity 0, position -4000,-4000,
off the taskbar) so it never covers what you are doing. Electron has no headless mode, and a
truly hidden window stops answering clicks and screenshots, so parking it is the way.
It also never takes the FOREGROUND (2026-08-28): the suite passes `--e2e`, and main then
creates the window `focusable: false` and `showInactive()`s it, because thirty launches
yanking the caret out of whatever the owner is typing is its own kind of broken. Playwright
drives the page over CDP, which needs no OS focus. MEASURED both ways: without the flag the
new window becomes the foreground window, with it the foreground never changes.
And every scenario REAPS what it leaves behind (same date, same file): an old
scenario's app outlived its `app.close()` - five electron processes still up - and since it
holds the single-instance lock, every scenario after it launched, handed its file over and
exited. Fifteen scenarios failed for one leak, and no amount of retrying could have helped;
only the profile path is matched, so the machine's own Prism is never touched.
`npm run e2e -- <name>` runs only the scenarios whose name contains `<name>`,
and each scenario has its OWN try/catch (2026-08-28): they used to share one,
so the first crash skipped every scenario after it and reported a single
failure. The run ends with a pass/fail/duration table.
`npm run package` builds the NSIS installer;
version lives in `package.json`. **Releasing is automated** (2026-08-21):
a push to main with a new `package.json` version makes `.github/workflows/release.yml` build
and publish release `v<version>` with generated notes. A published version is never replaced: a
push that keeps the version releases nothing, so bump it in the PR that should ship. The run then
ends green with a "Not released" notice (2026-12-24: it used to throw, and five dependency merges
in a row left main red, so a real failure looked like the usual one). `tools/release-needed.mjs`
asks GitHub, `tools/lib/releaseNeeded.test.mjs` holds the rule: a published release without its
installer or signature, or a GitHub that does not answer, still fails the run. A push of docs alone
starts no run. Dependabot PRs do not bump the version, so what they bring ships with the next
bump. CI gates are typecheck, lint, unit tests and the Win+E self-tests (the e2e needs this
machine). Unsigned, per-user, GitHub Releases.

A `research/prism/...` path in the docs or in a comment names one of the owner's own notes. Those
notes are not in this repo.

**Installing is the LAST verification step, every time work is finished** - after typecheck,
lint and the unit tests, and not something to ask about first. They drive the built bundle,
never the shipped app: packaging and installing is what proves the installer still works, that
the associations still register, and that the resident app actually launches.
`npm run package`, then install `dist/Prism-Setup-x64-<version>.exe` silently with `/S`
(per-user, no elevation), closing any running Prism first. Report the installed version.
**A PACKAGE NEEDS A REAL node_modules** (2026-10-13/14): electron-builder run in a worktree whose
`node_modules` is a junction packed only the direct dependencies (60 of 246) and 0.106.8 could not
start ("Cannot find module 'dijkstrajs'"). The build now checks itself: `tools/check-packed.mjs`
is electron-builder's `afterPack` and fails the package, here and in the release workflow, naming
every package `dependencies` reaches that is not in `app.asar` (by name: the packer flattens
nested copies). `node tools/check-packed.mjs <dir with resources\app.asar>` checks any build,
the installed one included. A package worktree gets `robocopy <main>\node_modules ... /E /SL /XJ`,
THEN `npm install` in the worktree: `prism-term-core` is a workspace link, and the copy keeps main's link,
so the worktree would build and test main's `packages/term-core`. `tools/check-core-link.mjs` fails the
`e2e`, `e2e:ui` and `package` scripts (and `tools/e2e/run.mjs`) when
`realpath(node_modules/prism-term-core)` is not `<checkout>/packages/term-core`.

**THE E2E IS THE PR GATE AND NOTHING ELSE; AN INSTALL RUNS NONE** (owner, 2026-09-02, and again
2026-10-03 after installs that ran suites first: "no e2e, just install, e2e only before pr, as part
of the pipeline ... always with prism"). "Install" means package, silent install, launch, report the
version, with no e2e at all. The e2e runs as the gate before a PR is opened or pushed: the
SCENARIOS THAT COVER THE CHANGE while iterating, the whole suite before pushing. Agents and
workflows follow the same split.

**AND THE INSTALL IS NOT DONE UNTIL THE EXE'S TIMESTAMP MOVES** (2026-09-02). Two ways to be
fooled, both met on the same day. `Start-Process -Wait` on the installer hung for five minutes
and had to be killed. And a second installer started while one was already running, or while
Prism was running, sits waiting for the app to close - burning 30% of a core, writing NOTHING,
with a "Prism Setup" window on screen - so the version string still reads correct while the
build is the previous one. That is how a fix gets reported as shipped and looked at in a binary
that does not contain it. Kill every Prism AND every Prism-Setup first, then POLL
`Prism.exe`'s LastWriteTime until it changes, remembering it goes MISSING part way through
(the uninstall phase) before the new one appears. Launch the app only after the setup process
has gone.

## Conventions

- TypeScript, `sealed`-by-default mindset, small focused files, feature-not-layer organization.
- Follow Filesmith's patterns (aliases `@shared`/`@renderer`, eslint/prettier config, IPC shape,
  frameless TopBar) so `prism-core` drops into both apps cleanly.
- No em-dashes anywhere (use en-dashes, commas, or parentheses).
- No new runtime dependencies beyond React / Electron / `prism-core` without a reason. Current
  reasoned exceptions (all viewer-core, destined for `prism-core`): CodeMirror 6
  (`@codemirror/*` + `@lezer/highlight`, the code viewer: highlighting, folding, search and
  syntax-error squiggles across ~150 languages, which is not a thing to hand-roll),
  `react-markdown` +
  `remark-gfm` + `rehype-raw` + `rehype-sanitize` (markdown), `pdfjs-dist` (PDF),
  `heic-convert` (HEIC decode), `adm-zip` (the archive viewer: reading and rewriting zip
  containers is not a thing to hand-roll; pure JS, no native code). The app has no third-party native
  module; its OWN is the `native/sweep` addon (#338), built from source by `npm run build:sweep` with the
  DEV dependency `node-gyp` and MSVC, `/MT`, shipped in `resources\sweep` beside `PrismDwm.exe`'s
  `resources\dwm`, unsigned until SignPath enrolment, where the `.node` must join the set. `exifr` (main-only, the photo's own EXIF). (node-pty, `@xterm/*` and the ConPTY rules left on 2026-10-26.)
