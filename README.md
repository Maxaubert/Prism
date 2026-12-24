<div align="center">
  <img src="build/icon.png" alt="Prism" width="116">

  # Prism

  A fast, universal media viewer for Windows. Open anything, view it beautifully.

  [![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-0078D4?style=flat-square)](https://github.com/Maxaubert/Prism/releases/latest)
  [![Built with](https://img.shields.io/badge/Electron%20·%20React%20·%20TypeScript-2b2e3a?style=flat-square)](#build-from-source)
  [![License: proprietary](https://img.shields.io/badge/License-proprietary-6b7280?style=flat-square)](#license)
</div>

---

<div align="center">
  <a href="docs/media/prism.mp4">
    <picture>
      <source srcset="docs/media/prism.avif" type="image/avif">
      <img src="docs/media/prism.webp" alt="Prism opening a photograph, a video, an audio file and a document" width="760">
    </picture>
  </a>

  <sub><a href="docs/media/prism.mp4">Download the film as an MP4</a></sub>
</div>

---

Prism opens an image, a video, an audio file, or a PDF and shows it instantly, then lets
you arrow through the rest of the folder without a beat. It is the "quick look" Windows
never shipped: one small app that opens everything and looks good doing it.

> Early development. See [`ROADMAP.md`](ROADMAP.md) for the plan and phases.

## What it is

- **Images**: zoom, pan, fit, rotate, fullscreen; common and exotic formats.
- **Video**: play / pause / seek / volume / fullscreen, frame-step, and a settings menu with
  speed, loop, autoplay (the next video in the folder plays itself), and subtitles: sidecar
  `.srt`/`.vtt` files are found by name, next to the file or in `Subs/`.
- **Audio**: play with a live circular visualizer; the same settings menu (speed, loop,
  autoplay the next track).
- **PDF**: Prism's own viewer, no browser chrome: continuous pages, zoom and fit, text
  selection, and its own Ctrl+F that counts matches across the whole document.
- **Documents**: markdown renders formatted (badges, images, even embedded video); plain text
  stays clean and monospaced.
- **Folder aware**: open one file, then use the arrow keys to move through its neighbours.
  Choose whether the arrows stay within media, within documents, or one file type, from the
  filter in the Explorer or Settings → General.
- **The usual file keys, in the Explorer**: `Ctrl+A` selects all, `Ctrl+Shift+A`
  or `Esc` clears; `Shift+Up/Down/Home/End` extend the selection and `Ctrl+Up/Down/Home/End`
  move without changing it, with `Ctrl+Space` to mark the row you are on (marking never opens
  or plays anything); `Space` shows or hides the preview pane (or, with Settings > Explorer > "Preview opens in: Window", a Quick Look style preview window over the Explorer); `Ctrl+C/X/V` copy, cut and paste files, `Ctrl+Z` / `Ctrl+Y` undo and
  redo; `Ctrl+Shift+N` makes a new folder and names it; `Del`, `Ctrl+D` and `Shift+Del` all go
  to the Recycle Bin; `F2` renames; `Alt+Left/Right/Up` go back, forward and up; type a name to jump to it; `Ctrl+F` or `F3` searches;
  `Alt+Enter` shows Properties; `Ctrl+Shift+C` copies the full paths; `Ctrl+Enter` opens a
  folder in a new tab.
- **Code, highlighted**: source files open with syntax colouring, line numbers, folding and
  their own `Ctrl+F`, across ~150 languages. Where the language has a real grammar, a syntax
  error gets the red underline you would expect from an editor.
- **Edit text files in place**: any text file is editable where it sits, `Ctrl+S` to save. Click
  into the text to get a caret; until you do, the arrow keys keep paging the folder. Markdown
  keeps a pencil in the top bar, to swap its rendered page for its raw source. Wander off to
  another file and your edits wait for you: unsaved files are marked in the tab strip, and nothing
  closes Prism out from under them.
- **Zips are folders**: a zip (and a 7z, rar, tar, iso and the rest) keeps its icon but opens
  like any other folder, in the Explorer . One address runs through it,
  Back and Forward walk in and out, and sorting, search and the preview pane work inside it.
  A strip names the archive with Extract here and Extract to...; the right-click menus are the
  archive's (extract, add files, rename and delete inside a zip). A file inside opens
  read-only, unpacked to a temporary folder that is cleared when Prism closes.
- **Opens from Explorer**: opt in to make Prism the default viewer for the file types you choose.
- **In Explorer's right-click menu**: beside the Prism icon, **Open file** on any file and
  **Open in Prism** on a folder, or on the empty space inside one, which opens a tab there.
  On by default, switched in Settings → General; on Windows 11 the entries sit under "Show
  more options" (`Shift+F10`).
- **On your phone**: More (the three dots) > Phone serves the folder you have open to phones on your own
  Wi-Fi. Scan the QR code once, then browse the folder on the phone and play video, audio
  and pictures straight from the PC. The code decides only where you start: the phone lists
  every folder Prism has open and switches between them without another scan, and a reload
  comes back to the folder you were in, or the film you were watching. Plain HTTP on your own
  network, nothing leaves it; the PC lists every paired phone and can forget one at any time. What the phone cannot play as
  it is (an MKV, HEVC on an Android, Dolby audio) the PC's GPU converts live, HDR tone-mapped,
  and the phone seeks through it like any other file. PDFs, markdown, code, office and ebook
  documents, comics and archives open on the phone too, read-only: nothing on the phone can
  change a file on the PC. Search from the phone with the same box the Explorer has - a couple
  of words in any order, `"a phrase"`, `*.mp4`, `ext:pdf`, `-drafts` - and a file three
  folders down is one tap away instead of unreachable, and the list narrows as you type
  rather than going blank while the PC answers. Films go fullscreen by whatever route
  the phone actually has, the page itself on Android and an iPhone's own player on iOS.
  Everything is sized for a thumb, and while a film is playing a tap brings the controls
  back instead of pausing; the tap after that pauses, the way every phone player behaves.
  There is one screen, the folder: the phone plays what it opens, and never drives the PC.

- **Gets back up on its own**: if the window's page crashes or hangs, Prism reloads it, and
  a window that keeps failing is rebuilt. Opening a file always brings up a working window.
  Crash reports stay on your PC (in Prism's own folder under `%APPDATA%`) and are never
  uploaded anywhere.
- **Keeps a diagnostics log, on your PC only**: when Prism stalls or hits an error it writes down
  what was slow and what you had just done, in `%APPDATA%\Prism\logs` (every Prism window writes
  to the same log). That includes full file and folder paths, archive
  names and where they were extracted to, and what you searched for, in plain text. It is never
  sent anywhere.
  Settings > Diagnostics opens the folder, turns on detailed logging and marks the moment
  something went wrong.

- **Opens instantly, every time**: the Explorer shows the folder you left, even right after a
  restart, because it keeps a small list of what is in the folders you open (file names, sizes
  and dates). That list stays on your PC, under Prism's own folder in `%APPDATA%`, is never
  sent anywhere, and is never kept for network or removable drives. Turn it off or clear it in
  Settings → General → Remember folders.

Prism is a **viewer**, not a library or editor. It stays fast, quiet, and out of the way.

## Install

Download `Prism-Setup-x64-<version>.exe` from
[Releases](https://github.com/Maxaubert/Prism/releases/latest) and run it. Prism installs for your
user only and runs without administrator rights.

Setup asks for administrator approval for one optional part: a small search service that reads the
file index of your drives, so search and folder sizes are fast. You can say no. Prism then indexes the
folders you visit instead, and the next update asks again. If you said yes, later updates do not ask,
but uninstalling asks once more, to remove the service.

The installer is unsigned, so Windows SmartScreen may warn on first run: **More info → Run anyway**.

## Build from source

Requires Windows and Node.js 22.22.2+, 24.15+ or 26+. `npm run package` also builds Prism's own
native addon, which needs Python 3 and the Visual Studio Build Tools with the "Desktop development
with C++" workload.

```bash
npm install
npm run fetch:bin  # once per clone: the bundled programs, into vendor/
npm run dev        # launch with hot reload
npm run typecheck  # tsc project checks
npm run lint       # eslint
npm test           # unit tests (vitest)
npm run package    # build the Windows installer into dist/
```

`npm run fetch:bin` downloads the four programs Prism bundles into `vendor/` and verifies each
against a pinned SHA-256. They are not in git. `npm run package` and `npm run e2e` run it for
you; `npm run dev` does not, and without them it cannot convert media, open most archives,
play MIDI or search with the index.

Stack: Electron + TypeScript, React + Vite + Tailwind v4. See `CLAUDE.md` for the working rules, `docs/architecture.md` for architecture and
`docs/features.md` for scope.

## Third-party

Prism bundles four programs, each used unmodified, as a separate program, and each fetched at
build time from a pinned release (see `tools/fetch-*.mjs`).

- **[ffmpeg](https://ffmpeg.org)** ([BtbN](https://github.com/BtbN/FFmpeg-Builds) **LGPL
  shared** build, [LGPL v3+](https://www.gnu.org/licenses/lgpl-3.0.html), with libraries under
  other licences, none of them GPL only) -
  decodes the audio Chromium will not (Dolby Digital, DTS, TrueHD), converts video it cannot
  show (MPEG-2, Xvid, WMV, ProRes), and reads the stills it cannot draw. The shared build is
  deliberate: its DLLs can be replaced with your own build of the same libraries. Licence at
  `resources/bin/LICENSE-ffmpeg.txt`, and those of the libraries inside it at
  `resources/bin/LICENSES-ffmpeg-libraries.txt`.
- **[7-Zip](https://www.7-zip.org)** (LGPL, with the unRAR restriction on its rar code) -
  lists and extracts 7z, rar, tar, gz and the rest. Licence at `resources/bin/LICENSE-7zip.txt`.
- **[FluidSynth](https://www.fluidsynth.org)** (LGPL v2.1) with the **FluidR3Mono** General
  MIDI soundfont (MIT, Frank Wen; mono conversion by Michael Cowgill) - synthesises MIDI,
  which is a score rather than a recording. Licences at `resources/bin/LICENSE-fluidsynth.txt`
  and `resources/bin/LICENSE-soundfont.md`.
- **[Everything](https://www.voidtools.com)** and its command line client ES (voidtools; Everything
  under its own permissive licence, ES under MIT) - fast file search and folder sizes. Prism runs
  its own private copy and never changes an Everything you installed yourself. Licences beside it in
  `resources/everything`.

The full list of what Prism ships, with each component's licence and where its text lives, is
in [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md).

## License

Prism is **proprietary**. Copyright (c) 2026 Max Aubert, all rights reserved. The source code
may not be used, copied, modified or redistributed without written permission; official
binaries are free to install and use, personally or inside an organisation. See [`LICENSE`](LICENSE).

Releases published on or before 2026-10-03 (up to `v0.79.1`) were issued under the MIT licence,
and that grant still covers those versions. It does not extend to anything after them.

Third-party components and their licences are listed in [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md).

Commercial licensing enquiries: aubert@post.com
