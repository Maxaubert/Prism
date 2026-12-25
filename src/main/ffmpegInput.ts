/**
 * HOW A FILE IS HANDED TO FFMPEG AND FFPROBE (2026-12-24).
 *
 * Prism opens ONE file at a time, so ffmpeg is told to read the formats that
 * hold their own picture and sound, and not the few that are made of several
 * files (`OTHER_SOURCES`). ffmpeg tells a format by its content, not its name.
 * It is also told to read from the disk and nowhere else (`file`), so no file
 * makes it open an address on the network. And it is told which decoders it may
 * use: all but `REFUSED_DECODERS`.
 *
 * Every ffmpeg or ffprobe call names its file through one of the two helpers
 * below; `ffmpegInput.test.ts` fails on one that does not, and on a bundled
 * ffmpeg with a format or a decoder that is in neither list. Pure: no fs, no spawn.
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

/** `librsvg` draws SVG since ffmpeg 9.1. Leaving out `svg_pipe` is not enough:
 *  `image2` and the APE tag of a song (its cover) pick a decoder from a NAME. */
export const REFUSED_DECODERS = ['librsvg']

/** Every other decoder of the bundled ffmpeg (`ffmpeg -decoders`). A name that
 *  is missing here is a file that no longer opens; the test holds the parity. */
export const DECODERS = `
012v 4xm 8bps aasc agm aic alias_pix amv anm ansi apng apv arbc argo asv1 asv2 aura aura2 libdav1d
libaom-av1 av1 av1_cuvid av1_qsv av1_amf avrn avrp avs libuavs3d avui bethsoftvid bfi binkvideo
bintext bitpacked bmp bmv_video brender_pix c93 cavs cdgraphics cdtoons cdxl cfhd cinepak
clearvideo cljr cllc eacmv cpia cri camstudio cyuv dds dfa dirac dnxhd dpx dsicinvideo dvvideo dxa
dxtory dxv escape124 escape130 exr ffv1 ffvhuff fic fits flashsv flashsv2 flic flv fmvc fraps frwu
g2m gdv gem gif h261 h263 h263i h263p h264 h264_qsv libopenh264 h264_amf h264_cuvid hap hdr hevc
hevc_qsv hevc_amf hevc_cuvid hnm4video hq_hqa hqx huffyuv hymt idcinvideo idf iff imm4 imm5 imm6
indeo2 indeo3 indeo4 indeo5 interplayvideo ipu jpeg2000 jpegls libjxl libjxl_anim jv kgv1 kmvc
lagarith lead loco lscr m101 eamad magicyuv mdec media100 mimic mjpeg mjpeg_cuvid mjpeg_qsv mjpegb
mmvideo mobiclip motionpixels mpeg1video mpeg1_cuvid mpeg2video mpegvideo mpeg2_qsv mpeg2_cuvid
mpeg4 mpeg4_cuvid msa1 mscc msmpeg4v1 msmpeg4v2 msmpeg4 msp2 msrle mss1 mss2 msvideo1 mszh mts2
mv30 mvc1 mvc2 mvdv mvha mwsc mxpeg notchlc nuv paf_video pam pbm pcx pdv pfm pgm pgmyuv pgx phm
photocd pictor pixlet png ppm prores prores_raw prosumer psd ptx qdraw qoi qpeg qtrle r10k r210
rasc rawvideo rl2 roqvideo rpza rscc rtv1 rv10 rv20 rv30 rv40 rv60 rw2 sanm scpr screenpresso sga
sgi sgirle sheervideo simbiosis_imx smackvid smc smvjpeg snow sp5x speedhq srgc sunrast svq1 svq3
targa targa_y216 tdsc eatgq eatgv theora thp tiertexseqvideo tiff tmv eatqi truemotion1 truemotion2
truemotion2rt camtasia tscc2 txd ultimotion utvideo v210 v210x vb vble vbn vc1 vc1_qsv vc1_cuvid
vc1image vcr1 xl vmdvideo vmix vmnc vnull vp3 vp4 vp5 vp6 vp6a vp6f vp7 vp8 libvpx vp8_cuvid
vp8_qsv vp9 libvpx-vp9 vp9_amf vp9_cuvid vp9_qsv vqc vvc vvc_qsv wbmp wcmv webp webp_anim wmv1 wmv2
wmv3 wmv3image wnv1 wrapped_avframe vqavideo xan_wc3 xan_wc4 xbin xbm xface xpm xwd y41p ylc yop
yuv4 zerocodec zlib zmbv 8svx_exp 8svx_fib aac aac_fixed aac_latm ac3 ac3_fixed acelp.kelvin
adpcm_4xm adpcm_adx adpcm_afc adpcm_agm adpcm_aica adpcm_argo adpcm_ima_citrix adpcm_ct adpcm_dtk
adpcm_ea adpcm_ea_maxis_xa adpcm_ea_r1 adpcm_ea_r2 adpcm_ea_r3 adpcm_ea_xas g722 g726 g726le
adpcm_ima_acorn adpcm_ima_alp adpcm_ima_amv adpcm_ima_apc adpcm_ima_apm adpcm_ima_cunning
adpcm_ima_dat4 adpcm_ima_dk3 adpcm_ima_dk4 adpcm_ima_ea_eacs adpcm_ima_ea_sead adpcm_ima_iss
adpcm_ima_moflex adpcm_ima_mtf adpcm_ima_oki adpcm_ima_qt adpcm_ima_rad adpcm_ima_smjpeg
adpcm_ima_ssi adpcm_ima_wav adpcm_ima_ws adpcm_ima_xbox adpcm_ms adpcm_mtaf adpcm_psx
adpcm_rhetorex adpcm_sanyo adpcm_sbpro_2 adpcm_sbpro_3 adpcm_sbpro_4 adpcm_swf adpcm_thp
adpcm_thp_le adpcm_vima adpcm_xa adpcm_xmd adpcm_yamaha adpcm_zork alac amrnb libopencore_amrnb
amrwb libopencore_amrwb anull apac ape aptx aptx_hd atrac1 atrac3 atrac3al atrac3plus atrac3plusal
atrac9 on2avc binkaudio_dct binkaudio_rdft bmv_audio bonk cbd2_dpcm comfortnoise cook derf_dpcm
dfpwm dolby_e dsd_lsbf dsd_lsbf_planar dsd_msbf dsd_msbf_planar dsicinaudio dss_sp dst dca dvaudio
eac3 evrc fastaudio flac ftr g723_1 g728 g729 gremlin_dpcm gsm gsm_ms hca hcom iac ilbc imc
interplay_dpcm interplayacm mace3 mace6 metasound misc4 mlp mp1 mp1float mp2 mp2float mp3float mp3
mp3adufloat mp3adu mp3on4float mp3on4 als msnsiren mpc7 mpc8 nellymoser opus libopus osq paf_audio
pcm_alaw pcm_bluray pcm_dvd pcm_dvda pcm_f16le pcm_f24le pcm_f32be pcm_f32le pcm_f64be pcm_f64le
pcm_lxf pcm_mulaw pcm_s16be pcm_s16be_planar pcm_s16le pcm_s16le_planar pcm_s24be pcm_s24daud
pcm_s24le pcm_s24le_planar pcm_s32be pcm_s32le pcm_s32le_planar pcm_s64be pcm_s64le pcm_s8
pcm_s8_planar pcm_sga pcm_u16be pcm_u16le pcm_u24be pcm_u24le pcm_u32be pcm_u32le pcm_u8 pcm_vidc
qcelp qdm2 qdmc qoa real_144 real_288 ralf rka roq_dpcm s302m sbc sdx2_dpcm shorten sipr siren
smackaud sol_dpcm speex tak truehd truespeech tta twinvq vmdaudio vorbis libvorbis wady_dpcm wavarc
wavesynth wavpack ws_snd1 wmalossless wmapro wmav1 wmav2 wmavoice xan_dpcm xma1 xma2 libaribcaption
libaribb24 ssa ass dvbsub dvdsub cc_dec pgssub jacosub microdvd mov_text mpl2 pjs realtext sami stl
srt subrip subviewer subviewer1 text vplayer webvtt xsub
`
  .trim()
  .split(/\s+/)

const ONLY_THESE = [
  '-format_whitelist',
  INPUT_FORMATS.join(','),
  '-protocol_whitelist',
  'file',
  '-codec_whitelist',
  DECODERS.join(',')
]

/** ffmpeg's input: options for the input (a seek, a decoder) go before it. */
export const inputArgs = (file: string): string[] => [...ONLY_THESE, '-i', file]

/** ffprobe's file, which goes last. */
export const probeArgs = (file: string): string[] => [...ONLY_THESE, file]
