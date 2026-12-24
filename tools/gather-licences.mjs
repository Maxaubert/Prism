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
// (autobuild-2026-08-31-13-27); the parts inside a library (glslang in shaderc)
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

const OPENMPT = '1b000d4bca071364157b5d35940efe4feecd2e0a'
const SHADERC = '7060a6615a1c6e2515e696651eea685524ecadb5'
const VVENC = '0f2e874451d6b194615e5dfefdc96796a7da00f4'
const LCEVC = 'a254bd474649e5dcd8182689ac414420bfe8d8c3'
const ZMQ = '46493370217ac135246617fa2f6ac819d8b61bfc'
const OPENAL = 'c157b87cb9eb58d747748e49f82ee4a64d1dcf8b'
const RIST = '4f45ef8f78983892d52ccd52d9f675435b23738f'
const SVT = 'fb0ed7e5999caef1c4b51b7b4c8dc2c8c10f9291'
const VMAF = 'e80d6c593e6e2327687dccd00b7cc9c91036d79f'
const AOM = '95f420511f698ea201e8928464704dc30da4b568'
const VPX = '9cc8e1c18024d6b64422ecb7fdd7a43c8e873908'
const WEBP = 'ba8358578ecbc4c75f0723163275de00dec0c704'
const JXL = 'd089091afeb7b00b3d0fec6f019d35eaa3b2b410'
const RAV1E = '564ae3b0007ae2b06893fd7166bf88c5a84c5b63'
const FREETYPE = '9e9d3b73f31367dbb4261f93c727a277f6632c77'

const FFMPEG = [
  ['GNU General Public License, version 3 (LGPL v3 is written as additions to it)', gh('gcc-mirror/gcc', 'releases/gcc-15.2.0', 'COPYING3')],
  ['AMF headers', gh('GPUOpen-LibrariesAndSDKs/AMF', 'c35f613aea2e5057a688c979e75b1cf24253297e', 'LICENSE.txt')],
  ['aribb24', gh('nkoriyama/aribb24', '5e9be272f96e00f15a2f3c5f8ba7e124862aec38', 'COPYING')],
  ['Brotli', gh('google/brotli', '8e10eeb3378f6c459dbaf033ca6727e9816afccb', 'LICENSE')],
  ['Chromaprint', gh('acoustid/chromaprint', 'aed8eba2202dd9d7b3b0a56c77904cc805490d72', 'LICENSE.md')],
  ['dav1d', gl(VIDEOLAN, 'videolan/dav1d', '54706fc6bc0cdecab7e9593974a4039cc038fca7', 'COPYING')],
  ['FFTW (used by Chromaprint; GNU GPL v2 or later)', gh('FFTW/fftw3', '93ed4c786934aec9946f8dda4b4e3eb08f8be41c', 'COPYRIGHT', 'COPYING')],
  ['Fontconfig', gl('gitlab.freedesktop.org', 'fontconfig/fontconfig', 'd32a1911248576d01583557efcfe4b48fb2d0a5e', 'COPYING')],
  ['FreeType', gl('gitlab.freedesktop.org', 'freetype/freetype', FREETYPE, 'LICENSE.TXT', 'docs/FTL.TXT')],
  ['FriBidi', gh('fribidi/fribidi', '04a8cb7a3674717e509c79cd6ee3e127d0c75f4c', 'COPYING')],
  ['Game Music Emu', gh('libgme/game-music-emu', 'fe8da4b6d3876d7542c2fb69d94487e19836d678', 'license.txt')],
  ['GCC runtime libraries (libgcc, libstdc++, libgomp)', gh('gcc-mirror/gcc', 'releases/gcc-15.2.0', 'COPYING.RUNTIME', 'COPYING3')],
  ['GMP', gh('BtbN/gmplib', '9994908f090c694f8a152d660dc6852e0c48557a', 'COPYING.LESSERv3')],
  ['HarfBuzz', gh('harfbuzz/harfbuzz', 'd8dabe2594596c656b54c3b0072f3aa3093f30a9', 'COPYING')],
  ['Kvazaar', gh('ultravideo/kvazaar', 'd6815293f34a094e26ba6c50b8644660ddc13e09', 'LICENSE')],
  ['LAME', ['https://sourceforge.net/p/lame/svn/6761/tree/trunk/lame/COPYING?format=raw', 'https://sourceforge.net/p/lame/svn/6761/tree/trunk/lame/LICENSE?format=raw']],
  ['LCEVC decoder (LCEVCdec)', [
    ...gh('v-novaltd/LCEVCdec', LCEVC, 'COPYING', 'LICENSE.md'),
    ...gh('v-novaltd/LCEVCdec', LCEVC, 'licenses/fmt/LICENSE', 'licenses/nlohmann_json/LICENSE.MIT')
  ]],
  ['libaom', google('aomedia', 'aom', AOM, 'LICENSE', 'PATENTS')],
  ['libaribcaption', gh('xqq/libaribcaption', 'c64c23b8905ba514b87c9789269e9f66f949ffe0', 'LICENSE')],
  ['libass', gh('libass/libass', '3087d2b2ffda76602a17f9b09d25cb8addc8d313', 'COPYING')],
  ['libbluray', gl(VIDEOLAN, 'videolan/libbluray', '065247e5ef40ccf39857db81e2c1368354a23ef8', 'COPYING')],
  ['libiconv (GNU LGPL v2.1 or later)', gh('coreutils/gnulib', '09b1597470c456aeac7e7d19b214821d4526934d', 'doc/COPYING.LESSERv2')],
  ['libjxl', gh('libjxl/libjxl', JXL, 'LICENSE', 'PATENTS')],
  ['Highway (in libjxl)', gh('google/highway', '457c891775a7397bdb0376bb1031e6e027af1c48', 'LICENSE', 'LICENSE-BSD3')],
  ['libogg', gh('xiph/ogg', '06a5e0262cdc28aa4ae6797627a783b5010440f0', 'COPYING')],
  ['libopenmpt', gh('OpenMPT/openmpt', OPENMPT, 'LICENSE')],
  ['minimp3 (in libopenmpt)', gh('OpenMPT/openmpt', OPENMPT, 'include/minimp3/LICENSE')],
  ['libplacebo', gl(VIDEOLAN, 'videolan/libplacebo', '22ee762e8e0890fc54068beb670310f0edce7263', 'LICENSE')],
  ['fast_float (in libplacebo)', gh('fastfloat/fast_float', '97b54ca9e75f5303507699d27c6b4f4efe4641a1', 'LICENSE-MIT')],
  ['glad (in libplacebo)', gh('Dav1dde/glad', '73db193f853e2ee079bf3ca8a64aa2eaf6459043', 'LICENSE')],
  ['libpng', gh('glennrp/libpng', 'd1d0abeffede1cc898ddc3d0e600839cf026d749', 'LICENSE.md')],
  ['librist', gl(VIDEOLAN, 'rist/librist', RIST, 'COPYING')],
  ['cJSON, LZ4 and fastpbkdf2 (in librist)', [
    ...head(gl(VIDEOLAN, 'rist/librist', RIST, 'contrib/contrib_cJSON/cjson/cJSON.h')),
    ...head(gl(VIDEOLAN, 'rist/librist', RIST, 'contrib/lz4/lz4.h')),
    ...head(gl(VIDEOLAN, 'rist/librist', RIST, 'contrib/fastpbkdf2.h'))
  ]],
  ['libsamplerate', gh('libsndfile/libsamplerate', '2ccde9568cca73c7b32c97fefca2e418c16ae5e3', 'COPYING')],
  ['libsrt', gh('Haivision/srt', 'fcae57145c000a9e7b72aa777adb8f85c2463242', 'LICENSE')],
  ['libssh', gl('gitlab.com', 'libssh/libssh-mirror', '1dc52926c54b59ea7a3350a59a476bb76da3ff33', 'COPYING')],
  ['libtheora', gh('xiph/theora', '28fd5ec77f0ad0e07a371cef1047828116f6bd8a', 'COPYING', 'LICENSE')],
  ['libudfread', gl(VIDEOLAN, 'videolan/libudfread', '0151d9d61e5f832664f502608d41a77c28846efa', 'COPYING')],
  ['libunibreak', gh('adah1972/libunibreak', '3ce4bfa3129ff3738046a44a6db533d2ce25af2b', 'LICENCE')],
  ['libva', gh('intel/libva', '6b07f7100512817f736967e899b8c26313c20623', 'COPYING')],
  ['libvmaf', gh('Netflix/vmaf', VMAF, 'LICENSE')],
  ['LIBSVM (in libvmaf)', head(gh('Netflix/vmaf', VMAF, 'libvmaf/src/svm.h'))],
  ['libvorbis', gh('xiph/vorbis', '1b75110b5a2754ba1931d82dd83cb822b266a21d', 'COPYING')],
  ['libvpl (oneVPL)', gh('intel/libvpl', '674d015bcb294bc39fa276e99a652ea045423e82', 'LICENSE', 'third-party-programs.txt')],
  ['libvpx', google('chromium', 'webm/libvpx', VPX, 'LICENSE', 'PATENTS')],
  ['libwebp', google('chromium', 'webm/libwebp', WEBP, 'COPYING', 'PATENTS')],
  ['libxml2', gh('GNOME/libxml2', 'c63248941708bc1d2e3a4292954593312212f6ca', 'Copyright')],
  ['lilv', gh('lv2/lilv', '4b8f30055fa5cb4134a2eb45fc1555bc04289314', 'COPYING')],
  ['Little CMS', gh('mm2/Little-CMS', 'a5b898c7e3985550aab846a2abb4ae08904a857f', 'LICENSE')],
  ['LV2', gh('lv2/lv2', '3c57dae600a5ad8d05acd53ee3490f7d91cb7be6', 'COPYING')],
  ['Mbed TLS', gh('ARMmbed/mbedtls', 'v4.2.0', 'LICENSE')],
  ['TF-PSA-Crypto (in Mbed TLS)', gh('Mbed-TLS/TF-PSA-Crypto', '73c5da561c8e5253db7b1fb440eda86fde8d8024', 'LICENSE')],
  ['mingw-w64 runtime and winpthreads', sf(
    'mingw-w64/mingw-w64', '5ea8e9facd013b815f5f29f20ef26a566319a3de',
    'COPYING.MinGW-w64-runtime/COPYING.MinGW-w64-runtime.txt', 'mingw-w64-libraries/winpthreads/COPYING'
  )],
  ['nv-codec-headers', [
    ...head(gh('FFmpeg/nv-codec-headers', 'eddcea9e27f6b772057c9b3f87de2cc1737faffc', 'include/ffnvcodec/nvEncodeAPI.h')),
    ...head(gh('FFmpeg/nv-codec-headers', 'eddcea9e27f6b772057c9b3f87de2cc1737faffc', 'include/ffnvcodec/dynlink_loader.h'))
  ]],
  ['OpenAL Soft', gh('kcat/openal-soft', OPENAL, 'COPYING', 'LICENSE-pffft', 'LICENSE.BSD-3-Clause.txt', 'LICENSE.Apache-2.0.txt')],
  ['fmt and GSL (in OpenAL Soft)', gh('kcat/openal-soft', OPENAL, 'fmt-11.2.0/LICENSE', 'gsl/LICENSE')],
  ['OpenAPV', gh('AcademySoftwareFoundation/openapv', 'd625af974550427e638574db61c270fe7f8c5a73', 'LICENSE')],
  ['OpenCL headers', gh('KhronosGroup/OpenCL-Headers', 'c9c8ccfab584f9f7610057c4633dbd3df7e012cc', 'LICENSE')],
  ['OpenCL loader', gh('KhronosGroup/OpenCL-ICD-Loader', '18fdcd58286376124f938948aa8ed156079c1c16', 'LICENSE')],
  ['opencore-amr', sf('opencore-amr/code', '7dba8c32238418ce0b316a852b2224df586ca896', 'LICENSE')],
  ['OpenH264', gh('cisco/openh264', '98bc7cbbeb7381c94ef8f9a5d158327abbf6b8b9', 'LICENSE')],
  ['OpenJPEG', gh('uclouvain/openjpeg', '402ef5862195b177ea0a7788f2a6ef2804e62285', 'LICENSE')],
  ['OpenSSL', gh('openssl/openssl', 'openssl-3.6.3', 'LICENSE.txt')],
  ['Opus', gh('xiph/opus', '3da9f7a6db1c05c3996cb363a9d1931a978bf1be', 'COPYING')],
  ['rav1e', gh('xiph/rav1e', RAV1E, 'LICENSE', 'PATENTS')],
  // The crates rav1e's library build takes, at the versions its Cargo.lock names.
  ...[
    ['aligned', '0.4.2'], ['aligned-vec', '0.6.4'], ['anyhow', '1.0.98'], ['arg_enum_proc_macro', '0.3.4'],
    ['arrayvec', '0.7.6'], ['as-slice', '0.2.1'], ['av-scenechange', '0.14.1'], ['av1-grain', '0.2.4'],
    ['bitstream-io', '4.2.0'], ['cfg-if', '1.0.1'], ['core2', '0.4.0'], ['crossbeam-deque', '0.8.6'],
    ['crossbeam-epoch', '0.9.18'], ['crossbeam-utils', '0.8.21'], ['either', '1.15.0'], ['equator', '0.4.2'],
    ['itertools', '0.14.0'], ['libc', '0.2.172'], ['log', '0.4.27'], ['maybe-rayon', '0.1.1'],
    ['memchr', '2.7.5'], ['new_debug_unreachable', '1.0.6'], ['nom', '8.0.0'], ['noop_proc_macro', '0.3.0'],
    ['num-bigint', '0.4.6'], ['num-derive', '0.4.2'], ['num-integer', '0.1.46'], ['num-rational', '0.4.2'],
    ['num-traits', '0.2.19'], ['pastey', '0.1.0'], ['rayon', '1.10.0'],
    ['rayon-core', '1.12.1'], ['scan_fmt', '0.2.6'], ['stable_deref_trait', '1.2.0'],
    ['thiserror', '2.0.12'], ['v_frame', '0.3.9'], ['y4m', '0.8.0']
  ].map(([name, version]) => [`${name} ${version} (in rav1e)`, crate(name, version)]),
  // Their crates carry no licence file, so it comes from their repositories.
  ['profiling 1.0.16 (in rav1e)', gh('aclysma/profiling', 'v1.0.16', 'LICENSE-MIT', 'LICENSE-APACHE')],
  ['simd_helpers 0.1.0 (in rav1e)', gh('lu-zero/simd_helpers', 'HEAD', 'LICENSE')],
  ['Rust standard library (in rav1e)', gh('rust-lang/rust', '8bab26f4f68e0e26f0bb7960be334d5b520ea452', 'COPYRIGHT', 'LICENSE-MIT', 'LICENSE-APACHE')],
  ...[['addr2line', '0.25.1'], ['gimli', '0.32.3'], ['object', '0.37.3'], ['rustc-demangle', '0.1.27']].map(
    ([name, version]) => [`${name} ${version} (in the Rust standard library)`, crate(name, version)]
  ),
  ['SDL 2', gh('libsdl-org/SDL', 'a2e7c76bda17c853ba93c7d2c9fdddf8a9d621d1', 'LICENSE.txt')],
  ['serd', gh('drobilla/serd', 'b6053bb2a4533e6a8e3821c1061f140d5e666938', 'COPYING')],
  ['shaderc', gh('google/shaderc', SHADERC, 'LICENSE')],
  ['glslang (in shaderc)', gh('KhronosGroup/glslang', '2ee090f606ace31e07f584b1c1b9ddf4909ce202', 'LICENSE.txt')],
  ['SPIRV-Tools (in shaderc)', gh('KhronosGroup/SPIRV-Tools', 'f589ef005c49f6f19c8e78eb5269104ba293beb4', 'LICENSE')],
  ['Snappy', gh('google/snappy', '747488a9f3d0daf9b639b6704d7188fba48af179', 'COPYING')],
  ['sord', gh('drobilla/sord', '4b5232bb91e7f2f1b84df384494d073fabbcd312', 'COPYING')],
  ['SoX Resampler', sf('soxr/code', '945b592b70470e29f917f4de89b4281fbbd540c0', 'LICENCE', 'COPYING.LGPL')],
  ['SPIRV-Cross', gh('KhronosGroup/SPIRV-Cross', '9c3c8e2cefdd8194b193bb8ed2fdff4d5527e382', 'LICENSE')],
  ['SPIRV headers', gh('KhronosGroup/SPIRV-Headers', 'f0bf307f7c49d26484db596185cece53c37701fc', 'LICENSE')],
  ['sratom', gh('lv2/sratom', '9e8ee84eed502e6030ce8bb49694fd28542b08fc', 'COPYING')],
  ['SVT-AV1', gl('gitlab.com', 'AOMediaCodec/SVT-AV1', SVT, 'LICENSE.md', 'LICENSE-BSD2.md', 'PATENTS.md')],
  ['fastfeat and safestringlib (in SVT-AV1)', [
    ...gl('gitlab.com', 'AOMediaCodec/SVT-AV1', SVT, 'third_party/fastfeat/LICENSE'),
    ...head(gl('gitlab.com', 'AOMediaCodec/SVT-AV1', SVT, 'third_party/safestringlib/safe_str_lib.h'))
  ]],
  ['TwoLAME', gh('njh/twolame', '6fced852d4d5cfad58cf9dbe3ea619b08e87d398', 'COPYING')],
  ['uavs3d', gh('uavs3/uavs3d', '0e20d2c291853f196c68922a264bcd8471d75b68', 'COPYING')],
  ['Vulkan headers', gh('KhronosGroup/Vulkan-Headers', 'v1.4.359', 'LICENSE.md', 'LICENSES/MIT.txt', 'LICENSES/Apache-2.0.txt')],
  ['Vulkan shim loader', gh('BtbN/Vulkan-Shim-Loader', '65b3936528cd92eb4ea3de485d03f858a3850484', 'LICENSE')],
  ['VVenC', gh('fraunhoferhhi/vvenc', VVENC, 'LICENSE.txt')],
  ['VTM, JSON for Modern C++ and SIMDe (in VVenC)', gh('fraunhoferhhi/vvenc', VVENC, 'thirdparty/VTM_license.txt', 'thirdparty/nlohmann_json/LICENSE.MIT', 'thirdparty/simde/COPYING')],
  ['xz / liblzma', gh('tukaani-project/xz', 'c8b8ab2ef1eb0a0217ad2027d7f5d242ceb944d3', 'COPYING', 'COPYING.0BSD')],
  ['ZeroMQ', gh('zeromq/libzmq', ZMQ, 'LICENSE')],
  ['SHA-1 and wepoll (in ZeroMQ)', gh('zeromq/libzmq', ZMQ, 'external/sha1/license.txt', 'external/wepoll/license.txt')],
  ['zimg', gh('sekrit-twc/zimg', 'f6cc75ad23db1bb9c53673c15523e6b6e960ffc6', 'COPYING')],
  ['graphengine (in zimg)', gh('sekrit-twc/graphengine', 'cb5b2ce13384ec2491f0c37256ea210034799f69', 'COPYING')],
  ['zix', gh('drobilla/zix', '17d632393f5addb6fa24dda2927b96515407cca7', 'COPYING')],
  ['zlib', gh('madler/zlib', 'e3dc0a85b7032e98380dec011bc8f2c2ee0d8fca', 'LICENSE')],
  ['ZVBI', gh('zapping-vbi/zvbi', 'd3a5ee9f2b047bf16cd1ee5ccf6ec05ee75409d0', 'COPYING.md')]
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

/** The first comment of a C source, with its markers taken off. */
function firstComment(source) {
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
autobuild-2026-08-31-13-27. Its scripts.d folder names the exact source and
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
