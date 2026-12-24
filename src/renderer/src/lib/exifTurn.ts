/**
 * Whether a picture's EXIF stands it on its side (orientations 5 to 8).
 *
 * Chromium turns such a JPEG or PNG before it draws it, so the size in the
 * file's header is not the size on screen: a portrait phone photo is stored
 * landscape, and sizing it from the header fitted it into a landscape box.
 * Measured: Chromium ignores the tag in a WebP, so nobody asks for one.
 *
 * `b` is the start of the file; `tiff` is where the EXIF's TIFF header sits.
 * Anything malformed reads as not turned.
 */
export function exifSideways(b: Uint8Array, tiff: number): boolean {
  const le = b[tiff] === 0x49 && b[tiff + 1] === 0x49
  if (!le && !(b[tiff] === 0x4d && b[tiff + 1] === 0x4d)) return false
  const u16 = (o: number): number => (le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1])
  const u32 = (o: number): number => (le ? u16(o) + u16(o + 2) * 65536 : u16(o) * 65536 + u16(o + 2))
  const ifd = tiff + u32(tiff + 4)
  if (ifd + 2 > b.length) return false
  const count = u16(ifd)
  for (let i = 0; i < count; i++) {
    const at = ifd + 2 + i * 12
    if (at + 12 > b.length) return false
    if (u16(at) !== 0x0112) continue
    const turn = u16(at + 8)
    return turn >= 5 && turn <= 8
  }
  return false
}
