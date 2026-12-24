/**
 * HOW A FILE IS HANDED TO FFMPEG AND FFPROBE (2026-12-24).
 *
 * Prism opens ONE file at a time, so ffmpeg is told to read the formats that
 * hold their own picture and sound, and not the few that are made of several
 * files (`OTHER_SOURCES`). ffmpeg tells a format by its content, not its name.
 * It is also told to read from the disk and nowhere else (`file`), so no file
 * makes it open an address on the network.
 *
 * Every ffmpeg or ffprobe call names its file through one of the two helpers
 * below; `ffmpegInput.test.ts` fails on one that does not, and on a bundled
 * ffmpeg with a format that is in neither list. Pure: no fs, no spawn.
 */

/** Formats made of several files or a stream, and `vapoursynth`, which runs a
 *  Python script. No kind Prism opens is one of them (an SVG is drawn by the
 *  page). */
export const OTHER_SOURCES = [
  'concat',
  'dash',
  'hls',
  'imf',
  'rtp',
  'rtsp',
  'sap',
  'sdp',
  'svg_pipe',
  'vapoursynth',
  'vobsub',
  'webm_dash_manifest'
]

/** Every other format the bundled ffmpeg reads (its own names, the first of
 *  each: `mov` is mp4, m4a, 3gp and HEIF too, `matroska` is webm too). */
export const INPUT_FORMATS = `
3dostr 4xm aa aac aax ac3 ac4 ace acm act adf adp ads adx aea afc aiff aix alaw alias_pix alp
amr amrnb amrwb anm apac apc ape apm apng aptx aptx_hd apv aqtitle argo_asf argo_brp argo_cvg
asf ass ast astc au av1 avi avr avs avs2 avs3 bethsoftvid bfi bfstm bin bink binka bit
bitpacked bmp_pipe bmv boa bonk brender_pix brstm c93 caf cavsvideo cdg cdxl cine codec2
codec2raw cri_pipe data daud dcstr dds_pipe derf dfa dfpwm dhav dirac dnxhd dpx_pipe dsf dsicin
dss dts dtshd dv dvbsub dvbtxt dxa ea ea_cdata eac3 epaf evc exr_pipe f32be f32le f64be f64le
ffmetadata film_cpk filmstrip fits flac flic flv frm fsb fwse g722 g723_1 g726 g726le g728 g729
gdv gem_pipe genh gif gif_pipe gsm gxf h261 h263 h264 hca hcom hdr_pipe hevc hnm hxvs iamf ico
idcin idf iff ifv ilbc image2 image2pipe ingenient ipmovie ipu ircam iss iv8 ivf ivr j2k_pipe
jacosub jpeg_mpf jpeg_pipe jpegls_pipe jpegxl_anim jpegxl_pipe jpegxs_pipe jv ktx kux kvag laf lc3 libgme
libopenmpt live_flv lmlm4 loas lrc luodat lvf lxf m4v matroska mca mcc mgsts microdvd mjpeg
mjpeg_2000 mlp mlv mm mmf mods moflex mov mp3 mpc mpc8 mpeg mpegts mpegtsraw mpegvideo mpjpeg
mpl2 mpsub msf msnwctcp msp mtaf mtv mulaw musx mv mvi mvr mxf mxg nc nistsphere nsp nsv nut nuv obu
ogg oma osq paf pam_pipe pbm_pipe pcx_pipe pdv pfm_pipe pgm_pipe pgmyuv_pipe pgx_pipe phm_pipe
photocd_pipe pictor_pipe pjs pmp png_pipe pp_bnk ppm_pipe psd_pipe psxstr pva pvf qcp qdraw_pipe
qoa qoi_pipe r3d rawvideo rcwt realtext redspark rka rl2 rm roq rpl rsd rso rw2_pipe s16be s16le s24be
s24le s32be s32le s337m s8 sami sbc sbg scc scd sdns sdr2 sds sdx ser sga sgi_pipe shn siff
simbiosis_imx sln smjpeg smk smush sol sox spdif srt stl subviewer subviewer1 sunrast_pipe sup
svag svs swf tak tedcaptions thp tiertexseq tiff_pipe tmv truehd tta tty txd ty u16be u16le
u24be u24le u32be u32le u8 usm v210 v210x vag vbn_pipe vc1 vc1test vidc vividas vivo vmd voc vpk
vplayer vqf vvc w64 wady wav wavarc wc3movie webp_anim webp_pipe webvtt wsaud wsd wsvqa wtv wv
wve xa xbin xbm_pipe xmd xmv xpm_pipe xvag xwd_pipe xwma yop yuv4mpegpipe
`
  .trim()
  .split(/\s+/)

const only = (formats: string[]): string[] => ['-format_whitelist', formats.join(','), '-protocol_whitelist', 'file']

const ONLY_THESE = only(INPUT_FORMATS)

/** `image2` picks its decoder from the file's NAME, so a `.svg` would reach the
 *  SVG decoder ffmpeg has since 9.1 even without `svg_pipe`. */
const SVG_NAME = /\.svgz?$/i
const NOT_BY_NAME = only(INPUT_FORMATS.filter((f) => f !== 'image2'))

const allowed = (file: string): string[] => (SVG_NAME.test(file) ? NOT_BY_NAME : ONLY_THESE)

/** ffmpeg's input: options for the input (a seek, a decoder) go before it. */
export const inputArgs = (file: string): string[] => [...allowed(file), '-i', file]

/** ffprobe's file, which goes last. */
export const probeArgs = (file: string): string[] => [...allowed(file), file]
