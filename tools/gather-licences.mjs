// Gather the licence texts of the libraries linked INTO the bundled ffmpeg and
// libsndfile binaries, into build/licences/, which the installer ships beside
// the binaries (electron-builder.yml).
//
//     node tools/gather-licences.mjs
//
// BtbN's ffmpeg zip carries ffmpeg's own licence only, and FluidSynth's zip none
// for its sndfile.dll, while the BSD and MIT licences inside ask that their
// notices travel with the binary. The texts are committed, so a build needs no
// network for them: run this BY HAND, after a re-pin in tools/fetch-ffmpeg.mjs
// or tools/fetch-fluidsynth.mjs, once the list below matches the new build.
//
// The commits are the ones BtbN's scripts.d name at the pinned tag
// (autobuild-2026-11-30-12-45); the parts inside a library (glslang in shaderc)
// are the ones that commit pins. Texts are taken as they are, never retyped; one
// that several libraries share word for word is printed once and referred to.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { ROOT } from './lib/repo.mjs'

const OUT = join(ROOT, 'build', 'licences')

const gh = (repo, ref, ...files) => files.map((f) => `https://raw.githubusercontent.com/${repo}/${ref}/${f}`)
const gl = (host, repo, ref, ...files) =>
  files.map((f) => `https://${host}/api/v4/projects/${encodeURIComponent(repo)}/repository/files/${encodeURIComponent(f)}/raw?ref=${ref}`)
const google = (host, repo, ref, ...files) => files.map((f) => `https://${host}.googlesource.com/${repo}/+/${ref}/${f}?format=TEXT`)
const sf = (path, ref, ...files) => files.map((f) => `https://sourceforge.net/p/${path}/ci/${ref}/tree/${f}?format=raw`)
/** Every licence, copying and notice file at the top of a published crate. */
const crate = (name, version) => [`crate:https://static.crates.io/crates/${name}/${name}-${version}.crate`]
/** The first comment of a source file, for a project that keeps its licence there. */
const head = ([url]) => [`head:${url}`]

const VIDEOLAN = 'code.videolan.org'

const CHROMAPRINT = '3b38c100022bdfb49be7797c4828a476f1621d55'
const GLIB = '5cf924587ed152260d85c6ca8733546bcad5ee42'
const PANGO = '6bd640fdbdfe4d751cc17e0fff25caa6a372d303'
const PCRE2 = '49d26bca00694ae940adde6d8bd056d8bfc168fa'
const CURL = 'd999cc6c6bb1f73ca60593355e522f97240317ad'
const OPENMPT = 'ad7ba02b3fd1212e65cca02c41476af4368491ce'
const SHADERC = '05814952134d09f8b54ae925afe578fc341cf6c1'
const VVENC = '7804c92e133983e5d81c88d0ae642201d73ee457'
const LCEVC = 'e295d8438ba554bc541fb269baa9cbd567b626a8'
const ZMQ = '46493370217ac135246617fa2f6ac819d8b61bfc'
const OPENAL = '0609c8df5848040a13d67d790ac65ed95fad265f'
const RIST = 'a911bee8904d88beb1ccd3349ff9a3de1cadc1a6'
const SVT = '5fdf6b2f373bd96256bb6b45f892077b1b4431d9'
const VMAF = 'cf677baaa039723876fff8c2677164f25102e684'
const AOM = 'aac27b8f291ed449fac576bcce0ad0ca189be851'
const VPX = '7e000a41a7727d5b9477dbbe5727431560d6a16c'
const WEBP = '67b8354c37d21f36d6d5cdd027ca0bcf94d3243d'
const JXL = 'a14f4e0ff32c07cbd19eae144c850e8bbfee2261'
const RAV1E = '31435de9d76fddd38f6dcc31d4014574cebb2092'
const FREETYPE = 'dbb00e529e69a2be629a9ef98498e4f9b188aab1'

const FFMPEG = [
  ['GNU General Public License, version 3 (LGPL v3 is written as additions to it)', gh('gcc-mirror/gcc', 'releases/gcc-16.2.0', 'COPYING3')],
  ['AMF headers', gh('GPUOpen-LibrariesAndSDKs/AMF', '57ee0cfb0e1a08d9041f77435653794c1b012be0', 'LICENSE.txt')],
  ['aribb24', gh('nkoriyama/aribb24', '5e9be272f96e00f15a2f3c5f8ba7e124862aec38', 'COPYING')],
  ['Brotli', gh('google/brotli', '3dce8720b74194027c7b4cf42dee5bd159786df5', 'LICENSE')],
  ['Cairo (used under the GNU LGPL v2.1)', gl('gitlab.freedesktop.org', 'cairo/cairo', '07adef44b00a9765e9bdb92c4e6f3772debc83c2', 'COPYING', 'COPYING-LGPL-2.1')],
  ['Chromaprint', gh('acoustid/chromaprint', CHROMAPRINT, 'LICENSE.md')],
  ['KISS FFT (in Chromaprint)', gh('acoustid/chromaprint', CHROMAPRINT, 'src/3rdparty/kissfft/COPYING')],
  ['dav1d', gl(VIDEOLAN, 'videolan/dav1d', '6c7bee685677fd997a431302be4fea8ea4017606', 'COPYING')],
  ['Fontconfig', gl('gitlab.freedesktop.org', 'fontconfig/fontconfig', 'bb21be622280981392c0335fc22202fbba46d247', 'COPYING')],
  ['FreeType', gl('gitlab.freedesktop.org', 'freetype/freetype', FREETYPE, 'LICENSE.TXT', 'docs/FTL.TXT')],
  ['FriBidi', gh('fribidi/fribidi', '15393e4937aa95bcf865d92143735746aeb654fa', 'COPYING')],
  ['Game Music Emu', gh('libgme/game-music-emu', '8238afd9503a59ffcec0e2685584d5ce819ad7c6', 'license.txt')],
  ['GLib (GLib, GObject, GModule and GIO)', gh('GNOME/glib', GLIB, 'LICENSES/LGPL-2.1-or-later.txt', 'LICENSES/AFL-2.0.txt')],
  ['proxy-libintl (in GLib)', gh('frida/proxy-libintl', '0.5', 'COPYING')],
  ['GCC runtime libraries (libgcc, libstdc++, libgomp)', gh('gcc-mirror/gcc', 'releases/gcc-16.2.0', 'COPYING.RUNTIME', 'COPYING3')],
  ['GMP', gh('BtbN/gmplib', 'f9095918ead819c0a2340232891b5acac24b8085', 'COPYING.LESSERv3')],
  ['HarfBuzz', gh('harfbuzz/harfbuzz', '8f1a4e0634a35182e5dd04401edcf57acf5eb12e', 'COPYING')],
  ['Kvazaar', gh('ultravideo/kvazaar', 'ec7562da7f5971f9fa3f984db358371e74bf3c7d', 'LICENSE')],
  ['LAME', ['https://sourceforge.net/p/lame/svn/7153/tree/trunk/lame/COPYING?format=raw', 'https://sourceforge.net/p/lame/svn/7153/tree/trunk/lame/LICENSE?format=raw']],
  ['LCEVC decoder (LCEVCdec)', [
    ...gh('v-novaltd/LCEVCdec', LCEVC, 'COPYING', 'LICENSE.md'),
    ...gh('v-novaltd/LCEVCdec', LCEVC, 'licenses/fmt/LICENSE', 'licenses/nlohmann_json/LICENSE.MIT')
  ]],
  ['libaom', google('aomedia', 'aom', AOM, 'LICENSE', 'PATENTS')],
  ['fastfeat, libyuv, Highway and x86inc (in libaom)', google('aomedia', 'aom', AOM, 'third_party/fastfeat/LICENSE', 'third_party/libyuv/LICENSE', 'third_party/highway/LICENSE-BSD3', 'third_party/x86inc/LICENSE')],
  ['libaribcaption', gh('xqq/libaribcaption', 'd59c9d6403645dd7e8098b02b887a6723b15259b', 'LICENSE')],
  ['libass', gh('libass/libass', '21b5a54fceff49c126c201d4b51c6445287a5072', 'COPYING')],
  ['libbluray', gl(VIDEOLAN, 'videolan/libbluray', '4613535451af402c6d72665e8cd88be1b29c9158', 'COPYING')],
  ['libcurl', gh('curl/curl', CURL, 'COPYING', 'LICENSES/ISC.txt')],
  ['libffi', gh('libffi/libffi', 'de7afe7aa9e8ab7ac36429428a7222caae1e7988', 'LICENSE')],
  ['libiconv (GNU LGPL v2.1 or later)', gh('coreutils/gnulib', 'f9e4c24e9bf3f878a11505a8d06bec965f0fca02', 'doc/COPYING.LESSERv2')],
  ['libjxl', gh('libjxl/libjxl', JXL, 'LICENSE', 'PATENTS')],
  ['Highway (in libjxl)', gh('google/highway', '457c891775a7397bdb0376bb1031e6e027af1c48', 'LICENSE', 'LICENSE-BSD3')],
  ['libogg', gh('xiph/ogg', '06a5e0262cdc28aa4ae6797627a783b5010440f0', 'COPYING')],
  ['libopenmpt', gh('OpenMPT/openmpt', OPENMPT, 'LICENSE')],
  ['minimp3 (in libopenmpt)', gh('OpenMPT/openmpt', OPENMPT, 'include/minimp3/LICENSE')],
  ['libplacebo', gl(VIDEOLAN, 'videolan/libplacebo', 'e608e5b799b6515af2689fddbbed66ffae7b724c', 'LICENSE')],
  ['fast_float (in libplacebo)', gh('fastfloat/fast_float', '97b54ca9e75f5303507699d27c6b4f4efe4641a1', 'LICENSE-MIT')],
  ['glad (in libplacebo)', gh('Dav1dde/glad', '73db193f853e2ee079bf3ca8a64aa2eaf6459043', 'LICENSE')],
  ['libpng', gh('glennrp/libpng', '5408ee7a2e56555cc4b0acc4051ae241fee38cf3', 'LICENSE.md')],
  ['libpsl', gh('rockdaboot/libpsl', '88331dae18f1824ab033f7e77880cf65814fc21a', 'LICENSE', 'src/LICENSE.chromium')],
  ['Public Suffix List (in libpsl)', gh('publicsuffix/list', 'ee4f2faaca9387a7cf3d433e68484b82c9542543', 'LICENSE')],
  ['librist', gl(VIDEOLAN, 'rist/librist', RIST, 'COPYING')],
  ['cJSON, LZ4 and fastpbkdf2 (in librist)', [
    ...head(gl(VIDEOLAN, 'rist/librist', RIST, 'contrib/contrib_cJSON/cjson/cJSON.h')),
    ...head(gl(VIDEOLAN, 'rist/librist', RIST, 'contrib/lz4/lz4.h')),
    ...head(gl(VIDEOLAN, 'rist/librist', RIST, 'contrib/fastpbkdf2.h'))
  ]],
  ['librsvg', gh('GNOME/librsvg', 'a6ab2529560de5e17551a9ca3ed9e8a9b9bc9a2e', 'COPYING.LIB')],
  // The crates librsvg's library build takes (feature avif), at the versions its
  // Cargo.lock names: cargo tree -e normal,no-proc-macro for windows-gnu.
  ...[
    ['adler2', '2.0.1'], ['ahash', '0.8.12'], ['aho-corasick', '1.1.5'], ['approx', '0.5.1'],
    ['av-data', '0.4.4'], ['bitflags', '2.13.2'], ['bitreader', '0.3.11'], ['byte-slice-cast', '1.2.3'],
    ['bytemuck', '1.25.2'], ['byteorder', '1.5.0'], ['byteorder-lite', '0.1.0'], ['bytes', '1.12.1'],
    ['cairo-rs', '0.22.9'], ['cairo-sys-rs', '0.22.9'], ['cast', '0.3.0'], ['cfg-if', '1.0.5'],
    ['color_quant', '1.1.0'], ['core_detect', '1.0.0'], ['crc32fast', '1.5.3'],
    ['crossbeam-deque', '0.8.8'], ['crossbeam-epoch', '0.9.21'], ['crossbeam-utils', '0.8.23'],
    ['cssparser', '0.37.0'], ['cssparser-color', '0.5.0'], ['data-url', '0.3.2'], ['dav1d', '0.11.1'],
    ['dav1d-sys', '0.8.3'], ['derive_more', '2.1.1'], ['dtoa', '1.0.11'], ['dtoa-short', '0.3.5'],
    ['either', '1.19.0'], ['encoding_rs', '0.8.42'], ['fallible_collections', '0.4.9'],
    ['fdeflate', '0.3.7'], ['flate2', '1.1.10'], ['float-cmp', '0.10.0'], ['form_urlencoded', '1.2.2'],
    ['futures-channel', '0.3.34'], ['futures-core', '0.3.34'], ['futures-executor', '0.3.34'],
    ['futures-io', '0.3.34'], ['futures-task', '0.3.34'], ['futures-util', '0.3.34'], ['gif', '0.14.2'],
    ['gio', '0.22.10'], ['gio-sys', '0.22.9'], ['glib', '0.22.10'], ['glib-sys', '0.22.9'],
    ['gobject-sys', '0.22.9'], ['hashbrown', '0.13.2'], ['icu_collections', '2.4.0'],
    ['icu_locale_core', '2.4.0'], ['icu_normalizer', '2.4.0'], ['icu_normalizer_data', '2.4.0'],
    ['icu_properties', '2.4.0'], ['icu_properties_data', '2.4.0'], ['icu_provider', '2.4.0'],
    ['idna', '1.1.0'], ['idna_adapter', '1.2.2'], ['image', '0.25.10'], ['image-webp', '0.2.4'],
    ['itertools', '0.15.0'], ['itoa', '1.0.18'], ['language-tags', '0.3.2'], ['lazy_static', '1.5.1'],
    ['libc', '0.2.191'], ['litemap', '0.8.3'], ['locale_config', '0.3.0'], ['lock_api', '0.4.14'],
    ['log', '0.4.34'], ['markup5ever', '0.39.0'], ['matrixmultiply', '0.3.11'], ['memchr', '2.8.3'],
    ['miniz_oxide', '0.8.9'], ['miniz_oxide', '0.9.1'], ['moxcms', '0.8.1'], ['mp4parse', '0.17.0'],
    ['nalgebra', '0.35.0'], ['new_debug_unreachable', '1.0.6'], ['num-bigint', '0.4.8'],
    ['num-complex', '0.4.6'], ['num-integer', '0.1.47'], ['num-rational', '0.4.2'],
    ['num-traits', '0.2.19'], ['once_cell', '1.21.4'], ['pango', '0.22.9'], ['pango-sys', '0.22.9'],
    ['pangocairo', '0.22.9'], ['pangocairo-sys', '0.22.9'], ['parking_lot', '0.12.5'],
    ['parking_lot_core', '0.9.12'], ['percent-encoding', '2.3.2'], ['phf', '0.13.1'],
    ['phf_shared', '0.13.1'], ['phf_shared', '0.14.0'], ['pin-project-lite', '0.2.17'], ['png', '0.18.1'],
    ['potential_utf', '0.1.6'], ['precomputed-hash', '0.1.1'], ['pxfm', '0.1.30'],
    ['quick-error', '2.0.1'], ['rawpointer', '0.2.1'], ['rayon', '1.12.0'], ['rayon-core', '1.13.0'],
    ['rctree', '0.6.0'], ['regex', '1.13.1'], ['regex-automata', '0.4.18'], ['regex-syntax', '0.8.11'],
    ['rgb', '0.8.53'], ['rustc-hash', '2.1.3'], ['safe_arch', '1.2.0'], ['scopeguard', '1.2.0'],
    ['serde', '1.0.229'], ['serde_core', '1.0.229'], ['servo_arc', '0.4.3'], ['simba', '0.10.2'],
    ['simd-adler32', '0.3.10'], ['simdutf8', '0.1.5'], ['siphasher', '1.0.4'], ['slab', '0.4.12'],
    ['smallvec', '1.16.4'], ['stable_deref_trait', '1.2.1'], ['static_assertions', '1.1.0'],
    ['string_cache', '0.10.0'], ['string_cache', '0.9.0'], ['tendril', '0.5.1'], ['tinystr', '0.8.5'],
    ['tinyvec', '1.13.3'], ['typenum', '1.20.1'], ['url', '2.5.8'], ['utf8_iter', '1.0.4'],
    ['web_atoms', '0.2.6'], ['weezl', '0.1.12'], ['wide', '1.7.1'], ['winapi', '0.3.9'],
    ['windows-link', '0.2.1'], ['windows-sys', '0.61.2'], ['writeable', '0.6.4'], ['xml5ever', '0.39.0'],
    ['yoke', '0.8.4'], ['zerocopy', '0.8.63'], ['zerofrom', '0.1.8'], ['zerotrie', '0.2.5'],
    ['zerovec', '0.11.9'], ['zune-core', '0.5.3'], ['zune-jpeg', '0.5.15']
  ].map(([name, version]) => [`${name} ${version} (in librsvg)`, crate(name, version)]),
  // These two crates carry no licence file. The MPL 2.0 text of selectors is
  // the one its sister crate cssparser ships.
  ['selectors 0.40.0 (in librsvg; MPL 2.0)', crate('cssparser', '0.37.0')],
  ['winapi-x86_64-pc-windows-gnu 0.4.0 (in librsvg)', gh('retep998/winapi-rs', '0.3.9', 'LICENSE-MIT', 'LICENSE-APACHE')],
  ['libsamplerate', gh('libsndfile/libsamplerate', '0844c208f683527c08ea8a80acc13b398aa9c8bf', 'COPYING')],
  ['libsrt', gh('Haivision/srt', '23af65f7dafb0f65b80312b859f80aeece557924', 'LICENSE')],
  ['libssh', gl('gitlab.com', 'libssh/libssh-mirror', '5138d46fd3b844d525b05938bf55a6d0d924c8d2', 'COPYING')],
  ['libtheora', gh('xiph/theora', '28fd5ec77f0ad0e07a371cef1047828116f6bd8a', 'COPYING', 'LICENSE')],
  ['libudfread', gl(VIDEOLAN, 'videolan/libudfread', 'b0bc6957e7e07d5f35391f210596d9eb71cffdd9', 'COPYING')],
  ['libunibreak', gh('adah1972/libunibreak', 'ff24f284a567a006c183b3507b6c650d6ec68b94', 'LICENCE')],
  ['libva', gh('intel/libva', 'f052e984e0c8bf10784198cc311b23c567b1367f', 'COPYING')],
  ['libvmaf', gh('Netflix/vmaf', VMAF, 'LICENSE')],
  ['LIBSVM (in libvmaf)', head(gh('Netflix/vmaf', VMAF, 'libvmaf/src/svm.h'))],
  ['libvorbis', gh('xiph/vorbis', '1b75110b5a2754ba1931d82dd83cb822b266a21d', 'COPYING')],
  ['libvpl (oneVPL)', gh('intel/libvpl', '412c5cffe3022d5ebb8a955c3b30afe7bd2e3929', 'LICENSE', 'third-party-programs.txt')],
  ['libvpx', google('chromium', 'webm/libvpx', VPX, 'LICENSE', 'PATENTS')],
  ['libwebp', google('chromium', 'webm/libwebp', WEBP, 'COPYING', 'PATENTS')],
  ['libxml2', gh('GNOME/libxml2', '21c8223ac091b81d5914c52eb20b1b063e29cb92', 'Copyright')],
  ['lilv', gh('lv2/lilv', '4b8f30055fa5cb4134a2eb45fc1555bc04289314', 'COPYING')],
  ['Little CMS', gh('mm2/Little-CMS', 'ed288c301bd85eaabcb9e1ae0f73540c5f129e1e', 'LICENSE')],
  ['LV2', gh('lv2/lv2', '3c57dae600a5ad8d05acd53ee3490f7d91cb7be6', 'COPYING')],
  ['Mbed TLS (dual Apache 2.0 and GNU GPL v2 or later: used under Apache 2.0)', gh('ARMmbed/mbedtls', 'v4.3.0', 'LICENSE')],
  ['TF-PSA-Crypto (in Mbed TLS; the same two licences)', gh('Mbed-TLS/TF-PSA-Crypto', '1161f3fc92b07e4d9f88a80ea735891de20308a7', 'LICENSE')],
  ['mingw-w64 runtime and winpthreads', sf(
    'mingw-w64/mingw-w64', '41eb042358a52011b35350392130dcdc94a8ead8',
    'COPYING.MinGW-w64-runtime/COPYING.MinGW-w64-runtime.txt', 'mingw-w64-libraries/winpthreads/COPYING'
  )],
  ['mingw-std-threads', gh('meganz/mingw-std-threads', 'c931bac289dd431f1dd30fc4a5d1a7be36668073', 'LICENSE')],
  ['nghttp2', gh('nghttp2/nghttp2', 'c785bf23f9d77966085ae1b32717f3e8c8d12090', 'COPYING')],
  ['nghttp3', gh('ngtcp2/nghttp3', 'e06a63ac6a0267149b480cd7fe04c8ea9a366d9e', 'COPYING')],
  ['sfparse (in nghttp3)', gh('ngtcp2/sfparse', '4b313cfd2e1b389ae632b36dcd50402307289af2', 'COPYING')],
  ['ngtcp2', gh('ngtcp2/ngtcp2', '9595a0dda7990b95cc2ff728d2524d7db0a8b7f3', 'COPYING')],
  ['nv-codec-headers', [
    ...head(gh('FFmpeg/nv-codec-headers', 'f2053071ea93137255b6dcf42e9b4c9e0965a44e', 'include/ffnvcodec/nvEncodeAPI.h')),
    ...head(gh('FFmpeg/nv-codec-headers', 'f2053071ea93137255b6dcf42e9b4c9e0965a44e', 'include/ffnvcodec/dynlink_loader.h'))
  ]],
  ['OpenAL Soft', gh('kcat/openal-soft', OPENAL, 'COPYING', 'LICENSE-pffft', 'LICENSE.BSD-3-Clause.txt', 'LICENSE.Apache-2.0.txt')],
  ['fmt and GSL (in OpenAL Soft)', gh('kcat/openal-soft', OPENAL, 'fmt-11.2.0/LICENSE', 'gsl/LICENSE')],
  ['OpenAPV', gh('AcademySoftwareFoundation/openapv', '3f0291391dbb1fbc27229b2543aad4ce778b0d72', 'LICENSE')],
  ['OpenCL headers', gh('KhronosGroup/OpenCL-Headers', '82f60316cc142e7b21dc1d8983b26de18858fbd9', 'LICENSE')],
  ['OpenCL loader', gh('KhronosGroup/OpenCL-ICD-Loader', 'd0be526adb156de7f701024acc811182c984d4c5', 'LICENSE')],
  ['opencore-amr', sf('opencore-amr/code', '7dba8c32238418ce0b316a852b2224df586ca896', 'LICENSE')],
  ['OpenH264', gh('cisco/openh264', '1bca62311e447fd9c39fc93de2c4b96cd5ce971c', 'LICENSE')],
  ['OpenJPEG', gh('uclouvain/openjpeg', '8314119b067c0fc77834731168daaebd379fdb12', 'LICENSE')],
  ['OpenSSL', gh('openssl/openssl', 'openssl-3.6.5', 'LICENSE.txt')],
  ['Opus', gh('xiph/opus', 'f1afc4222aff7c5456d27581ec618ae64158fbe1', 'COPYING')],
  ['Pango', gh('GNOME/pango', PANGO, 'COPYING')],
  ['Emoji scanner (in Pango; Apache 2.0, and Chromium\'s BSD licence as in libpsl)', [
    ...head(gh('GNOME/pango', PANGO, 'pango/emoji_presentation_scanner.c')),
    ...head(gh('GNOME/pango', PANGO, 'pango/pango-emoji.c'))
  ]],
  ['PCRE2', gh('PCRE2Project/pcre2', PCRE2, 'LICENCE.md')],
  ['SLJIT (in PCRE2)', gh('zherczeg/sljit', '23d64b71b8f5fa51d774a01459770f7e1b68d371', 'LICENSE')],
  ['Pixman', gl('gitlab.freedesktop.org', 'pixman/pixman', 'b88b92e512a33a222e08352e87ff90a57d33c7b5', 'COPYING')],
  ['rav1e', gh('xiph/rav1e', RAV1E, 'LICENSE', 'PATENTS')],
  // The crates rav1e's library build takes, at the versions its Cargo.lock names.
  ...[
    ['aligned', '0.4.2'], ['aligned-vec', '0.6.4'], ['anyhow', '1.0.98'], ['arg_enum_proc_macro', '0.3.4'],
    ['arrayvec', '0.7.6'], ['as-slice', '0.2.1'], ['av-scenechange', '0.14.1'], ['av1-grain', '0.2.4'],
    ['bitstream-io', '4.2.0'], ['cfg-if', '1.0.1'], ['core2', '0.4.0'], ['crossbeam-deque', '0.8.6'],
    ['crossbeam-epoch', '0.9.18'], ['crossbeam-utils', '0.8.21'], ['either', '1.15.0'], ['equator', '0.4.2'],
    ['itertools', '0.14.0'], ['libc', '0.2.172'], ['log', '0.4.34'], ['maybe-rayon', '0.1.1'],
    ['memchr', '2.7.5'], ['new_debug_unreachable', '1.0.6'], ['nom', '8.0.0'], ['noop_proc_macro', '0.3.0'],
    ['num-bigint', '0.4.6'], ['num-derive', '0.4.2'], ['num-integer', '0.1.46'], ['num-rational', '0.4.2'],
    ['num-traits', '0.2.19'], ['pastey', '0.1.0'], ['rayon', '1.10.0'],
    ['rayon-core', '1.12.1'], ['scan_fmt', '0.2.6'], ['stable_deref_trait', '1.2.0'],
    ['thiserror', '2.0.12'], ['v_frame', '0.3.9'], ['y4m', '0.8.0']
  ].map(([name, version]) => [`${name} ${version} (in rav1e)`, crate(name, version)]),
  // Their crates carry no licence file, so it comes from their repositories.
  ['profiling 1.0.16 (in rav1e)', gh('aclysma/profiling', 'v1.0.16', 'LICENSE-MIT', 'LICENSE-APACHE')],
  ['simd_helpers 0.1.0 (in rav1e)', gh('lu-zero/simd_helpers', 'HEAD', 'LICENSE')],
  ['Rust standard library (in rav1e and librsvg)', gh('rust-lang/rust', '0ef1bc386059596dada8fb65b50425aab2ea637a', 'COPYRIGHT', 'LICENSE-MIT', 'LICENSE-APACHE')],
  ...[
    ['addr2line', '0.27.1'], ['adler2', '2.0.1'], ['gimli', '0.34.0'], ['hashbrown', '0.17.1'], ['memchr', '2.8.3'],
    ['miniz_oxide', '0.9.1'], ['object', '0.39.1'], ['rustc-demangle', '0.1.28']
  ].map(
    ([name, version]) => [`${name} ${version} (in the Rust standard library)`, crate(name, version)]
  ),
  ['SDL 2', gh('libsdl-org/SDL', 'fe30456e94e89ef2cab50172121bffb7f7f50830', 'LICENSE.txt')],
  ['serd', gh('drobilla/serd', 'b621b0bc790d1e8102d3138ead16b974ddda8432', 'COPYING')],
  ['shaderc', gh('google/shaderc', SHADERC, 'LICENSE')],
  ['glslang (in shaderc)', gh('KhronosGroup/glslang', '385445a87d21d7a5c7bee2f7bef8a87850f6bf28', 'LICENSE.txt')],
  ['SPIRV-Tools (in shaderc)', gh('KhronosGroup/SPIRV-Tools', '45d4e0402a9900af83e97fe8ed6786f4c33bf65c', 'LICENSE')],
  ['Snappy', gh('google/snappy', '946606459314e55d029c85f9a8c46f8809467f0f', 'COPYING')],
  ['sord', gh('drobilla/sord', '4b5232bb91e7f2f1b84df384494d073fabbcd312', 'COPYING')],
  ['SoX Resampler', sf('soxr/code', '945b592b70470e29f917f4de89b4281fbbd540c0', 'LICENCE', 'COPYING.LGPL')],
  ['SPIRV-Cross', gh('KhronosGroup/SPIRV-Cross', '57e4efcc84112abcd426dc5ec248b5339bee04f2', 'LICENSE')],
  ['SPIRV headers', gh('KhronosGroup/SPIRV-Headers', '5c6004e758e0c80185ef2cee93ae5c10fa342a5b', 'LICENSE')],
  ['sratom', gh('lv2/sratom', '9e8ee84eed502e6030ce8bb49694fd28542b08fc', 'COPYING')],
  ['SVT-AV1', gh('AOMediaCodec/SVT-AV1', SVT, 'LICENSE.md', 'LICENSE-BSD2.md', 'PATENTS.md')],
  ['fastfeat and safestringlib (in SVT-AV1)', [
    ...gh('AOMediaCodec/SVT-AV1', SVT, 'third_party/fastfeat/LICENSE'),
    ...head(gh('AOMediaCodec/SVT-AV1', SVT, 'third_party/safestringlib/safe_str_lib.h'))
  ]],
  ['TwoLAME', gh('njh/twolame', '6fced852d4d5cfad58cf9dbe3ea619b08e87d398', 'COPYING')],
  ['uavs3d', gh('uavs3/uavs3d', '0e20d2c291853f196c68922a264bcd8471d75b68', 'COPYING')],
  ['VapourSynth headers', gh('vapoursynth/vapoursynth', 'R82', 'COPYING.LESSER')],
  ['Vulkan headers', gh('KhronosGroup/Vulkan-Headers', 'v1.4.368', 'LICENSE.md', 'LICENSES/MIT.txt', 'LICENSES/Apache-2.0.txt')],
  ['Vulkan shim loader', gh('BtbN/Vulkan-Shim-Loader', '65b3936528cd92eb4ea3de485d03f858a3850484', 'LICENSE')],
  ['VVenC', gh('fraunhoferhhi/vvenc', VVENC, 'LICENSE.txt')],
  ['VTM, JSON for Modern C++ and SIMDe (in VVenC)', gh('fraunhoferhhi/vvenc', VVENC, 'thirdparty/VTM_license.txt', 'thirdparty/nlohmann_json/LICENSE.MIT', 'thirdparty/simde/COPYING')],
  ['xz / liblzma', gh('tukaani-project/xz', 'f54febc540607b3bdee0a0e6793355df2a7e9f61', 'COPYING', 'COPYING.0BSD')],
  ['xxHash', gh('Cyan4973/xxHash', '2ec67caeb18ec15ae60c0853174331089acddfc0', 'LICENSE')],
  ['ZeroMQ', gh('zeromq/libzmq', ZMQ, 'LICENSE')],
  ['SHA-1 and wepoll (in ZeroMQ)', gh('zeromq/libzmq', ZMQ, 'external/sha1/license.txt', 'external/wepoll/license.txt')],
  ['zimg', gh('sekrit-twc/zimg', '67e0603271c080e22c8429856dd4a8a56587e61e', 'COPYING')],
  ['graphengine (in zimg)', gh('sekrit-twc/graphengine', 'cb5b2ce13384ec2491f0c37256ea210034799f69', 'COPYING')],
  ['zix', gh('drobilla/zix', '17d632393f5addb6fa24dda2927b96515407cca7', 'COPYING')],
  ['zlib', gh('madler/zlib', '99623ef7097352da7993ba614161fd6a311e046e', 'LICENSE')],
  ['Zstandard (dual BSD and GNU GPL v2: used under BSD)', gh('facebook/zstd', 'de6359d7ea2949afa1407ed2fc2423777ebf1e23', 'LICENSE')]
]

const SNDFILE = [
  ['libsndfile 1.2.2 (GNU LGPL v2.1 or later)', gh('libsndfile/libsndfile', '1.2.2', 'COPYING', 'AUTHORS')],
  ['FLAC 1.4.2', gh('xiph/flac', '1.4.2', 'COPYING.Xiph')],
  ['LAME 3.100', ['https://sourceforge.net/p/lame/svn/6403/tree/tags/RELEASE__3_100/lame/COPYING?format=raw', 'https://sourceforge.net/p/lame/svn/6403/tree/tags/RELEASE__3_100/lame/LICENSE?format=raw']],
  ['mpg123', gh('madebr/mpg123', 'd78c17de0b784be844d4cc4c1e96bb7f2e06b32b', 'COPYING')],
  ['Ogg', gh('xiph/ogg', 'v1.3.5', 'COPYING')],
  ['Opus 1.4', gh('xiph/opus', 'v1.4', 'COPYING')],
  ['Vorbis 1.3.7', gh('xiph/vorbis', 'v1.3.7', 'COPYING')]
]

async function bytes(url) {
  let last
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url)
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
      return Buffer.from(await res.arrayBuffer())
    } catch (err) {
      last = err
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)))
    }
  }
  throw new Error(`${url}: ${last.message}`)
}

/** The licence files at the top of a crate's tar, as [name, text]. */
function crateLicences(tgz) {
  const tar = gunzipSync(tgz)
  const out = []
  for (let at = 0; at + 512 <= tar.length; ) {
    const field = (from, len) => tar.toString('utf8', at + from, at + from + len).replace(/\0[\s\S]*$/, '')
    const name = field(0, 100)
    if (!name) break
    const size = parseInt(field(124, 12).trim() || '0', 8)
    if (/^[^/]+\/(licen[cs]e|copying|copyright|notice|unlicense)[^/]*$/i.test(name) && size)
      out.push([name.split('/').pop(), tar.toString('utf8', at + 512, at + 512 + size)])
    at += 512 + Math.ceil(size / 512) * 512
  }
  return out
}

/** The first comment of a C source, with its markers taken off. A generated
 *  file (Ragel) has `#line` lines before it. */
function firstComment(generated) {
  const source = generated.replace(/^(?:#line .*\n)+/, '')
  const block = /^\s*\/\*([\s\S]*?)\*\//.exec(source)
  if (block) return block[1].replace(/^[ \t]*\*+ ?/gm, '')
  const lines = /^(?:\s*\/\/.*\n)+/.exec(source)
  if (lines) return lines[0].replace(/^\s*\/\/ ?/gm, '')
  throw new Error('no comment at the top')
}

/** The texts one source names, as [file name, text]. */
async function texts(source) {
  if (source.startsWith('crate:')) {
    const found = crateLicences(await bytes(source.slice(6)))
    if (!found.length) throw new Error(`${source}: no licence file in the crate`)
    return found
  }
  const isHead = source.startsWith('head:')
  const url = isHead ? source.slice(5) : source
  let body = (await bytes(url)).toString('utf8')
  if (url.includes('.googlesource.com/')) body = Buffer.from(body, 'base64').toString('utf8')
  // A forge that answers with its web page has not answered with the file.
  if (/^\s*<(!doctype|html)/i.test(body)) throw new Error(`${url}: a web page, not a text`)
  const file = decodeURIComponent(url.split('?')[0].replace(/\/raw$/, '')).split('/').pop()
  return isHead ? [[file, firstComment(body)]] : [[file, body]]
}

async function write(file, intro, list) {
  const failed = []
  const gathered = []
  for (const [name, sources] of list) {
    for (const source of sources) {
      try {
        for (const [f, body] of await texts(source)) {
          const text = body.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/[ \t\f]+$/gm, '').replace(/^\n+|\s+$/g, '')
          gathered.push({ name, file: f, text })
        }
      } catch (err) {
        failed.push(`${name}: ${err.message}`)
      }
    }
  }
  if (failed.length) throw new Error(`${file}: not written, these could not be fetched:\n  ${failed.join('\n  ')}`)

  const seen = new Map()
  const line = '='.repeat(78)
  const parts = [intro, '', 'In this file:', '', ...list.map(([name]) => `  ${name}`)]
  let last = ''
  for (const { name, file: f, text } of gathered) {
    if (name !== last) parts.push('', line, name, line)
    last = name
    const key = text.replace(/\s+/g, ' ')
    const first = seen.get(key)
    if (first) parts.push('', `--- ${f}: the same text as ${first} above ---`)
    else {
      seen.set(key, `"${name}", ${f}`)
      parts.push('', `--- ${f} ---`, '', text)
    }
  }
  mkdirSync(OUT, { recursive: true })
  writeFileSync(join(OUT, file), parts.join('\n') + '\n')
  console.log(`${file}: ${list.length} entries, ${seen.size} texts`)
}

await write(
  'LICENSES-ffmpeg-libraries.txt',
  `Licences of the libraries inside the bundled ffmpeg (the av*.dll and sw*.dll
files next to this one). ffmpeg's own licence is LICENSE-ffmpeg.txt.

The build is https://github.com/BtbN/FFmpeg-Builds, release
autobuild-2026-11-30-12-45. Its scripts.d folder names the exact source and
version of every library below, and ffmpeg's source is https://ffmpeg.org.`,
  FFMPEG
)
await write(
  'LICENSES-sndfile.txt',
  `Licences of libsndfile (sndfile.dll, next to this file) and of the libraries
inside it. It comes from FluidSynth's own Windows release, 2.6.0. Its source is
https://github.com/libsndfile/libsndfile.`,
  SNDFILE
)
