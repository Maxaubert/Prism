import { encode } from 'uqr'

/** The pairing link as an SVG string, sized by the dialog's CSS (#104): one
 *  unit per square, a border of one, and crisp edges so no seams show. */
export function qrSvg(link: string): string {
  const { data, size } = encode(link, { ecc: 'M', border: 1 })
  let d = ''
  data.forEach((row, y) => {
    for (let x = 0; x < size; x++) {
      if (!row[x]) continue
      const from = x
      while (x + 1 < size && row[x + 1]) x++
      d += `M${from} ${y}h${x - from + 1}v1h-${x - from + 1}z`
    }
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${size}v${size}H0z"/><path fill="#000" d="${d}"/></svg>`
}
