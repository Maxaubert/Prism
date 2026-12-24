/** A decoded picture: something a canvas can draw, and its own size. */
export interface Decoded {
  source: CanvasImageSource
  width: number
  height: number
  close?: () => void
}

async function viaImg(url: string, close?: () => void): Promise<Decoded> {
  const img = new Image()
  img.src = url
  try {
    await img.decode()
  } catch (e) {
    close?.()
    throw e
  }
  return { source: img, width: img.naturalWidth, height: img.naturalHeight, close }
}

function viaBlobUrl(blob: Blob): Promise<Decoded> {
  const url = URL.createObjectURL(blob)
  return viaImg(url, () => URL.revokeObjectURL(url))
}

/** An SVG goes in as a data: URL. From a blob: URL one with HTML text in it
 *  (a foreignObject, what diagram tools write) taints the canvas, and nothing
 *  could be read back out of it. */
async function viaDataUrl(blob: Blob): Promise<Decoded> {
  const url = await new Promise<string>((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(r.result as string)
    r.onerror = () => rej(r.error)
    r.readAsDataURL(blob)
  })
  return viaImg(url)
}

/**
 * Decode a picture's bytes at full size. `createImageBitmap` refuses every SVG
 * blob, so an SVG goes through an `<img>` (where no script runs), and so does
 * anything else the bitmap decoder turns down. Rejects when neither can.
 */
export async function decodePicture(blob: Blob): Promise<Decoded> {
  if (blob.type === 'image/svg+xml') return viaDataUrl(blob)
  try {
    const bmp = await createImageBitmap(blob)
    return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() }
  } catch {
    return viaBlobUrl(blob)
  }
}
