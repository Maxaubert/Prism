# Third-party notices

Prism is proprietary (see `LICENSE`), but it builds on the components below, each under its own
licence. Those licences are unaffected by Prism's licence and their notices must be preserved.
Every program in `resources/bin` and `resources/everything` is used
unmodified, as a separate program.

Paths are relative to the install folder (`%LOCALAPPDATA%\Programs\Prism` by default).

## Shipped in the product

### Electron and Chromium (MIT, and Chromium's own licences)
Electron 45, which carries Chromium, Node.js and V8. `Prism.exe` is Electron's executable.
Electron's licence is `LICENSE.electron.txt`; Chromium's and those of everything it bundles are
`LICENSES.chromium.html`, both in the install folder. https://www.electronjs.org/

### ffmpeg (LGPL v3 or later)
BtbN's LGPL shared build (`ffmpeg-n9.1-7-gb19b76de55`, pinned in `tools/fetch-ffmpeg.mjs`), in
`resources/bin`. Shared on purpose: its DLLs can be replaced with your own build of the same
libraries. Licence: `resources/bin/LICENSE-ffmpeg.txt`. https://ffmpeg.org,
https://github.com/BtbN/FFmpeg-Builds

The build links the libraries below into its `av*.dll` and `sw*.dll` files. Their licence texts
and copyright notices are in `resources/bin/LICENSES-ffmpeg-libraries.txt`, gathered by
`tools/gather-licences.mjs` from the sources BtbN's build scripts (`scripts.d`) name at the pinned
tag `autobuild-2026-11-30-12-45`. The same scripts give the exact source of each. No library in it
is under the GPL alone (checked 2026-12-24).

- **BSD, MIT, ISC and similar permissive licences**: dav1d, libaom, SVT-AV1, rav1e and the Rust
  crates in it, most of the Rust crates in librsvg, libvpx, libwebp, libjxl with Highway, Brotli,
  Little CMS, libpng, OpenJPEG, OpenH264, Kvazaar, VVenC, uavs3d, OpenAPV, LCEVC decoder, Opus,
  Ogg, Vorbis, Theora, libopenmpt, libvmaf, libxml2, HarfBuzz, FreeType (FreeType Licence),
  Fontconfig, libass, libunibreak, libaribcaption, librist, libsamplerate, Snappy, zimg, KISS FFT
  (in Chromaprint), libcurl, nghttp2, nghttp3, ngtcp2, libpsl, Pixman, PCRE2 with SLJIT, libffi,
  xxHash, LV2 (lilv, serd, sord, sratom, zix), libvpl (oneVPL), libva, nv-codec-headers and AMF
  headers, zlib and SDL2 (zlib licence), xz / liblzma (0BSD), and the mingw-w64 runtime with
  mingw-std-threads.
- **Apache-2.0**: OpenSSL, shaderc with glslang and SPIRV-Tools, SPIRV-Cross, the Vulkan and OpenCL
  headers and loaders, opencore-amr.
- **MPL-2.0**: libsrt, ZeroMQ, the Public Suffix List (in libpsl), and the crates cssparser,
  cssparser-color, dtoa-short, mp4parse and selectors (in librsvg). Their sources are at
  https://crates.io under those names, at the versions the licence file gives.
- **Two licences, one chosen**: Zstandard is BSD or GPL v2, used here under BSD. Mbed TLS is
  Apache-2.0 or GPL v2 or later, used under Apache-2.0. Cairo is LGPL v2.1 or MPL 1.1, used under
  the LGPL.
- **LGPL** (v2 or later, v2.1 or later, or v3): libiconv, FriBidi, GMP, libssh, libbluray,
  libudfread, Game Music Emu, LAME, TwoLAME, SoX Resampler, libplacebo, OpenAL Soft, Chromaprint,
  aribb24, GLib with proxy-libintl, Pango (its emoji scanner is Apache-2.0), librsvg, and the VapourSynth
  headers (VapourSynth itself is not included).
  Because aribb24 and GMP are LGPL v3, the build is configured with `--enable-version3`, which puts
  ffmpeg's own code under LGPL v3 or later.
- **GPL v3 with the GCC Runtime Library Exception**: GCC's own runtime libraries.

### 7-Zip 26.06 (GNU LGPL, with the unRAR restriction; parts BSD 3-clause and 2-clause)
Igor Pavlov. `7z.exe` and `7z.dll` in `resources/bin`. The rar code is under the unRAR licence
restriction: it may not be used to recreate the RAR compression algorithm. Licence:
`resources/bin/LICENSE-7zip.txt`. https://www.7-zip.org

### FluidSynth 2.6.0 (LGPL v2.1)
`fluidsynth.exe`, `libfluidsynth-3.dll` and `sndfile.dll` from the project's own Windows
release, in `resources/bin`. Licence: `resources/bin/LICENSE-fluidsynth.txt`.
https://www.fluidsynth.org

`sndfile.dll` is libsndfile, which arrives inside that FluidSynth release. libsndfile is
LGPL v2.1 or later. Its licence and those of the libraries inside it are in
`resources/bin/LICENSES-sndfile.txt`. https://libsndfile.github.io/libsndfile/

That `sndfile.dll` (libsndfile 1.2.2) has these built in, as its version strings show: Ogg and
Vorbis 1.3.7 and Opus 1.4 (BSD 3-clause, Xiph.Org), FLAC 1.4.2 (BSD 3-clause), and mpg123 and
LAME 3.100 (LGPL v2.1). The build that produced it is FluidSynth's own Windows CI at `v2.6.0`.
https://github.com/FluidSynth/fluidsynth

### FluidR3Mono General MIDI soundfont (MIT)
FluidR3 by Frank Wen, mono conversion by Michael Cowgill, as shipped by MuseScore (pinned by
commit in `tools/fetch-fluidsynth.mjs`). `resources/bin/soundfont.sf3`. Licence and
acknowledgements: `resources/bin/LICENSE-soundfont.md`.

### Everything 1.4.1.1032 and ES 1.1.0.38 (voidtools)
David Carpenter / voidtools, for fast file search. `resources/everything`. Everything is under
voidtools' permissive licence (which also covers its bundled PCRE); ES is MIT. Licences:
`resources/everything/Everything-LICENSE.txt`, `resources/everything/ES-LICENSE.txt`, and
`resources/everything/NOTICE.txt`. https://www.voidtools.com/

### electron-builder's installer pieces (MIT) and NSIS (zlib/libpng licence)
Setup and the uninstaller are built with NSIS, and electron-builder adds its own install and
uninstall logic and `resources/elevate.exe`. https://nsis.sourceforge.io,
https://www.electron.build

### JavaScript libraries
Compiled into the app's scripts, or carried whole in `resources/app.asar`. A package carried whole
keeps its own licence file there, at `node_modules/<package>`.

- **MIT**: React and React DOM, CodeMirror 6 and its language packages, Lezer, react-markdown, remark-gfm and the unified / rehype / remark family, adm-zip, exifr,
  uqr (Project Nayuki, Anthony Fu), jszip (dual MIT or GPL-3.0, used under MIT), the stylesheet Tailwind CSS generates,
  and their MIT dependencies.
- **Apache-2.0**: pdf.js (`pdfjs-dist`, Mozilla), SheetJS Community Edition (`xlsx` 0.20.3, from SheetJS's own
  CDN since #535; its helpers are built in), hls.js.
- **BSD 2-clause**: mammoth, lop, option, dingbat-to-unicode, entities. **BSD 3-clause**:
  jpeg-js, sprintf-js. **BSD**: duck.
- **pdf.js support data**, copied from `pdfjs-dist` 6.5.438 into
  `resources/app.asar/out/renderer/pdf`, each folder with its own licence files:
  - `cmaps`: Adobe's character maps, BSD 3-clause (Adobe Systems), `cmaps/LICENSE`.
  - `standard_fonts`: the Foxit fonts (`*.pfb`), BSD 3-clause (PDFium Authors),
    `LICENSE_FOXIT`; Liberation Sans (`*.ttf`), SIL Open Font License 1.1 (Google, Red Hat),
    `LICENSE_LIBERATION`.
  - `wasm`: OpenJPEG, BSD 2-clause (`LICENSE_OPENJPEG`); JBIG2 from PDFium, BSD 3-clause
    (`LICENSE_JBIG2`); qcms, MIT (`LICENSE_QCMS`); Mozilla's wrappers round them, BSD and
    Apache-2.0 (`LICENSE_PDFJS_*`). pdf.js' QuickJS engine is left out: Prism runs no PDF scripts.
  - `iccs`: the CGATS001 compatible ICC profile, CC0 1.0, `iccs/LICENSE`.
- **ISC**: heic-convert, heic-decode and a handful of small helpers.
- **MIT and Zlib**: pako.
- **LGPL-3.0**: libheif-js (libheif compiled to JavaScript and WebAssembly), which decodes HEIC
  photos. It is loaded as its own module from `resources/app.asar/node_modules/libheif-js` and
  can be replaced there. Licence: `node_modules/libheif-js/LICENSE` inside the archive.
  https://github.com/catdad-experiments/libheif-js

### Parts of hls.js
hls.js is built into the app without its comments, so the two notices it carries inside are here.
Its WebVTT parser is Copyright 2013 vtt.js Contributors, under the Apache License 2.0
(http://www.apache.org/licenses/LICENSE-2.0). Its CEA-608 caption parser was ported from dash.js:

> The copyright in this software is being made available under the BSD License,
> included below. This software may be subject to other third party and contributor
> rights, including patent rights, and no such rights are granted under this license.
>
> Copyright (c) 2015-2016, DASH Industry Forum.
> All rights reserved.
>
> Redistribution and use in source and binary forms, with or without modification,
> are permitted provided that the following conditions are met:
> 1. Redistributions of source code must retain the above copyright notice, this
> list of conditions and the following disclaimer.
> * Redistributions in binary form must reproduce the above copyright notice,
> this list of conditions and the following disclaimer in the documentation and/or
> other materials provided with the distribution.
> 2. Neither the name of Dash Industry Forum nor the names of its
> contributors may be used to endorse or promote products derived from this software
> without specific prior written permission.
>
> THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS AS IS AND ANY
> EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
> WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED.
> IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT,
> INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT
> NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR
> PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY,
> WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)
> ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE
> POSSIBILITY OF SUCH DAMAGE.

### Lucide icons 1.78.0 (ISC, with an MIT part for the icons derived from Feather)
The built-in folder icons. Their path data is generated from `lucide-static` (a build-time
dependency, not shipped as a package) into `src/renderer/src/lib/folderIconSet.ts` and compiled
into the app as its own script chunk. https://lucide.dev

> ISC License
>
> Copyright (c) 2026 Lucide Icons and Contributors
>
> Permission to use, copy, modify, and/or distribute this software for any purpose with or
> without fee is hereby granted, provided that the above copyright notice and this permission
> notice appear in all copies.
>
> THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS
> SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE
> AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
> WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT,
> NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR
> PERFORMANCE OF THIS SOFTWARE.

The Lucide icons its licence lists as derived from the Feather project (airplay, alert-circle,
the arrow and chevron icons, calendar, check, circle, clock, code, download, search and the rest
of that list in `node_modules/lucide-static/LICENSE`) are also under the MIT licence
below, "Copyright (c) 2013-present Cole Bemis" (Feather). A few of Prism's own line glyphs follow
Feather's drawings too (the tab gear is Feather's `settings` path, rounded), so the same notice
covers them.

## Build and test only, not shipped

TypeScript, Vite, electron-vite, ESLint, Prettier, Vitest and
Playwright. MIT and Apache-2.0. None of them is linked into a shipped file.

---

MIT licence text, as it applies to the MIT components above:

> Permission is hereby granted, free of charge, to any person obtaining a copy of this software
> and associated documentation files (the "Software"), to deal in the Software without
> restriction, including without limitation the rights to use, copy, modify, merge, publish,
> distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
> Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or
> substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING
> BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
> NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
> DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
